'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {getEventListeners} = require('node:events')
const {runInNewContext} = require('node:vm')
const raw = require('../apps/site/showcase/passes/shanhaiguan.json')
const {load} = require('../apps/site/showcase/passes/model')
const source = ['taishan/stroke','passes/map']
  .map(name=>readFileSync(require.resolve('../apps/site/showcase/'+name),'utf8')).join('\n')

class Element extends EventTarget {
  constructor() {
    super()
    this.children=[]
    this.attributes={}
    this.dataset={}
    this.style={}
  }
  setAttribute(k,v) { this.attributes[k]=String(v) }
  get offsetHeight() { return 29 }
  get offsetWidth() { return 19+this.textContent.length*(/^[a-z]/i.test(this.textContent)?7:13) }
  append(...children) {
    for (const el of children) el.parent=this
    this.children.push(...children)
  }
  replaceChildren(...children) { this.children=[]; this.append(...children) }
  remove() { this.parent.children=this.parent.children.filter(el=>el!==this) }
}

async function setup({mobile=false,english=false,gap,coverage=true}={}) {
  const data=load(structuredClone(raw))
  if (gap!=null) data.samples[gap].h=null
  const controller=new AbortController()
  const canvas={clientWidth:mobile?390:1280,clientHeight:mobile?630:680}
  const margins=mobile?{left:8,right:48,top:124,bottom:38}:{left:342,right:68,top:90,bottom:36}
  const overlay=new Element()
  const document=Object.assign(new Element(),{documentElement:new Element(),
    createElement:()=>new Element(),createElementNS:()=>new Element()})
  const frames=new Map(),timers=new Map(),listeners=new Map()
  const flights=[],errors=[],clicks=[],reads=[],samplings=[]
  const scene={status:'ready',coverage:{current:coverage},camera:{mode:'idle'},revisions:{model:1,presented:1}}
  let view,options,sequence=0
  const camera={
    getView:()=>view,setView:next=>{view=next},stopMotion(){},
    northUp:()=>{view.headingDegrees=0},topDown:()=>{view.tiltDegrees=0},
    setTilt:t=>{view.tiltDegrees=t},zoomBy:factor=>{view.rangeMeters*=factor},
    flyTo(goal,opts) {
      const {promise,resolve}=Promise.withResolvers()
      const flight={goal,opts,resolve}
      promise.cancel=()=>{flight.cancelled=true}
      flights.push(flight)
      return promise
    }
  }
  const coords=new Map()
  const viewer={
    camera,interaction:{cancel(){}},getStatus:()=>({imageryId:'bing-aerial',scene}),
    on:(type,fn)=>listeners.set(type,fn),off:(type,fn)=>{if (listeners.get(type)===fn) listeners.delete(type)},
    pause:()=>{viewer.paused=true},resume:()=>{viewer.paused=false},retryFailed:()=>{viewer.retries++},
    retries:0,sampleRenderedSurface:xy=>{
      samplings.push(xy)
      return {heightMeters:viewer.late?null:20}
    },
    // Local tangent-plane approximation for checking framing and label clearance.
    project([lon,lat,h]) {
      assert.ok(Number.isFinite(h))
      const rad=Math.PI/180
      const dx=(lon-view.target.longitudeDegrees)*111195*Math.cos(lat*rad)
      const dy=(lat-view.target.latitudeDegrees)*111195,dz=h-view.target.heightMeters
      const a=view.headingDegrees*rad,t=view.tiltDegrees*rad
      const east=dx*Math.cos(a)-dy*Math.sin(a),north=dx*Math.sin(a)+dy*Math.cos(a)
      const distance=view.rangeMeters+north*Math.sin(t)-dz*Math.cos(t)
      const f=canvas.clientHeight/(2*Math.tan(15*rad))/distance
      const x=canvas.clientWidth/2+east*f,y=canvas.clientHeight/2-(north*Math.cos(t)+dz*Math.sin(t))*f
      coords.set([x,y].join(),[lon,lat,h])
      return {x,y,visible:distance>0}
    },
    pickGround({x,y}) {
      const point=coords.get([x,y].join())
      reads.push(point)
      return {source:'rendered-surface',coordinate:point[0]===viewer.hiddenLon?[119,40]:point}
    }
  }
  const context={
    document,AbortController,ShowcaseGlobe:{imageryId:'bing-aerial',create:async o=>{
      view=o.initialView
      options=o
      o.signal.addEventListener('abort',()=>{viewer.destroyed=true})
      return viewer
    }},
    requestAnimationFrame:fn=>{frames.set(++sequence,fn);return sequence},
    cancelAnimationFrame:id=>frames.delete(id),
    setTimeout:(fn,ms)=>{timers.set(++sequence,{fn,ms});return sequence},
    clearTimeout:id=>timers.delete(id)
  }
  context.window=context
  runInNewContext(source,context)
  const loaded=context.PassesMap.create({canvas,overlay,signal:controller.signal,data,
    insets:()=>margins,onError:e=>errors.push(e),onPlace:id=>clicks.push(id),
    label:(p,s)=>s==='china'?'山海关':english?p.en:p.label,
    onImageryFailure:f=>{viewer.degraded=f}})
  function paint() {
    const before=reads.length
    for (const [key,fn] of [...frames]) if (frames.delete(key)) fn()
    assert.ok(reads.length-before<=1,'the pins and observation line share a single depth probe per frame')
  }
  function timeout(ms=Infinity) {
    for (const [key,t] of [...timers]) if (t.ms<=ms && timers.delete(key)) t.fn()
  }
  function settle() {
    for (let i=0;i<100 && (frames.size || timers.size);i++) { timeout(180); paint() }
    assert.equal(frames.size+timers.size,0)
  }
  async function arrive(request) {
    const {resolve,goal}=flights.at(-1)
    view=goal
    resolve({status:'arrived'})
    await request
    settle()
    return goal
  }
  const pins=()=>overlay.children.filter(n=>n.className==='map-pin' && !n.hidden)
  const layer=id=>overlay.children[0].children.find(n=>n.attributes.id===id).attributes
  await Promise.resolve()
  paint()
  return {loaded,viewer,document,controller,options,overlay,layer,pins,camera,scene,data,canvas,margins,
    paint,settle,arrive,frames,timers,timeout,listeners,clicks,reads,samplings,flights,errors}
}

