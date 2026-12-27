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
  return fetch(url, {...opts, signal:AbortSignal.timeout(3000)})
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
