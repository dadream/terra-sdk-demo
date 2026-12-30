'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {prepare,snapshot} = require('../tools/showcase/skyline')
const {load,sight} = require('../apps/site/showcase/skyline/model')
const raw = require('../apps/site/showcase/skyline/tai.json')
const landmarks = require('../apps/site/showcase/taishan/landmarks.json')

test('the nine profiles share the six reviewed Taishan POIs and one terrain revision',()=>{
  const data = load(raw)
  assert.deepEqual(data.stations.map(p=>p.name),['中天门','瞻鲁台','王母池'])
  assert.deepEqual(data.peaks.map(p=>p.name),['玉皇顶','日观峰','丈人峰'])
  for (const p of [...data.stations,...data.peaks]) {
    const point = landmarks.points.find(q=>q.id===p.sourceId)
    assert.deepEqual([p.name,p.en,...p.center,Math.round(p.h)],[point.name,point.en,point.lon,point.lat,point.h])
  }
  assert.equal(data.dataset,landmarks.terrain)
  assert.equal(data.spacing,152.87)
  assert.equal(data.verticalAccuracyMeters,null)
  assert.equal(data.paths.length,9)
  const plan = prepare()
  assert.equal(plan.samples.length,283)
  assert.equal(new Set(plan.samples.map(p=>p.coordinate.join(','))).size,283)
})

test('bearings are clockwise from north, rise and elevation start at eye level',()=>{
  const ray = sight(raw,'zhongtian','yuhuang')
  assert.equal(ray.eye,2)
  assert.equal(ray.distance.toFixed(2),'2072.41')
  assert.equal(ray.bearing.toFixed(2),'347.40')
  assert.equal(ray.rise.toFixed(2),'660.41')
  assert.equal(ray.elevation.toFixed(2),'17.66')
  assert.equal(ray.critical,22)
  assert.equal(ray.clearance.toFixed(2),'-45.42')
  assert.equal(ray.samples[22].line.toFixed(2),'1438.64')
  assert.equal(ray.samples[22].h,1484.06)
  assert.equal(ray.blocked,true)
  const high = sight(raw,'zhanlu','yuhuang',60)
  assert.equal(high.rise.toFixed(2),'-26.31')
  assert.equal(high.elevation.toFixed(2),'-5.03')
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
  const gaps = eye=>raw.peaks.map(p=>sight(raw,'zhanlu',p.id,eye).clearance)
  assert.ok(gaps(2).every(h=>h<0))
  assert.ok(gaps(30).every(h=>h<0))
  assert.deepEqual(gaps(45).map(h=>h<0),[false,true,true])
  assert.deepEqual(gaps(60).map(h=>h.toFixed(2)),['4.54','4.78','-3.65'])
  assert.deepEqual(gaps(90).map(h=>h.toFixed(2)),['12.04','14.78','1.35'])
})

test('invalid eye heights, missing peaks and altered profile geometry are rejected',()=>{
  for (const eye of [-1,501,NaN,Infinity,null,'60']) assert.throws(()=>sight(raw,'wangmu','riguan',eye),/viewpoint/)
  assert.throws(()=>sight(raw,'zhanlu','other'),/viewpoint/)
  for (const change of [
    d=>{d.spacing=null},d=>{d.verticalAccuracyMeters=0},d=>{d.dataset='glo90'},
    d=>{d.stations[1].sourceId=d.peaks[1].sourceId},d=>{d.peaks[2].center.reverse()},
    d=>{d.paths[1]=d.paths[0]},d=>d.paths.pop(),d=>d.paths[0].points.splice(2,1),
    d=>{d.paths[1].points[1][0]+=.0001},d=>{d.paths[2].points.at(-1)[2]++},
    d=>{d.paths[0].points[2][2]=null},d=>{d.paths[3].points.reverse()}
  ]) {
    const copy = structuredClone(raw)
    change(copy)
    assert.throws(()=>load(copy),/Invalid Taishan skyline/)
  }
})

// Reconstruct a sampling batch in memory to test the offline tool without a browser.
function batch() {
  const plan = prepare()
  const results = []
  for (const {station,peak,indices} of plan.paths) {
    const {points} = raw.paths.find(p=>p.station===station && p.peak===peak)
    indices.forEach((index,i)=>{
      results[index] = {available:true,status:'limited',source:'cbdam-query',reasons:['source-level'],
        requestedSampleSpacingMeters:90,sampleSpacingMeters:raw.spacing,verticalAccuracyMeters:null,
        heightMeters:points[i][2],cacheHit:false}
    })
  }
  function run() {
    const bytes = Buffer.from(JSON.stringify(plan))
    return snapshot(bytes,{planSHA256:createHash('sha256').update(bytes).digest('hex'),results})
  }
  return {results,plan,run}
}

test('export preserves the snapshot and rejects changed plans, mixed spacing and missing samples',()=>{
  assert.deepEqual(batch().run(),raw)
  assert.throws(()=>snapshot('{}',{planSHA256:'wrong'}),/checksum/)
  for (const change of [
    b=>{b.plan.samples[12].coordinate[0]+=.01},b=>b.results.pop(),
    b=>{b.results[0].heightMeters=null},b=>{b.results[1].available=false},
    b=>{b.results[3].sampleSpacingMeters=100},b=>{b.results[4].verticalAccuracyMeters=1},
    b=>{b.results[5].reasons=['request-failed']}
  ]) {
    const b = batch()
    change(b)
    assert.throws(b.run)
  }
})