test('desktop and portrait overviews fit all three anchors, panel changes respect manual zoom',async ()=>{
  for (const mobile of [false,true]) {
    const app=await setup({mobile})
    const map=await app.loaded
    app.settle()
    const {options,margins,camera,pins}=app
    assert.equal(options.maxDpr,1.5)
    assert.equal(options.terrainPixelError,1.5)
    assert.equal(options.imageryPixelError,2)
    assert.equal(options.initialView.headingDegrees,0)
    assert.equal(options.initialView.tiltDegrees,25)
    assert.deepEqual(pins().map(p=>p.textContent),['角山','天下第一关','老龙头'])
    assert.equal(app.layer('observation').d,'')
    assert.equal(app.layer('cursor').visibility,'hidden')
    assert.equal(app.samplings.length,0,'the known elevations suffice')
    assert.equal(app.reads.length,3,'no probes for a hidden observation line')
    margins.left=0
    map.refresh()
    assert.notEqual(camera.getView(),options.initialView)
    options.adjustCamera(c=>c.zoomBy(.65))
    const zoomed=camera.getView()
    margins.left=40
    options.onResize()
    assert.equal(camera.getView(),zoomed)
    map.overview()
    assert.notEqual(camera.getView(),zoomed)
    app.controller.abort()
  }
})

