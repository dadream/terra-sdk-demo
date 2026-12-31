'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')

const source = ['taishan/stroke','ancient-trails/map']
  .map(name=>readFileSync(require.resolve('../apps/site/showcase/'+name),'utf8')).join('\n')
const all = {id:'all',startS:0,endS:8000}
const climb = {id:'climb',startS:1500,endS:5500}
const trail = {
  length:8000,
  stations:[],sections:[all,climb],
  at:s=>({s,coordinate:[118+s/100000,30],h:200+s/10}),
  points:Array.from({length:9},(_,i)=>[118+i/100,30,200+i*100,i*1000])
}

class Node extends EventTarget {
  constructor() {
    super()
    this.dataset={}
    this.style={}
    this.attributes={}
    this.children=[]
  }
  setAttribute(name,value) { this.attributes[name]=String(value) }
  append(...nodes) {
    for (const node of nodes) node.parent=this
    this.children.push(...nodes)
  }
  replaceChildren(...nodes) { this.children=[]; this.append(...nodes) }
  remove() { this.parent.children=this.parent.children.filter(child=>child!==this) }
}

async function setup({width=1000,error,coverage=true,insets}={}) {
  const controller = new AbortController()
  const canvas = Object.assign(new Node(),{clientWidth:width,clientHeight:550,
    getBoundingClientRect:()=>({left:45,top:60})})
  const overlay = new Node()
  const document = Object.assign(new Node(),{documentElement:new Node(),
    createElement:()=>new Node(),createElementNS:()=>new Node()})
  const picks=[],clicks=[],flights=[],errors=[],frames=new Map(),listeners=new Map()
  const status = {scene:{coverage:{current:coverage},status:'ready',camera:{mode:'idle'},
    revisions:{model:1,presented:1},waitingReasons:[]},imageryId:'bing-aerial'}
  const samples=[],depth=[],projections=[],timers=new Map()
  let frameId=0,options,view
  const camera = {
    getView:()=>view,setView:goal=>{view=goal},stopMotion(){},
    topDown:()=>{view.tiltDegrees=0},setTilt:deg=>{view.tiltDegrees=deg},
    zoomBy:factor=>{view.rangeMeters*=factor},northUp:()=>{view.headingDegrees=0},
    flyTo(target,opts) {
      const {promise,resolve} = Promise.withResolvers()
      const call = {target,opts,resolve,cancelled:false}
      flights.push(call)
      promise.cancel=()=>{call.cancelled=true}
      return promise
    }
  }
  const viewer = {
    camera,interaction:{cancel(){}},getStatus:()=>status,
    on:(name,fn)=>listeners.set(name,fn),off:name=>listeners.delete(name),
    setRoute:route=>{viewer.route=route},
    project([lon,lat,h]) {
      projections.push([lon,lat,h])
      return {x:100+(lon-118)*10000,y:250+(lat-30)*10000,visible:true}
    },
    pickGround({x,y}) {
      depth.push(Math.round(x))
      const occluded = Math.abs(x-viewer.blockedX)<1
      return {source:viewer.sky?'reference-sphere':'rendered-surface',
        coordinate:[118+(x-100)/10000+(occluded ? .05 : 0),30+(y-250)/10000],heightMeters:250}
    },
    sampleRenderedSurface(p) {
      samples.push(p)
      return {heightMeters:viewer.missing ? null : 250}
    },
    pause:()=>{viewer.paused=true},resume:()=>{viewer.paused=false}
  }
  const browser = {
    document,AbortController,
    getComputedStyle:()=>({getPropertyValue:key=>key==='--trail'?' #65c39a ':''}),
    ShowcaseGlobe:{imageryId:'bing-aerial',create:async args=>{
      options=args
      view=args.initialView
      if (error) throw error
      args.signal.addEventListener('abort',()=>{viewer.destroyed=true})
      return viewer
    }},
    requestAnimationFrame:fn=>{frames.set(++frameId,fn);return frameId},
    cancelAnimationFrame:id=>frames.delete(id),
    setTimeout(fn,ms) { timers.set(++frameId,{fn,ms});return frameId },
    clearTimeout:id=>timers.delete(id)
  }
  browser.window = browser
  runInNewContext(source,browser)
  const loaded = browser.window.HuihangMap.create({canvas,overlay,signal:controller.signal,trail,
    onPlace:id=>clicks.push(id),onSelect:s=>picks.push(s),onError:error=>errors.push(error),
    insets,onImageryFailure:failed=>{ viewer.reduced=failed }})
  function paint() {
    const before = depth.length
    for (const [id,fn] of [...frames]) if (frames.delete(id)) fn()
    assert.ok(depth.length-before<=1,'at most one GPU depth read per frame for labels and stroke together')
  }
  function timeout(ms=Infinity) {
    for (const [id,timer] of [...timers]) if (timer.ms<=ms && timers.delete(id)) timer.fn()
  }
  function settle() {
    for (let i=0;i<80 && (timers.size || frames.size);i++) {
      timeout(180)
      paint()
    }
    assert.equal(timers.size+frames.size,0,'occlusion checks must finish')
  }
  await Promise.resolve()
  paint()
  function pointer(type,x,y=250) {
    canvas.dispatchEvent(Object.assign(new Event(type),{clientX:x+45,clientY:y+60,
      pointerId:1,isPrimary:true,button:0}))
  }
  const pins = ()=>overlay.children.filter(node=>node.className==='map-pin')
  const layer = id=>overlay.children[0].children.find(node=>node.attributes.id===id).attributes
  return {loaded,controller,document,options,viewer,camera,frames,listeners,status,paint,pointer,
    picks,clicks,errors,flights,pins,layer,overlay,timeout,timers,settle,samples,depth,projections}
}

