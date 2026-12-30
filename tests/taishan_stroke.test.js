'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')

const source = readFileSync(require.resolve('../apps/site/showcase/taishan/stroke'),'utf8')

function setup(t) {
  t.mock.timers.enable({apis:['setTimeout']})
  const life = new AbortController()
  t.after(()=>life.abort())
  const frames = new Map(), document = {hidden:false}
  let id = 0
  const create = runInNewContext(source+'\ncreateTrailStroke',{
    document,setTimeout,clearTimeout,
    requestAnimationFrame(fn) { frames.set(++id,fn); return id },
    cancelAnimationFrame(key) { frames.delete(key) }
  })
  const picks = [], projected = [], blocked = new Set()
  const point = s=>[117+s/100000,36]
  const label = (id,x)=>({s:id,screen:{x,y:20},xyz:[...point(x),250]})
  const trail = {at:s=>({coordinate:point(s),h:100+s})}
  // One pixel per metre. Neither the middle station nor the section boundaries
  // coincide with a GPX vertex, and all are closer than the probe spacing.
  const data = {
    parts:[{vertices:Array.from({length:11},(_,i)=>[...point(i*10),i*10])}],
    stations:[{s:0},{s:55},{s:100}],sections:[{startS:25,endS:85}]
  }
  const viewer = {
    project([,,h]) {
      const x = h-100
      projected.push(x)
      return {x,y:50,visible:true}
    },
    pickGround({x}) {
      picks.push(x)
      return {source:'rendered-surface',coordinate:point(blocked.has(x)?x+500:x)}
    }
  }
  const view = {target:{longitudeDegrees:117,latitudeDegrees:36,heightMeters:150},
    rangeMeters:3000,headingDegrees:0,tiltDegrees:42}
  const scene = {camera:{mode:'idle'},coverage:{current:true},
    revisions:{presented:1,model:1},waitingReasons:[]}
  const path = ()=>({setAttribute(name,value) { this[name]=value }})
  const track = path(), highlight = path()
  const stroke = create({viewer,track,highlight,data,trail,signal:life.signal})
  const done = t.mock.fn()
  function draw(selected=true,labels=[]) {
    stroke.draw(view,scene,120,80,selected,done)
    stroke.labels(labels)
  }
  const tick = ms=>t.mock.timers.tick(ms)
  function paint() {
    const callbacks = [...frames.values()], before = picks.length
    frames.clear()
    for (const fn of callbacks) fn()
    assert.ok(picks.length-before<=1,'at most one GPU depth read per animation frame')
  }
  function settle() {
    tick(1000)
    for (let n=0;frames.size && n<20;n++) paint()
    assert.equal(frames.size,0,'visibility checks must terminate')
  }
  return {life,document,frames,stroke,viewer,view,scene,track,highlight,projected,picks,blocked,draw,done,tick,paint,settle,label}
}

test('flight, playback, continuous drags and stale coverage never read GPU depth',t=>{
  const {view,scene,stroke,picks,draw,tick,paint,settle} = setup(t)
  for (const mode of ['flying','route-playing']) {
    scene.camera.mode = mode
    draw()
    assert.equal(stroke.at(55).x,55)
    settle()
  }
  scene.camera.mode = 'idle'
  for (let i=0;i<10;i++) {
    view.headingDegrees++
    draw()
    tick(50)
    paint()
  }
  scene.waitingReasons = ['interaction']
  draw()
  settle()
  scene.waitingReasons = []
  scene.coverage.current = false
  draw()
  settle()
  assert.deepEqual(picks,[])
  scene.coverage.current = true
  scene.camera = {mode:'route-playing',paused:true}
  // Automatic coverage refreshes do not count as the user pausing.
  stroke.draw(view,scene,120,80,true,undefined,true)
  settle()
  assert.deepEqual(picks,[])
  draw()
  settle()
  assert.ok(picks.length)
})

