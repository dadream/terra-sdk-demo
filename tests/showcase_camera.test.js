'use strict'

const test=require('node:test')
const assert=require('node:assert/strict')
const controls=require('../apps/product/camera_controls')
const {nextTilt,orbit}=require('../apps/site/showcase/shared/camera')

test('one-handed tilt advances by 15 degrees from the actual view then returns to vertical',()=>{
  const angles=[0]
  for (let i=0;i<6;i++) angles.push(nextTilt(angles.at(-1)))
  assert.deepEqual(angles,[0,15,30,45,60,75,0])
  assert.equal(nextTilt(28),43)
  assert.equal(nextTilt(60.000000001),75)
  assert.equal(nextTilt(87),0)
})

test('clockwise orbit keeps the current target, range and tilt even after zoom',()=>{
  const view={target:{longitudeDegrees:117,latitudeDegrees:36,heightMeters:1510},rangeMeters:4210,tiltDegrees:43}
  const calls=[]
  const camera={getView:()=>view,startOrbit:(center,options)=>calls.push({center,...options})}
  orbit(camera)
  assert.deepEqual(calls[0],{center:[117,36,1510],direction:'clockwise',speedDegreesPerSecond:5,
    rangeMeters:4210,tiltDegrees:43})
  delete view.target.heightMeters
  view.rangeMeters=3000
  orbit(camera)
  assert.equal(calls[1].rangeMeters,3000)
  assert.deepEqual(calls[1].center,[117,36,0])
})

test('both groups retain order and the same reset icon across the fixed and free cameras',()=>{
  const reset=controls('places').match(/id="home".*?(<svg.*?<\/svg>)/)[1]
  for (const kind of ['gpx','places','trail','gorge','transect','skyline']) {
    const html=controls(kind)
    const ids=[...html.matchAll(/<button id="(\w+)"/g)].map(m=>m[1])
    assert.deepEqual(ids.slice(0,3),['north','tilt',kind==='gorge'?'orbit':'spin'])
    assert.deepEqual(ids.slice(-3,-1),['places','trail','transect'].includes(kind)?['in','out']:['plus','minus'])
    assert.equal(ids.at(-1),['places','trail'].includes(kind)?'home':'reset')
    assert.ok(html.endsWith('</div>') && html.slice(html.lastIndexOf('<button')).includes(reset))
    if (kind==='skyline') {
      assert.match(html,/class="camera-angle"[^>]*hidden>/)
      assert.deepEqual(ids.slice(3,5),['left','right'])
    }
  }
})