test('the initial terrain and imagery gate the GPX route; partial cuts retain exact chainage',async ()=>{
  const app = await setup({coverage:false})
  const {viewer,layer,paint,status,listeners} = app
  status.scene.coverage.current=true
  status.imageryId='none'
  listeners.get('statechange')()
  paint()
  assert.equal(viewer.route,undefined)
  status.imageryId='bing-aerial'
  listeners.get('statechange')()
  paint()
  const map = await app.loaded
  assert.equal(viewer.route.coordinates.length,trail.points.length)
  assert.equal(viewer.route.color,'#65c39a')
  assert.equal(viewer.route.coordinates.at(-1)[2],1000)
  const initial = app.camera.getView()
  map.update({section:climb,places:[],s:0})
  paint()
  assert.equal(app.camera.getView(),initial)
  assert.match(layer('highlight').d,/^M250\.0 250\.0.*L650\.0 250\.0$/)
  assert.equal(layer('cursor').visibility,'visible')
  map.move(3500)
  assert.ok(Math.abs(+layer('cursor').cx-450)<.01)
  map.move(null)
  assert.equal(layer('cursor').visibility,'hidden')
  map.update({section:all,places:[],s:null})
  paint()
  assert.equal(layer('highlight').d,'')
})

test('only filtered, visible place coordinates get labels; selection and featured places win collisions',async ()=>{
  const {loaded,pins,paint,clicks,viewer,settle} = await setup()
  const map = await loaded
  const places = [
    {id:'near',name:'沿线',lon:118.02,lat:30.01,offset:40,s:100},
    {id:'chosen',name:'地名',lon:118.021,lat:30.01,offset:500,s:110},
    {id:'key',name:'重点',lon:118.022,lat:30.01,offset:140,s:120,featured:true},
    {id:'other',name:'村',lon:118.046,lat:30,offset:200,s:110,kind:'行政村'}
  ]
  map.update({section:all,places,selected:places[1],s:null})
  paint()
  assert.deepEqual(pins().map(pin=>pin.dataset.id),['chosen','other'])
  const pin=pins()[0]
  assert.equal(pin.attributes['aria-pressed'],'true')
  assert.ok(Math.abs(parseFloat(pin.style.left)-310)<.01)
  pin.onclick()
  assert.deepEqual(clicks,['chosen'])
  viewer.blockedX=560
  map.update({section:all,places,selected:null,s:null})
  paint()
  settle()
  assert.deepEqual(pins().map(pin=>pin.dataset.id),['key'])
  map.update({section:all,places:places.slice(0,2),selected:places[2],s:null})
  paint()
  assert.deepEqual(pins().map(pin=>pin.dataset.id),['near'])
})

