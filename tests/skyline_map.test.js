'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const SkylineModel=require('../apps/site/showcase/skyline/model')
const data=SkylineModel.load(require('../apps/site/showcase/skyline/gongga.json'))
const source=readFileSync(require.resolve('../apps/site/showcase/skyline/map'),'utf8')

class Element extends EventTarget {
  attributes={}
  style={}
  dataset={}
  children=[]
  setAttribute(name,value) { this.attributes[name]=String(value) }
  replaceChildren(...els) { this.children=els }
  append(...els) { this.children.push(...els); for (const child of els) child.parent=this }
  set textContent(value) { this.value=value;this.children=[] }
  get textContent() { return this.value||'' }
  get offsetWidth() { return 22+this.textContent.length*(/^[A-Z]/.test(this.textContent)?7:13)+(this.parent?.dataset.overview==='true'?0:this.children.length*70) }
  get offsetHeight() { return 29 }
}

// Local tangent approximation to exercise both SDK projection modes. Geometry
// and labels are real, with no WebGL renderer or remote tile requests.
function project(view,{clientWidth:w,clientHeight:h},[lon,lat,z],tanHalf) {
  const rad=Math.PI/180
  const origin=view.position || view.target
  const x=(lon-origin.longitudeDegrees)*111195*Math.cos(lat*rad)
  const y=(lat-origin.latitudeDegrees)*111195
  const dz=z-origin.heightMeters-(x*x+y*y)/(2*6371000)
  const yaw=view.headingDegrees*rad,pitch=(view.pitchDegrees??-90)*rad
  const ahead=x*Math.sin(yaw)+y*Math.cos(yaw)
  const right=x*Math.cos(yaw)-y*Math.sin(yaw)
  const up=dz*Math.cos(pitch)-ahead*Math.sin(pitch)
  const depth=ahead*Math.cos(pitch)+dz*Math.sin(pitch)+(view.rangeMeters||0)
  const scale=h/(2*tanHalf*depth)
  const px=w/2+right*scale,py=h/2-up*scale
  return {x:px,y:py,visible:depth>0 && px>=0 && px<w && py>=0 && py<h}
}

