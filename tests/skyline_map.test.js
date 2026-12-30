'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const SkylineModel=require('../apps/site/showcase/skyline/model')
const data=SkylineModel.load(require('../apps/site/showcase/skyline/tai.json'))
const source=readFileSync(require.resolve('../apps/site/showcase/skyline/map'),'utf8')

class Element extends EventTarget {
  attributes={}
  style={}
  dataset={}
  children=[]
  setAttribute(name,value) { this.attributes[name]=String(value) }
  replaceChildren(...els) { this.children=els }
  append(...els) { this.children.push(...els) }
  get offsetWidth() { return 22+this.textContent.length*(/^[A-Z]/.test(this.textContent)?7:13) }
  get offsetHeight() { return 29 }
}

// Local tangent approximation to exercise both SDK projection modes. Geometry
// and labels are real, with no WebGL renderer or remote tile requests.
function project(view,{clientWidth:w,clientHeight:h},[lon,lat,z]) {
  const rad=Math.PI/180
  const origin=view.position || view.target
  const x=(lon-origin.longitudeDegrees)*111195*Math.cos(lat*rad)
  const y=(lat-origin.latitudeDegrees)*111195
  const dz=z-origin.heightMeters
  const yaw=view.headingDegrees*rad,pitch=(view.pitchDegrees??-90)*rad
  const ahead=x*Math.sin(yaw)+y*Math.cos(yaw)
  const right=x*Math.cos(yaw)-y*Math.sin(yaw)
  const up=dz*Math.cos(pitch)-ahead*Math.sin(pitch)
  const depth=ahead*Math.cos(pitch)+dz*Math.sin(pitch)+(view.rangeMeters||0)
  const scale=h/(2*Math.tan(15*rad)*depth)
  const px=w/2+right*scale,py=h/2-up*scale
  return {x:px,y:py,visible:depth>0 && px>=0 && px<w && py>=0 && py<h}
}

async function setup({small=false,english=false,coverage=true}={}) {
  const controller=new AbortController(),overlay=new Element(),window={}
  const document=Object.assign(new Element(),{documentElement:new Element(),
    createElement:()=>new Element(),createElementNS:()=>new Element()})
  const canvas=Object.assign(new Element(),{clientWidth:small?390:1366,clientHeight:small?580:553})
  const bounds=small?{left:12,right:50,top:156,bottom:60}:{left:12,right:82,top:125,bottom:40}
  const listeners=new Map(),timers=new Map(),frames=new Map(),views=[],clicked=[],calls=[],failures=[]
  const scene={status:'source-limited',coverage:{current:coverage}}
  let sequence=0,view,options
  const viewer={
    on:(k,fn)=>listeners.set(k,fn),off:(k,fn)=>{ if (listeners.get(k)===fn) listeners.delete(k) },
    camera:{getView:()=>view,setView:next=>{view=next},stopMotion(){},
      orbitBy:delta=>{
        view.headingDegrees+=delta.headingDegrees
        if (view.position) view.pitchDegrees+=delta.tiltDegrees
      }},
    interaction:{cancel(){}},
    getStatus:()=>({scene,imageryId:'bing-aerial'}),
    project:xyz=>{calls.push(xyz);return project(view,canvas,xyz)},
    pause:()=>{viewer.paused=true},resume:()=>{viewer.paused=false},
    retryFailed:()=>{viewer.retried=true}
  }
  const globe={imageryId:'bing-aerial',async create(opts) {
    options=opts
    view=opts.initialView
    return viewer
  }}
  function paint() {
    const next=[...frames.values()]
    frames.clear()
    next.forEach(fn=>fn())
  }
  runInNewContext(source,{window,document,SkylineModel,AbortController,ShowcaseGlobe:globe,
    requestAnimationFrame:fn=>{ frames.set(++sequence,fn);return sequence },
    cancelAnimationFrame:id=>frames.delete(id),
    setTimeout:fn=>{ timers.set(++sequence,fn);return sequence },clearTimeout:id=>timers.delete(id)})
  const loaded=window.SkylineMap.create({data,canvas,overlay,signal:controller.signal,insets:()=>bounds,
    stationId:'zhanlu',peakId:'yuhuang',eye:90,label:p=>english?p.en:p.name,onPeak:id=>clicked.push(id),
    onView:view=>views.push(view),onImageryFailure:missing=>failures.push(missing)})
  await new Promise(resolve=>setImmediate(resolve))
  paint()
  const pins=()=>overlay.children.slice(1).filter(p=>!p.hidden)
  return {loaded,paint,controller,overlay,canvas,viewer,document,scene,options,bounds,pins,
    clicked,calls,views,listeners,timers,frames,failures}
}

