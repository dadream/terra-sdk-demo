'use strict'

// No environment credentials or external traffic. The HTTP servers bind only
// to loopback. Injected HTTPS transports simulate all provider replies.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const {createGateway} = require('../server')
const {contentType, providerType} = require('../imagery')

const base = '/terra/v1/datasets/globe/'
const image = '/terra/v1/imagery/'
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terra-gateway-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  return dir
}
async function listen(t, service) {
  t.after(() => service.stop())
  service.server.listen(0, '127.0.0.1')
  await once(service.server, 'listening')
  return 'http://127.0.0.1:' + service.server.address().port
}
function request(url, opts = {}) {
  return fetch(url, {signal:AbortSignal.timeout(3000), ...opts})
}
async function backend(t) {
  const server = http.createServer((req,res) => {
    if (req.url === '/terra/v1/datasets/ps-1k/manifest') return res.end('planar')
    if (req.url === image + 'ps-1k/2/3/1.jpg') return res.end(png)
    if (req.url === base + 'manifest') {
      res.writeHead(200, {'Content-Type':'application/json'})
      return res.end(JSON.stringify({dataset_id:'globe', patch_dim:64, format_version:1,
        transform:{root_count:8}, srs:'EPSG:4326'}))
    }
    if (req.url === base + 'roots/-1/2/3') return res.end('root')
    if (req.url === image + 'blue-marble/0/1/0.jpg') {
      res.writeHead(200, {'content-type':'image/png'})
      return res.end(png)
    }
    res.writeHead(404)
    res.end('{"error":{"code":"patch_not_found"}}')
  })
  return listen(t,{server,stop:() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })})
}

test('terrain passthrough works without a site or credentials', async t => {
  const url = await listen(t, await createGateway({TERRA_TERRAIN_ORIGIN:await backend(t)}))
  assert.equal((await request(url + '/')).status,404)
  assert.equal((await request(url + image + 'tianditu/img-w/1/0/0.jpg')).status,404)
  assert.equal((await (await request(url + base + 'manifest')).json()).dataset_id,'globe')
  assert.equal((await request(url + base + 'manifest?url=invalid')).status,404)
  assert.equal((await request(url + base + 'manifest',{method:'POST'})).status,405)
})

function syntheticTile() {
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.alloc(4), Buffer.from(name), data, Buffer.alloc(4)])
    bytes.writeUInt32BE(data.length)
    bytes.writeUInt32BE(zlib.crc32(bytes.subarray(4,-4)),bytes.length-4)
    return bytes
  }
  return Buffer.concat([Buffer.from('89504E470D0A1A0A','hex'),
    chunk('IHDR',Buffer.from('00000100000001000800000000','hex')),
    chunk('IDAT',zlib.deflateSync(Buffer.alloc(256 * 257))),chunk('IEND',Buffer.alloc(0))])
}
const png = syntheticTile()