async function setup({small=false,english=false,coverage=true,native=true,overview=false,compare=false,buffer=false}={}) {
  const controller=new AbortController(),overlay=new Element(),window={}
  const document=Object.assign(new Element(),{documentElement:new Element(),
    createElement:()=>new Element(),createElementNS:()=>new Element()})
  const canvas=new Element(),photo=new Element()
  overlay.clientWidth=canvas.clientWidth=small?390:1366
  overlay.clientHeight=small?556:626
  if (buffer) {
    canvas.width=canvas.clientWidth
    canvas.height=overlay.clientHeight
    canvas.copies=0
    canvas.requests=[]
    canvas.getContext=canvas.original=(kind,attrs)=>{
      canvas.requests.push([kind,{...attrs}])
      if (buffer==='webgl' && kind==='webgl2') return null
      return {getContextAttributes:()=>attrs}
    }
    canvas.after=el=>{canvas.still=el;el.remove=()=>{delete canvas.still}}
    canvas.removeAttribute=key=>{delete canvas.attributes[key]}
    document.createElement=tag=>{
      const el=new Element()
      if (tag==='canvas') el.getContext=()=>({drawImage:src=>{assert.equal(src,canvas);canvas.copies++}})
      return el
    }
  }
  Object.defineProperty(canvas,'clientHeight',{get:()=>parseFloat(canvas.style.height)||overlay.clientHeight})
  const bounds=small?{left:8,right:8,top:108,bottom:96}:{left:18,right:68,top:85,bottom:96}
  const listeners=new Map(),timers=new Map(),frames=new Map(),views=[],clicked=[],calls=[],failures=[]
  const scene={status:'source-limited',coverage:{current:coverage}}
  const fovUpdates=[],viewUpdates=[],animations=[]
  let sequence=0,view,options,fov
  const viewer={
    on:(k,fn)=>listeners.set(k,fn),off:(k,fn)=>{ if (listeners.get(k)===fn) listeners.delete(k) },
    camera:{getView:()=>view,stopMotion(){},
      setView:(next,opts)=>{
        viewUpdates.push(next)
        view=next
        if (!view.fixedPosition) fov=options.verticalFovRadians
        if (opts?.animate) animations.push(opts.durationMs)
      },
      orbitBy:delta=>{
        view.headingDegrees+=delta.headingDegrees
        if (view.position) view.pitchDegrees+=delta.tiltDegrees
      }},
    interaction:{cancel(){},setOptions(options){this.options=options}},
    getStatus:()=>({scene,renderer:viewer.renderer,imageryId:'bing-aerial'}),
    project:xyz=>{calls.push(xyz);return project(view,canvas,xyz,Math.tan(fov/2))},
    pause:()=>{viewer.paused=true},resume:()=>{viewer.paused=false},
    retryFailed:()=>{viewer.retried=true}
  }
  if (native) Object.assign(viewer.camera,{
    getVerticalFovRadians:()=>fov,
    setVerticalFovRadians:radians=>{
      assert.equal(view.fixedPosition,true)
      assert.ok(radians>0 && radians<Math.PI)
      fovUpdates.push(radians)
      fov=radians
    }
  })
  const horizontal=()=>360/Math.PI*Math.atan(Math.tan(fov/2)*
    (canvas.width||canvas.clientWidth)/(canvas.height||canvas.clientHeight))
  const globe={imageryId:'bing-aerial',async create(opts) {
    if (buffer) {
      const attrs={alpha:false,depth:true,antialias:false}
      assert.ok(canvas.getContext('webgl2',attrs) || canvas.getContext('webgl',attrs))
    }
    options=opts
    fov=opts.verticalFovRadians
    view=opts.initialView
    return viewer
  }}
  function paint() {
    const next=[...frames.values()]
    frames.clear()
    next.forEach(fn=>fn())
  }
  runInNewContext(source,{window,document,SkylineModel,AbortController,ShowcaseGlobe:globe,ResizeObserver:class {observe(){} disconnect(){}},
    requestAnimationFrame:fn=>{ frames.set(++sequence,fn);return sequence },
    cancelAnimationFrame:id=>frames.delete(id),
    setTimeout:fn=>{ timers.set(++sequence,fn);return sequence },clearTimeout:id=>timers.delete(id)})
  const loaded=window.SkylineMap.create({data,canvas,photo,compare,overlay,signal:controller.signal,insets:()=>bounds,
    stationId:'gaoersi',peakId:'gongga',eye:60,overview,label:p=>english?p.en:p.name,onPeak:id=>clicked.push(id),
    onView:view=>views.push(view),onImageryFailure:(missing,notice)=>failures.push([missing,notice])})
  await new Promise(resolve=>setImmediate(resolve))
  paint()
  const pins=()=>overlay.children.slice(1).filter(p=>!p.hidden)
  return {loaded,paint,controller,overlay,canvas,photo,viewer,document,scene,options,bounds,pins,
    clicked,calls,views,listeners,timers,frames,failures,horizontal,fovUpdates,viewUpdates,animations}
}

function checkLabels({pins,bounds,overlay},count) {
  assert.equal(pins().length,count,pins().map(p=>p.textContent).join(', '))
  const rects=[]
  for (const p of pins()) {
    const [x,y,degrees]=p.style.transform.match(/[0-9.]+/g).map(Number)
    const a=degrees*Math.PI/180,c=Math.cos(a),s=Math.sin(a),h=p.offsetHeight,w=p.offsetWidth
    assert.ok(x-h*s/2>=bounds.left-.01 && y+h/2-w*s-h*c/2>=bounds.top-.01 &&
      x+w*c+h*s/2<=overlay.clientWidth-bounds.right+.01 &&
      y+h/2+h*c/2<=overlay.clientHeight-bounds.bottom+.01,p.textContent)
    // Unrotate the coordinates before checking disjoint label rectangles.
    const u=x*c-y*s,v=x*s+y*c
    for (const old of rects) assert.ok(u>=old.right || v>=old.bottom || u+w<=old.u || v+h<=old.v,
      'overlapping '+p.textContent)
    rects.push({u,v,right:u+w,bottom:v+h})
  }
}

