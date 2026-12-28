'use strict'

const assert = require('node:assert/strict')
const {test} = require('node:test')
const {once} = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const {randomBytes} = require('node:crypto')
const {Store, now} = require('./store')
const {catalog, sha} = require('./catalog')
const {server} = require('./api')

function fixture(t) {
  const dir = fs.mkdtempSync(os.tmpdir() + '/terra-regional-')
  const tiles = ['N39E115', 'N39E116', 'N40E115', 'N40E116', 'S10E179', 'S10W180', 'S86W001']
  const stems = tiles.map(id => 'Copernicus_DSM_COG_30_' + id.slice(0, 3) + '_00_' + id.slice(3) + '_00_DEM')
  fs.writeFileSync(dir + '/tileList.txt', stems.join('\n') + '\n')
  fs.writeFileSync(dir + '/sources.jsonl', stems.map(name => JSON.stringify({
    key: name + '/' + name + '.tif', bytes: 100, last_modified: '2022-02-01T12:00:00Z', etag: 'a'.repeat(32)
  })).join('\n') + '\n')
  const store = new Store(dir)
  t.after(() => {
    store.db.close()
    fs.rmSync(dir, {force: true, recursive: true})
  })
  return {store, dir, tiles, inventory: catalog(dir)}
}

test('catalog checks the version, uniqueness, 1–4 members, date line and non-rectangular shapes', t => {
  const {tiles, inventory} = fixture(t)
  const select = (tileIds, catalogVersion = inventory.version) => inventory.select({catalogVersion, tileIds})
  for (let i = 1; i <= 4; i++) {
    const selected = select(tiles.slice(0, i).reverse())
    assert.equal(selected.bytes, i * 100)
    assert.equal(selected.parts.length, i === 3 ? 2 : 1)
    assert.deepEqual(selected.rows.map(t => t.id), tiles.slice(0, i))
  }
  assert.equal(select(tiles.slice(4, 6)).parts.length, 1)
  assert.ok(select(tiles.slice(6)).polar)
  for (const ids of [[], [tiles[0], tiles[0]], ['N00E001'], tiles.slice(0, 5)])
    assert.throws(() => select(ids), {status: 422})
  assert.throws(() => select([tiles[0]], 'old'), {status: 409})
})

