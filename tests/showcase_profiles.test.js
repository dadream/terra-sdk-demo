'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {plan}=require('../tools/showcase/road_plan')
const {compare}=require('../tools/showcase/compare')
const {load,summary,paths}=require('../apps/site/showcase/dem-study/model')
const raw=require('../apps/site/showcase/dem-study/profiles.json')
const pass=require('../apps/site/showcase/passes/shanhaiguan.json')

test('road plans resample bends, skip duplicate coordinates and preserve a join once',()=>{
  const leg=coordinates=>({coordinates,kind:'planned-driving',sourceCRS:'EPSG:4490'})
  const a=[100,30],b=[100,30.001],c=[100,30.002],d=[100.002,30.002]
  const lines=[leg([a,a,b,c,c]),leg([c,d])]
  const {samples,length}=plan(lines,raw.glo90.dataset,100)
  assert.equal(samples.length,6)
  assert.deepEqual(samples[0].coordinate,a)
  assert.deepEqual(samples[3].coordinate,c)
  assert.deepEqual(samples.at(-1).coordinate,d)
  assert.equal(samples.at(-1).distance,length)
  samples.slice(1).forEach(({distance},i)=>{
    assert.ok(distance>samples[i].distance && distance-samples[i].distance<=100)
  })
  for (const bad of [[leg([b,b])],[leg([a,b]),leg([c,d])],[leg([a,[100,95]])],
    [{...lines[0],sourceCRS:'GCJ-02'}],[{...lines[0],kind:'unknown'}]]) {
    assert.throws(()=>plan(bad,raw.glo90.dataset,120))
  }
  assert.throws(()=>plan(lines,raw.glo90.dataset,.01),/too many/)
})

test('paired profiles match the Shanhai transect, including the 29th interval join',()=>{
  assert.equal(raw.glo90.dataset,pass.dataset)
  assert.deepEqual(raw.rows.map(row=>row.slice(0,4)),pass.samples)
  const {samples,points}=load(raw)
  assert.deepEqual(points.map(p=>p.sample),[0,29,68])
  const all=summary(samples,0,68)
  assert.equal(all.mean.toFixed(2),'5.60')
  assert.equal(all.count,69)
  assert.equal(all.peak,0)
  assert.equal(samples[all.peak].delta,42.94)
  assert.equal(samples[all.minimum].delta,-6.93)
  assert.equal(summary(samples,29,68).count,40)
  assert.equal(summary(samples,0,10).count,11)
})

test('missing DEM measurements split only the affected series and never contribute a zero',()=>{
  const source=structuredClone(raw)
  source.rows[1][4]=null
  source.rows[2][3]=null
  const {samples}=load(source)
  assert.equal(samples[1].delta,null)
  assert.deepEqual(summary(samples,1,2),{count:0,mean:null,peak:null,maximum:null,minimum:null})
  assert.equal(summary(samples,0,68).count,67)
  const series=key=>paths(samples,0,3,key,i=>i,h=>h).map(r=>r.map(([i])=>i))
  assert.deepEqual(series('h'),[[0,1],[3]])
  assert.deepEqual(series('k'),[[0],[2,3]])
  for (const change of [
    d=>d.srtm.dataset=d.glo90.dataset,d=>d.rows.splice(2,1),d=>d.rows[3][0]=0,
    d=>d.rows[3][4]=Infinity,d=>d.rows.reverse(),d=>d.glo90.spacing=0
  ]) {
    const copy=structuredClone(raw)
    change(copy)
    assert.throws(()=>load(copy))
  }
})

test('offline join fails on another transect, a changed sequence or an incomplete query',()=>{
  function batch(terrain) {
    return {plan:{terrain,dataset:raw[terrain].dataset,sourceCRS:raw.sourceCRS,
      anchors:[0,29,68].map(index=>({index})),sourceSHA256:'a'.repeat(64),
      samples:raw.rows.map(([s,x,y])=>({s,coordinate:[x,y]}))},
      results:raw.rows.map(row=>({source:'cbdam-query',available:true,heightMeters:row[terrain==='glo90'?3:4],
        sampleSpacingMeters:raw[terrain].spacing,requestedSampleSpacingMeters:90}))}
  }
  const base=batch('glo90')
  assert.deepEqual(compare(base,batch('srtm')),raw)
  for(const change of [
    b=>b.plan.sourceSHA256='0'.repeat(64),b=>b.plan.terrain='glo90',b=>b.results.pop(),
    b=>b.plan.samples[15].coordinate.reverse(),b=>b.results[3].sampleSpacingMeters=300,
    b=>b.results[5]={available:false,status:'unavailable',heightMeters:null,reasons:['request-failed']}
  ]) {
    const second=batch('srtm')
    change(second)
    assert.throws(()=>compare(base,second))
  }
})