test('six peaks, reference altitudes, fixed-eye navigation, framing and ridge toggle',async ()=>{
  const app=await setup(),map=await app.loaded
  const {viewer,views,paint,canvas,overlay}=app
  const view=viewer.camera.getView(),station=data.stations[0]
  assert.equal(view.schema,'terra.eye-view.v1')
  assert.equal(app.options.initialView.fixedPosition,true)
  assert.equal(view.fixedPosition,true)
  assert.deepEqual(Object.values(view.position),[...station.center,station.sdkHeight+60])
  assert.equal(view.headingDegrees,130.73)
  checkLabels(app,6)
  const ridge=overlay.children[0].children[1]
  assert.ok(ridge.attributes.d.startsWith('M'))
  assert.equal(app.pins().at(-1).children[0].textContent,'7508.9 m')
  app.pins()[1].dispatchEvent(new Event('click'))
  assert.deepEqual(app.clicked,['edgar'])
  map.rotate(230,-view.pitchDegrees)
  paint()
  assert.ok(Math.abs(views.at(-1).heading-.73)<1e-8)
  assert.equal(app.pins().length,0)
  assert.ok(ridge.attributes.d.length>100)
  map.setOutline(false)
  paint()
  assert.equal(ridge.attributes.d,'')
  canvas.dispatchEvent(Object.assign(new Event('keydown'),{key:'ArrowLeft'}))
  paint()
  assert.ok(Math.abs(views.at(-1).heading-.73)<1e-8)
  assert.equal(viewer.interaction.options.rotateEnabled,false)
  assert.equal(viewer.interaction.options.mode,'look')
  assert.equal(view.position.heightMeters,station.sdkHeight+60)
  map.reset()
  paint()
  checkLabels(app,6)
  assert.equal(app.fovUpdates.length,1)
  assert.ok(Math.abs(app.horizontal()-20.26)<1e-8)
  map.set({lens:'wide'})
  paint()
  assert.equal(canvas.clientHeight,overlay.clientHeight)
  assert.ok(Math.abs(app.horizontal()-44)<1e-8)
  assert.equal(viewer.camera.getView().headingDegrees,131.968)
  map.set({stationId:'gaoersi',lens:'wide',peakId:'jiazi',aim:true})
  paint()
  assert.deepEqual(app.animations,[300])
  assert.equal(app.fovUpdates.length,2)
  map.set({stationId:'gaoersi',lens:'wide',eye:30,peakId:'edgar',aim:true})
  paint()
  assert.deepEqual(app.animations,[300],'height changes require an explicit new fixed position')
  map.set({lens:'detail',eye:30,peakId:'edgar',aim:true})
  paint()
  assert.equal(canvas.clientHeight,overlay.clientHeight)
  assert.ok(Math.abs(app.horizontal()-12)<1e-8)
  assert.equal(viewer.camera.getView().position.heightMeters,station.sdkHeight+30)
  assert.equal(viewer.camera.getView().headingDegrees,SkylineModel.sight(data,'gaoersi','edgar',30).bearing)
  assert.equal(app.pins().find(p=>p.attributes['aria-pressed']==='true').dataset.id,'edgar')
  app.controller.abort()
})

test('the default photo starts at the calibrated view and uses the lookout imagery settings',async ()=>{
  const app=await setup({compare:true}),map=await app.loaded
  const {options,canvas,viewer,fovUpdates}=app
  assert.equal(options.initialView.headingDegrees,130.73)
  assert.equal(viewer.camera.getView().headingDegrees,130.73)
  assert.equal(canvas.inert,true)
  assert.equal(fovUpdates.length,1)
  assert.equal(options.maxDpr,1.5)
  assert.equal(options.imageryPixelError,1.25)
  assert.equal(options.terrainPixelError,1.25)
  assert.equal(options.atmosphere.sunAzimuthDegrees,285)
  map.set({compare:false})
  app.paint()
  assert.equal(canvas.inert,false)
  assert.ok(Math.abs(app.horizontal()-20.26)<1e-8)
  app.controller.abort()
})

function annotations(overlay) {
  return {
    labels:overlay.children.slice(1).map(el=>[el.hidden,el.style.transform]),
    paths:overlay.children[0].children.map(el=>({...el.attributes}))
  }
}