test('line picking ignores gestures, reference hits and gaps hidden behind terrain',async ()=>{
  const {loaded,pointer,picks,viewer,layer,listeners,paint,settle} = await setup()
  await loaded
  const click = x=>{ pointer('pointerdown',x); pointer('pointerup',x) }
  click(350)
  assert.ok(Math.abs(picks[0]-2500)<.01)
  pointer('pointerdown',350)
  pointer('pointermove',380)
  pointer('pointerup',350)
  viewer.sky=true
  click(350)
  viewer.sky=false
  viewer.blockedX=400
  listeners.get('camerachange')()
  paint()
  settle()
  assert.equal(layer('track').d,layer('outline').d)
  assert.equal(layer('track').d.split('M').length,3)
  click(400)
  assert.equal(picks.length,1)
})

test('place flight uses the original point; interruption, stale failures and background cleanup',async ()=>{
  const {loaded,flights,options,viewer,camera,errors,document,controller,overlay,frames,listeners} = await setup()
  const map = await loaded
  const first = map.fly(110,{lon:118.021,lat:30.01,offset:1500})
  assert.deepEqual(Array.from(flights[0].target),[118.021,30.01])
  assert.equal(flights[0].opts.altitudeMode,'surface')
  assert.ok(flights[0].opts.rangeMeters>=7500)
  const second = map.frame(climb)
  assert.ok(flights[0].cancelled)
  assert.ok(flights[1].target.rangeMeters<options.initialView.rangeMeters)
  options.onStart()
  assert.ok(flights[1].cancelled)
  flights[0].resolve({status:'failed',error:Error('old flight')})
  flights[1].resolve({status:'cancelled'})
  await Promise.all([first,second])
  assert.deepEqual(errors,[])
  options.adjustCamera(c=>c.setTilt(0))
  options.adjustCamera(c=>c.northUp())
  options.adjustCamera(c=>c.zoomBy(.5))
  assert.equal(camera.getView().tiltDegrees,0)
  assert.equal(camera.getView().headingDegrees,0)
  map.overview()
  assert.equal(camera.getView().tiltDegrees,30)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(viewer.paused)
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(!viewer.paused)
  controller.abort()
  assert.ok(viewer.destroyed)
  assert.equal(frames.size+listeners.size+overlay.children.length,0)
})

test('missing imagery leaves terrain available and retry is explicit',async ()=>{
  const {loaded,viewer,status,listeners,paint,errors}=await setup()
  const map=await loaded
  let retries=0
  viewer.retryFailed=()=>{ retries++ }
  status.scene.status='degraded'
  status.scene.limitationReasons=['image-failure']
  listeners.get('statechange')()
  paint()
  assert.ok(viewer.reduced)
  assert.equal(retries,0)
  status.scene.limitationReasons=['imagery-source-data']
  listeners.get('statechange')()
  paint()
  assert.ok(viewer.reduced)
  map.retry()
  assert.equal(retries,1)
  status.scene.status='ready'
  status.scene.limitationReasons=[]
  paint()
  assert.equal(viewer.reduced,false)
  map.retry()
  assert.equal(retries,1)
  assert.deepEqual(errors,[])
})

test('startup errors reject create, later errors signal onError once and tear down the map',async ()=>{
  const denied = await setup({error:Error('HTTP 403')})
  await assert.rejects(denied.loaded,/403/)
  const busy = await setup({coverage:false})
  busy.timeout()
  await assert.rejects(busy.loaded,/timed out/)
  const closed = await setup({coverage:false})
  closed.controller.abort()
  await assert.rejects(closed.loaded,{name:'AbortError'})
  const app = await setup()
  await app.loaded
  app.status.scene.error='failed imagery'
  app.listeners.get('statechange')()
  app.paint()
  assert.equal(app.errors.length,1)
  assert.match(app.errors[0].message,/imagery/)
  assert.ok(app.viewer.destroyed)
})

