'use strict'

const assert=require('node:assert/strict')
const test=require('node:test')
const {capture,settled}=require('../apps/site/demo/poster/capture')
const {fit,designs,qrModuleSize}=require('../apps/site/demo/poster/compose')
const {matrix}=require('../apps/site/demo/poster/qr')

test('panorama and story preserve dense camera links when shared at 720 pixels wide',()=>{
  for (const layer of ['blue-marble','none','bing-aerial']) {
    const modules=matrix('https://example.test/demo/globe/?terrain=glo90&imagery='+layer+
      '#camera=116.4074000,39.9042000,0.0000,48122798.3110,0.0000,0.0000').length
    for(const [style,limit] of [[1,455],[3,244]]) {
      const unit=qrModuleSize(style,modules)
      assert.ok(Number.isInteger(unit) && unit*720/designs[style][3]>=2.5)
      assert.ok((modules+8)*unit<=limit)
    }
  }
  assert.equal(qrModuleSize(1,matrix('https://example.test/showcase/skyline/').length),6)
})

function status() {
  return {imageryId:'bing-aerial',requestedImageryId:'bing-aerial',
    view:{headingDegrees:21},viewport:{width:360,height:810},
    scene:{ready:true,settled:true,waitingReasons:[],limitationReasons:[],coverage:{current:true,available:true},
      revisions:{desired:2,prepared:2,presented:2,model:41},camera:{mode:'idle'},imagery:{}}}
}

test('poster waits for the current cut, motion, imagery and submission',()=>{
  const s=status()
  assert.ok(settled(s,true))
  for(const change of [{paused:true},{requestedImageryId:'blue-marble'}]) {
    assert.equal(settled({...s,...change},true),false)
  }
  for(const change of [{settled:false},{error:'failed'},{waitingReasons:['gpu-completion']},
    {camera:{mode:'orbiting'}},{coverage:{current:false,available:true}},{coverage:{current:true,available:false}},
    {imagery:{coherence:{coherent:false}}}]) {
    assert.equal(settled({...s,scene:{...s.scene,...change}},true),false)
  }
  Object.assign(s.scene,{ready:false,limitationReasons:['image-failure']})
  assert.equal(settled(s,true),false)
  assert.ok(settled(s,false))
  s.scene.limitationReasons=['source-level']
  assert.ok(settled(s,true))
  s.scene.limitationReasons.push('terrain-budget')
  assert.equal(settled(s,true),false)
})

test('changes and Gongga handoff restart the stability window, cancellation restores the shader',async t=>{
  let next
  const frames=[]
  const s=status()
  const viewer={getStatus:()=>s,getState:()=>({renderer:{mode:'texture'}}),
    debug:{setRendering:({mode})=>frames.push(mode)},
    diagnostics:{snapshot:()=>({frameCoordinator:{submit:{count:11}}})}}
  const controller=new AbortController()
  const original=new Map()
  for(const [name,value] of Object.entries({
    document:Object.assign(new EventTarget(),{hidden:false,querySelector:()=>null,getElementById:()=>null}),
    requestAnimationFrame:fn=>{next=fn;return 1},cancelAnimationFrame:()=>{next=null}
  })) {
    original.set(name,globalThis[name])
    globalThis[name]=value
  }
  t.after(()=>{
    controller.abort()
    for(const [name,old] of original) {
      if (old===undefined) delete globalThis[name]
      else globalThis[name]=old
    }
  })
  let busy='true'
  const canvas={width:720,height:1620,getAttribute:()=>busy,getBoundingClientRect:()=>s.viewport}
  const result=capture({canvas,viewer,signal:controller.signal,texture:false})
  next(0)
  next(600)
  busy=null
  next(620)
  next(900)
  s.view.headingDegrees++
  next(1050)
  next(1260)
  s.scene.revisions.model++
  next(1530)
  next(1830)
  document.dispatchEvent(new Event('visibilitychange'))
  next(3600)
  assert.deepEqual(frames,[])
  next(4020)
  assert.deepEqual(frames,['height'])
  controller.abort()
  await assert.rejects(result,{name:'AbortError'})
  assert.deepEqual(frames,['height','texture'])
  assert.equal(next,null)
})

test('five poster formats contain the whole map at its native aspect ratio',()=>{
  assert.equal(designs.length,5)
  for (const [,,,w,h] of designs) for(const [a,b] of [[390,844],[1360,768],[844,390],[300,300]]) {
    const [x,y,width,height]=fit(a,b,0,0,w,h)
    assert.ok(x>=-1e-8 && y>=-1e-8 && width+x<=w+1e-8 && height+y<=h+1e-8)
    assert.ok(Math.abs(width/height-a/b)<1e-8)
    assert.ok(Math.abs(width-w)<1e-8 || Math.abs(height-h)<1e-8)
  }
})

test('local QR encoder handles canonical case URLs and globe camera fragments',()=>{
  for(const href of ['https://example.test/showcase/skyline/',
    'https://example.test/demo/globe/?terrain=glo90&imagery=bing-aerial#camera=101.4091037,30.0447737,3400.0110,24500.3900,130.7300,80.0000']){
    const q=matrix(href)
    assert.ok(q.length>=21 && (q.length-17)%4===0)
    assert.ok(q.every(row=>row.length===q.length && row.every(bit=>typeof bit==='boolean')))
    for (const [x,y] of [[0,0],[q.length-7,0],[0,q.length-7]]) {
      assert.ok(q[y].slice(x,x+7).every(Boolean))
      assert.deepEqual(q[y+2].slice(x,x+7),[true,false,true,true,true,false,true])
    }
  }
})