test('toggling the Gaoersi photograph preserves every label, leader and camera coordinate',async ()=>{
  for (const native of [true,false]) for (const compare of [true,false]) {
    const app=await setup({native,compare}),map=await app.loaded
    const {canvas,overlay,viewer,photo,bounds,paint,calls,fovUpdates,viewUpdates}=app
    for (const [w,h] of [[1366,860],[390,556],[1440,300]]) {
      overlay.clientWidth=canvas.clientWidth=w
      overlay.clientHeight=h
      map.refresh()
      paint()
      const pose=viewer.camera.getView(),fov=app.horizontal(),width=photo.style.width
      const original=annotations(overlay)
      assert.equal(pose.headingDegrees,130.73)
      assert.ok(Math.abs(fov-20.26)<.02)
      calls.length=fovUpdates.length=viewUpdates.length=0
      for (const active of [!compare,compare,!compare,compare]) {
        bounds.top=active?132:85
        bounds.right=active?8:68
        map.set({compare:active})
        paint()
        assert.equal(canvas.inert,active)
        assert.equal(viewer.camera.getView(),pose)
        assert.equal(app.horizontal(),fov)
        assert.equal(photo.style.width,width)
        assert.deepEqual(annotations(overlay),original)
        assert.deepEqual([viewUpdates.length,fovUpdates.length,calls.length],[0,0,0])
      }
    }
    app.controller.abort()
  }
})

test('terrain preservation keeps SDK context options and WebGL 1 fallback scoped to viewer creation',async ()=>{
  for (const buffer of [true,'webgl']) {
    const app=await setup({buffer}),map=await app.loaded
    const {canvas}=app
    const attrs={alpha:false,depth:true,antialias:false,preserveDrawingBuffer:true}
    const expected=[['webgl2',attrs]]
    if (buffer==='webgl') expected.push(['webgl',attrs])
    assert.deepEqual(canvas.requests,expected)
    assert.equal(canvas.getContext,canvas.original)
    map.rotate(5)
    assert.equal(canvas.copies,1)
    app.controller.abort()
  }
})

test('one terrain frame and its annotations bridge rapid turns and lens changes until coverage',async ()=>{
  const app=await setup({buffer:true,compare:true}),map=await app.loaded
  const {canvas,overlay,scene,paint,listeners,timers,views}=app
  const original=annotations(overlay),heading=views.at(-1).heading
  map.set({compare:false})
  assert.equal(canvas.copies,0)
  map.rotate(5)
  scene.coverage.current=false
  paint()
  const still=canvas.still
  assert.deepEqual([still.width,still.height],[canvas.width,canvas.height])
  for (const change of [()=>map.rotate(-5),()=>map.set({lens:'wide'}),()=>map.rotate(5)]) {
    change()
    paint()
    assert.equal(canvas.copies,1)
    assert.equal(canvas.still,still)
    assert.equal(timers.size,1)
    assert.equal(views.at(-1).heading,heading)
    assert.deepEqual(annotations(overlay),original)
  }
  scene.coverage.current=true
  listeners.get('statechange')()
  paint()
  assert.equal(canvas.still,undefined)
  assert.equal(still.width+still.height+timers.size,0)
  assert.equal(canvas.attributes['aria-busy'],undefined)
  assert.notDeepEqual(annotations(overlay),original)
  assert.ok(Math.abs(views.at(-1).heading-136.968)<1e-8)
  app.controller.abort()
})

test('a pending terrain handoff is discarded when interrupted, resized, expired or destroyed',async ()=>{
  for (const interrupt of ['drag','resize','photo','overview','station','hide','timeout','failed','abort']) {
    const app=await setup({buffer:true}),map=await app.loaded
    const {canvas,scene,options,timers,document,controller}=app
    map.rotate(-5)
    scene.coverage.current=false
    app.paint()
    assert.ok(canvas.still)
    if (interrupt==='drag') options.onStart()
    if (interrupt==='resize') map.refresh()
    if (interrupt==='photo') map.set({compare:true})
    if (interrupt==='overview') map.set({overview:true})
    if (interrupt==='station') map.set({stationId:'yaha'})
    if (interrupt==='hide') {
      document.hidden=true
      document.dispatchEvent(new Event('visibilitychange'))
    }
    if (interrupt==='timeout') for (const timer of timers.values()) timer()
    if (interrupt==='failed') {scene.status='failed';app.listeners.get('statechange')()}
    if (interrupt==='abort') controller.abort()
    app.paint()
    assert.equal(canvas.still,undefined,interrupt)
    assert.equal(timers.size,0,interrupt)
    controller.abort()
  }
})