test('same-origin provider discovery, WMTS matrices, cache and batch framing', async t => {
  const env = {TIANDITU_TOKEN:'test-provider-token', TERRA_IMAGERY_ORIGIN:await backend(t),
    TERRA_BING_AERIAL_GENERATION:'123', TERRA_IMAGERY_PUBLIC_ORIGIN:'http://127.0.0.1'}
  const calls = []
  const client = {close() {}, async request(url) {
    calls.push(url)
    if (url.searchParams.get('TILEROW') === '1')
      return {status:429,headers:{'retry-after':'3'},data:Buffer.alloc(0)}
    return {status:200,data:png,headers:{'content-type':'image/png','cache-control':'max-age=60',
      'set-cookie':['HWWAFSESID=redacted', 'HWWAFSESTIME=redacted']}}
  }}
  const site = folder(t)
  fs.mkdirSync(path.join(site,'demo/globe'), {recursive:true})
  fs.writeFileSync(path.join(site,'index.html'), 'public site')
  fs.writeFileSync(path.join(site,'demo/globe/index.html'), '<head></head>')
  fs.writeFileSync(path.join(site,'.private'), 'not public')
  fs.symlinkSync(path.join(site,'.private'),path.join(site,'leak'))
  const app = await createGateway({...env,SITE_ROOT:site}, {tianditu:client,aerial:client})
  // Use a fixed public origin on the simulated reverse proxy so the test
  // can bind an ephemeral loopback port.
  const url = await listen(t, app)
  async function call(route, opts = {}) {
    return new Promise((resolve,reject) => {
      const req = http.request(url + route, {method:opts.method,
        headers:{host:'127.0.0.1',...opts.headers}, signal:AbortSignal.timeout(3000)},res => {
        const chunks = []
        res.on('error',reject)
        res.on('data',c => chunks.push(c))
        res.on('end',() => resolve({body:Buffer.concat(chunks),status:res.statusCode,headers:res.headers}))
      })
      req.on('error',reject)
      req.end(opts.body)
    })
  }
  assert.equal((await call('/')).body.toString(),'public site')
  assert.equal((await call('/.private')).status,403)
  assert.equal((await call('/leak')).status,403)
  assert.match((await call('/demo/globe/')).body.toString(),/bing-aerial/)
  const c = image + 'tianditu/img-c/', w = image + 'tianditu/img-w/'
  for (const [id, srs] of [['tianditu-img-c','EPSG:4490'],['tianditu-img-w','EPSG:3857'],['blue-marble','EPSG:4326']]) {
    const info = JSON.parse((await call(image + id + '/manifest')).body)
    assert.equal(info.srs,srs)
    assert(!info.url_template.includes(env.TIANDITU_TOKEN))
  }
  assert.deepEqual((await call(image + 'blue-marble/0/1/0.jpg')).body,png)
  assert.equal((await call(c+'0/0/0.jpg',{headers:{origin:'https://example.invalid'}})).status,403)
  assert.equal((await call(w+'1/2/0.jpg')).status,400)
  assert.equal((await call(w+'1/0/0.jpg?tk=ignored')).status,400)
  assert.equal(calls.length,0)
  for (const [prefix,coord,stream] of [[c,'0/0/0','1'],[w,'1/0/0','2']]) {
    const tile = await call(prefix+coord+'.jpg')
    assert.deepEqual(tile.body,png)
    assert.equal(tile.headers['x-terra-imagery-stream'],stream)
    assert.equal(tile.headers['set-cookie'],undefined)
    const query = calls.at(-1).searchParams
    assert.equal(query.get('tk'),env.TIANDITU_TOKEN)
    assert.equal(query.get('TILEMATRIX'),'1')
    assert.equal(query.get('TILEMATRIXSET'),prefix === c ? 'c' : 'w')
    assert.equal((await call(prefix+coord+'.jpg')).headers['x-terra-cache'],'memory')
    const body = Buffer.alloc(12)
    body.writeUInt32LE(prefix === c ? 0 : 1)
    const headers = {origin:env.TERRA_IMAGERY_PUBLIC_ORIGIN,'content-type':prefix === c ? contentType : providerType}
    const result = await call(prefix+'batch',{headers,body,method:'POST'})
    assert.equal(result.status,200)
    assert.equal(result.body.readUInt16LE(2),200)
    assert.deepEqual(result.body.subarray(prefix === c ? 16 : 20),png)
    assert.equal((await call(prefix+'batch',{headers:{...headers,origin:'https://example.invalid'},body,method:'POST'})).status,403)
  }
  assert.equal(calls.length,2)
  const retry = Buffer.alloc(12)
  retry.writeUInt32LE(1)
  retry.writeUInt32LE(1,8)
  const limited = await call(w+'batch',{method:'POST',body:retry,
    headers:{origin:env.TERRA_IMAGERY_PUBLIC_ORIGIN,'content-type':providerType}})
  assert.equal(limited.body.readUInt16LE(2),429)
  assert.equal(limited.body.readUInt32LE(16),3)
  const bing = image + 'aerial/bing-aerial'
  assert.equal((await call(bing+'/1/0/0')).status,409)
  const descriptor = JSON.parse((await call(bing)).body)
  assert.equal(descriptor.options.id,'bing-aerial')
  assert.deepEqual((await call(bing+'/1/0/0')).body,png)
  assert.equal(calls.at(-1).pathname,'/tiles/a0.jpeg')
})

