'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {EventEmitter, once} = require('node:events')
const http = require('node:http')
const {imageryBudget} = require('../imagery_budget')
const {createGateway} = require('../server')
const {contentType} = require('../imagery')

const limits = {TERRA_IMAGERY_TILE_RATE:'32',TERRA_IMAGERY_BATCH_LIMIT:'1'}
const edge = {...limits,TERRA_IMAGERY_TRUST_EDGE:'1',TERRA_IMAGERY_TUNNEL_ORIGIN:'http://localhost:18769'}

test('per-client tile budget bounds batch concurrency and releases cancelled slots', () => {
  let time = 0
  function req(ip,method='POST',host='demo.test') {
    return {method,headers:{host,'x-terra-client':ip},socket:{remoteAddress:'127.0.0.1'},resume(){}}
  }
  function reply() {
    return Object.assign(new EventEmitter(), {
      writeHead(status,headers) {
        assert.equal(status,429)
        this.delay = headers['Retry-After']
      }, end() {}
    })
  }
  for (const bad of [{TERRA_IMAGERY_TILE_RATE:'-2'}, {TERRA_IMAGERY_BATCH_LIMIT:'5'},
    {TERRA_IMAGERY_TRUST_EDGE:'yes'}]) assert.throws(() => imageryBudget(bad), /budget/)
  const one = '192.0.2.1', two = '192.0.2.2', active = reply()
  const admit = imageryBudget(edge, () => time)
  assert(admit(req(one),active,256))
  assert(!admit(req(one),reply(),12))
  assert(admit(req(two),reply(),128))
  active.emit('close')
  const next = reply()
  assert(admit(req(one),next,256))
  next.emit('close')
  const retry = reply()
  assert(!admit(req(one),retry,100))
  assert.equal(retry.delay,'4')
  time += 4000
  assert(admit(req(one),reply(),100))
  for (const [config,host] of [[limits,'demo.test'],[edge,'localhost:18769']]) {
    const direct = imageryBudget(config, () => time)
    assert(direct(req(one,'POST',host),reply(),512))
    assert(!direct(req(two,'GET',host),reply()))
  }
})

test('HTTPS origin and trusted client are explicit, one 512-tile POST consumes the initial burst', async t => {
  const tls = 'https://example.test', publicOrigin = 'http://192.0.2.10'
  let calls = 0
  const env = {...edge, TERRA_IMAGERY_HTTPS_ORIGIN:tls, TERRA_IMAGERY_PUBLIC_ORIGIN:publicOrigin,
    TIANDITU_TOKEN:'synthetic-key'}
  await assert.rejects(createGateway({...env,TERRA_IMAGERY_HTTPS_ORIGIN:'http://example.test'}),/HTTPS_ORIGIN/)
  const app = await createGateway(env,{tianditu:{close(){},async request(){
    ++calls
    return {status:404,headers:{},data:Buffer.alloc(0)}
  }}})
  t.after(() => app.stop())
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  function call(path, ip, body, extra={}) {
    return new Promise((resolve,reject) => {
      const req = http.request({port:app.server.address().port, hostname:'127.0.0.1',
        path:'/terra/v1/imagery/'+path,method:body ? 'POST' : 'GET',
        headers:{host:'example.test',origin:tls,'x-terra-entry':'https','x-terra-client':ip,
          'content-type':contentType,...extra},signal:AbortSignal.timeout(3000)}, res => {
        const chunks = []
        res.on('error',reject)
        res.on('data',chunk=>chunks.push(chunk))
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}))
      })
      req.on('error',reject)
      req.end(body)
    })
  }
  const manifest = 'tianditu-img-c/manifest', ip = '192.0.2.1'
  assert.equal((await call(manifest,ip,null,{'x-terra-entry':'http'})).status,403)
  assert.equal((await call(manifest,ip,null,{origin:publicOrigin})).status,403)
  assert.equal((await call(manifest,ip,null,{origin:publicOrigin,host:'192.0.2.10','x-terra-entry':'http'})).status,200)
  const info = JSON.parse((await call(manifest,ip)).body)
  assert(info.url_template.startsWith(tls+'/terra/'))
  const body = Buffer.alloc(512*12)
  for (let x = 0; x < 512; ++x) {
    body.writeUInt32LE(9, x*12)
    body.writeUInt32LE(x, x*12+4)
  }
  const route = 'tianditu/img-c/batch'
  assert.equal((await call(route,ip,body)).status,200)
  const blocked = await call(route,ip,body)
  assert.equal(blocked.status,429)
  assert(+blocked.headers['retry-after'] > 0)
  assert.equal(calls,512)
  assert.equal((await call('tianditu/img-c/0/0/0.jpg','192.0.2.2')).status,404)
  assert.equal(calls,513)
})
