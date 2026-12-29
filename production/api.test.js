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

test('private multi-dataset routing and revocable share credentials are read-only and scoped to one part', async t => {
  const {request, createServer} = require('node:http')
  const {store, dir, inventory, tiles} = fixture(t)
  const calls = []
  const native = createServer((req, res) => {
    assert.equal(req.headers.cookie, undefined)
    assert.equal(req.headers.authorization, undefined)
    res.setHeader('Cache-Control','public, max-age=600')
    res.setHeader('ETag','"demo"')
    if (req.headers['if-none-match'] === '"demo"') res.statusCode = 304
    res.end('data')
  })
  native.listen(0,'127.0.0.1')
  await once(native,'listening')
  const api = server({store, inventory, artifacts: dir, origin: 'https://example.invalid',
    upstreamRequest(options, callback) {
      calls.push(options)
      return request({...options, hostname:'127.0.0.1', port:native.address().port}, callback)
    }})
  t.after(() => {
    for (const service of [api, native]) {
      service.closeAllConnections()
      service.close()
    }
  })
  api.prependListener('request', req => { req.headers.host = 'example.invalid' })
  api.listen(0,'127.0.0.1')
  await once(api,'listening')
  const root = 'http://127.0.0.1:' + api.address().port
  async function send(cookie, method, path, status, data, headers) {
    const response = await fetch(root + (path.startsWith('/terra/') ? path : '/api/terrain/v1' + path),
      {method, body: data && JSON.stringify(data), headers:{Cookie:cookie,'X-Terra-Entry':'https',
        'X-Terra-Request':'1','Content-Type':'application/json',...headers}})
    assert.equal(response.status,status,method+' '+path)
    assert.equal(response.headers.get('cache-control'),'private, no-store')
    const header = response.headers.get('set-cookie')
    if (header) assert.match(header,/; HttpOnly; SameSite=Strict; Secure$/)
    const content = await response.text()
    return {body: content.startsWith('{') ? JSON.parse(content) : content, cookie: header?.split(';')[0]}
  }
  const register = name => send('','POST','/users',201,{username:name,password:randomBytes(20).toString('hex')})
  const {cookie:owner,body:{user}} = await register('author')
  const {cookie:other} = await register('guest')
  const id = store.freeze(user.id, inventory.select({catalogVersion:inventory.version,tileIds:tiles.slice(0,3)}))
  const job = store.enqueue(user.id,id,'planar','sample-planar',inventory.version)
  const base = '/jobs/'+job
  const pub = 'a'.repeat(32), sibling = 'b'.repeat(32)
  const payload = {part:0,expectedPublicationId:pub}
  const session = '/shares/session', controls = '/publications/'+pub
  const path = '/terra/v1/datasets/job-'+pub+'/'
  const image = '/terra/v1/imagery/job-'+pub+'/'
  const pinned = image+'revisions/img-'+'0'.repeat(24)+'/'
  await send(owner,'POST',base+'/shares',409,payload)
  store.run("UPDATE jobs SET status='succeeded',expires=?,sha256=? WHERE id=?",now()+86400,'fake',job)
  store.run("UPDATE parts SET pub=?,state='sleeping',revision='test' WHERE job=? AND ordinal=0",pub,job)
  store.run("UPDATE parts SET pub=?,state='ready' WHERE job=? AND ordinal=1",sibling,job)
  await send(other,'POST',base+'/shares',404,payload)
  await send(owner,'POST',base+'/shares',422,{...payload,visibility:'public'})
  await send(owner,'POST',base+'/publications',422,{...payload,public:true})
  await send(owner,'POST',base+'/shares',409,{...payload,expectedPublicationId:sibling})
  await send(owner,'POST',base+'/shares',409,{part:0})
  const {share,job:summary} = (await send(owner,'POST',base+'/shares',201,payload)).body
  assert.equal(summary.parts[0].publicationStatus,'starting')
  assert.equal(summary.parts[0].shareExpiresAt,share.expiresAt)
  assert.ok(Date.parse(share.expiresAt)/1000 <= now()+3600)
  assert.match(share.token,/^[0-9a-f]{64}$/)
  assert.equal(store.get('SELECT digest FROM shares').digest, sha(share.token))
  assert.equal(JSON.stringify(summary).includes(share.token),false)
  await send('','POST',session,403,{token:share.token},{'X-Terra-Entry':'http'})
  await send('','POST',session,403,{token:share.token},{Origin:'https://elsewhere.invalid'})
  await send('','POST',session,404,{token:sha(share.token)})
  const {cookie:guest,body:view} = await send('','POST',session,200,{token:share.token})
  assert.ok(guest.startsWith('__Host-terra_view='))
  assert.equal(guest.includes(share.token),false)
  assert.equal(view.mode,'planar')
  assert.equal(view.part.publicationId,pub)
  for (const value of [job,user.id,user.username,sibling,share.token]) assert.ok(!JSON.stringify(view).includes(value))
  assert.equal(view.part.manifestPath,undefined)
  await send(guest,'GET',path+'manifest',404)
  store.run("UPDATE parts SET state='ready' WHERE pub=?",pub)
  const received = (await send(guest,'GET',session,200)).body
  assert.equal(received.part.manifestPath,path+'manifest')
  assert.deepEqual(received.part.tileIds,summary.parts[0].tileIds)
  for (const target of ['/jobs',base,base+'/download',base+'/download?share='+share.token]) {
    await send(guest,'GET',target,401)
    await send(guest,'HEAD',target,401)
  }
  await send(guest,'POST',base+'/shares',401,payload)
  await send(guest,'DELETE',controls,401)
  await send(other+'; '+guest,'GET',base+'/download',404)
  await send(other,'DELETE',controls+'/share',404)
  for (const target of [path+'manifest', image+'manifest']) {
    await send('','GET',target,401)
    await send('','GET',target+'?token='+share.token,401)
    await send(other,'GET',target,404)
    await send(guest,'GET',target.replace(pub,sibling),404)
    await send(guest,'GET',target,403,null,{'X-Terra-Entry':'http'})
  }
  for (const tile of ['0/2/0.jpg','7/001/1.jpg','7/1/128.jpg','8/0/0.jpg','1/1/0.png','batch'])
    await send(guest,'GET',image+tile,404)
  assert.equal(calls.length,0)
  const before = store.get('SELECT total_changes() AS updates').updates
  const exec = store.db.exec.bind(store.db)
  store.db.exec = sql => {
    assert.doesNotMatch(sql,/BEGIN/i)
    return exec(sql)
  }
  for (const url of ['manifest','availability.bin','bootstrap.bin','roots/1/2/3','patches/-1/2/3','textures/relief']) {
    for (const cookie of [owner,guest]) {
      assert.equal((await send(cookie,'GET',path+url,200)).body,'data')
      assert.equal(calls.at(-1).hostname,'td-terrain')
      assert.equal(calls.at(-1).path,path+url)
    }
  }
  for (const url of [image+'manifest',image+'0/0/0.jpg',pinned+'manifest',pinned+'7/255/127.jpg']) {
    for (const cookie of [owner,guest]) {
      await send(cookie,'HEAD',url,200)
      assert.equal(calls.at(-1).method,'HEAD')
      assert.equal(calls.at(-1).hostname,'td-imagery')
      assert.equal(calls.at(-1).path,url)
    }
  }
  await send(guest,'GET',image+'manifest',304,null,{'If-None-Match':'"demo"'})
  store.db.exec = exec
  assert.equal(calls.length,21)
  assert.equal(store.get('SELECT total_changes() AS updates').updates,before)

  const rotated = (await send(owner,'POST',base+'/shares',201,payload)).body.share
  assert.notEqual(rotated.token,share.token)
  await send('','POST',session,404,{token:share.token})
  await send(guest,'GET',session,404)
  await send(guest,'HEAD',image+'manifest',404,null,{'If-None-Match':'"demo"'})
  const valid = (await send('','POST',session,200,{token:rotated.token})).cookie
  await send(owner,'DELETE',controls+'/share',200)
  assert.equal(store.get('SELECT count(*) n FROM share_sessions').n,0)
  await send(valid,'GET',path+'manifest',404)
  await send(owner,'GET',path+'manifest',200)
  const expiring = (await send(owner,'POST',base+'/shares',201,payload)).body.share
  const ticket = (await send('','POST',session,200,{token:expiring.token})).cookie
  store.run('UPDATE shares SET expires=?',now())
  await send(ticket,'GET',session,404)
  await send(ticket,'GET',image+'manifest',404)
  store.run('UPDATE jobs SET expires=? WHERE id=?',now()+120,job)
  const active = (await send(owner,'POST',base+'/shares',201,payload)).body.share
  assert.equal(active.expiresAt,store.describe(store.owned(user.id,job)).expiresAt)
  const activeTicket = (await send('','POST',session,200,{token:active.token})).cookie
  await send(owner,'DELETE',controls,200)
  await send(activeTicket,'GET',path+'manifest',404)
  await send('','POST',session,404,{token:active.token})
  await send(owner,'POST',base+'/shares',409,payload)
  assert.equal(store.get('SELECT count(*) n FROM shares').n,0)
  await send(owner,'POST',base+'/publications',200,{part:0})
  assert.notEqual(store.describe(store.owned(user.id,job)).parts[0].publicationId,pub)
})

