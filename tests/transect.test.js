'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {setImmediate:tick} = require('node:timers/promises')
const Transect = require('../apps/site/showcase/transect/profile')

const ready = (heightMeters,options={})=>({
  status:'ready',source:'cbdam-query',available:true,heightMeters,sampleSpacingMeters:82,...options
})
const segment = ()=>Transect.plan([0,0],[.004,0])

test('the capped plan follows the short arc across the date line with both endpoints intact',()=>{
  const a = [179.5,45], b = [-179.5,45]
  const {samples,step,length} = Transect.plan(a,b)
  assert.equal(samples.length,129)
  assert.deepEqual(samples[0].coordinate,a)
  assert.deepEqual(samples.at(-1).coordinate,b)
  assert.ok(length>78000 && length<79000)
  const [lon,lat] = samples[64].coordinate
  assert.equal(Math.abs(lon),180)
  assert.ok(lat>45)
  for (const [i,p] of samples.entries()) assert.ok(Math.abs(p.s-i*step)<1e-8)
  assert.equal(Transect.plan(a,a),null)
  assert.equal(Transect.plan([0,0],[180,0]),null)
  assert.equal(Transect.plan([0,0],[.000001,0]),null)
  assert.equal(Transect.plan([0,0],[.0001,0]).samples.length,3)
})

test('sky and the reference sphere cannot set a transect endpoint',()=>{
  const hit = {mode:'globe',source:'rendered-surface',coordinate:[101,27,2500]}
  assert.deepEqual(Transect.pick(hit),[101,27])
  for (const bad of [null,{...hit,source:'reference-sphere'},{...hit,mode:'planar'},
      {...hit,coordinate:[NaN,27,0]}]) assert.equal(Transect.pick(bad),null)
})

test('samples keep actual data spacing, negative and zero heights, and leave gaps on errors',async ()=>{
  const profile = segment()
  const controller = new AbortController()
  const values = [ready(-50),ready(0,{status:'limited',sampleSpacingMeters:153}),
    ready(0,{source:'reference-sphere'}),ready(440,{status:'unavailable'}),ready(251),null]
  let active = 0, peak = 0, calls = 0
  const options = []
  const viewer = {async queryTerrain(coordinate,o) {
    options.push(o)
    const value = values[calls++]
    peak = Math.max(peak,++active)
    await tick()
    active--
    if (!value) throw Error('tile unavailable')
    return value
  }}
  const progress = []
  await Transect.sample(viewer,profile,controller.signal,n=>progress.push(n))
  assert.equal(peak,3)
  assert.deepEqual(progress,[1,2,3,4,5,6])
  assert.ok(options.every(o=>o.signal===controller.signal && o.timeoutMs===8000 && o.sampleSpacingMeters===90))
  const {runs,count,min,max,limited} = Transect.summarize(profile.samples)
  assert.deepEqual(runs.map(run=>run.map(p=>p.h)),[[-50,0],[251]])
  assert.equal(count,3)
  assert.equal(min.h,-50)
  assert.equal(max.h,251)
  assert.equal(limited,1)
  assert.equal(profile.samples[1].spacing,153)
  assert.equal(Transect.summarize(segment().samples).count,0)
})

test('aborting the batch suppresses late results and stops scheduling new requests',async ()=>{
  const profile = segment(), gate = Promise.withResolvers()
  const controller = new AbortController()
  let calls = 0
  const viewer = {queryTerrain(){ calls++; return gate.promise }}
  const job = Transect.sample(viewer,profile,controller.signal,()=>assert.fail('late progress'))
  controller.abort()
  gate.resolve(ready(0))
  await job
  assert.equal(calls,3)
  assert.ok(profile.samples.every(p=>p.h===null))
})

const script = name=>readFileSync(require.resolve('../apps/site/showcase/transect/'+name),'utf8')

