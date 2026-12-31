'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')

const dataset = 'globe-1234567890abcdef'
const root = '/terra/v1/datasets/'+dataset+'/'
const bing = '/terra/v1/imagery/aerial/bing-aerial'
const xyz = {kind:'xyz',options:{id:'bing-aerial',projection:'EPSG:3857',url:bing+'/{z}/{x}/{y}',
  minimumLevel:1,maximumLevel:19,tileSize:256,attribution:'© Microsoft Bing'}}
const source = name => readFileSync(require.resolve('../apps/site/'+name),'utf8')
const scripts = source('demo/globe.js')+'\n'+source('showcase/shared/globe.js')

function setup(host='https://demo.invalid') {
  const manifest = {
    dataset_id:'globe', patch_dim:128, content_revision:dataset,
    endpoints:{root:root+'roots/{i}/{j}/{k}',detail:root+'patches/{i}/{j}/{k}'},
    bootstrap:{url:root+'bootstrap.bin'}, availability:{url:root+'availability.bin'}
  }
  const controller = new AbortController()
  const calls = []
  const viewer = {resize(s){this.size=s; calls.push('resize '+s.width)}, destroy:()=>calls.push('destroy')}
  const sdk = {
    transport:{browserRequest:o=>o.url},
    viewer:{
      createXyzImagerySource:options=>options,
      createBingMapsImagerySource:async options=>({provider:'bing',options}),
      TerraViewer:{create:async options=>{viewer.options = options; return viewer}},
      bindInteraction:(v,c,{onStart})=>({destroy:()=>calls.push('unbind'),onStart})
    }
  }
  const canvas = {clientWidth:900,clientHeight:600}
  const props = {canvas,signal:controller.signal,initialView:{mode:'globe'},credit:{},
    onResize:()=>calls.push('layout')}
  class Image {
    set src(url) { this.url = url }
    get src() { return this.url }
  }
  const browser = {
    URL, AbortSignal, Image, HTMLImageElement:Image, devicePixelRatio:3, TerraWebSdk:sdk,
    location:new URL(host+'/showcase/places/?imagery=none&terrain=srtm&offline=1'),
    document:{body:{dataset:{glo90:dataset}},currentScript:{src:host+'/showcase/shared/globe.js?rev=123'}},
    fetch:async (url,init)=>{
      calls.push(url)
      if (url!==bing) return Response.json(manifest)
      assert.equal(init.mode,'same-origin')
      assert.equal(init.redirect,'error')
      assert.equal(init.cache,'no-store')
      return Response.json(xyz)
    },
    ResizeObserver:class {
      constructor(resize) { browser.resize = resize }
      observe(c) { assert.equal(c,canvas) }
      disconnect() { calls.push('disconnect') }
    }
  }
  browser.window = browser
  runInNewContext(scripts,browser)
  return {browser,props,manifest,calls,controller,sdk,create:browser.ShowcaseGlobe.create}
}

test('single tap zoom returns to the original scale over repeated pairs',()=>{
  const {step}=require('../apps/site/showcase/shared/camera')
  let range=19851
  const camera={zoomBy(factor){range*=factor}}
  for(let i=0;i<200;i++) {
    step(camera,'in')
    step(camera,'out')
  }
  assert.ok(Math.abs(range-19851)<1e-8)
})

test('the build pins the showcase terrain, imagery and assets regardless of page or case options', async () => {
  const {browser,props,calls,controller,create} = setup()
  const {options:o} = await create({...props, mode:'planar',manifest:{},imagery:'none',workerUrl:null,wasmUrl:null})
  assert.deepEqual(calls,[root+'manifest',bing])
  assert.equal(o.manifest.content_revision,dataset)
  assert.equal(o.mode,'globe')
  assert.equal(Object.hasOwn(o,'profile'),false)
  assert.equal(browser.ShowcaseGlobe.imageryId,'bing-aerial')
  assert.deepEqual(o.imagery,xyz.options)
  assert.equal(o.attributionContainer,props.credit)
  assert.equal(o.initialView,props.initialView)
  assert.equal(o.workerUrl,'/assets/terra_worker.js?rev=123')
  assert.equal(o.wasmUrl,'/assets/terra_sdk.wasm?rev=123')
  assert.equal(o.viewport.devicePixelRatio,2)
  assert.equal(o.verticalFovRadians,undefined)
  assert.equal(o.imageryPixelError,undefined)
  assert.equal(o.terrainPixelError,undefined)
  assert.equal(o.atmosphere,undefined)
  browser.resize()
  props.canvas.clientWidth = 768
  browser.resize()
  controller.abort()
  props.canvas.clientWidth = 640
  browser.resize()
  assert.deepEqual(calls.slice(2),['resize 768','layout','disconnect','unbind','destroy'])
})