test('mountain and coast views, opposing town views, national locator and exact POI selection',async ()=>{
  const app=await setup()
  const map=await app.loaded
  const {arrive,data,pins}=app
  const mountain=await arrive(map.frame('mountain'))
  assert.equal(mountain.tiltDegrees,45)
  assert.deepEqual(pins().map(n=>n.textContent),['角山','天下第一关'])
  const west=await arrive(map.frame('town','west'))
  assert.equal(west.headingDegrees,58)
  assert.ok(pins().some(n=>n.textContent==='古城西门'))
  assert.ok(pins().some(n=>n.textContent==='钟鼓楼'))
  const east=await arrive(map.frame('town','east',data.points[4].id))
  assert.equal(east.headingDegrees,238)
  assert.ok(pins().some(n=>n.textContent==='钟鼓楼'))
  assert.ok(Math.abs(east.rangeMeters-west.rangeMeters)<1)
  await arrive(map.frame('town','east',data.points[1].id))
  assert.ok(pins().some(n=>n.textContent==='古城' && n.attributes['aria-pressed']==='true'))
  const china=await arrive(map.frame('china'))
  assert.ok(china.rangeMeters>=10000000)
  assert.deepEqual(pins().map(n=>n.textContent),['山海关'])
  const sea=await arrive(map.frame('sea','sea'))
  const coast=await arrive(map.frame('sea','land'))
  assert.equal(coast.headingDegrees-sea.headingDegrees,180)
  for (const chosen of [data.points[10],data.points[11]]) {
    await arrive(map.frame('sea','land',chosen.id))
    const selected=pins().filter(n=>n.attributes['aria-pressed']==='true')
    assert.equal(selected.length,1)
    assert.equal(selected[0].dataset.id,chosen.id)
    assert.ok(!pins().some(n=>n.dataset.id===data.points[chosen===data.points[10]?11:10].id))
    selected[0].onclick()
    assert.equal(app.clicks.at(-1),chosen.id)
  }
  app.options.adjustCamera(c=>c.setTilt(0))
  app.options.adjustCamera(c=>c.northUp())
  app.paint()
  assert.equal(app.camera.getView().headingDegrees,0)
  assert.equal(app.camera.getView().tiltDegrees,0)
})

test('portrait framing allows for longer English labels and preserves the scale of the town comparison',async ()=>{
  const app=await setup({mobile:true,english:true})
  const map=await app.loaded
  app.settle()
  assert.equal(app.pins().length,3)
  app.margins.panel={left:8,right:338,top:310,bottom:586}
  map.refresh()
  app.settle()
  assert.deepEqual(app.pins().map(p=>p.textContent),['Mount Jiao'])
  assert.equal(app.camera.getView(),app.options.initialView)
  app.margins.panel=null
  map.refresh()
  app.settle()
  assert.equal(app.pins().length,3)
  const west=await app.arrive(map.frame('town','west'))
  const east=await app.arrive(map.frame('town','east'))
  assert.ok(Math.abs(west.rangeMeters-east.rangeMeters)<1)
  assert.ok(app.pins().some(p=>p.textContent==='First Pass'))
})

test('inspection is transient, honours missing elevations and occlusion, and only a click flies',async ()=>{
  const app=await setup({gap:15})
  const map=await app.loaded
  const {layer,viewer,data}=app
  map.move(0)
  app.paint()
  assert.equal(layer('observation').d.split('M').length,3)
  assert.equal(layer('cursor').visibility,'visible')
  assert.equal(app.flights.length,0)
  map.move(15)
  app.paint()
  assert.equal(layer('cursor').visibility,'hidden')
  viewer.hiddenLon=data.samples[29].center[0]
  map.move(29)
  app.settle()
  assert.equal(layer('cursor').visibility,'hidden')
  assert.equal(app.pins().length,2)
  viewer.hiddenLon=null
  app.scene.revisions.model++
  app.listeners.get('surfacechange')()
  app.settle()
  assert.equal(app.pins().length,3)
  const goal=await app.arrive(map.focus(68))
  assert.ok(goal.rangeMeters<5000)
  assert.equal(layer('cursor').visibility,'visible')
  map.move(null)
  app.settle()
  assert.equal(layer('observation').d,'')
  assert.equal(layer('cursor').visibility,'hidden')
  const aborts=()=>getEventListeners(app.options.signal,'abort').length
  const count=aborts()
  for (let i=0;i<25;i++) {
    map.move(i%2?null:i)
    app.paint()
    assert.equal(aborts(),count,'replacing a stroke must unregister the previous abort listener')
  }
  app.controller.abort()
  assert.equal(app.timers.size+app.frames.size,0)
})