test('flight, drags, stale coverage and live profile scrubbing avoid readback and repeated height sampling',async ()=>{
  const {loaded,status,listeners,paint,depth,frames,timeout,settle,samples,camera,options} = await setup()
  const map = await loaded
  assert.equal(options.maxDpr,1.5)
  assert.equal(options.terrainPixelError,1.5)
  assert.equal(options.imageryPixelError,2)
  map.update({section:climb,s:3000,places:[{id:'one',name:'村',lon:118.02,lat:30,s:3000}]})
  paint()
  assert.equal(samples.length,1)
  for (let i=0;i<100;i++) map.move(i*50)
  assert.equal(depth.length,0)
  // Start motion after the delayed probe was queued but before it got a frame.
  timeout(180)
  status.scene.camera.mode='flying'
  listeners.get('cameramotion')()
  paint()
  for (let i=0;i<12;i++) {
    if (i===4) {
      status.scene.camera.mode='idle'
      status.scene.waitingReasons=['interaction']
    }
    if (i===8) {
      status.scene.waitingReasons=[]
      status.scene.coverage.current=false
    }
    camera.getView().headingDegrees++
    status.scene.revisions.model++
    for (const emit of listeners.values()) emit()
    assert.equal(frames.size,1,'coalesce SDK events into one rendering pass')
    paint()
    settle()
  }
  assert.equal(depth.length,0)
  assert.equal(samples.length,1)
  status.scene.coverage.current=true
  listeners.get('statechange')()
  paint()
  timeout(179)
  paint()
  assert.equal(depth.length,0)
  settle()
  assert.ok(depth.length>0)
  assert.equal(samples.length,2)
})

test('distinct village and chainage keys share one stationary queue and invalidate on a new terrain model',async ()=>{
  const {loaded,status,listeners,settle,paint,samples,depth,pins,viewer,layer,projections} = await setup()
  const map = await loaded
  viewer.blockedX=560
  map.update({section:climb,s:3000,places:[{id:'3000',s:3000,name:'山村',lon:118.046,lat:30}]})
  paint()
  settle()
  assert.equal(pins().length,0)
  assert.equal(layer('cursor').visibility,'visible')
  assert.equal(layer('highlight').d.includes('L400.0 250.0'),true)
  assert.equal(depth.filter(x=>x===560).length,1)
  const reads=depth.length,transforms=projections.length
  for (let i=0;i<6;i++) {
    listeners.get('statechange')()
    paint()
  }
  assert.equal(depth.length,reads)
  assert.equal(projections.length,transforms)
  assert.equal(samples.length,1)
  viewer.blockedX=400
  status.scene.revisions.model++
  listeners.get('surfacechange')()
  settle()
  assert.equal(pins().length,1)
  assert.equal(layer('cursor').visibility,'hidden')
  assert.equal(layer('highlight').d.includes('L400.0 250.0'),false)
  assert.equal(samples.length,2)
  assert.equal(depth.filter(x=>x===560).length,2)
})

test('gesture, page visibility and disposal cancel outstanding probes, including late village samples',async ()=>{
  const {loaded,paint,timeout,frames,viewer,listeners,pins,depth,timers,controller,options,document,samples} = await setup()
  const map = await loaded
  viewer.missing=true
  map.update({section:all,places:[{id:'late',name:'晚到',lon:118.02,lat:30,s:2000}]})
  paint()
  for (let i=0;i<10;i++) {
    listeners.get('statechange')()
    paint()
  }
  assert.ok(samples.length>2 && samples.length<=5)
  assert.equal(pins().length,0)
  viewer.missing=false
  listeners.get('surfacechange')()
  paint()
  assert.equal(pins().length,1)
  timeout(180)
  options.onStart()
  paint()
  assert.equal(depth.length,0)
  timeout(180)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(frames.size+timers.size,0)
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  paint()
  timeout(180)
  assert.equal(frames.size,1)
  controller.abort()
  assert.equal(frames.size+timers.size+listeners.size,0)
  paint()
  assert.equal(depth.length,0)
})