test('a lookout can choose its initial vertical field of view and sun direction', async()=>{
  const {props,controller,create}=setup()
  const verticalFovRadians=2*Math.atan(.6*props.canvas.clientHeight/props.canvas.clientWidth)
  const atmosphere={sunAzimuthDegrees:285,sunZenithDegrees:40}
  const {options}=await create({...props,verticalFovRadians,maxDpr:1,atmosphere})
  assert.equal(options.verticalFovRadians,verticalFovRadians)
  assert.deepEqual(options.atmosphere,atmosphere)
  assert.equal(options.viewport.devicePixelRatio,1)
  controller.abort()
})

test('initialization and timeout retry both use the SDK default profile',async()=>{
  const {browser,props,sdk,create,controller}=setup()
  const attempts=[],events=[]
  browser.ShowcaseStartup={begin:name=>events.push(name),end(){},watch(){}}
  const start=sdk.viewer.TerraViewer.create
  sdk.viewer.TerraViewer.create=async options=>{
    attempts.push(Object.hasOwn(options,'profile'))
    if (attempts.length===1) throw Object.assign(Error('Request timed out'),{code:'initialization_failed'})
    return start(options)
  }
  const viewer=await create(props)
  assert.equal(Object.hasOwn(viewer.options,'profile'),false)
  assert.deepEqual(attempts,[false,false])
  assert.deepEqual(events,['manifest','imagery','sdk','retry'])
  controller.abort()
})

test('engine startup never loops or retries after leaving or on a WebGL error',async()=>{
  for (const scenario of ['timeout','leave','WebGL']) {
    const {props,sdk,create,controller}=setup()
    let count=0
    const failure=Object.assign(Error(scenario==='WebGL'?'WebGL context is unavailable':'Request timed out'),
      {code:'initialization_failed'})
    sdk.viewer.TerraViewer.create=async()=>{
      count++
      if (scenario==='leave') controller.abort()
      throw failure
    }
    await assert.rejects(create(props),failure)
    assert.equal(count,scenario==='timeout'?2:1)
    controller.abort()
  }
})

test('older WebViews can load case data and start the viewer without AbortSignal helpers',async()=>{
  const {browser,props,create,controller}=setup()
  const timers=new Map()
  Object.assign(browser,{AbortSignal:{},AbortController,DOMException,
    setTimeout:(fn,ms)=>{timers.set(ms,fn);return ms},clearTimeout:id=>timers.delete(id)})
  const get=browser.fetch, requests=[]
  browser.fetch=async(url,options)=>{
    requests.push(options)
    return url==='./data.json'?Response.json({ok:true}):get(url,options)
  }
  assert.deepEqual(await browser.ShowcaseGlobe.loadData('./data.json',props.signal,12000),{ok:true})
  const viewer=await create(props)
  assert.equal(viewer.options.imagery.id,'bing-aerial')
  assert.deepEqual([...timers.keys()],[12000,20000])
  assert.ok(requests.every(o=>o.mode==='same-origin' && o.redirect==='error' && !o.signal.aborted))
  controller.abort()
  assert.ok(requests.every(o=>o.signal.aborted))
  assert.equal(timers.size,0)
})

test('the fallback timeout covers a stalled body and a failed data request reports its status',async()=>{
  const {browser,props}=setup()
  let expire
  Object.assign(browser,{AbortSignal:{},AbortController,DOMException,
    setTimeout:fn=>{expire=fn},clearTimeout(){}})
  browser.fetch=async(url,{signal})=>({ok:true,json:async()=>{expire();assert.ok(signal.aborted);return {}}})
  await assert.rejects(browser.ShowcaseGlobe.loadData('./data.json',props.signal),{name:'TimeoutError'})
  assert.equal(props.signal.aborted,false)
  browser.fetch=async()=>new Response(null,{status:404})
  await assert.rejects(browser.ShowcaseGlobe.loadData('./data.json',props.signal),/Case data HTTP 404/)
})

test('Bing metadata keeps gateway QuadKeys and coverage credits intact',async()=>{
  const {browser,props,create,controller} = setup()
  const metadata = {copyright:'Bing',resourceSets:[{resources:[{
    imageUrl:bing+'/{quadkey}',imageryProviders:[{attribution:'Imagery provider'}]
  }]}]}
  const get = browser.fetch
  browser.fetch = (url,init)=>url===bing ? Response.json({kind:'metadata',options:{id:'bing-aerial',metadata}}) : get(url,init)
  const {options:{imagery}} = await create(props)
  assert.equal(imagery.provider,'bing')
  assert.deepEqual(imagery.options.metadata,metadata)
  controller.abort()
  assert.ok(imagery.options.signal.aborted)
})