test('legacy worker and API can revoke, expire or reassign a preview without inheriting a share',async t => {
  const {store, inventory, tiles} = fixture(t)
  const {user} = await store.signIn(true,{username:'legacy',password:randomBytes(20).toString('hex')})
  const id = store.freeze(user.id,inventory.select({catalogVersion:inventory.version,tileIds:tiles.slice(0,1)}))
  const job = store.enqueue(user.id,id,'globe','legacy-job',inventory.version)
  store.run("UPDATE jobs SET status='succeeded',expires=? WHERE id=?",now()+3600,job)
  for (const next of ['revoked','expired','reassign']) {
    const pub = randomBytes(16).toString('hex')
    store.run("UPDATE parts SET pub=?,state='ready' WHERE job=?",pub,job)
    const {token} = store.share(user.id,job,0,pub)
    const {cookie} = store.exchange(token)
    store.run("UPDATE parts SET state='ready',touched=? WHERE job=?",now(),job)
    assert.equal(store.shared(cookie).part.publicationId,pub)
    // These direct statements model legacy binaries without the new API.
    if (next === 'reassign') store.run('UPDATE parts SET pub=? WHERE job=?',randomBytes(16).toString('hex'),job)
    else store.run('UPDATE parts SET state=? WHERE job=?',next,job)
    assert.throws(() => store.shared(cookie),{status:404})
    assert.equal(store.get('SELECT count(*) n FROM shares').n,0)
    assert.equal(store.get('SELECT count(*) n FROM share_sessions').n,0)
  }
  assert.deepEqual(store.all('PRAGMA foreign_key_check'),[])
})