function checkLabels({pins,bounds,canvas},count) {
  assert.equal(pins().length,count,pins().map(p=>p.textContent).join(', '))
  const rects=[]
  for (const p of pins()) {
    const [x,y]=p.style.transform.match(/[\d.]+/g).map(Number)
    const right=x+p.offsetWidth,bottom=y+p.offsetHeight
    assert.ok(x>=bounds.left && y>=bounds.top && right<=canvas.clientWidth-bounds.right &&
      bottom<=canvas.clientHeight-bounds.bottom,p.textContent)
    for (const old of rects) assert.ok(x>=old.right || y>=old.bottom || right<=old.x || bottom<=old.y,
      'overlapping '+p.textContent)
    rects.push({x,y,right,bottom})
  }
}

test('fixed eye follows the selected sample, supports heading wrap, keyboard and reset',async ()=>{
  const app=await setup(),map=await app.loaded
  const {viewer,views,paint,canvas}=app
  const view=viewer.camera.getView(),path=SkylineModel.sight(data,'zhanlu','yuhuang',90)
  assert.equal(view.schema,'terra.eye-view.v1')
  assert.deepEqual(Object.values(view.position),[...path.station.center,path.station.h+90])
  assert.equal(view.headingDegrees,path.bearing)
  assert.equal(view.pitchDegrees,path.elevation)
  checkLabels(app,3)
  app.pins()[1].dispatchEvent(new Event('click'))
  assert.deepEqual(app.clicked,['riguan'])
  map.rotate(90,5)
  paint()
  assert.ok(Math.abs(views.at(-1).heading-(path.bearing+90)%360)<1e-8)
  assert.equal(views.at(-1).pitch,path.elevation+5)
  assert.equal(app.pins().length,0)
  canvas.dispatchEvent(Object.assign(new Event('keydown'),{key:'ArrowLeft'}))
  paint()
  assert.ok(Math.abs(views.at(-1).heading-(path.bearing+87)%360)<1e-8)
  assert.equal(view.position.heightMeters,path.station.h+90)
  map.reset()
  paint()
  checkLabels(app,3)
  map.set({eye:2,peakId:'riguan'})
  paint()
  assert.equal(viewer.camera.getView().position.heightMeters,path.station.h+2)
  assert.equal(app.pins().find(p=>p.attributes['aria-pressed']==='true').dataset.id,'riguan')
  assert.ok(app.pins().every(p=>p.dataset.blocked==='true'))
  app.controller.abort()
})

test('overview fits all four places and separates tightly grouped peaks at distant stations',async ()=>{
  for (const small of [false,true]) for (const english of [false,true]) {
    const app=await setup({small,english}),map=await app.loaded
    for (const station of data.stations) {
      map.set({stationId:station.id,overview:true})
      app.paint()
      const view=app.viewer.camera.getView()
      assert.equal(view.schema,'terra.view-state.v2')
      assert.equal(view.tiltDegrees,0)
      assert.ok(app.overlay.children[0].children[0].attributes.d.startsWith('M'))
      checkLabels(app,4)
      map.set({overview:false})
      app.paint()
      assert.equal(app.viewer.camera.getView().position.heightMeters,station.h+90)
      if (!small || station.id!=='zhanlu') checkLabels(app,3)
      else assert.ok(app.pins().some(p=>p.dataset.id==='yuhuang'))
    }
    app.controller.abort()
  }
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
  assert.deepEqual(app.failures,[false,true])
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