test('a missing Bing layer, wrong projection or foreign tile endpoint never starts the viewer',async()=>{
  const {browser,props,create,sdk} = setup()
  const get = browser.fetch
  sdk.viewer.TerraViewer.create = ()=>assert.fail('unexpected viewer')
  const bad = [{...xyz,kind:'other'},...[
    {id:'other'},{url:'https://example.org/{z}/{x}/{y}'},{projection:'EPSG:4490'}
  ].map(p=>({...xyz,options:{...xyz.options,...p}})),
  {kind:'metadata',options:{id:'bing-aerial',metadata:{resourceSets:[{resources:[{imageUrl:'/other/{quadkey}'}]}]}}}]
  for (const item of bad) {
    browser.fetch = (url,init)=>url===bing ? Response.json(item) : get(url,init)
    await assert.rejects(create(props),/Bing Aerial descriptor|Unexpected showcase imagery/)
  }
  browser.fetch = (url,init)=>url===bing ? new Response(null,{status:503}) : get(url,init)
  await assert.rejects(create(props),/Bing Aerial HTTP 503/)
})

test('a trail can tune its frame budget without changing other scenes or the fixed imagery source',async ()=>{
  const {browser,props,create,controller} = setup()
  const viewer = await create({...props,maxDpr:1.5,imageryPixelError:2,terrainPixelError:1.5})
  assert.equal(viewer.options.viewport.devicePixelRatio,1.5)
  assert.equal(viewer.options.imageryPixelError,2)
  assert.equal(viewer.options.terrainPixelError,1.5)
  assert.equal(viewer.options.imagery.id,'bing-aerial')
  props.canvas.clientWidth = 600
  browser.resize()
  assert.equal(viewer.size.devicePixelRatio,1.5)
  controller.abort()
})

test('HTTP LAN requests for terrain, tile images and imagery batches stay on the page origin', async () => {
  const {props,calls,controller,create} = setup('http://192.0.2.1:8080')
  const {options:o} = await create(props)
  const origin = 'http://127.0.0.1'
  assert.equal(o.serviceOrigin,origin)
  assert.equal(o.request({url:origin+root+'bootstrap.bin'}),root+'bootstrap.bin')
  const imagery = bing+'/'
  const image = props.canvas.createImage()
  image.src = origin+imagery+'1/0/0'
  assert.equal(image.src,imagery+'1/0/0')
  await o.fetchTextures(origin+imagery+'batch')
  assert.equal(calls.at(-1),imagery+'batch')
  controller.abort()
})

test('missing revisions, HTTP errors and mismatched manifests fail before SDK initialization', async () => {
  const {browser,props,create,manifest,calls} = setup()
  browser.document.body.dataset.glo90 = 'globe'
  await assert.rejects(create(props),/Invalid GLO-90/)
  assert.deepEqual(calls,[])
  browser.document.body.dataset.glo90 = dataset
  manifest.patch_dim = 64
  await assert.rejects(create(props),/manifest mismatch/)
  browser.fetch = async ()=>new Response(null,{status:403})
  await assert.rejects(create(props),/HTTP 403/)
})

test('closing the case during SDK startup destroys the late viewer without binding input', async () => {
  const {sdk,calls,controller,props,create} = setup()
  const start = sdk.viewer.TerraViewer.create
  sdk.viewer.TerraViewer.create = options=>{controller.abort(); return start(options)}
  await assert.rejects(create(props),{name:'AbortError'})
  assert.deepEqual(calls,[root+'manifest',bing,'destroy'])
})

test('Hebei loads through the shared globe and detaches scene events on exit', async () => {
  const {browser,sdk,calls,props} = setup()
  const events = new Set()
  const {document} = browser
  const nodes = {globe:props.canvas}
  Object.assign(document,{documentElement:{dataset:{}},getElementById:id=>(nodes[id]??={}),addEventListener(){}})
  const get = browser.fetch, start = sdk.viewer.TerraViewer.create
  browser.fetch = (url,init)=>url.startsWith('./hebei.json') ?
    Response.json(require('../apps/site/showcase/places/hebei.json')) : get(url,init)
  sdk.viewer.TerraViewer.create = async options=>({
    ...await start(options),
    on:event=>events.add(event),off:event=>events.delete(event),
    getSceneState:()=>({status:'loading',coverage:{current:false}})
  })
  Object.assign(browser,{console,AbortController,queueMicrotask,TerraSiteI18n:{language:'zh'},
    addEventListener:(event,fn)=>browser[event]=fn})
  let controls
  browser.ShowcaseCamera={attach:(viewer,adjust,signal)=>{controls={viewer,adjust,signal}}}
  await runInNewContext(source('showcase/places/places.js'),browser)
  assert.equal(typeof controls.adjust,'function')
  assert.ok(!controls.signal.aborted)
  assert.match(nodes.destination.textContent,/河北省 · /)
  assert.deepEqual([...events],['statechange','camerachange','cameramotion'])
  browser.pagehide()
  assert.ok(controls.signal.aborted)
  assert.equal(events.size,0)
  assert.deepEqual(calls.slice(2),['disconnect','unbind','destroy'])
})
