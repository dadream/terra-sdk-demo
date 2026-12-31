'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const source = readFileSync(require.resolve('../apps/site/showcase/gorge/gorge.js'),'utf8')

async function page({hash='',width=1200,english=false,covered=true,failure,reduced=false}={}) {
  const nodes = {}
  function element() {
    return {
      dataset:{},style:{},setAttribute(key,value) { this[key]=value },
      addEventListener(event,fn) { this['on'+event]=fn },
      showModal() { this.open=true }, select() {}
    }
  }
  const buttons = ['overview','valley','ridge'].map(view=>{
    const button = element()
    button.dataset.view = view
    return nodes[view] = button
  })
  const document = {
    ...element(),documentElement:element(),querySelectorAll:()=>buttons,
    getElementById:id=>(nodes[id]??=element())
  }
  Object.assign(document.getElementById('globe'),{clientWidth:width,clientHeight:800})
  const events = new Map(), flights = []
  const scene = {status:'refining',coverage:{current:covered}}
  const status = {scene,imageryId:'bing-aerial'}
  let motion,view
  const camera = {
    getView:()=>view,setView:goal=>{view=goal},getMotionState:()=>motion,
    zoomBy(factor) { view={...view,rangeMeters:view.rangeMeters*factor}; motion=null },
    orbitBy({headingDegrees}) { view={...view,headingDegrees:view.headingDegrees+headingDegrees} },
    pauseMotion() { motion.paused=true },
    resumeMotion() { motion.paused=false },
    stopMotion() { motion=null },
    flyTo(goal) {
      const {promise,resolve} = Promise.withResolvers()
      promise.cancel = ()=>{ promise.cancelled=true }
      promise.finish = result=>{ if (!promise.cancelled) view=goal; resolve(result) }
      flights.push(promise)
      return promise
    }
  }
  const viewer = {
    camera,interaction:{cancel() {}},getStatus:()=>status,
    on:(event,fn)=>events.set(event,fn),off:event=>events.delete(event),
    pause:()=>{viewer.paused=true},resume:()=>{viewer.paused=false}
  }
  const location = new URL('https://example.org/showcase/gorge/?terrain=srtm&imagery=none'+hash)
  const browser = {
    ...element(),document,location,AbortController,queueMicrotask,
    history:{replaceState:(_,__,value)=>{location.hash=value}},
    navigator:{},matchMedia:()=>({matches:reduced}),console:{error() {}},
    setTimeout:(fn,ms)=>{browser.timer=fn;return ms},clearTimeout(){},
    TerraSiteI18n:{language:english?'en':'zh-CN'},TerraViewerStatus:{scale:()=>null},
    ShowcaseCamera:require('../apps/site/showcase/shared/camera'),
    ShowcaseGlobe:{imageryId:'bing-aerial',create:async options=>{
      browser.options = options
      view = options.initialView
      if (failure) throw Error(failure)
      return viewer
    }}
  }
  browser.window = browser
  await runInNewContext(source,browser)
  return {browser,nodes,events,flights,viewer,camera,status,document}
}

test('the gorge starts still and shares only known camera presets',async ()=>{
  const {browser,nodes,camera} = await page({hash:'#constructor'})
  assert.equal(camera.getView().tiltDegrees,0)
  assert.ok(!camera.getMotionState())
  assert.equal(nodes.overview['aria-pressed'],'true')
  await nodes.share.onclick()
  assert.equal(nodes.url.value,'https://example.org/showcase/gorge/#overview')
  assert.ok(nodes.copy.open)
  const narrow = await page({hash:'#valley',width:390,reduced:true,english:true})
  const valley = narrow.camera.getView()
  assert.equal(valley.headingDegrees,36)
  assert.ok(valley.rangeMeters>10500)
  assert.ok(narrow.nodes.story.textContent.includes('river'))
  narrow.nodes.ridge.onclick()
  assert.equal(narrow.flights.length,0)
  assert.ok(narrow.camera.getView().target.heightMeters>valley.target.heightMeters)
  assert.equal(narrow.browser.location.hash,'#ridge')
  assert.ok(narrow.nodes.story.textContent.includes('ridge'))
})