test('delayed non-anchor heights back off and recover without affecting the three fixed heights',async ()=>{
  const app=await setup()
  const map=await app.loaded
  app.viewer.late=true
  await app.arrive(map.frame('town','west'))
  assert.deepEqual(app.pins().map(p=>p.textContent),['天下第一关'])
  for (let i=0;i<120;i++) {
    app.listeners.get('statechange')()
    app.paint()
  }
  assert.ok(app.samplings.length<6*15)
  app.viewer.late=false
  app.listeners.get('surfacechange')()
  app.settle()
  assert.ok(app.pins().length>=4)
  const count=app.samplings.length
  for (let i=0;i<20;i++) {
    app.listeners.get('statechange')()
    app.paint()
  }
  assert.equal(app.samplings.length,count)
})

test('motion and stale coverage suppress reads, probes stop on gestures and stale flights never win',async ()=>{
  const app=await setup()
  const {reads,samplings,scene,flights,options}=app
  const map=await app.loaded
  app.timeout(180)
  const first=map.frame('town','west')
  map.move(29)
  app.settle()
  assert.equal(reads.length+samplings.length,0)
  const second=map.frame('sea','land')
  assert.equal(flights[0].cancelled,true)
  options.onStart()
  assert.equal(flights[1].cancelled,true)
  for (const call of flights) call.resolve({status:'failed',error:Error('stale flight')})
  await Promise.all([first,second])
  assert.equal(app.errors.length,0)
  for (let i=0;i<12;i++) {
    scene.camera.mode=i<4?'moving':'idle'
    scene.waitingReasons=i>=4 && i<8?['interaction']:[]
    scene.coverage.current=i<8
    scene.revisions.model++
    for (const fn of app.listeners.values()) fn()
    assert.equal(app.frames.size,1)
    app.settle()
  }
  assert.equal(reads.length+samplings.length,0)
  scene.coverage.current=true
  app.listeners.get('statechange')()
  app.paint()
  app.timeout(179)
  app.paint()
  assert.equal(reads.length,0)
  app.settle()
  assert.ok(samplings.length>0 && reads.length>0)
})

test('backgrounding cancels flights, image retries are explicit and shutdown releases queued probes',async ()=>{
  const app=await setup()
  const {viewer,document,scene}=app
  const map=await app.loaded
  const request=map.focus(8)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(viewer.paused && app.flights[0].cancelled)
  app.flights[0].resolve({status:'cancelled'})
  await request
  assert.equal(app.frames.size+app.timers.size,0)
  scene.status='degraded'
  scene.limitationReasons=['image-failure']
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  app.paint()
  assert.ok(!viewer.paused && viewer.degraded)
  assert.equal(viewer.retries,0)
  map.retry()
  assert.equal(viewer.retries,1)
  scene.limitationReasons=[]
  app.paint()
  map.retry()
  assert.ok(!viewer.degraded)
  assert.equal(viewer.retries,1)
  app.timeout(180)
  app.controller.abort()
  assert.ok(viewer.destroyed)
  assert.equal(app.overlay.children.length+app.frames.size+app.timers.size+app.listeners.size,0)
  const stalled=await setup({coverage:false})
  stalled.timeout()
  await assert.rejects(stalled.loaded,/timed out/)
  assert.ok(stalled.viewer.destroyed)
})
