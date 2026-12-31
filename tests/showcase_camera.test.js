'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {step,atPole,nextTilt,orbit}=require('../apps/site/showcase/shared/camera')
const controls=require('../apps/product/camera_controls')
const {assets}=require('../scripts/showcase')

test('one step and one second of a hold use the same sign and rate on every key',()=>{
  const actual=[]
  const camera={zoomBy:s=>actual.push(s),orbitBy:v=>actual.push(v),panBy:v=>actual.push(v),northUp:()=>actual.push('north')}
  for (const seconds of [undefined,1]) {
    const n=seconds?3:1
    for(const action of ['cw','ccw','up','down','left','forward','back','right','in','out','north']) step(camera,action,seconds)
    assert.deepEqual(actual.splice(0),[{headingDegrees:-5*n},{headingDegrees:5*n},{tiltDegrees:5*n},{tiltDegrees:-5*n},
      {xPixels:32*n,yPixels:0},{xPixels:0,yPixels:32*n},{xPixels:0,yPixels:-32*n},{xPixels:-32*n,yPixels:0},
      1.2**-n,1.2**n,'north'])
  }
})

test('north stays independent of the ten common controls and matches the Showcase glyph',()=>{
  for(const kind of ['globe','planar','trail',...Object.keys(assets)]){
    const html=controls(kind)
    const [scene,panel]=html.split('<div id="camera-angle"')
    assert.match(scene,/id="north".*M12 1 5 14l7-3 7 3Z.*M12 23 5 14l7 3 7-3Z/)
    assert.match(scene,/id="camera-toggle"[^>]+aria-expanded="false"/)
    assert.match(scene,/data-restore/)
    assert.match(panel,/class="camera-angle"[^>]*hidden>/)
    assert.equal(panel.split('aria-label=').filter(s=>s.includes('<svg')).length,10)
    if(!['globe','planar'].includes(kind)) {
      assert.match(scene,/class="camera-direction"[^>]*hidden/)
      assert.match(scene,/class="camera-scale"[^>]*hidden/)
    }
    assert.deepEqual([...panel.matchAll(/data-action="([a-z]+)"/g)].map(m=>m[1]),
      ['ccw','cw','down','up','out','in','left','forward','back','right'])
  }
})

test('compass hysteresis uses view scale at either pole',()=>{
  for (const sign of [1,-1]) {
    const pole=(meters,latched)=>atPole({target:{latitudeDegrees:sign*(90-meters/111195)},rangeMeters:500},1000,Math.PI/2,latched)
    assert.ok(pole(0,false))
    assert.ok(pole(.5,false))
    assert.ok(!pole(1.5,false))
    assert.ok(pole(1.5,true))
    assert.ok(!pole(2.5,true))
  }
  assert.equal(atPole({target:{x:1,y:2}},1000,1,true),false)
})

test('desktop tilt cycles and clockwise orbit preserves the target and range',()=>{
  assert.deepEqual([0,15,30,45,60,75,87].map(nextTilt),[15,30,45,60,75,0,0])
  const target={longitudeDegrees:100,latitudeDegrees:27,heightMeters:2100}
  let actual
  orbit({getView:()=>({target,rangeMeters:10500,tiltDegrees:62}),startOrbit:(...args)=>{actual=args}})
  assert.deepEqual(actual,[[100,27,2100],{rangeMeters:10500,tiltDegrees:62,speedDegreesPerSecond:5,direction:'clockwise'}])
})
