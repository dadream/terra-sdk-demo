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
    startOrbit(center,options) { motion={mode:'orbiting',center,options} },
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
    ShowcaseGlobe:{imageryId:'bing-aerial',zoomIn:1/1.4,zoomOut:1.4,create:async options=>{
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

test('a later preset wins over stale failures and a manual gesture stops orbit and flight',async ()=>{
  const {browser,nodes,camera,flights} = await page()
  const first = nodes.valley.onclick()
  const second = nodes.ridge.onclick()
  assert.ok(flights[0].cancelled)
  flights[1].finish({status:'arrived'})
  flights[0].finish({status:'failed'})
  await Promise.all([first,second])
  assert.equal(nodes.ridge['aria-pressed'],'true')
  assert.equal(camera.getView().headingDegrees,126)
  nodes.orbit.onclick()
  assert.equal(nodes.orbit.dataset.state,'playing')
  assert.deepEqual(Array.from(camera.getMotionState().center),[100.158,27.212,3900])
  assert.equal(camera.getMotionState().options.tiltDegrees,camera.getView().tiltDegrees)
  nodes.orbit.onclick()
  assert.equal(nodes.orbit.dataset.state,'paused')
  nodes.orbit.onclick()
  assert.equal(nodes.orbit.dataset.state,'playing')
  browser.options.onStart()
  assert.equal(nodes.orbit.dataset.state,'idle')
  nodes.valley.onclick()
  browser.options.onStart()
  assert.ok(flights[2].cancelled)
  nodes.home.onclick()
  assert.equal(camera.getView().tiltDegrees,0)
  assert.equal(nodes.overview['aria-pressed'],'true')
})

test('step zoom preserves a pending orbit and resets to the selected preset',async ()=>{
  const {nodes,camera,browser}=await page({hash:'#valley'})
  const initial=camera.getView()
  nodes.orbit.onclick()
  nodes.plus.onclick()
  nodes.plus.onclick()
  nodes.minus.onclick()
  assert.equal(nodes.orbit.dataset.state,'paused')
  assert.ok(!camera.getMotionState())
  const zoomed=camera.getView()
  assert.ok(Math.abs(zoomed.rangeMeters-initial.rangeMeters/1.4)<1e-6)
  nodes.orbit.onclick()
  assert.equal(nodes.orbit.dataset.state,'playing')
  assert.equal(camera.getMotionState().options.rangeMeters,zoomed.rangeMeters)
  nodes.reset.onclick()
  assert.equal(nodes.orbit.dataset.state,'idle')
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
  nodes.orbit.onclick()
  document.hidden=true
  document.onvisibilitychange()
  assert.ok(viewer.paused)
  assert.equal(nodes.orbit.dataset.state,'paused')
  document.hidden=false
  document.onvisibilitychange()
  assert.equal(viewer.paused,false)
  assert.equal(nodes.orbit.dataset.state,'paused')
  nodes.orbit.onclick()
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
    assert.ok(nodes.orbit.disabled)
    assert.equal(events.size,0)
    assert.ok(browser.options.signal.aborted)
  }
})