test('no inherited credentials or untrusted dynamic upstream URLs',async() => {
  await assert.rejects(createGateway({TIANDITU_TOKEN:'test'}),/PUBLIC_ORIGIN/)
  await assert.rejects(createGateway({TERRA_TERRAIN_ORIGIN:'http://user:pass@host'}),/Invalid origin/)
  await assert.rejects(createGateway({TERRA_IMAGERY_ORIGIN:'http://host/path'}),/Invalid origin/)
})

test('metadata and credentials stay on authorized upstreams', async () => {
  const {aerialSources} = require('../aerial_sources')
  const key = 'synthetic-bing-key', token = 'synthetic-esri-token'
  const providers = aerialSources({BING_MAPS_KEY:key, TERRA_BING_AERIAL_GENERATION:'100',
    TERRA_ESRI_MAPSERVER:'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer',
    TERRA_ESRI_TOKEN:token}, image + 'aerial/')
  const bing = await providers.get('bing-aerial')(async url => {
    assert.equal(url.searchParams.get('key'), key)
    return {copyright:'Example owner',resourceSets:[{resources:[{
      imageWidth:256, imageHeight:256, zoomMin:1, zoomMax:19,
      imageUrl:'https://tiles.virtualearth.net/imagery/a{quadkey}?token=' + key
    }]}]}
  })
  assert.equal(bing.description.kind,'metadata')
  assert.equal(bing.resolve(1,1,0).pathname,'/imagery/a1')
  assert(!JSON.stringify(bing.description).includes(key))
  const esri = await providers.get('esri-world-imagery')(async url => {
    assert.equal(url.searchParams.get('token'),token)
    return {copyrightText:'Example Esri', tileInfo:{rows:256,cols:256,
      spatialReference:{wkid:3857}, lods:[{level:0},{level:1},{level:2}]}}
  })
  const tile = esri.resolve(2,1,3)
  assert.match(tile.pathname,/\/tile\/2\/3\/1$/)
  assert.equal(tile.searchParams.get('token'),token)
  assert(!JSON.stringify(esri.description).includes(token))
  const invalid = aerialSources({TERRA_ESRI_MAPSERVER:'https://example.invalid/MapServer'}, image + 'aerial/')
  await assert.rejects(invalid.get('esri-world-imagery')(assert.fail),/Invalid aerial/)
})

test('separate planar upstream forwards only bounded tiles', async t => {
  const url = await listen(t, await createGateway({TERRA_PLANAR_ORIGIN:await backend(t)}))
  assert.equal(await (await request(url + '/terra/v1/datasets/ps-1k/manifest')).text(), 'planar')
  const tile = await request(url + image + 'ps-1k/2/3/1.jpg')
  assert.deepEqual(Buffer.from(await tile.arrayBuffer()), png)
  for (const path of ['1/3/1.jpg', '3/1/1.jpg', '2/3/1.jpg?x=1'])
    assert.equal((await request(url + image + 'ps-1k/' + path)).status, 404)
})

