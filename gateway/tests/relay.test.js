'use strict'

// The fixture acts as the only data upstream. The real Demo transport
// decodes its batches through a second loopback HTTP server.
const {test} = require('node:test')
const {createGateway} = require('../server')
const assert = require('node:assert/strict')
const http = require('node:http')
const {once} = require('node:events')
const {setTimeout: wait} = require('node:timers/promises')
const {providerType} = require('../imagery')
const {imageryStream} = require('../../apps/site/demo/imagery_stream')

const status = '/__local/imagery/status', prefix = '/terra/v1/imagery/aerial/'
const ids = ['bing-aerial','esri-world-imagery']
const secret = 'private-fixture-setting'
const image = Buffer.from([255,216,1,2])
async function until(condition) {
  for (let i = 0; i < 300; ++i) {
    if (await condition()) return
    await wait(10)
  }
  assert.fail('Gateway did not start or drain')
}

async function workstation(settings, check) {
  const app = await createGateway({TERRA_ESRI_MAPSERVER:'invalid',TERRA_ESRI_TOKEN:secret,
    TIANDITU_TOKEN:secret, TERRA_PLANAR_ORIGIN:'invalid', TERRA_IMAGERY_PUBLIC_ORIGIN:'invalid',
    TERRA_TERRAIN_ORIGIN:'invalid', TERRA_IMAGERY_ORIGIN:'invalid', ...settings})
  try {
    app.server.listen(0,'127.0.0.1')
    await once(app.server,'listening')
    const origin = 'http://127.0.0.1:' + app.server.address().port
    const request = (path, options) => fetch(origin + path, {redirect:'error',signal:AbortSignal.timeout(5000),...options})
    const state = async () => (await request(status)).json()
    assert.equal((await request(status,{headers:{origin:'https://unknown.invalid'}})).status,404)
    assert.equal((await request(status,{headers:{'x-forwarded-for':'127.0.0.1'}})).status,404)
    assert.deepEqual(Object.values((await state()).modes),['gateway','gateway'])
    await check(request, state, origin)
    const final = await state()
    assert(final.upstreamRequests > 0 && final.dataRequests > 0)
    assert.deepEqual(await state(),final)
  } finally {
    await app.stop()
    assert(!app.server.listening)
  }
}

