'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const source=readFileSync(require.resolve('../apps/site/showcase/shared/startup'),'utf8')

class Element extends EventTarget {
  children=[]
  dataset={}
  append(el) { this.children.push(el) }
  remove() { this.removed=true }
}

function setup(debug=true,profile,coarse=false) {
  const location=new URL('https://example.invalid/showcase/skyline/?secret=private&debug='+(debug?1:0))
  if (profile) location.searchParams.set('profile',profile)
  const root=Object.assign(new Element(),{lang:'zh-CN'})
  const body=new Element(),status=new Element(),canvas=new Element()
  Object.assign(canvas,{width:585,height:1266,clientWidth:390,clientHeight:844})
  body.dataset.sdkVersion='0.5.0'
  const document=Object.assign(new Element(),{documentElement:root,body,createElement:()=>new Element(),
    getElementById:id=>({globe:canvas,status})[id]})
  const window=new EventTarget(),copies=[]
  window.matchMedia=()=>({matches:coarse})
  let now=20,timer
  const env={window,document,location,URL,innerWidth:390,innerHeight:844,devicePixelRatio:3,
    addEventListener:window.addEventListener.bind(window),
    navigator:{userAgent:'Android MicroMessenger/secret',onLine:true,clipboard:{writeText:text=>copies.push(text)}},
    performance:{now:()=>now,getEntriesByType:type=>type==='navigation'?[{responseStart:8100}]:[
      {name:'/assets/terra_worker.js?secret=private',duration:-10},
      {name:'/assets/terra_sdk.wasm',responseStatus:404,duration:10},
      {name:'/imagery/0123123?secret=private',duration:20}]},
    setTimeout:(fn,ms)=>{timer={fn,ms};return timer},clearTimeout:()=>{timer=null}}
  runInNewContext(source,env)
  const tick=()=>{
    const {fn,ms}=timer
    now+=ms
    timer=null
    fn()
  }
  return {window,document,location,root,status,body,canvas,copies,tick,api:window.ShowcaseStartup,
    timer:()=>timer,report:()=>body.children[0].children[1].textContent}
}

test('normal loads stay quiet, delayed discovery identifies the pending service and offers a diagnostic reload',()=>{
  const {api,body,root,status,location,tick,timer}=setup(false)
  api.begin('manifest')
  api.begin('imagery')
  api.end('imagery')
  assert.equal(body.children.length,0)
  assert.equal(timer().ms,8000)
  tick()
  const panel=body.children[0]
  assert.equal(panel.id,'case-slow')
  assert.equal(panel.children[0].textContent,'正在等待地形清单')
  panel.children[1].onclick()
  assert.equal(location.searchParams.get('debug'),'1')
  api.end('manifest')
  api.watch({getStatus:()=>assert.fail('unexpected polling')},new AbortController().signal)
  root.dataset.scene='loading'
  tick()
  assert.equal(panel.children[0].textContent,'正在等待首帧')
  status.hidden=true
  root.dataset.scene='refining'
  tick()
  assert.equal(panel.removed,true)
  assert.equal(timer(),null)
})

test('startup reports only bounded categories and keeps the final SDK failure through teardown',async()=>{
  const {api,report,root,copies,tick,timer,body}=setup()
  const life=new AbortController()
  const scene={status:'loading',coverage:{available:false,current:false},waitingReasons:['view','coverage']}
  api.begin('data')
  api.end('data')
  api.begin('sdk')
  api.end('sdk')
  api.watch({getStatus:()=>({scene})},life.signal)
  tick()
  assert.match(report(),/WeChat Android/)
  assert.match(report(),/主文档首字节 8100 ms/)
  assert.match(report(),/view, coverage/)
  assert.match(report(),/首帧 .*…/)
  Object.assign(scene,{status:'failed',limitationReasons:['image-failure'],error:'Root imagery HTTP 429 ?secret=private'})
  life.abort()
  root.dataset.scene='failed'
  tick()
  assert.match(report(),/HTTP 429/)
  assert.match(report(),/image-failure/)
  assert.match(report(),/Wasm HTTP 404/)
  assert.doesNotMatch(report(),/secret|private|0123123|example.invalid|-10 ms/)
  assert.equal(timer(),null)
  await body.children[0].children[2].onclick()
  assert.deepEqual(copies,[report()])
})

test('a transport timeout during SDK creation is distinguishable from a first frame stall',()=>{
  const {api,root,report,tick}=setup()
  api.begin('sdk')
  api.end('sdk',Error('Request timed out'))
  root.dataset.scene='failed'
  tick()
  assert.match(report(),/三维引擎 .* TimeoutError/)
  assert.doesNotMatch(report(),/首帧/)
})

test('diagnostics never select a profile, including for legacy mobile links',()=>{
  for (const coarse of [false,true]) {
    const {api,body,report}=setup(true,'mobile',coarse)
    assert.equal(Object.hasOwn(api,'profile'),false)
    assert.equal(body.children[0].children.length,3)
    assert.equal(body.children[0].children[2].textContent,'复制诊断')
    assert.doesNotMatch(report(),/资源档|mobile/)
  }
})

test('a post-frame terrain limit is reported separately without increasing first-frame time',()=>{
  const {api,root,status,tick,timer,report}=setup(true,'mobile',true)
  const scene={status:'refining',coverage:{current:true,available:true}}
  const navigation={capacityStops:0,storage:{recordBytes:2*1048576,maximumRecordBytes:48*1048576}}
  api.watch({getStatus:()=>({scene,profile:'desktop',budget:{maximumResourceBytes:552*1048576},
    resources:{limits:{textures:224*1048576}}}),diagnostics:{snapshot:()=>({navigation})}},new AbortController().signal)
  root.dataset.scene=scene.status
  status.hidden=true
  tick()
  assert.match(report(),/首帧  +500 ms  ✓/)
  assert.match(report(),/资源档 desktop/)
  assert.match(report(),/总预算 552 MiB · 纹理上限 224 MiB/)
  assert.match(report(),/地形记录 2.0\/48 MiB · capacityStops=0/)
  navigation.capacityStops=1
  navigation.storage.recordBytes=48*1048576-1024
  scene.status=root.dataset.scene='capacity-limited'
  scene.limitationReasons=['terrain-budget']
  tick()
  assert.match(report(),/首帧  +500 ms  ✓/)
  assert.match(report(),/terrain-budget/)
  assert.match(report(),/首帧后 500 ms/)
  assert.match(report(),/capacityStops=1/)
  assert.equal(timer(),null)
})

test('script errors, backgrounding and early WebGL errors can be diagnosed before a viewer exists',()=>{
  const {api,document,window,report,root,tick,timer}=setup()
  window.dispatchEvent(Object.assign(new Event('error'),{error:new SyntaxError('secret')}))
  tick()
  assert.match(report(),/JS SyntaxError/)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(timer(),null)
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  api.begin('sdk')
  api.end('sdk',Error('WebGL context is unavailable, secret'))
  root.dataset.scene='failed'
  tick()
  assert.match(report(),/三维引擎 .* WebGL/)
  assert.doesNotMatch(report(),/secret/)
  assert.equal(timer(),null)
  const other=setup()
  other.window.dispatchEvent(new Event('pagehide'))
  assert.equal(other.timer(),null)
})