test('relay caches terrain, geodetic v1, Mercator v2 and verifies control-plane silence', async t => {
  const {fnv1a64} = require('../lib/core/viewer_common')
  const {setTimeout: pause} = require('node:timers/promises')
  const calls = []
  const dataset = '/terra/v1/datasets/globe-abcdef0123456789/'
  const server = http.createServer((req,res) => {
    assert.equal(req.method,'GET')
    assert(!req.headers.authorization && !req.headers.cookie)
    calls.push(req.url)
    if (req.url.startsWith(dataset)) {
      if (req.url.endsWith('99')) return
      const missing = req.url.includes('/patches/')
      const payload = Buffer.from(missing ?
        '{"error":{"code":"patch_not_found","descendants":"none"}}' : 'fixture')
      res.writeHead(missing ? 404 : 200, {'Cache-Control':'public, max-age=120',
        ...(missing ? {'X-Terra-No-Descendants':'1'} : {}),
        'X-Terra-Checksum':req.url.endsWith('98') ? 'corrupt' : 'fnv1a64:' + fnv1a64(payload)})
      return setTimeout(() => res.end(payload),20)
    }
    if (req.url.endsWith('1/1/1.jpg')) {
      res.writeHead(429,{'Retry-After':'4'})
      return res.end()
    }
    res.writeHead(200, {'Content-Type':'image/png','Cache-Control':'public, max-age=300'})
    res.end(png)
  })
  const target = await listen(t,{server,stop:() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })})
  const env = {TERRA_UPSTREAM_ORIGIN:target, TIANDITU_TOKEN:'ignored', TERRA_ESRI_MAPSERVER:'invalid',
    TERRA_IMAGERY_CACHE_DIR:folder(t)}
  const blocked = {request:assert.fail,close() {}}
  const app = await createGateway(env,{tianditu:blocked,aerial:blocked})
  const site = await listen(t,app)
  const report = async () => (await request(site + '/__local/imagery/status')).json()
  const first = await report()
  assert.equal(first.upstreamRequests,0)
  const pending = async predicate => {
    for (let i = 0; i < 200; ++i) {
      if (predicate(await report())) return
      await pause(10)
    }
    assert.fail('Timed out waiting for control state')
  }
  const incoming = await Promise.all([1,2].map(() => request(site + dataset+'roots/0/0/1')))
  for (const r of incoming) assert.equal(await r.text(),'fixture')
  assert.equal(calls.length,1)
  for (let i = 0; i < 2; ++i) {
    const r = await request(site + dataset+'patches/1/2/3')
    assert.equal(r.status,404)
    assert.equal(r.headers.get('x-terra-no-descendants'),'1')
  }
  assert.equal(calls.length,2)
  const broken = await request(site + dataset + 'patches/1/2/98')
  assert.equal(broken.status,502)
  assert.equal(broken.headers.get('x-terra-no-descendants'),null)
  const cancel = new AbortController()
  const stopped = assert.rejects(request(site+dataset+'roots/0/0/99',{signal:cancel.signal}),{name:'AbortError'})
  await pending(s => s.activeRequests === 1 && s.openSockets > 0 && s.activeUpstreamRequests === 1)
  cancel.abort()
  await stopped
  await pending(s => !s.activeRequests && !s.openSockets && !s.activeUpstreamRequests)
  for (const [id,suffix,z,wire] of [
    ['blue-marble','blue-marble/',0,contentType],
    ['tianditu-img-c','tianditu/img-c/',0,contentType],
    ['tianditu-img-w','tianditu/img-w/',1,providerType]
  ]) {
    const profile = await (await request(site + image + id + '/manifest')).json()
    assert(profile.url_template.startsWith(site + image + suffix))
    const path = image + suffix + z + '/0/0.jpg'
    const tile = await request(site + path)
    assert.deepEqual(Buffer.from(await tile.arrayBuffer()),png)
    assert.equal(calls.at(-1),path)
    const count = calls.length
    const body = Buffer.alloc(12)
    body.writeUInt32LE(z)
    const headers = {origin:site,'content-type':wire}
    const opts = {method:'POST',body,headers}
    const batch = await request(site + image + suffix + 'batch',opts)
    assert.equal(batch.headers.get('content-type'),wire)
    const size = wire === contentType ? 16 : 20
    assert.deepEqual(Buffer.from(await batch.arrayBuffer()).subarray(size),png)
    assert.equal(calls.length,count)
    assert.equal((await report()).imagery.perSource[id].memoryHits,1)
    for (let offset = 0; offset < 12; offset+=4) body.writeUInt32LE(1,offset)
    const limited = await request(site + image + suffix + 'batch',opts)
    const frame = Buffer.from(await limited.arrayBuffer())
    assert.equal(frame.length,size)
    assert.equal(frame.readUInt16LE(2),429)
    if (wire === providerType) assert.equal(frame.readUInt32LE(16),4)
  }
  await pending(s => !s.activeRequests && !s.openSockets && !s.activeUpstreamRequests &&
    !s.terrain.pending && !s.imagery.pending && !s.imagery.batches)
  const final = await report()
  assert.equal(final.started,first.started)
  assert.equal(final.upstreamRequests,calls.length)
  assert.equal(final.terrain.hits + final.terrain.shared,2)
  await pause(50)
  assert.deepEqual(await report(),final)
  await app.stop()
  const next = await listen(t,await createGateway(env))
  const disk = await request(next+image+'tianditu/img-w/1/0/0.jpg')
  assert.equal(disk.headers.get('x-terra-cache'),'disk')
  assert.equal(calls.length,final.upstreamRequests)
})