test('late village heights appear in top-down view on statechange alone, without another cut',async ()=>{
  const {loaded,options,viewer,listeners,paint,frames,pins,depth,samples,timers} = await setup()
  const map = await loaded
  options.adjustCamera(c=>c.setTilt(0))
  viewer.missing=true
  map.update({section:all,places:[{id:'late',name:'晚到',lon:118.02,lat:30,s:2000}]})
  paint()
  assert.equal(frames.size,1,'the first miss requests a frame')
  paint()
  assert.equal(samples.length,2)
  assert.equal(pins().length,0)
  viewer.missing=false
  for (let i=0;i<6;i++) {
    listeners.get('statechange')()
    paint()
  }
  assert.deepEqual(pins().map(pin=>pin.dataset.id),['late'])
  assert.equal(samples.length,3,'the successful sample is cached')
  assert.equal(depth.length+frames.size+timers.size,0)
})

test('persistent misses back off, a final state event is not lost and teardown clears a pending retry',async ()=>{
  const {loaded,options,viewer,listeners,paint,frames,pins,samples,timers,timeout,controller,status} = await setup()
  const map = await loaded
  options.adjustCamera(c=>c.setTilt(0))
  viewer.missing=true
  map.update({section:all,places:[{id:'late',name:'晚到',lon:118.02,lat:30,s:2000}]})
  paint()
  paint()
  const emit = ()=>{ listeners.get('statechange')(); paint() }
  for (let i=0;i<128;i++) emit()
  assert.ok(samples.length<15,'missing samples must not be queried at frame rate')
  assert.equal(timers.size,1)
  viewer.missing=false
  emit()
  timeout(512)
  paint()
  assert.equal(pins().length,1)
  assert.equal(frames.size+timers.size,0)
  viewer.missing=true
  status.scene.revisions.model++
  emit()
  assert.equal(frames.size,1,'a new model restarts the retry budget')
  paint()
  emit()
  emit()
  assert.equal(timers.size,1)
  controller.abort()
  assert.equal(frames.size+timers.size,0)
})

test('waiting for a surface flight suppresses probes even if the scene still reports idle',async ()=>{
  const {loaded,paint,timeout,settle,flights,depth,samples} = await setup()
  const map = await loaded
  map.update({section:all,places:[{id:'town',name:'村',lon:118.02,lat:30,s:2000}]})
  timeout(180)
  const flight = map.fly(2000)
  paint()
  settle()
  assert.equal(depth.length+samples.length,0)
  flights[0].resolve({status:'arrived'})
  await flight
  settle()
  assert.ok(depth.length>0)
  assert.equal(samples.length,1)
})

test('asymmetric panel margins affect the terrain target and pin layout, while tools follow the camera',async ()=>{
  const bounds = {left:320,right:72,top:105,bottom:30}
  const {loaded,options,pins,paint,camera} = await setup({insets:()=>bounds})
  const map = await loaded
  const initial = options.initialView
  assert.ok(initial.target.longitudeDegrees<118.04)
  assert.ok(initial.target.latitudeDegrees>30)
  assert.equal(camera.getView().headingDegrees,initial.headingDegrees)
  const places = [{id:'left',name:'甲',lon:118.02,lat:30},{id:'center',name:'乙',lon:118.05,lat:30}]
  map.update({section:all,places})
  paint()
  assert.deepEqual(pins().map(p=>p.dataset.id),['center'])
  bounds.left=10
  options.onResize()
  paint()
  assert.equal(pins().length,2)
  assert.ok(camera.getView().target.longitudeDegrees>118.04)
  options.adjustCamera(c=>c.northUp())
  options.adjustCamera(c=>c.setTilt(0))
  paint()
  assert.equal(camera.getView().headingDegrees,0)
  assert.equal(camera.getView().tiltDegrees,0)
})