test('idle checks share nearby probes but sample each anchor and split both paths at a ridge',t=>{
  const {stroke,track,highlight,projected,picks,blocked,draw,done,tick,paint,settle} = setup(t)
  blocked.add(55)
  draw()
  assert.deepEqual(projected,[0,10,20,25,30,40,50,55,60,70,80,85,90,100])
  assert.match(highlight.d,/^M25\.0 .*L55\.0 .*L85\.0 50\.0$/)
  tick(179)
  paint()
  assert.deepEqual(picks,[])
  tick(1)
  assert.deepEqual(picks,[])
  paint()
  assert.deepEqual(picks,[0])
  draw()
  settle()
  assert.deepEqual(picks,[0,25,55,85,100])
  assert.equal(done.mock.callCount(),1)
  assert.equal(stroke.at(55),undefined)
  assert.equal(stroke.at(70),undefined)
  assert.equal(stroke.at(85).x,85)
  for (const path of [track,highlight]) {
    assert.match(path.d,/L50\.0 50\.0M85\.0/)
    assert.doesNotMatch(path.d,/[ML](55|60|70|80)\.0 /)
  }
  const count = projected.length
  draw(false)
  settle()
  assert.equal(highlight.d,'')
  assert.equal(projected.length,count)
  assert.equal(picks.length,5)
})

test('profile interpolation respects both edges of a hidden span without extra ground reads',t=>{
  const {stroke,scene,blocked,picks,draw,settle} = setup(t)
  blocked.add(55)
  draw()
  settle()
  const reads = picks.length
  for (const s of [50.1,54.9,55.1,72,84.9]) assert.equal(stroke.at(s),undefined)
  for (const s of [49,50,85,86]) assert.equal(stroke.at(s).x,s)
  assert.equal(picks.length,reads)
  scene.revisions.model++
  blocked.clear()
  draw()
  settle()
  assert.equal(stroke.at(72).x,72)
})

test('visible landmarks and route probes share one read per frame and separate occlusion IDs',t=>{
  const {stroke,highlight,label,blocked,picks,draw,done,tick,paint,settle} = setup(t)
  const visible = [label('55',56),label('gate',88)]
  blocked.add(56)
  draw(true,visible)
  tick(179)
  paint()
  assert.deepEqual(picks,[])
  tick(1)
  draw(true,visible)
  assert.deepEqual(picks,[])
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,56,88])
  assert.equal(done.mock.callCount(),1)
  assert.ok(stroke.obscured('55'))
  assert.ok(!stroke.obscured('gate'))
  assert.ok(!stroke.obscured(55))
  assert.equal(stroke.at(55).x,55)
  assert.match(highlight.d,/L55\.0 /)
})

test('late labels reuse a settled trail and only newly visible IDs are checked per terrain cut',t=>{
  const {stroke,scene,label,blocked,picks,draw,done,settle} = setup(t)
  const gate = label('gate',12), bridge = label('bridge',32)
  draw(true,[gate])
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,12])
  blocked.add(32)
  draw(true,[gate,bridge])
  draw(true,[bridge])
  settle()
  assert.ok(stroke.obscured('bridge'))
  draw(true,[gate,bridge])
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,12,32])
  assert.equal(done.mock.callCount(),2)
  scene.revisions.model++
  blocked.clear()
  draw(true,[bridge])
  settle()
  assert.equal(picks.filter(x=>x===32).length,2)
  assert.ok(!stroke.obscured('bridge'))
})

test('labels wait for the camera to settle even with the entire trail offscreen',t=>{
  const {viewer,label,draw,tick,paint,picks} = setup(t)
  viewer.project=()=>({visible:false})
  draw(true,[label('village',32)])
  tick(179)
  paint()
  assert.deepEqual(picks,[])
  tick(1)
  paint()
  assert.deepEqual(picks,[32])
})

test('filtering drops outstanding labels and a later expansion can enqueue them again',t=>{
  const {label,draw,settle,picks,blocked,stroke,tick,paint,done,track} = setup(t)
  const gate=label('gate',12), bridge=label('bridge',32)
  blocked.add(55)
  blocked.add(32)
  draw(true,[gate,bridge])
  tick(180)
  for (let i=0;i<6;i++) paint()
  draw(true,[gate])
  // An interruption just before the last label must still publish the route.
  stroke.cancel()
  draw(true,[gate])
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,12])
  assert.doesNotMatch(track.d,/L55\.0 /)
  assert.equal(done.mock.callCount(),1)
  assert.ok(!stroke.obscured('bridge'))
  draw(true,[gate,bridge])
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,12,32])
  assert.ok(stroke.obscured('bridge'))
})