test('direct provider can split C and W origins, with loopback-only control', async t => {
  const c = image + 'tianditu/img-c/0/0/0.jpg', w = image + 'tianditu/img-w/1/0/0.jpg'
  const server = http.createServer((req,res) => {
    assert.equal(req.url,c)
    res.writeHead(200,{'content-type':'image/png'})
    res.end(png)
  })
  const target = await listen(t,{server,stop:() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })})
  let calls = 0
  const tianditu = {close() {}, async request(url) {
    ++calls
    assert.equal(url.searchParams.get('TILEMATRIXSET'),'w')
    return {status:200,data:png,headers:{'content-type':'image/png'}}
  }}
  const app = await createGateway({TERRA_TIANDITU_C_ORIGIN:target,
    TERRA_IMAGERY_PUBLIC_ORIGIN:'https://demo.invalid',TIANDITU_TOKEN:'mock-only'}, {tianditu})
  const site = await listen(t,app)
  function external(path) {
    return new Promise((resolve,reject) => {
      const req = http.get(site+path,{headers:{host:'demo.invalid','x-forwarded-proto':'https'},
        signal:AbortSignal.timeout(3000)},res => {
        res.resume()
        res.on('end',() => resolve(res.statusCode))
      })
      req.on('error',reject)
    })
  }
  assert.equal(await external('/__local/imagery/status'),404)
  assert.equal(await external(c),200)
  assert.equal(await external(w),200)
  assert.equal(calls,1)
  const control = await (await request(site+'/__local/imagery/status')).json()
  assert.equal(control.dataRequests,2)
  assert.equal(control.upstreamRequests,1)
  assert.equal(control.imagery.perSource['tianditu-img-w'].gets,1)
  assert(!JSON.stringify(control).includes('mock-only'))
})

test('large terrain records are limited to the grid advertised for this revision', async t => {
  const revision = 'globe-0123456789abcdef'
  const server = http.createServer((req, res) => {
    if (req.url === base + 'manifest')
      return res.end(JSON.stringify({dataset_id:'globe', patch_dim:128, content_revision:revision}))
    res.end(Buffer.alloc(req.url.endsWith('/1') ? 128 * 128 * 16 + 4097 : 80 * 1024))
  })
  const origin = await listen(t, {server, stop:() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  })})
  const url = await listen(t, await createGateway({TERRA_TERRAIN_ORIGIN:origin}))
  const detail = url + base.replace('globe', revision) + 'patches/0/0/'
  assert.equal((await request(detail + '0')).status, 502)
  assert.equal((await request(url + base + 'manifest')).status, 200)
  assert.equal((await request(detail + '0')).status, 200)
  assert.equal((await request(detail + '1')).status, 502)
  assert.equal((await request(detail.replace(revision, 'globe-1123456789abcdef') + '0')).status, 502)
})