test('session, owner scoping, same-origin writes, idempotency and private downloads', async t => {
  const {store, dir, inventory, tiles} = fixture(t)
  const api = server({store, inventory, artifacts: dir, origin: 'https://example.invalid'})
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  t.after(() => {
    api.closeAllConnections()
    api.close()
  })
  const host = '127.0.0.1:' + api.address().port
  const tester = label => {
    let cookie = ''
    return async (method, path, status, body, extra) => {
      const headers = {Cookie: cookie, 'X-Terra-Entry': 'https', 'X-Terra-Client': label,
        'X-Terra-Request': '1', 'Content-Type': 'application/json', ...extra}
      const url = 'http://' + host + (path.startsWith('/terra/') ? path : '/api/terrain/v1' + path)
      const response = await fetch(url, {method, headers, body: body && JSON.stringify(body)})
      assert.equal(response.status, status, method + ' ' + path + ' ' + response.status)
      if (response.headers.has('set-cookie')) {
        const value = response.headers.get('set-cookie')
        assert.match(value, /HttpOnly; SameSite=Strict; Secure/)
        cookie = value.split(';')[0]
      }
      if (method === 'HEAD' || status === 304) return
      if (response.headers.get('content-type')?.startsWith('application/json')) return response.json()
      return response.text()
    }
  }
  // Simulate the trusted proxy's fixed TLS Host. Only tests set the public origin to the listener.
  api.prependListener('request', req => { req.headers.host = 'example.invalid' })
  const a = tester('a'), b = tester('b')
  const creds = {username: '山行者Ａ', password: randomBytes(18).toString('hex')}
  await a('POST', '/users', 403, creds, {'X-Terra-Entry': 'http'})
  await a('POST', '/users', 403, creds, {'X-Terra-Request': ''})
  await a('POST', '/users', 403, creds, {Origin: 'https://different.invalid'})
  await a('POST', '/users', 422, {username: creds.username})
  await a('POST', '/users', 422, {...creds, password: 'short'})
  const reg = await a('POST', '/users', 201, creds)
  const owner = reg.user.id
  const row = store.get('SELECT * FROM users WHERE id=?', owner)
  assert.ok(!JSON.stringify(row).includes(creds.password))
  assert.equal(row.email, null)
  assert.equal(row.phone, null)
  await b('POST', '/users', 409, {...creds, username: ' 山行者a '})
  await b('POST', '/users', 201, {...creds, username: 'B', email: 'b@example.invalid', phone: '+8613800000000'})
  assert.notEqual(row.password_hash, store.get("SELECT password_hash FROM users WHERE username='B'").password_hash)
  await a('DELETE', '/session', 200)
  await a('GET', '/jobs', 401)
  await a('POST', '/session', 422, {username: creds.username})
  await a('POST', '/session', 401, {...creds, password: 'x'.repeat(19)})
  const logged = await a('POST', '/session', 200, creds)
  assert.equal(logged.user.id, owner)
  const data = {catalogVersion: inventory.version, tileIds: tiles.slice(0, 3)}
  const {selectionId} = await a('POST', '/selections', 201, data)
  const request = {selectionId, mode: 'globe'}
  const key = {'Idempotency-Key': 'idempotent'}
  await b('POST', '/jobs', 404, request, key)
  const {job} = await a('POST', '/jobs', 202, request, key)
  assert.equal(job.parts.length, 1)
  assert.equal((await a('POST', '/jobs', 202, request, key)).job.id, job.id)
  await a('POST', '/jobs', 409, {...request, mode: 'planar'}, key)
  await a('POST', '/jobs', 429, request, {'Idempotency-Key': 'different'})
  assert.equal((await b('GET', '/jobs?owner=' + owner, 200)).total, 0)
  const base = '/jobs/' + job.id
  await b('GET', base, 404)
  await b('POST', base + '/cancel', 404, {})
  await a('POST', base + '/cancel', 200, {})
  assert.equal((await a('GET', base, 200)).job.status, 'cancelled')
  const second = (await a('POST', base + '/retry', 202, {})).job.id
  const body = 'test archive'
  fs.mkdirSync(dir + '/' + second)
  fs.writeFileSync(dir + '/' + second + '/terrain.zip', body)
  store.run("UPDATE jobs SET status='succeeded',sha256=?,bytes=?,expires=?,finished=? WHERE id=?",
    sha(body), body.length, now() + 100, now(), second)
  const href = '/jobs/' + second + '/download'
  await b('HEAD', href, 404)
  await b('GET', href, 404, null, {Range: 'bytes=0-3'})
  await b('GET', href, 404, null, {'If-None-Match': '"' + sha(body) + '"'})
  assert.equal(await a('GET', href, 206, null, {Range: 'bytes=0-3'}), 'test')
  await a('GET', href, 304, null, {'If-None-Match': '"' + sha(body) + '"'})
  const published = (await a('POST', '/jobs/' + second + '/publications', 200, {part: 0})).job.parts[0]
  await b('DELETE', '/publications/' + published.publicationId, 404)
  await b('GET', '/terra/v1/datasets/' + published.datasetId + '/manifest', 404)
  const publish = '/jobs/' + second + '/publications'
  const wake = {part:0,expectedPublicationId:published.publicationId}
  await a('POST',publish,422,{part:0,expectedPublicationId:null})
  await b('POST',publish,404,wake)
  store.run("UPDATE parts SET state='sleeping' WHERE pub=?",published.publicationId)
  const started = (await a('POST',publish,200,wake)).job.parts[0]
  assert.equal(started.publicationId,published.publicationId)
  assert.equal(started.publicationStatus,'starting')
  await a('DELETE', '/publications/' + published.publicationId, 200)
  await a('POST',publish,409,wake)
  assert.equal((await a('GET','/jobs/'+second,200)).job.parts[0].publicationStatus,'revoked')
  const fresh = (await a('POST',publish,200,{part:0})).job.parts[0]
  assert.notEqual(fresh.publicationId,published.publicationId)
  await a('POST',publish,409,wake)
  store.run('UPDATE jobs SET expires=? WHERE id=?', now(), second)
  await a('GET', href, 410)
  await a('DELETE', '/session', 200)
  await a('GET', href, 401)
})
