'use strict'

const http = require('node:http')
const fs = require('node:fs')
const {pipeline} = require('node:stream')
const {catalog, Problem, check, files, inputZip, sha} = require('./catalog')
const {Store, now, sessionLife} = require('./store')
const prefix = '/api/terrain/v1'
const missing = () => { throw new Problem(404, 'not_found', '找不到请求的资源') }

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))
  res.writeHead(code, {'Content-Type': type, 'Content-Length': payload.length})
  res.end(payload)
}

function exportInputs(res, rows, format) {
  check(format === 'txt' || format === 'zip')
  const txt = format === 'txt'
  const entries = files(rows)
  const bytes = txt ? Buffer.from(entries['tileList.txt']) : inputZip(entries)
  res.setHeader('Content-Disposition', 'attachment; filename="' + (txt ? 'tileList.txt' : 'inputs.zip') + '"')
  send(res, 200, bytes, txt ? 'text/plain; charset=utf-8' : 'application/zip')
}

async function read(req) {
  check(req.headers['x-terra-request'] === '1', 403, 'request', '请在本站操作')
  if (req.method === 'DELETE' && !req.headers['transfer-encoding'] && !Number(req.headers['content-length'])) return {}
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), 415, 'json', '请提交 JSON')
  let length = 0
  const chunks = []
  for await (const chunk of req) {
    length += chunk.length
    check(length <= 8192, 413, 'size', '请求内容过长')
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  throw new Problem(400, 'json', '无效的请求格式')
}

function download(req, res, row, root) {
  check(row.status === 'succeeded', 409, 'not_ready', '成果尚未生成')
  check(row.expires > now(), 410, 'expired', '成果已过期')
  const file = root + '/' + row.id + '/terrain.zip'
  check(fs.statSync(file, {throwIfNoEntry: false})?.size === row.bytes, 410, 'expired', '下载已不可用')
  const tag = '"' + row.sha256 + '"'
  res.setHeader('ETag', tag)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('X-Terra-SHA256', row.sha256)
  if (req.headers['if-none-match'] === tag) return res.writeHead(304).end()
  let start = 0, end = row.bytes - 1, status = 200
  if (req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === tag)) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (m) {
      start = m[1] ? Number(m[1]) : Math.max(0, row.bytes - Number(m[2]))
      if (m[1] && m[2]) end = Math.min(end, Number(m[2]))
    }
    if (!m || start > end) {
      res.setHeader('Content-Range', 'bytes */' + row.bytes)
      return res.writeHead(416).end()
    }
    status = 206
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + row.bytes)
  }
  res.writeHead(status, {'Content-Length': end - start + 1, 'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="terrain-' + row.id + '.zip"'})
  if (req.method === 'HEAD') return res.end()
  pipeline(fs.createReadStream(file, {start, end}), res, () => {})
}

function preview(req, res, name, path) {
  // Both target and path are derived from the matched route. Never forward credentials.
  const proxy = http.get({hostname: 'td-p-' + name, port: 8080, path, timeout: 12000,
    headers: req.headers['if-none-match'] ? {'If-None-Match': req.headers['if-none-match']} : {}}, upstream => {
    for (const [key, val] of Object.entries(upstream.headers)) {
      if (['content-type', 'content-length', 'etag'].includes(key) || key.startsWith('x-terra-'))
        res.setHeader(key, val)
    }
    res.writeHead(upstream.statusCode)
    if (req.method === 'HEAD') {
      upstream.resume()
      res.end()
    } else pipeline(upstream, res, () => {})
  })
  proxy.on('timeout', () => proxy.destroy(Error('deadline')))
  proxy.on('error', () => {
    if (!res.headersSent && !res.destroyed) send(res, 503, {error: {code: 'offline', message: '请重新唤醒预览'}})
    else res.destroy()
  })
  res.on('close', () => { if (!res.writableFinished) proxy.destroy() })
}

