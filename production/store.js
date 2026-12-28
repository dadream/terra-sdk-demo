'use strict'

const fs = require('node:fs')
const {DatabaseSync} = require('node:sqlite')
const {randomBytes, scrypt, timingSafeEqual} = require('node:crypto')
const derive = require('node:util').promisify(scrypt)
const {check, sha} = require('./catalog')
const id = () => randomBytes(16).toString('hex')
const now = () => Math.floor(Date.now() / 1000)
const iso = value => value ? new Date(value * 1000).toISOString() : undefined
const active = "('queued','preparing','building','validating','packaging','cancelling')"
const sessionLife = 7 * 86400
const shareLife = 3600
const shareMissing = [404, 'not_found', '分享已失效或不存在']

function describePart(p, expired = false) {
  const dataset = p.pub && 'job-' + p.pub
  return {tileIds: JSON.parse(p.tiles), revision: p.revision || undefined,
    publicationId: p.pub || undefined, publicationStatus: expired ? 'expired' : p.state,
    datasetId: dataset || undefined,
    manifestPath: !expired && p.state === 'ready' ? '/terra/v1/datasets/' + dataset + '/manifest' : undefined}
}

class Store {
  constructor(dir) {
    this.db = new DatabaseSync(dir + '/jobs.sqlite')
    this.db.exec(fs.readFileSync(__dirname + '/schema.sql', 'utf8'))
    this.pending = 0
  }
  get(sql, ...args) { return this.db.prepare(sql).get(...args) }
  run(sql, ...args) { return this.db.prepare(sql).run(...args) }
  all(sql, ...args) { return this.db.prepare(sql).all(...args) }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  me(token) {
    if (!token) return null
    return this.get('SELECT id,username FROM sessions JOIN users ON owner=id WHERE digest=? AND expires>?',
      sha(token), now()) || null
  }
  logout(token) {
    if (token) this.run('DELETE FROM sessions WHERE digest=?', sha(token))
  }
  async signIn(register, {username, password, email, phone}, oldToken) {
    check(typeof username === 'string' && typeof password === 'string',
      422, 'required', '请填写用户名和密码')
    username = username.normalize('NFKC').trim()
    check(/^[\p{Script=Han}\p{Script=Latin}0-9_.-]{1,40}$/u.test(username),
      422, 'username', '用户名须为 1–40 个汉字、拉丁字母、数字、点、下划线或短横线')
    check([...password].length >= 12 && [...password].length <= 128 && password.trim() && password.isWellFormed(),
      422, 'password', '密码须为 12–128 个字符，且不能全部为空白')
    if (register) {
      check(email == null || typeof email === 'string')
      check(phone == null || typeof phone === 'string')
      email = email?.trim() || null
      phone = phone?.trim() || null
      check(!email || (email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
        422, 'email', '邮箱格式不正确')
      check(!phone || (/^\+?[\d ()-]{5,32}$/.test(phone) && phone.replace(/\D/g, '').length >= 5),
        422, 'phone', '电话格式不正确')
    }
    const key = username.toLowerCase()
    const existing = this.get('SELECT * FROM users WHERE name_key=?', key)
    const salt = register || !existing ? id() : existing.salt
    check(this.pending < 3, 429, 'busy', '登录繁忙，请稍后重试')
    this.pending++
    let hash
    try {
      hash = await derive(password, salt, 32, {N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024})
    } finally {
      this.pending--
    }
    const token = randomBytes(32).toString('hex')
    return this.tx(() => {
      let user
      if (register) {
        user = {id: id(), username}
        const created = this.run('INSERT INTO users VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(name_key) DO NOTHING',
          user.id, username, key, email, phone, salt, hash.toString('hex'), now())
        check(created.changes, 409, 'duplicate', '用户名已被注册')
      } else {
        const correct = timingSafeEqual(hash, existing ? Buffer.from(existing.password_hash, 'hex') : Buffer.alloc(32))
        check(existing && correct, 401, 'credentials', '用户名或密码不正确')
        user = {id: existing.id, username: existing.username}
      }
      this.logout(oldToken)
      this.run('DELETE FROM sessions WHERE expires<=?', now())
      this.run('INSERT INTO sessions VALUES(?,?,?)', sha(token), user.id, now() + sessionLife)
      return {user, token}
    })
  }
  freeze(owner, selection) {
    const snapshot = JSON.stringify(selection)
    const key = sha(owner + '\n' + snapshot).slice(0, 32)
    this.run('INSERT OR IGNORE INTO selections VALUES(?,?,?,?,?)', key, owner,
      selection.catalogVersion, snapshot, now())
    return key
  }
  selection(owner, key) {
    check(typeof key === 'string')
    const row = this.get('SELECT snapshot FROM selections WHERE id=? AND owner=?', key, owner)
    check(row, 404, 'not_found', '找不到选区')
    return JSON.parse(row.snapshot)
  }
  enqueue(owner, selection, mode, requestKey, version, retryOf = null) {
    check(typeof requestKey === 'string' && /^[a-zA-Z0-9_.-]{8,96}$/.test(requestKey),
      422, 'key', '缺少有效的提交标识')
    check(['globe', 'planar'].includes(mode))
    return this.tx(() => {
      const known = this.get('SELECT * FROM jobs WHERE owner=? AND request_key=?', owner, requestKey)
      if (known) {
        check(known.selection === selection && known.mode === mode && known.retry_of === retryOf,
          409, 'conflict', '本次提交标识已用于其他任务')
        return known.id
      }
      const data = this.selection(owner, selection)
      check(data.catalogVersion === version, 409, 'catalog_changed', '目录已更新，请重新选择')
      check(mode !== 'planar' || !data.polar, 422, 'polar', '平面模式只支持南北纬 85° 之间的完整分幅')
      check(!this.get('SELECT 1 FROM jobs WHERE owner=? AND status IN ' + active, owner),
        429, 'active', '已有任务正在排队或生产，请等它结束后再提交')
      check(this.get("SELECT count(*) n FROM jobs WHERE status='queued'").n < 20 &&
        this.get('SELECT count(*) n FROM jobs WHERE owner=? AND created>?', owner, now() - 3600).n < 12,
      429, 'quota', '任务过多，请稍后重试')
      const job = id()
      this.run("INSERT INTO jobs(id,owner,selection,mode,request_key,retry_of,status,created) VALUES(?,?,?,?,?,?,'queued',?)",
        job, owner, selection, mode, requestKey, retryOf, now())
      const parts = mode === 'globe' ? [data.rows.map(t => t.id)] : data.parts
      parts.forEach((tiles, i) => this.run('INSERT INTO parts(job,ordinal,tiles) VALUES(?,?,?)',
        job, i, JSON.stringify(tiles)))
      return job
    })
  }
  owned(owner, job) {
    const row = this.get('SELECT * FROM jobs WHERE owner=? AND id=?', owner, job)
    check(row, 404, 'not_found', '找不到任务')
    return row
  }
  describe(row) {
    const expired = row.expires && row.expires <= now()
    const parts = this.all(`SELECT p.*, s.expires AS share_expires FROM parts p
      LEFT JOIN shares s ON s.pub=p.pub AND s.expires>? WHERE p.job=? ORDER BY p.ordinal`,
    now(), row.id).map(p => ({...describePart(p, expired), shareExpiresAt: expired ? undefined : iso(p.share_expires)}))
    return {id: row.id, mode: row.mode, tileIds: parts.flatMap(p => p.tileIds).sort(), parts,
      status: row.status, createdAt: iso(row.created), startedAt: iso(row.started), finishedAt: iso(row.finished),
      expiresAt: iso(row.expires), error: row.error || undefined, bytes: row.bytes || undefined,
      sha256: row.sha256 || undefined, artifactStatus: expired ? 'expired' : row.sha256 ? 'ready' :
        ['failed','cancelled'].includes(row.status) ? 'absent' : 'staging',
      ahead: row.status === 'queued' ?
        this.get('SELECT count(*) n FROM jobs WHERE seq<? AND status IN ' + active, row.seq).n : 0}
  }
  list(owner, query) {
    const limit = Number(query.get('limit') ?? 20)
    const offset = Number(query.get('offset') ?? 0)
    check(Number.isInteger(limit) && limit > 0 && limit <= 50 && Number.isSafeInteger(offset) && offset >= 0)
    const status = query.get('status')
    const clause = ' FROM jobs WHERE owner=?' + (status ? ' AND status=?' : '')
    const args = status ? [owner, status] : [owner]
    const jobs = this.all('SELECT *' + clause + ' ORDER BY seq DESC LIMIT ? OFFSET ?', ...args, limit, offset)
    return {jobs: jobs.map(row => this.describe(row)), total: this.get('SELECT count(*) n' + clause, ...args).n}
  }
  cancel(owner, job) {
    this.tx(() => {
      const row = this.owned(owner, job)
      if (row.status === 'queued') {
        this.run("UPDATE jobs SET status='cancelled', finished=? WHERE id=?", now(), job)
      } else {
        check(!row.finished, 409, 'completed', '任务已结束')
        this.run("UPDATE jobs SET status='cancelling' WHERE id=?", job)
      }
    })
  }
  // Internal publication IDs address a private preview only. Neither these
  // IDs nor the job IDs grant access. Creation and sharing must be atomic.
  preparePreview(owner, job, part, expectedPublicationId, sharing) {
    const row = this.owned(owner, job)
    check(row.status === 'succeeded', 409, 'not_ready', '任务尚未成功')
    check(row.expires > now(), 410, 'expired', '成果已过期')
    check(Number.isInteger(part) && part >= 0 && part < 4)
    const p = this.get('SELECT * FROM parts WHERE job=? AND ordinal=?', job, part)
    check(p)
    if (expectedPublicationId !== undefined)
      check(typeof expectedPublicationId === 'string' && /^[0-9a-f]{32}$/.test(expectedPublicationId))
    if (expectedPublicationId !== undefined || sharing) {
      const first = sharing && !p.pub && p.state === 'unpublished' && expectedPublicationId === undefined
      check(first || (p.pub === expectedPublicationId && ['sleeping','starting','ready'].includes(p.state)),
        409, 'publication_changed', '预览状态已变化，请刷新任务。')
    }
    const pub = !p.pub || p.state === 'revoked' ? id() : p.pub
    if (p.state !== 'ready' && p.state !== 'starting')
      this.run("UPDATE parts SET state='starting',pub=?,touched=? WHERE job=? AND ordinal=?", pub, now(), job, part)
    return {pub, expires: row.expires}
  }
  publish(owner, job, part, expectedPublicationId) {
    this.tx(() => this.preparePreview(owner, job, part, expectedPublicationId, false))
  }
  ownedPreview(owner, pub) {
    const p = this.get('SELECT p.job, j.expires FROM parts p JOIN jobs j ON p.job=j.id WHERE j.owner=? AND p.pub=?',
      owner, pub)
    check(p, 404, 'not_found', '找不到预览')
    check(p.expires > now(), 410, 'expired', '成果已过期')
    return p.job
  }
  revoke(owner, pub, shareOnly) {
    return this.tx(() => {
      const job = this.ownedPreview(owner, pub)
      this.run('DELETE FROM shares WHERE pub=?', pub)
      if (!shareOnly) this.run("UPDATE parts SET state='revoked' WHERE pub=?", pub)
      return job
    })
  }
  share(owner, job, part, expectedPublicationId) {
    return this.tx(() => {
      const preview = this.preparePreview(owner, job, part, expectedPublicationId, true)
      const token = randomBytes(32).toString('hex')
      const expires = Math.min(preview.expires, now() + shareLife)
      this.run('DELETE FROM shares WHERE expires<=?', now())
      this.run('DELETE FROM shares WHERE pub=?', preview.pub)
      this.run('INSERT INTO shares(pub,digest,expires) VALUES(?,?,?)', preview.pub, sha(token), expires)
      return {token, expiresAt: iso(expires)}
    })
  }
  exchange(token, previous) {
    check(typeof token === 'string' && /^[0-9a-f]{64}$/.test(token), ...shareMissing)
    return this.tx(() => {
      const digest = sha(token)
      const link = this.get('SELECT expires FROM shares WHERE digest=? AND expires>?', digest, now())
      check(link, ...shareMissing)
      if (previous) this.run('DELETE FROM share_sessions WHERE digest=?', sha(previous))
      const cookie = randomBytes(32).toString('hex')
      this.run('INSERT INTO share_sessions(digest,share_digest) VALUES(?,?)', sha(cookie), digest)
      return {cookie, view: this.shared(cookie)}
    })
  }
  shared(cookie) {
    check(cookie, ...shareMissing)
    const row = this.get(`SELECT p.*, j.mode, min(s.expires,j.expires) AS valid_until
      FROM share_sessions a JOIN shares s ON s.digest=a.share_digest JOIN parts p ON p.pub=s.pub
      JOIN jobs j ON j.id=p.job WHERE a.digest=? AND s.expires>? AND j.expires>?
      AND j.status='succeeded' AND p.state IN ('starting','ready')`, sha(cookie), now(), now())
    check(row, ...shareMissing)
    return {mode: row.mode, part: describePart(row), expiresAt: iso(row.valid_until)}
  }
  // One read-only authorization for every private record, including HEAD
  // and conditional requests. Native dataset handles manage their own LRU.
  authorize(pub, session, cookie) {
    check(session || cookie, 401, 'login', '请登录或打开有效的分享链接')
    const at = now()
    const row = this.get(`SELECT j.expires,p.state FROM parts p JOIN jobs j ON j.id=p.job
      WHERE p.pub=? AND j.status='succeeded' AND
       (EXISTS(SELECT 1 FROM sessions WHERE digest=? AND owner=j.owner AND expires>?)
       OR EXISTS(SELECT 1 FROM share_sessions a JOIN shares s ON s.digest=a.share_digest
                 WHERE a.digest=? AND s.pub=p.pub AND s.expires>?))`,
    pub, session ? sha(session) : null, at, cookie ? sha(cookie) : null, at)
    check(row, 404, 'not_found', '找不到预览')
    check(row.expires > at, 410, 'expired', '成果已过期')
    check(row.state === 'ready', 404, 'not_found', '预览未启动')
  }
}

module.exports = {Store, now, sessionLife}