test('public-only workstation ignores edge markers and accepts only the selection API', async t => {
  const {inventory, tiles} = fixture(t)
  for (const origin of [undefined,'http://example.test','https://example.test/','https://a:b@example.test'])
    assert.throws(() => server({inventory,origin}), /PUBLIC_ORIGIN/)
  assert.throws(() => server({inventory,origin:'https://example.test',localOrigin:'http://example.test:80'}),
    /TUNNEL_ORIGIN/)
  const api = server({inventory,publicOnly:true})
  t.after(() => { api.closeAllConnections(); api.close() })
  api.listen(0, '127.0.0.1')
  await once(api,'listening')
  const base = 'http://127.0.0.1:'+api.address().port
  const send = (path,body,extra={}) => fetch(base+'/api/terrain/v1'+path, {
    method:body ? 'POST' : 'GET', headers:{'X-Terra-Entry':'https','X-Terra-Client':'192.0.2.1',
      'X-Terra-Request':'1','Content-Type':'application/json',Origin:base,...extra},
    body:body && JSON.stringify(body)})
  assert.equal((await (await send('/catalog')).json()).secure,false)
  const data = {tileIds:tiles.slice(0,2),catalogVersion:inventory.version,format:'txt'}
  const selected = await send('/tiles?version='+inventory.version+'&ids='+data.tileIds.join(','))
  assert.equal((await selected.json()).tiles.length,2)
  assert.match(await (await send('/selections/export',data)).text(), /N39_00_E115/)
  assert.equal((await send('/selections/export',data,{Origin:'https://other.test'})).status,403)
  for (const [path,body] of [['/me'],['/jobs'],['/jobs',{}],['/shares/session',{}],['/users',{}],
    ['/session',{}],['/selections',data]])
    assert.equal((await send(path,body,{'X-Terra-Entry':'tunnel'})).status,403)
})

test('IP registration budget and owner job quota apply independently of retries', async t => {
  const {store, dir, inventory, tiles} = fixture(t)
  const api = server({store,inventory,artifacts:dir,origin:'https://example.test',localOrigin:'http://localhost:18769'})
  api.prependListener('request', req => { req.headers.host = 'localhost:18769' })
  t.after(() => { api.closeAllConnections(); api.close() })
  api.listen(0,'127.0.0.1')
  await once(api,'listening')
  const endpoint = 'http://127.0.0.1:'+api.address().port+'/api/terrain/v1/users'
  for (let i=0; i<10; ++i) {
    const res = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',
      'X-Terra-Request':'1','X-Terra-Entry':'tunnel','X-Terra-Client':i < 9 ? '192.0.2.1' : '192.0.2.2',
      'X-Forwarded-For':'192.0.2.'+i,Origin:'http://localhost:18769'},body:'{}'})
    assert.equal(res.status,i===8 ? 429 : 422)
    await res.text()
  }
  const {user} = await store.signIn(true,{username:'queue',password:randomBytes(18).toString('hex')})
  const id = store.freeze(user.id,inventory.select({catalogVersion:inventory.version, tileIds:tiles.slice(0,1)}))
  const submit = i => store.enqueue(user.id,id,'globe','repeat-'+String(i).padStart(2,'0'),inventory.version)
  let last
  for (let i=0; i<12; ++i) {
    last = submit(i)
    store.cancel(user.id,last)
  }
  assert.equal(submit(11),last)
  assert.throws(() => submit(12), {status:429,code:'quota'})
  store.run('UPDATE jobs SET created=created-3601 WHERE owner=?',user.id)
  assert.notEqual(submit(12),last)
})