function server({store, inventory, artifacts, origin, localOrigin}) {
  const rates = new Map()
  function throttle(key, max, seconds) {
    let item = rates.get(key)
    if (!item || item.until <= now()) {
      if (rates.size >= 10000)
        for (const [ip, entry] of rates) if (entry.until <= now()) rates.delete(ip)
      check(rates.size < 10000, 429, 'rate', '请稍后重试')
      rates.set(key, item = {until: now() + seconds, count: 0})
    }
    check(++item.count <= max, 429, 'rate', '尝试过多，请稍后重试')
  }
  const grids = [false, true].map(secure => {
    const body = Buffer.from(JSON.stringify({catalogVersion: inventory.version, tiles: inventory.tiles, secure}))
    return {body, tag: '"' + sha(body) + '"'}
  })
  async function route(req, res) {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const {method, headers} = req
    const get = method === 'GET' || method === 'HEAD'
    const post = method === 'POST'
    const del = method === 'DELETE'
    const host = headers.host
    // Only the two reverse proxies can reach this port. Both replace the marker and client IP.
    const local = headers['x-terra-entry'] === 'tunnel' && 'http://' + host === localOrigin
    const tls = headers['x-terra-entry'] === 'https' && 'https://' + host === origin
    const secure = local || tls
    const ip = headers['x-terra-client'] || req.socket.remoteAddress
    const url = new URL(req.url, 'http://internal')
    const full = url.pathname
    const path = full.startsWith(prefix + '/') ? full.slice(prefix.length) : ''
    if (!get) {
      check(post || del, 405, 'verb', '不支持此请求')
      check((!headers.origin || headers.origin === (tls ? 'https://' : 'http://') + host) &&
        (!headers['sec-fetch-site'] || headers['sec-fetch-site'] === 'same-origin'),
      403, 'origin', '请在本站操作')
      throttle('write:' + ip, 90, 60)
    }
    if (get && path === '/catalog') {
      const {tag, body} = grids[Number(secure)]
      res.setHeader('ETag', tag)
      if (headers['if-none-match'] === tag) return res.writeHead(304).end()
      return send(res, 200, body)
    }
    if (get && path === '/tiles') {
      const {tiles, bytes, parts, polar} = inventory.select({catalogVersion: url.searchParams.get('version'),
        tileIds: (url.searchParams.get('ids') || '').split(',')})
      return send(res, 200, {tiles, bytes, parts, polar})
    }
    if (post && path === '/selections/export') {
      const body = await read(req)
      return exportInputs(res, inventory.select(body).rows, body.format)
    }
    const name = local ? 'terra_local' : '__Host-terra'
    const token = (headers.cookie || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1)
    const cookie = (value, age) => res.setHeader('Set-Cookie', name + '=' + value +
      '; Path=/; Max-Age=' + age + '; HttpOnly; SameSite=Strict' + (local ? '' : '; Secure'))
    const user = secure ? store.me(token) : null
    if (get && path === '/me') return send(res, 200, {user})
    check(secure, 403, 'https', '请通过 HTTPS 或安全隧道登录')
    if (post && (path === '/users' || path === '/session')) {
      throttle('auth:' + ip, 24, 600)
      const body = await read(req)
      if (path === '/users') throttle('register:' + ip, 8, 3600)
      else if (typeof body.username === 'string')
        throttle('login:' + sha(body.username.normalize('NFKC').trim().toLowerCase()), 10, 300)
      const result = await store.signIn(path === '/users', body, token)
      cookie(result.token, sessionLife)
      return send(res, path === '/users' ? 201 : 200, {user: result.user})
    }
    check(user, 401, 'login', '请先登录')
    const owner = user.id
    const record = /^\/terra\/v1\/datasets\/job-([0-9a-f]{32})\/(?:manifest|textures\/relief|(?:roots|patches)(?:\/-?\d{1,10}){3})$/.exec(full)
    if (get && record) {
      store.publication(owner, record[1])
      return preview(req, res, record[1], full)
    }
    const data = get ? null : await read(req)
    if (del && path === '/session') {
      store.logout(token)
      cookie('', 0)
      return send(res, 200, {user: null})
    }
    if (post && path === '/selections') {
      const frozen = inventory.select(data)
      const selectionId = store.freeze(owner, frozen)
      const base = prefix + '/selections/' + selectionId + '/'
      return send(res, 201, {selectionId, parts: frozen.parts, bytes: frozen.bytes,
        sha256: Object.fromEntries(Object.entries(files(frozen.rows)).map(([k, v]) => [k, sha(v)])),
        txt: base + 'tileList.txt', zip: base + 'inputs.zip'})
    }
    const selection = /^\/selections\/([a-f0-9]{32})\/(tileList\.txt|inputs\.zip)$/.exec(path)
    if (get && selection) return exportInputs(res, store.selection(owner, selection[1]).rows,
      selection[2] === 'inputs.zip' ? 'zip' : 'txt')
    if (get && path === '/jobs') return send(res, 200, store.list(owner, url.searchParams))
    const result = (key, code = 200) => send(res, code, {job: store.describe(store.owned(owner, key))})
    if (post && path === '/jobs')
      return result(store.enqueue(owner, data.selectionId, data.mode, headers['idempotency-key'], inventory.version), 202)
    const pub = /^\/publications\/([a-f0-9]{32})$/.exec(path)
    if (del && pub) return result(store.publication(owner, pub[1], true))
    const m = /^\/jobs\/([a-f0-9]{32})(?:\/(download|cancel|retry|publications))?$/.exec(path)
    if (!m) missing()
    const [, job, action] = m
    const row = store.owned(owner, job)
    if (get && !action) return result(job)
    if (get && action === 'download') return download(req, res, row, artifacts)
    if (post && action === 'cancel') store.cancel(owner, job)
    else if (post && action === 'retry') {
      check(['failed', 'cancelled'].includes(row.status), 409, 'retry', '只能重试失败或已取消的任务')
      return result(store.enqueue(owner, row.selection, row.mode, headers['idempotency-key'] || 'retry-' + job,
        inventory.version, job), 202)
    } else if (post && action === 'publications') store.publish(owner, job, data.part, data.expectedPublicationId)
    else missing()
    return result(job)
  }
  return http.createServer({requestTimeout: 15000, headersTimeout: 10000}, (req, res) => {
    route(req, res).catch(err => {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (err instanceof Problem) send(res, err.status, {error: {code: err.code, message: err.message}})
      else {
        console.error('request failed', err.name, err.code)
        send(res, 500, {error: {code: 'internal', message: '服务暂不可用'}})
      }
    })
  })
}

if (require.main === module) {
  process.umask(0o077)
  const inventory = catalog('/catalog')
  const api = server({store: new Store('/state'), inventory, artifacts: '/artifacts',
    origin: process.env.PUBLIC_ORIGIN, localOrigin: process.env.TUNNEL_ORIGIN})
  api.listen(8080, '0.0.0.0', () => console.log('Terrain production API', inventory.version, inventory.tiles.length))
}
module.exports = {server}