test('the shared camera keys rotate the rendered map and preserve the framing',async ()=>{
  const {browser,camera}=await page({hash:'#valley'})
  const initial=camera.getView()
  const step=(key,dt)=>browser.options.adjustCamera(c=>browser.ShowcaseCamera.step(c,key,dt))
  step('cw')
  assert.equal(camera.getView().headingDegrees,initial.headingDegrees-5)
  step('ccw',1/3)
  assert.deepEqual({...camera.getView()},{...initial})
})

test('a later preset wins over stale failures and a manual gesture stops the flight',async ()=>{
  const {browser,nodes,camera,flights} = await page()
  const first = nodes.valley.onclick()
  const second = nodes.ridge.onclick()
  assert.ok(flights[0].cancelled)
  flights[1].finish({status:'arrived'})
  flights[0].finish({status:'failed'})
  await Promise.all([first,second])
  assert.equal(nodes.ridge['aria-pressed'],'true')
  assert.equal(camera.getView().headingDegrees,126)
  browser.options.adjustCamera(c=>browser.ShowcaseCamera.step(c,'in'))
  assert.ok(!camera.getMotionState())
  nodes.valley.onclick()
  browser.options.onStart()
  assert.ok(flights[2].cancelled)
  nodes.home.onclick()
  assert.equal(camera.getView().tiltDegrees,0)
  assert.equal(nodes.overview['aria-pressed'],'true')
})

test('zoom uses the selected preset for reset',async ()=>{
  const {nodes,camera,browser}=await page({hash:'#valley'})
  const initial=camera.getView()
  for(const action of ['in','in','out'])
    browser.options.adjustCamera(c=>browser.ShowcaseCamera.step(c,action))
  assert.ok(Math.abs(camera.getView().rangeMeters-initial.rangeMeters/1.2)<1e-6)
  nodes.reset.onclick()
  assert.equal(browser.location.hash,'#valley')
  assert.deepEqual(camera.getView(),initial)
})

test('the gorge waits for imagery, pauses in the background and releases all viewer subscriptions',async ()=>{
  const {browser,nodes,status,viewer,events,document} = await page({covered:false})
  status.scene.coverage.current=true
  status.imageryId='none'
  events.get('statechange')()
  await Promise.resolve()
  assert.ok(!document.getElementById('status').hidden)
  status.imageryId='bing-aerial'
  events.get('statechange')()
  await Promise.resolve()
  assert.ok(nodes.status.hidden)
  document.hidden=true
  document.onvisibilitychange()
  assert.ok(viewer.paused)
  assert.ok(!viewer.camera.getMotionState())
  document.hidden=false
  document.onvisibilitychange()
  assert.equal(viewer.paused,false)
  assert.ok(!viewer.camera.getMotionState())
  browser.onpagehide()
  await Promise.resolve()
  assert.equal(events.size,0)
  assert.ok(browser.options.signal.aborted)
  assert.ok(!viewer.camera.getMotionState())
})

test('manifest, timeout and scene errors leave a retry and no active camera',async ()=>{
  const denied = await page({failure:'GLO-90 manifest HTTP 403'})
  assert.match(denied.nodes.message.textContent,/HTTP 403/)
  const timeout = await page({covered:false})
  timeout.browser.timer()
  const broken = await page()
  broken.status.scene.error='terrain unavailable'
  broken.events.get('statechange')()
  await Promise.resolve()
  for (const {browser,nodes,events,document} of [denied,timeout,broken]) {
    assert.equal(document.documentElement.dataset.scene,'failed')
    assert.equal(nodes.retry.hidden,false)
    assert.ok(nodes.tools.hidden)
    assert.equal(events.size,0)
    assert.ok(browser.options.signal.aborted)
  }
})
