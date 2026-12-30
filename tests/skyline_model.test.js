'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {load,sight,ridge} = require('../apps/site/showcase/skyline/model')
const raw = require('../apps/site/showcase/skyline/gongga.json')

test('the lookouts use reviewed peaks and keep reference, DEM and SDK heights separate',()=>{
  const data=load(raw)
  assert.deepEqual(data.stations.map(p=>[p.id,...p.center,p.sdkHeight]),[
    ['gaoersi',101.4091037,30.0447737,4402.541],['yaha',101.723012,29.742338,4574.414]
  ])
  assert.deepEqual(data.peaks.map(p=>[p.name,p.altitude]),[
    ['嘉子峰',6540],['爱德嘉峰',6618],['勒多曼因',6112],['中山峰',6886],['达多曼因',6380],['贡嘎主峰',7508.9]
  ])
  assert.deepEqual(data.stations[0].peaks,data.peaks.map(p=>p.id))
  assert.deepEqual(data.stations[1].peaks,['leduo','daduo','gongga'])
  assert.equal(data.paths.length,9)
  assert.equal(data.verticalAccuracyMeters,null)
  assert.equal(data.peaks.at(-1).sdkHeight,7402.321)
  assert.equal(data.peaks.at(-1).h,7420.74)
})

test('the reference views separate summits in the expected order from left to right',()=>{
  const bearings=station=>station.peaks.map(id=>sight(raw,station.id,id).bearing.toFixed(2))
  assert.deepEqual(bearings(raw.stations[0]),['122.89','125.36','129.95','132.27','134.37','137.70'])
  assert.deepEqual(bearings(raw.stations[1]),['95.50','122.88','137.38'])
  const ray=sight(raw,'gaoersi','gongga',60)
  assert.equal(ray.distance.toFixed(2),'67520.54')
  assert.equal(ray.rise.toFixed(2),'2954.07')
  assert.equal(ray.elevation.toFixed(3),'2.199')
  assert.equal(ray.clearance.toFixed(2),'17.61')
  assert.equal(sight(raw,'yaha','gongga').distance.toFixed(2),'22281.73')
})

test('only interior samples can block the ray and lifting the eye increases every interior gap',()=>{
  for (const {station,peak,points} of raw.paths) {
    let previous
    for (const eye of [0,2,30,45,60,90]) {
      const ray = sight(raw,station,peak,eye)
      const samples = ray.samples
      assert.ok(ray.step>0 && ray.step<=90 && ray.step<raw.spacing)
      assert.equal(samples[0].line,ray.station.h+eye)
      assert.equal(samples.at(-1).s,ray.distance)
      assert.equal(samples.at(-1).gap,0)
      assert.equal(ray.clearance,Math.min(...samples.slice(1,-1).map(p=>p.gap)))
      assert.equal(ray.blocked,ray.clearance<0)
      assert.ok(ray.critical>0 && ray.critical<samples.length-1)
      assert.equal(samples[ray.critical].gap,ray.clearance)
      samples.forEach((p,i)=>{
        assert.deepEqual([...p.coordinate,p.h],points[i])
        assert.ok(Math.abs(p.s-i*ray.step)<1e-8)
        assert.equal(p.gap,p.line-p.h)
        if (previous && i<samples.length-1) assert.ok(p.gap>previous[i].gap)
      })
      previous = samples
    }
  }
})

test('the 360° horizon starts at true north and responds to changes of eye height',()=>{
  for (const station of raw.stations) {
    const [x,y]=station.center
    const points=ridge(raw,station.id)
    const n=points.length
    assert.equal(n,7200)
    assert.equal(points[0][0],x)
    assert.ok(points[0][1]>y && points[n/4][0]>x && points[n/2][1]<y && points[3*n/4][0]<x)
    assert.ok(points.at(-1)[0]<x)
    assert.ok(points.every(p=>p.length===3 && p.every(Number.isFinite)))
    const low=ridge(raw,station.id,30),high=ridge(raw,station.id,90)
    assert.ok(low.some((p,i)=>p[2]!==high[i][2]))
    for (const id of station.peaks) {
      const {bearing,peak}=sight(raw,station.id,id,60)
      // At Daddomain a more distant ridge wins on the west side of the
      // bearing. Its summit appears in the eastern bracketing sample.
      const i=Math.floor(bearing*n/360)
      assert.ok([points[i],points[i+1]].some(([lon,lat,h])=>
        Math.hypot(lon-peak.center[0],lat-peak.center[1])<0.003 && Math.abs(h-peak.h)<100))
    }
  }
})

test('missing or unsafe inputs cannot be used for profiles, links or horizon geometry',()=>{
  for (const eye of [-1,501,NaN,Infinity,null,'60']) assert.throws(()=>sight(raw,'gaoersi','gongga',eye),/viewpoint/)
  assert.throws(()=>sight(raw,'yaha','edgar'),/viewpoint/)
  assert.throws(()=>sight(raw,'yaha','other'),/viewpoint/)
  assert.throws(()=>ridge(raw,'other'),/viewpoint/)
  assert.throws(()=>ridge(raw,'yaha',89),/viewpoint/)
  for (const change of [
    d=>{d.spacing=null},d=>{d.verticalAccuracyMeters=0},d=>{d.dataset='glo90'},
    d=>{d.stations[1].sourceId=d.peaks[1].sourceId},d=>{d.peaks[2].center.reverse()},
    d=>{d.peaks[0].altitude=null},d=>{d.stations[1].peaks.push('edgar')},
    d=>{d.peaks[1].sourceUrl='javascript:void(0)'},d=>{d.peaks[1].altitudeUrl='data:text/html,test'},
    d=>{d.stations[0].sdkHeight=NaN},d=>{d.ridges.gaoersi[0]=[0,30]},
    d=>{d.ridges.yaha[1]=[45]},d=>{d.ridges.yaha.pop()},
    d=>{d.paths[1]=d.paths[0]},d=>d.paths.pop(),d=>d.paths[0].points.splice(2,1),
    d=>{d.paths[1].points[1][0]+=.0001},d=>{d.paths[2].points.at(-1)[2]++},
    d=>{d.paths[0].points[2][2]=null},d=>{d.paths[3].points.reverse()}
  ]) {
    const copy = structuredClone(raw)
    change(copy)
    assert.throws(()=>load(copy),/Invalid Gongga skyline/)
  }
})