test('a tap or tab switch without a view change preserves partial and completed checks',t=>{
  const {stroke,document,label,picks,draw,tick,paint,settle,done} = setup(t)
  const pins=[label('gate',12),label('bridge',32)]
  draw(true,pins)
  tick(180)
  paint()
  stroke.cancel()
  stroke.labels(pins)
  settle()
  assert.deepEqual(picks,[0])
  draw(true,pins)
  tick(180)
  for (let i=0;i<5;i++) paint()
  assert.deepEqual(picks,[0,25,55,85,100,12])
  document.hidden=true
  settle()
  assert.equal(done.mock.callCount(),0)
  document.hidden=false
  draw(true,pins)
  settle()
  stroke.cancel()
  draw(true,pins)
  settle()
  assert.deepEqual(picks,[0,25,55,85,100,12,32])
  assert.equal(done.mock.callCount(),1)
})

test('movement discards pending landmark probes and clears old visibility on a changed view',t=>{
  const {stroke,scene,view,label,blocked,picks,draw,done,tick,paint,settle} = setup(t)
  const labels = [label('gate',56)]
  blocked.add(56)
  draw(true,labels)
  tick(180)
  for (let i=0;i<5;i++) paint()
  assert.deepEqual(picks,[0,25,55,85,100])
  scene.waitingReasons = ['interaction']
  draw(true,labels)
  settle()
  assert.ok(!picks.includes(56))
  assert.equal(done.mock.callCount(),0)
  scene.waitingReasons = []
  draw(true,labels)
  settle()
  assert.ok(stroke.obscured('gate'))
  const reads = picks.length
  scene.camera.mode = 'route-playing'
  view.headingDegrees++
  draw(true,labels)
  settle()
  assert.ok(!stroke.obscured('gate'))
  assert.equal(picks.length,reads)
})

test('moving the camera cancels queued probes and drops stale occlusions',t=>{
  const {stroke,view,scene,frames,blocked,picks,draw,done,tick,paint,settle} = setup(t)
  blocked.add(0)
  draw()
  tick(200)
  paint()
  assert.equal(frames.size,1)
  view.target.longitudeDegrees+=.01
  draw()
  assert.equal(frames.size,0)
  assert.equal(stroke.at(0).x,0)
  scene.camera.mode='flying'
  draw()
  settle()
  assert.deepEqual(picks,[0])
  assert.equal(done.mock.callCount(),0)
  scene.camera.mode='idle'
  draw()
  settle()
  assert.equal(stroke.at(0),undefined)
  blocked.clear()
  scene.revisions.presented++
  draw()
  settle()
  assert.equal(stroke.at(0).x,0)
})

test('a newer terrain cut rechecks visibility even when camera and GPX stay fixed',t=>{
  const {scene,highlight,projected,blocked,draw,done,settle} = setup(t)
  blocked.add(55)
  draw()
  settle()
  assert.doesNotMatch(highlight.d,/L55\.0 /)
  const count = projected.length
  blocked.clear()
  scene.revisions.model++
  draw()
  settle()
  assert.match(highlight.d,/L55\.0 /)
  assert.equal(done.mock.callCount(),2)
  assert.equal(projected.length,count)
})

test('a hidden page suspends GPU reads and can resume checks in the same view',t=>{
  const {document,picks,draw,done,settle} = setup(t)
  draw()
  document.hidden = true
  settle()
  assert.deepEqual(picks,[])
  document.hidden = false
  draw()
  settle()
  assert.equal(done.mock.callCount(),1)
  assert.ok(picks.length)
})

test('route replacement and page teardown cancel timers and pending animation frames',t=>{
  for (const abort of [true,false]) for (const started of [true,false]) {
    const {life,frames,stroke,picks,draw,done,tick,settle} = setup(t)
    draw()
    if (started) tick(200)
    assert.equal(frames.size,Number(started))
    if (abort) life.abort()
    else stroke.destroy()
    tick(1000)
    assert.equal(frames.size,0)
    settle()
    assert.deepEqual(picks,[])
    assert.equal(done.mock.callCount(),0)
    t.mock.timers.reset()
  }
})
