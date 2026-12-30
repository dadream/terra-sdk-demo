'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createTrailImagery,createTrailStartup} = require('../apps/site/showcase/taishan/imagery')

const degraded = {
  status:'degraded',settled:true,coverage:{available:true},camera:{mode:'idle'},
  limitationReasons:['image-failure']
}
const healthy = {status:'ready',settled:true,limitationReasons:[]}

test('startup uses visible imagery while the final plan is pending and limits diagnostics reads',()=>{
  const canStart = createTrailStartup()
  const scene = {coverage:{available:true,current:true},imagery:{}}
  let reads = 0, level = 8
  const viewer = {diagnostics:{snapshot() { reads++; return {imagery:{maximumBoundLevel:level}} }}}
  assert.equal(canStart(viewer,scene,false,0),false)
  level = 11
  assert.equal(canStart(viewer,scene,false,200),false)
  assert.equal(reads,1)
  assert.equal(canStart(viewer,scene,false,250),true)
  assert.equal(reads,2)
  assert.equal(canStart(viewer,{...scene,ready:true},false,300),true)
  assert.equal(reads,2)
  for (const coverage of [{available:false,current:true},{available:true,current:false}]) {
    assert.equal(canStart(viewer,{...scene,coverage},false,45000,true),false)
  }
  level = null
  assert.equal(canStart(viewer,scene,false,45000,true),false)
  level = 9
  assert.equal(canStart(viewer,scene,false,45000,true),true)
})

function setup(t) {
  t.mock.timers.enable({apis:['setTimeout']})
  const life = new AbortController()
  t.after(()=>life.abort())
  const page = Object.assign(new EventTarget(),{hidden:false})
  const notice = {hidden:true}
  const button = Object.assign(new EventTarget(),{ownerDocument:page,disabled:false})
  const state = {scene:healthy,retries:0}
  const viewer = {getStatus:()=>state,retryFailed(){state.retries++}}
  const update = createTrailImagery({viewer,notice,button,signal:life.signal,
    schedule:()=>update(state.scene)})
  return {state,notice,button,life,
    frame(scene) { state.scene=scene; return update(scene) },
    click() { button.dispatchEvent(new Event('click')) },
    hide(hidden) { page.hidden=hidden; page.dispatchEvent(new Event('visibilitychange')) },
    tick:ms=>t.mock.timers.tick(ms)}
}

test('only stable imagery errors retry, once per delay and twice per viewer',t=>{
  const {frame,tick,state,notice,click} = setup(t)
  assert.equal(frame({status:'failed',error:'terrain failed'}),false)
  assert.equal(frame({...degraded,limitationReasons:['imagery-budget']}),false)
  assert.ok(notice.hidden)
  for (const scene of [{...degraded,settled:false},{...degraded,camera:{mode:'route-playing'}}]) {
    assert.ok(frame(scene))
    assert.ok(!notice.hidden)
    tick(30000)
    assert.equal(state.retries,0)
  }
  frame(degraded)
  tick(2999)
  frame(degraded)
  assert.equal(state.retries,0)
  tick(1)
  assert.equal(state.retries,1)
  tick(8999)
  assert.equal(state.retries,1)
  tick(1)
  assert.equal(state.retries,2)
  frame(healthy)
  assert.ok(notice.hidden)
  frame(degraded)
  tick(60000)
  assert.equal(state.retries,2)
  click()
  assert.equal(state.retries,3)
})

test('a stopped route can recover missing tiles without retrying on every brief hold',t=>{
  const {frame,tick,state} = setup(t)
  const paused = {...degraded,camera:{mode:'route-playing',paused:true}}
  frame(paused)
  tick(250)
  frame({...paused,camera:{mode:'route-playing',paused:false}})
  tick(3100)
  assert.equal(state.retries,0)
  frame(paused)
  tick(3000)
  assert.equal(state.retries,1)
})

test('missing roots can retry before coverage or settlement, with a manual cooldown',t=>{
  const {frame,tick,state,notice,button,click} = setup(t)
  assert.ok(frame({...degraded,status:'failed',error:'Root imagery HTTP 429',
    coverage:{available:false},settled:false}))
  tick(3000)
  assert.equal(state.retries,1)
  assert.ok(button.disabled)
  click()
  assert.equal(state.retries,1)
  tick(1500)
  frame({...degraded,limitationReasons:['imagery-source-data']})
  click()
  click()
  assert.equal(state.retries,2)
  tick(30000)
  assert.equal(state.retries,2)
  assert.ok(!button.disabled)
  assert.ok(!notice.hidden)
  frame(healthy)
  assert.ok(notice.hidden)
})

test('deferred retries recheck the scene, pause in background and stop on abort',t=>{
  const {frame,tick,state,notice,button,click,hide,life} = setup(t)
  frame(degraded)
  state.scene = healthy
  tick(3000)
  assert.ok(notice.hidden)
  frame(degraded)
  tick(2900)
  hide(true)
  click()
  tick(30000)
  assert.equal(state.retries,0)
  hide(false)
  tick(3000)
  assert.equal(state.retries,1)
  life.abort()
  assert.ok(notice.hidden)
  assert.ok(!button.disabled)
  click()
  hide(false)
  tick(60000)
  assert.equal(state.retries,1)
})