test('photo matching preserves focal length, locks the view and restores a manual orientation',async ()=>{
  for (const native of [true,false]) {
    const app=await setup({native}),map=await app.loaded
    const {overlay,canvas,photo,viewer,paint,horizontal}=app
    map.set({lens:'detail',eye:90})
    map.rotate(-6,1)
    const original=viewer.camera.getView()
    map.set({compare:true,eye:60})
    for (const [w,h] of [[1366,626],[1366,860],[390,556],[390,844]]) {
      overlay.clientWidth=canvas.clientWidth=w
      overlay.clientHeight=h
      map.refresh()
      map.rotate(5,1)
      paint()
      const view=viewer.camera.getView()
      assert.equal(canvas.inert,true)
      assert.equal(view.headingDegrees,130.73)
      assert.equal(view.pitchDegrees,2.99)
      assert.equal(view.position.heightMeters,data.stations[0].sdkHeight+60)
      const fov=2*Math.atan(Math.tan(25.43*Math.PI/360)*w/parseFloat(photo.style.width))*180/Math.PI
      assert.ok(Math.abs(horizontal()-fov)<.02)
      assert.equal(photo.dataset.fade,String(h>w))
      assert.equal(app.pins().length,6)
    }
    map.set({compare:false,eye:90})
    paint()
    assert.equal(canvas.inert,false)
    assert.deepEqual(viewer.camera.getView(),original)
    assert.ok(Math.abs(horizontal()-12)<.02)
    map.set({stationId:'yaha',compare:true,lens:'group'})
    assert.equal(canvas.inert,false)
    assert.ok(Math.abs(horizontal()-55)<.06)
    app.controller.abort()
  }
})

test('overview fits both stations and station-specific peaks in both languages',async ()=>{
  for (const small of [false,true]) for (const english of [false,true]) {
    const app=await setup({small,english}),map=await app.loaded
    for (const station of data.stations) {
      map.set({stationId:station.id,overview:true})
      app.paint()
      const view=app.viewer.camera.getView()
      assert.equal(view.schema,'terra.view-state.v2')
      assert.equal(app.viewer.camera.getVerticalFovRadians(),app.options.verticalFovRadians)
      assert.equal(view.tiltDegrees,0)
      assert.ok(app.overlay.children[0].children[0].attributes.d.startsWith('M'))
      assert.equal(app.overlay.children[0].children[1].attributes.d,'')
      checkLabels(app,station.peaks.length+1)
      map.set({overview:false})
      app.paint()
      assert.equal(app.viewer.camera.getView().position.heightMeters,station.sdkHeight+60)
      assert.ok(Math.abs(app.horizontal()-(station.id==='gaoersi'?20.26:55))<1e-8)
      checkLabels(app,station.peaks.length)
    }
    app.controller.abort()
  }
})

test('overview links, station changes and resizing preserve the chosen lens and manual orientation',async ()=>{
  const app=await setup({overview:true}),map=await app.loaded
  const {canvas,overlay,viewer,paint,horizontal,fovUpdates}=app
  assert.equal(fovUpdates.length,0)
  map.set({overview:false,stationId:'yaha',lens:'wide'})
  paint()
  assert.ok(Math.abs(horizontal()-82)<1e-8)
  map.rotate(7,2)
  const {headingDegrees,pitchDegrees}=viewer.camera.getView()
  canvas.clientWidth=overlay.clientWidth=390
  overlay.clientHeight=680
  map.refresh()
  paint()
  assert.ok(Math.abs(horizontal()-82)<1e-8)
  assert.equal(viewer.camera.getView().headingDegrees,headingDegrees)
  assert.equal(viewer.camera.getView().pitchDegrees,pitchDegrees)
  assert.equal(viewer.camera.getView().fixedPosition,true)
  assert.ok(viewer.camera.getVerticalFovRadians()>Math.PI/2)
  // Texture or framebuffer budgets can round or cap the actual dimensions.
  canvas.width=320
  canvas.height=540
  map.refresh()
  paint()
  assert.ok(Math.abs(horizontal()-82)<1e-8)
  assert.equal(fovUpdates.length,3)
  map.set({lens:'detail'})
  paint()
  assert.ok(Math.abs(horizontal()-24)<1e-8)
  map.set({stationId:'gaoersi'})
  paint()
  assert.ok(Math.abs(horizontal()-12)<1e-8)
  map.set({overview:true})
  map.refresh()
  paint()
  assert.equal(fovUpdates.length,5)
  assert.equal(viewer.camera.getVerticalFovRadians(),app.options.verticalFovRadians)
  app.controller.abort()
})