test('fixed terrain registry separates both globe revisions, rejects wrong manifests and unknown revisions', async t => {
  const first = 'a'.repeat(16), second = 'b'.repeat(16)
  let wrong = false
  async function source(id, dim) {
    const server = http.createServer((req, res) => {
      if (req.url.endsWith('manifest')) return res.end(JSON.stringify({
        dataset_id:'globe', patch_dim:dim, content_revision:'globe-' + (wrong ? first : id)}))
      res.end(id)
    })
    return listen(t, {server,stop:() => server.close()})
  }
  const env = {TERRA_SRTM_REVISION:first, TERRA_GLO90_REVISION:second,
    TERRA_TERRAIN_ORIGIN:await source(first,64), TERRA_GLO90_ORIGIN:await source(second,128)}
  await assert.rejects(createGateway({...env,TERRA_SRTM_REVISION:second}),/distinct/)
  const root = await listen(t,await createGateway(env)) + '/terra/v1/datasets/globe'
  for (const [suffix,id] of [['',first],['-'+first,first],['-'+second,second]]) {
    const path = root + suffix + '/'
    assert.equal((await (await request(path+'manifest')).json()).content_revision,'globe-'+id)
    for (const file of ['availability.bin','bootstrap.bin','roots/0/1/2','patches/0/1/2'])
      assert.equal(await (await request(path+file)).text(),id)
  }
  assert.equal((await request(root+'-'+'0'.repeat(16)+'/manifest')).status,404)
  wrong = true
  assert.equal((await request(root+'-'+second+'/manifest')).status,502)
})

test('same-origin tunnel and public batch pin the Blue Marble archive without forwarding credentials', async t => {
  const pin = 'img-'+'d'.repeat(24), alias = image+'blue-marble/', prefix = alias+'revisions/'+pin+'/'
  const calls = []
  const server = http.createServer((req,res) => {
    calls.push([req.url, req.headers.cookie,req.headers.authorization])
    res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=60'})
    res.end(png)
  })
  const env = {TERRA_BLUE_MARBLE_REVISION:pin,TERRA_IMAGERY_ORIGIN:await listen(t,{server,stop:()=>server.close()}),
    TERRA_IMAGERY_PUBLIC_ORIGIN:'http://example.test', TERRA_IMAGERY_TUNNEL_ORIGIN:'http://localhost:18769'}
  await assert.rejects(createGateway({...env,TERRA_BLUE_MARBLE_REVISION:'bad'}),/REVISION/)
  await assert.rejects(createGateway({...env,TERRA_IMAGERY_TUNNEL_ORIGIN:'http://example.test:18769'}),/TUNNEL/)
  const url = await listen(t,await createGateway(env))
  function call(path, host, method='GET', extra={}) {
    const origin = 'http://'+host
    return new Promise((resolve,reject) => {
      const req = http.request(url + path,{method,signal:AbortSignal.timeout(3000),headers:{host,origin,
        referer:origin+'/demo/globe/',cookie:'test=1',authorization:'test','sec-fetch-site':'same-origin',
        'content-type':contentType,...extra}},res=>{
        const body=[]
        res.on('data',chunk=>body.push(chunk))
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(body)}))
      })
      req.on('error',reject)
      req.end(method==='POST' ? Buffer.alloc(12) : undefined)
    })
  }
  for (const host of ['example.test','localhost:18769']) {
    for (const uri of [alias,prefix]) {
      const reply = await call(uri+'manifest',host)
      assert.equal(reply.status,200)
      const info = JSON.parse(reply.body)
      assert.equal(info.revision,pin)
      assert.equal(info.url_template,'http://'+host+prefix+'{z}/{x}/{y}.jpg')
      assert.equal((await call(uri+'manifest',host,'GET',{'if-none-match':reply.headers.etag})).status,304)
      assert.deepEqual((await call(uri+'0/0/0.jpg',host)).body,png)
      const batch = await call(uri+'batch',host,'POST')
      assert.equal(batch.status,200)
      assert.deepEqual(batch.body.subarray(16),png)
    }
    assert.equal((await call(prefix+'batch',host,'POST',{origin:'https://other.test'})).status,403)
    assert.equal((await call(prefix+'manifest',host,'GET',{referer:'https://other.test/'})).status,403)
    assert.equal((await call(prefix.replace(pin,'img-'+'e'.repeat(24))+'manifest',host)).status,404)
  }
  assert.equal((await call(prefix+'manifest','localhost:18768')).status,403)
  assert.ok(calls.length)
  for (const c of calls) assert.deepEqual(c,[prefix+'0/0/0.jpg',undefined,undefined])
})