test('single upstream, v2 relay, descriptor recovery, credential isolation and cleanup', async () => {
  const transactions = [], sockets = new Set()
  let upstream, hold = false, corrupt = false, metadata = false, untrusted = false
  let conflicts = 0, discoveryStatus = 0, pauseDiscovery = false, releaseDiscovery
  function rejectStale(res) {
    if (!conflicts) return false
    --conflicts
    res.writeHead(409)
    res.end(secret)
    return true
  }
  const server = http.createServer(async (req,res) => {
    transactions.push(req.url)
    assert.equal(req.headers.host,new URL(upstream).host)
    for (const h of ['authorization','cookie','referer','x-private']) assert.equal(req.headers[h],undefined)
    if (req.url.endsWith('/manifest')) return res.end('globe')
    res.setHeader('Set-Cookie',secret)
    if (req.url.endsWith('/batch')) {
      assert.equal(req.method,'POST')
      assert.equal(req.headers.origin,upstream)
      assert.equal(req.headers['content-type'],providerType)
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      assert.deepEqual(Buffer.concat(chunks), Buffer.from(new Uint32Array([1,0,0,1,1,1]).buffer))
      if (rejectStale(res)) return
      if (hold) return
      res.writeHead(200,{'content-type':providerType,'x-terra-batch-start-ms':'1000'})
      const headers = Buffer.alloc(40)
      headers.writeUInt16LE(1)
      headers.writeUInt16LE(429,2)
      headers.writeUInt32LE(3,16)
      headers.writeUInt16LE(corrupt ? 1 : 0,20)
      headers.writeUInt16LE(200,22)
      headers.writeUInt32LE(image.length,24)
      headers.writeUInt32LE(0xffffffff,36)
      res.write(headers.subarray(0,7))
      await wait(5)
      return res.end(Buffer.concat([headers.subarray(7),image]))
    }
    const id = ids.find(name => req.url === prefix + name)
    if (id) {
      if (pauseDiscovery) {
        await new Promise(resolve => {
          releaseDiscovery = resolve
          res.once('close', resolve)
        })
        releaseDiscovery = undefined
        if (res.destroyed) return
      }
      if (discoveryStatus) { res.writeHead(discoveryStatus,{'Retry-After':'7'}); return res.end(secret) }
      res.setHeader('Content-Type','application/json')
      if (metadata) return res.end(JSON.stringify({kind:'metadata',options:{id, metadata:{
        copyright:'Bing', resourceSets:[{resources:[{imageUrl:prefix + id + '/{quadkey}',
          imageWidth:256,imageHeight:256,zoomMin:1,zoomMax:18,secret}]}]}}}))
      const url = (untrusted ? 'https://other.invalid' : '') + prefix + id + '/{z}/{x}/{y}'
      return res.end(JSON.stringify({kind:'xyz',options:{id, projection:'EPSG:3857', minimumLevel:1,
        maximumLevel:19, tileSize:256, attribution:'Fixture', url, secret}}))
    }
    if (rejectStale(res)) return
    res.removeHeader('Set-Cookie')
    res.writeHead(200, {'content-type':'image/jpeg','cache-control':'private, max-age=3600', age:'60',
      etag:'"' + 'a'.repeat(64) + '"'})
    res.end(image)
  })
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    upstream = 'http://127.0.0.1:' + server.address().port
    await workstation({TERRA_UPSTREAM_ORIGIN:upstream}, async (request,state,origin) => {
      const globe = '/terra/v1/datasets/globe/manifest'
      assert.equal(await (await request(globe)).text(),'globe')
      for (const tile of ['/terra/v1/imagery/blue-marble/0/0/0.jpg','/terra/v1/imagery/tianditu/img-c/0/0/0.jpg'])
        assert.equal((await request(tile)).status,200)
      assert.equal(transactions[0],globe)
      assert.equal(transactions.length,3)
      untrusted = true
      const blocked = await request(prefix + ids[0])
      assert.equal(blocked.status,502)
      assert(!(await blocked.text()).includes(secret))
      untrusted = false
      const headers = {cookie:secret,authorization:secret,'x-private':secret}
      let stream
      for (const id of ids) {
        const root = prefix + id, before = transactions.length
        assert.equal((await request(root,{headers:{origin:'http://other.invalid'}})).status,403)
        assert.equal((await request(root + '?private=1')).status,400)
        assert.equal((await request(root + '/1/0/0')).status,409)
        assert.equal(transactions.length,before)
        const descriptor = await request(root,{headers})
        assert.equal(descriptor.headers.get('set-cookie'),null)
        const text = await descriptor.text()
        assert(!text.includes(secret))
        assert.equal(JSON.parse(text).options.url,root + '/{z}/{x}/{y}')
        const first = await request(root + '/1/0/0',{headers})
        assert.equal(first.headers.get('x-terra-imagery-stream'),'2')
        assert.match(first.headers.get('cache-control'),/^private, max-age=/)
        assert(Number(first.headers.get('cache-control').split('=')[1]) <= 3540)
        assert.deepEqual(Buffer.from(await first.arrayBuffer()),image)
        assert.equal((await request(root + '/1/0/0')).status,200)
        const base = origin + root + '/'
        const received = []
        const transport = imageryStream({AbortController,setTimeout,clearTimeout,fetch:(url,opts) =>
          fetch(url,{...opts,headers:{...opts.headers,origin,...headers}})},base)
        stream = () => transport([base + '1/0/0',base + '1/1/1'],524288,
          (i,status,bytes,start,end,clock,retry) => received.push([i,status,bytes.length,clock,retry]))
        await stream().promise
        assert.deepEqual(received,[[1,429,0,1000,3000],[0,200,4,1000,undefined]])
        assert.deepEqual(transactions.slice(before),[root,root+'/1/0/0',root+'/1/0/0',root+'/batch'])
        const report = await state()
        assert.equal(report.perSource[id].images,3)
        assert.equal(report.perSource[id].rateLimited,1)
        assert.equal(report.imagery.perSource[id].batches,1)
        assert.equal(report.imagery.perSource[id].entries,0)
        assert(!JSON.stringify(report).includes(secret))
      }
      // The gateway restarted without the relay. Discover once and replay
      // the original GET or full batch only if the descriptor still agrees.
      const esri = prefix + ids[1], tile = esri + '/1/0/0', batch = esri + '/batch'
      conflicts = 1
      assert.equal((await request(tile,{headers})).status,200)
      assert.deepEqual(transactions.slice(-3),[tile,esri,tile])
      conflicts = 1
      await stream().promise
      assert.deepEqual(transactions.slice(-3),[batch,esri,batch])
      assert.equal((await state()).perSource[ids[1]].refreshes,2)
      conflicts = 2
      const conflict = await request(tile)
      assert.equal(conflict.status,409)
      assert.equal(await conflict.text(),'')
      assert.deepEqual(transactions.slice(-3),[tile,esri,tile])
      conflicts = 2
      await assert.rejects(stream().promise,/HTTP 409/)
      assert.deepEqual(transactions.slice(-3),[batch,esri,batch])
      for (const code of [401,409,429]) {
        conflicts = 1
        discoveryStatus = code
        const size = transactions.length
        const denied = await request(tile)
        assert.equal(denied.status,code)
        if (code === 429) assert.equal(denied.headers.get('retry-after'),'7')
        assert.equal(await denied.text(),'')
        assert.deepEqual(transactions.slice(size),[tile,esri])
      }
      discoveryStatus = 0
      // A joining batch and GET share discovery. Abandoning just the GET
      // must not cancel the batch or replay the abandoned GET.
      conflicts = 2
      pauseDiscovery = true
      const controller = new AbortController()
      const canceled = assert.rejects(request(tile,{signal:controller.signal}))
      await until(() => releaseDiscovery)
      const joined = stream(), start = transactions.length
      await until(() => transactions.length > start)
      controller.abort()
      await canceled
      await until(async () => (await state()).imagery.pending === 1)
      releaseDiscovery()
      await joined.promise
      assert.deepEqual(transactions.slice(-4),[tile,esri,batch,batch])
      // The final observer can cancel the underlying descriptor request.
      conflicts = 1
      const interrupted = stream(), drained = assert.rejects(interrupted.promise)
      await until(() => releaseDiscovery)
      interrupted.abort()
      await drained
      await until(() => !releaseDiscovery)
      assert.deepEqual(transactions.slice(-2),[batch,esri])
      pauseDiscovery = false
      corrupt = true
      await assert.rejects(stream().promise)
      hold = true
      const size = transactions.length, last = stream()
      const aborted = assert.rejects(last.promise)
      await until(() => transactions.length > size)
      last.abort()
      await aborted
      metadata = true
      const bing = prefix + ids[0]
      conflicts = 1
      assert.equal((await request(bing + '/1/0/0')).status,409)
      assert.equal((await request(bing + '/1/0/0')).status,409)
      assert.deepEqual(transactions.slice(-2),[bing + '/1/0/0',bing])
      const json = await (await request(bing)).text()
      assert(!json.includes(secret))
      assert.equal(JSON.parse(json).kind,'metadata')
      assert.equal((await request(bing + '/03')).status,200)
      assert.equal(transactions.at(-1),bing + '/03')
      await until(async () => {
        const o = await state()
        return !sockets.size && !o.activeRequests && !o.activeUpstreamRequests && !o.openSockets && !o.imagery.batches
      })
    })
  } finally {
    const closed = once(server,'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
})

test('optional workstation pins serve only the public catalog through one upstream', async () => {
  const srtm = 'a'.repeat(16), glo90 = 'b'.repeat(16), blue = 'img-'+'c'.repeat(24)
  const sent = []
  const remote = http.createServer((req,res) => {
    sent.push(req.url)
    assert.equal(req.headers.cookie, undefined)
    assert.equal(req.headers.authorization, undefined)
    if (req.url.endsWith('/manifest')) {
      const high = req.url.includes(glo90)
      return res.end(JSON.stringify({dataset_id:'globe',patch_dim:high ? 128 : 64,
        content_revision:'globe-'+(high ? glo90 : srtm)}))
    }
    res.writeHead(200, {'Content-Type':'image/jpeg'})
    res.end(image)
  })
  try {
    remote.listen(0,'127.0.0.1')
    await once(remote,'listening')
    const settings = {TERRA_UPSTREAM_ORIGIN:'http://127.0.0.1:'+remote.address().port,
      TERRA_GLO90_ORIGIN:'never-read',TERRA_SRTM_REVISION:srtm,TERRA_GLO90_REVISION:glo90}
    await assert.rejects(createGateway(settings), /Blue Marble revisions/)
    await workstation({...settings, TERRA_BLUE_MARBLE_REVISION:blue}, async request => {
      const first = await request('/api/datasets/v1/catalog')
      const catalog = await first.json()
      assert.deepEqual(catalog.terrain.map(t => t.revision), ['globe-'+srtm, 'globe-'+glo90])
      assert.deepEqual(catalog.imagery.map(t => t.sourceId), ['blue-marble','tianditu-img-c',
        'tianditu-img-w','bing-aerial','esri-world-imagery'])
      assert.equal(catalog.imagery[0].revision, blue)
      assert.equal((await request('/api/datasets/v1/catalog', {
        headers:{'if-none-match':first.headers.get('etag')}})).status,304)
      assert(!JSON.stringify(catalog).includes(secret))
      for (const path of ['/api/terrain/v1/jobs','/terra/v1/datasets/globe-'+'d'.repeat(16)+'/manifest',
        '/terra/v1/datasets/job-'+'a'.repeat(32)+'/manifest','/terra/v1/imagery/job-'+'b'.repeat(32)+'/manifest'])
        assert.equal((await request(path)).status,404)
      assert.deepEqual(sent,[])
      for (const terrain of catalog.terrain) {
        const reply = await request(terrain.manifestPath, {headers:{cookie:secret,authorization:secret}})
        assert.equal((await reply.json()).patch_dim, terrain.patchDim)
      }
      const tile = '/terra/v1/imagery/blue-marble/revisions/'+blue+'/0/0/0.jpg'
      assert.equal((await request(tile)).status,200)
      assert.deepEqual(sent,[...catalog.terrain.map(t => t.manifestPath),tile])
    })
  } finally {
    remote.closeAllConnections()
    await new Promise(resolve => remote.close(resolve))
  }
})

test('workstation LAN imagery opt-in checks both socket endpoints and never expands control access', t => {
  const {aerialGateway} = require('../aerial')
  const {loopback} = require('../control')
  const address = '192.168.1.2'
  const host = address + ':18766', origin = 'http://' + host
  const settings = {TERRA_UPSTREAM_ORIGIN:'http://127.0.0.1:1'}
  const relay = ip => {
    const app = aerialGateway({...settings,TERRA_WORKSTATION_LAN_ADDRESS:ip},new Set())
    t.after(()=>app.close())
    return app
  }
  const request = (socket={},headers={})=>({
    socket:{localPort:18766,localAddress:address,remoteAddress:'192.168.1.50',...socket},
    headers:{host,...headers}
  })
  const lan = relay(address)
  assert.equal(relay().allowed(request()),false)
  assert.equal(loopback(request()),false)
  assert.equal(lan.allowed(request()),true)
  assert.equal(lan.allowed(request({remoteAddress:'192.168.1.15'},
    {origin,referer:origin+'/demo/globe/','sec-fetch-site':'same-origin'})),true)
  assert.equal(lan.allowed(request({remoteAddress:'::ffff:192.168.1.2',localAddress:'::ffff:'+address})),true)
  assert.deepEqual(lan.options(request()),ids)
  assert.equal(lan.allowed(request({remoteAddress:'127.0.0.1',localAddress:'127.0.0.1'},
    {host:'127.0.0.1:18766'})),true)
  for (const remoteAddress of ['192.168.10.50','192.168.2.2','192.168.1.255','10.0.0.2','::1','127.0.0.1'])
    assert.equal(lan.allowed(request({remoteAddress})),false)
  for (const localAddress of ['192.168.1.50','127.0.0.1'])
    assert.equal(lan.allowed(request({localAddress})),false)
  for (const headers of [{host:address},{host:'192.168.1.50:18766'},{host:'localhost:18766'},
    {origin:origin+'0'},{referer:origin+'0/'},{'sec-fetch-site':'cross-site'},
    {'x-forwarded-for':address},{forwarded:'for='+address},{'x-real-ip':address}]) {
    assert.equal(lan.allowed(request({},headers)),false)
    assert.deepEqual(lan.options(request({},headers)),[])
  }
  for (const ip of ['0.0.0.0','192.168.1.0','127.0.0.1','192.168.1.2:18766','172.32.0.2','example.com'])
    assert.throws(()=>relay(ip),/private workstation/)
})