test('older SDK crop and native lenses keep summit anchors within one CSS pixel',async ()=>{
  const current=await setup(),older=await setup({native:false})
  const a=await current.loaded,b=await older.loaded
  for (const lens of ['wide','group','detail']) {
    for (const [app,map] of [[current,a],[older,b]]) {
      map.set({lens})
      app.paint()
    }
    assert.equal(current.canvas.clientHeight,current.overlay.clientHeight)
    assert.ok(older.canvas.clientHeight>older.overlay.clientHeight)
    // The legacy canvas height is rounded to the nearest CSS pixel.
    const ideal=older.canvas.clientWidth*Math.tan(older.options.verticalFovRadians/2)/
      Math.tan(current.horizontal()*Math.PI/360)
    assert.equal(older.canvas.clientHeight,Math.round(ideal))
    for (let i=0;i<data.peaks.length;i++) {
      const anchor=app=>app.overlay.children[0].children[3+2*i].attributes
      const p=anchor(current),q=anchor(older)
      assert.equal(p.visibility,q.visibility)
      if (p.visibility==='visible') assert.ok(Math.hypot(p.cx-q.cx,p.cy-q.cy)<1)
    }
  }
  b.set({overview:true})
  older.paint()
  assert.equal(older.canvas.clientHeight,older.overlay.clientHeight)
  current.controller.abort()
  older.controller.abort()
})

test('coalesce scrubbing, skip probes during imagery refinement and release the viewer',async ()=>{
  const app=await setup(),map=await app.loaded
  const {frames,listeners,scene,paint,document,calls,viewer}=app
  const cursor=app.overlay.children[0].children.at(-1)
  calls.length=0
  for (let i=0;i<20;i++) {
    listeners.get('statechange')()
    paint()
  }
  assert.equal(calls.length,0)
  map.move(1)
  paint()
  assert.equal(calls.length,0,'profile cursor is hidden at eye level')
  map.set({overview:true})
  paint()
  calls.length=0
  map.move(1)
  map.move(3)
  assert.equal(frames.size,1)
  paint()
  assert.equal(calls.length,1)
  assert.equal(cursor.attributes.visibility,'visible')
  map.move(null)
  paint()
  assert.equal(cursor.attributes.visibility,'hidden')
  scene.limitationReasons=['image-failure']
  listeners.get('statechange')()
  paint()
  assert.deepEqual(app.failures,[[false,''],[true,'missing']])
  scene.limitationReasons=['imagery-source-data']
  viewer.renderer={quality:{covered:true,missingCount:0,targetMet:false}}
  listeners.get('statechange')()
  paint()
  assert.deepEqual(app.failures.at(-1),[true,'coarse'])
  map.retry()
  assert.ok(viewer.retried)
  document.hidden=true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(frames.size,0)
  assert.ok(viewer.paused)
  document.hidden=false
  document.dispatchEvent(new Event('visibilitychange'))
  assert.ok(!viewer.paused)
  app.controller.abort()
  assert.ok(app.options.signal.aborted)
  assert.equal(app.overlay.children.length+listeners.size+frames.size+app.timers.size,0)
  const stalled=await setup({coverage:false})
  for (const fn of stalled.timers.values()) fn()
  await assert.rejects(stalled.loaded,/timed out/)
  assert.ok(stalled.options.signal.aborted)
})
