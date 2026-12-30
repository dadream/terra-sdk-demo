'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {distance,load,climbs}=require('../apps/site/showcase/shared/road-model')
const {framing}=require('../apps/site/showcase/shared/road-map')
const drive=require('../apps/site/showcase/sichuan-drive/route.json')
const ride=require('../apps/site/showcase/cycling/route.json')

test('reviewed Tianditu roads keep planning distance separate from horizontal profile distance',()=>{
  for (const [data,km,vertices,count,length] of [[drive,141.66,1430,355,141445.819],[ride,20.21,413,230,20538.966]]) {
    const r=load(data,data.id)
    assert.ok(Math.abs(r.length-length)<.002)
    assert.equal(r.sections.reduce((sum,p)=>sum+p.distanceKm,0),km)
    assert.equal(data.coordinates.length,vertices)
    assert.equal(data.profile.samples.length,count)
    assert.equal(r.profile.samples.length,data===ride?225:355)
    assert.equal(r.analysisLength,data===ride?20090.517:r.length)
    assert.ok(r.profile.samples.every(p=>p.spacing===152.87))
    assert.deepEqual(r.at(-1).coordinate,data.coordinates[0])
    assert.deepEqual(r.at(r.length+1).coordinate,data.coordinates.at(-1))
    for(const sample of r.profile.samples) assert.equal(r.at(sample.s).h,sample.h)
    assert.ok(r.stations.every(p=>distance(p.coordinate,r.at(p.s).coordinate)<16))
    assert.throws(()=>r.at(NaN),/position/)
    assert.throws(()=>r.slice(-1,r.length),/range/)
  }
})

test('sampled road snapshots reject an incorrect CRS, layer, distant station, repeated vertex or missing profile point',()=>{
  for (const change of [
    d=>d.id='cycling',d=>d.sourceCRS='GCJ-02',d=>d.profile.dataset='unversioned',
    d=>d.coordinates[10]=d.coordinates[9],d=>d.stations[1].coordinate=d.stations[0].coordinate,
    d=>d.profile.samples[3][1]=null,d=>d.profile.samples.splice(5,1),
    d=>d.profile.samples.pop(),d=>d.profile.samples.reverse(),d=>d.legs.reverse()
  ]) {
    const data=structuredClone(drive)
    change(data)
    assert.throws(()=>load(data,'sichuan-drive'),/Invalid road/)
  }
})

test('road playback retains the exact shared endpoint and clips partial legs by chainage',()=>{
  const tr=load(drive,drive.id)
  const [a,b]=tr.sections
  assert.equal(a.endS,b.startS)
  assert.equal(b.startS,tr.stations[2].s)
  const start=tr.stations[1].s+2
  const route=tr.slice(start,a.endS)
  assert.deepEqual(route[0].slice(0,2),tr.at(start).coordinate)
  assert.deepEqual(route.at(-1),tr.slice(b.startS,b.endS)[0])
  assert.ok(route.every((p,i)=>!i || distance(p,route[i-1])>0))
  const angular=route.slice(1).reduce((n,p,i)=>n+distance(route[i],p),0)
  assert.ok(Math.abs(angular-(a.endS-start))<.1)
})

test('equal-distance grade windows include the final sample and rank non-overlapping intervals',()=>{
  const tr=load(ride,ride.id)
  for (const span of [500,1000,2000]) {
    const c=climbs(tr,span)
    assert.equal(c.best.length,3)
    assert.equal(c.measure(-1).startS,0)
    assert.equal(c.measure(tr.length).endS,tr.analysisLength)
    assert.ok(c.best.every((r,i)=>Math.abs(r.endS-r.startS-span)<1e-6 &&
      Math.abs(r.grade-(tr.at(r.endS).h-tr.at(r.startS).h)*100/span)<1e-6 &&
      c.best.slice(0,i).every(a=>a.grade>=r.grade && Math.abs(a.startS-r.startS)>=span-.001)))
    for (let s=0;s<tr.analysisLength-span;s+=9) assert.ok(c.measure(s).grade<=c.best[0].grade+1e-7)
    if (span===500) {
      assert.equal(c.best[0].grade.toFixed(2),'12.99')
      assert.equal(c.best[0].climbing,false)
      assert.equal(c.continuous.grade.toFixed(2),'10.63')
      assert.ok(c.continuous.climbing)
    } else assert.equal(c.continuous,undefined)
  }
  for (const span of [0,NaN,Infinity,tr.length+1]) assert.throws(()=>climbs(tr,span),/window/)
})

test('framing returns finite Globe views for the full road and short climbs in portrait and landscape',()=>{
  for (const data of [drive,ride]) {
    const tr=load(data,data.id)
    for (const [w,h,left] of [[360,540,8],[1280,692,325]]) {
      const pad={left,right:60,top:120,bottom:40}
      const frame=framing(tr.points,w,h,pad,false)
      const local=framing(tr.slice(10000,10500),w,h,pad,true)
      assert.ok(frame.rangeMeters>local.rangeMeters)
      assert.ok(Object.values(frame.target).every(Number.isFinite))
      assert.ok(frame.rangeMeters<2e6 && frame.rangeMeters>distance(tr.points[0],tr.points.at(-1)))
      assert.equal(frame.mode,'globe')
    }
  }
})