test('one upstream serves a public-only catalog and pinned current/previous revisions', async t => {
  const first = '1'.repeat(16), second = '2'.repeat(16), previous = '3'.repeat(16)
  const current = 'img-' + 'c'.repeat(24), old = 'img-' + 'a'.repeat(24)
  const calls = []
  const server = http.createServer((req,res) => {
    calls.push(req.url)
    if (req.url.startsWith(image)) {
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public, max-age=60'})
      return res.end(png)
    }
    const revision = req.url.split('/')[4]
    res.end(JSON.stringify({dataset_id:'globe',patch_dim:revision.endsWith(first) ? 64 : 128,
      content_revision:revision}))
  })
  const upstream = await listen(t,{server,stop:()=>server.close()})
  const env = {TERRA_TERRAIN_ORIGIN:upstream,TERRA_GLO90_ORIGIN:upstream,TERRA_SRTM_REVISION:first,
    TERRA_GLO90_REVISION:second,TERRA_GLO90_PREVIOUS_REVISION:previous,
    TERRA_BLUE_MARBLE_REVISION:current,TERRA_BLUE_MARBLE_PREVIOUS_REVISION:old,
    TERRA_IMAGERY_ORIGIN:upstream,TERRA_IMAGERY_PUBLIC_ORIGIN:'http://example.test'}
  await assert.rejects(createGateway({...env,TERRA_GLO90_PREVIOUS_REVISION:first}),/distinct/)
  const root = await listen(t,await createGateway(env))
  const cat = await request(root + '/api/datasets/v1/catalog')
  const body = await cat.text()
  assert.deepEqual(JSON.parse(body).terrain.map(t=>t.patchDim),[64,128])
  assert.ok(!body.includes('job-') && !body.includes(upstream) && !body.includes(old))
  assert.equal((await fetch(root+'/api/datasets/v1/catalog',{headers:{'if-none-match':cat.headers.get('etag')}})).status,304)
  for (const id of [first,second,previous]) {
    const res = await request(root+'/terra/v1/datasets/globe-'+id+'/manifest')
    assert.equal((await res.json()).content_revision,'globe-'+id)
  }
  for (const id of [old,current]) {
    const url = image+'blue-marble/revisions/'+id+'/'
    const headers = {host:'example.test',origin:'http://example.test'}
    const get = (path, method='GET') => new Promise((resolve,reject) => {
      const call = http.request(root+url+path,{method,headers:method==='POST' ?
        {...headers,'content-type':contentType,'content-length':12} : headers},res=>{
        const chunks=[]
        res.on('data',bytes=>chunks.push(bytes)).on('end',()=>resolve([res.statusCode,Buffer.concat(chunks)]))
      })
      call.on('error',reject)
      call.end(method==='POST' ? Buffer.alloc(12) : undefined)
    })
    assert.equal(JSON.parse((await get('manifest'))[1]).revision,id)
    assert.equal((await get('batch','POST'))[0],200)
    assert.equal((await get('0/0/0.jpg','HEAD'))[0],200)
    assert.ok(calls.includes(url+'0/0/0.jpg'))
  }
})