test('reselecting, cancelling, retrying and leaving the page invalidate only the active batch',async ()=>{
  const nodes = {}
  function node() {
    return {
      dataset:{},style:{},classList:{toggle(){}},firstElementChild:{style:{}},
      clientWidth:1040,clientHeight:520,getBoundingClientRect:()=>({left:0,top:0}),
      addEventListener(type,fn){ this['on'+type]=fn },
      setPointerCapture(){},
      setAttribute(k,v){ this[k]=v },getAttribute(k){return this[k]},
      querySelector(sel){ return nodes[sel]??=node() },
      replaceChildren(){},append(){}
    }
  }
  const document = {
    ...node(),documentElement:node(),getElementById:id=>(nodes[id]??=node()),createElementNS:node
  }
  let surface = null, waiting = true, gate = Promise.withResolvers(), mode = 'ready'
  const events = new Map(), signals = new Set()
  const viewer = {
    camera:{getView:()=>({headingDegrees:0,tiltDegrees:25})},interaction:{cancel(){}},
    getStatus:()=>({imageryId:'bing-aerial',scene:{coverage:{current:true},status:'ready'}}),
    on:(key,fn)=>events.set(key,fn),off:key=>events.delete(key),
    setRoute(line){this.line=line}, clearRoute(){this.line=null},
    sampleRenderedSurface:()=>({heightMeters:surface}),
    project:()=>({x:50,y:50,visible:true}),
    pickGround:({x})=>({source:'rendered-surface',coordinate:[x/1000,40,121],mode:'globe'}),
    queryTerrain([x],options){
      signals.add(options.signal)
      if (waiting) return gate.promise
      return ready(x*50000,{available:mode==='ready'})
    }
  }
  const browser = {
    ...node(),document,AbortController,queueMicrotask,console,
    ResizeObserver:class { observe(){} disconnect(){} },
    setTimeout:()=>1,clearTimeout(){},
    TerraSiteI18n:{language:'en'},TerraViewerStatus:{scale:()=>null},
    ShowcaseGlobe:{imageryId:'bing-aerial',create:async options=>{browser.options=options;return viewer}}
  }
  browser.window = browser
  runInNewContext(script('profile.js'),browser)
  await runInNewContext(script('transect.js'),browser)
  await tick()
  const [initial] = signals
  assert.equal(initial.aborted,false)
  assert.equal(nodes.profile.dataset.state,'loading')
  assert.equal(nodes['section-line'].d,'')
  surface = 121
  events.get('statechange')()
  await tick()
  assert.match(nodes['section-line'].d,/^M50\.0,50\.0L/)
  nodes.draw.onclick()
  assert.equal(nodes['section-line'].d,'')
  assert.equal(initial.aborted,true)
  assert.equal(viewer.line,null)
  const click = x=>{
    const e = {clientX:x,clientY:30,pointerId:1,isPrimary:true,button:0}
    nodes.globe.onpointerdown(e)
    nodes.globe.onpointerup(e)
  }
  click(10)
  click(10)
  assert.match(nodes.hint.textContent,/at least/)
  waiting = false
  click(30)
  await tick()
  assert.equal(nodes.profile.dataset.state,'ready')
  assert.equal(nodes.relief.textContent,'1000 m')
  assert.equal(viewer.line.altitudeMode,'surface')
  assert.match(nodes['section-line'].d,/^M50\.0,50\.0L/)
  gate.resolve(ready(0))
  await tick()
  assert.equal(nodes.relief.textContent,'1000 m')
  nodes.draw.onclick()
  click(50)
  nodes.draw.onclick()
  assert.equal(viewer.line.coordinates[0][0],.01)
  assert.equal(nodes.relief.textContent,'1000 m')
  nodes.chart.onkeydown({key:'End',preventDefault(){}})
  assert.match(nodes.readout.textContent,/1500 m/)
  nodes.chart.onpointermove({clientX:54,pointerType:'mouse'})
  assert.match(nodes.readout.textContent,/500 m/)
  nodes.chart.onpointerleave()
  assert.match(nodes.readout.textContent,/1500 m/)
  const drag = {pointerId:1,clientX:10,clientY:30,isPrimary:true,button:0}
  nodes.a.onpointerdown(drag)
  nodes.a.onpointermove({...drag,clientX:20})
  nodes.a.onpointerup({...drag,clientX:20})
  await tick()
  assert.equal(nodes.relief.textContent,'500 m')
  assert.equal(viewer.line.coordinates[0][0],.02)
  mode = 'missing'
  nodes.retry.onclick()
  await tick()
  assert.equal(nodes.profile.dataset.state,'empty')
  assert.equal(nodes.retry.hidden,false)
  assert.equal(nodes.relief.textContent,'—')
  waiting = true
  gate = Promise.withResolvers()
  nodes.retry.onclick()
  browser.onpagehide()
  assert.equal(browser.options.signal.aborted,true)
  assert.equal([...signals].at(-1).aborted,true)
  assert.equal(events.size,0)
  gate.resolve(ready(0))
})
