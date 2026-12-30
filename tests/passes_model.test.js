'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {load} = require('../apps/site/showcase/passes/model')
const raw = require('../apps/site/showcase/passes/shanhaiguan.json')
const {snapshot} = require('../apps/site/showcase/passes/tools/import')
const {section} = require('../tools/showcase/section')
const {selection} = require('../tools/showcase/examples/shanhaiguan.json')

test('Shanhaiguan retains the reviewed directory and only three POIs lie on the section',()=>{
  const {points,samples,length} = load(raw)
  assert.deepEqual(points.map(p=>p.id),selection.map(p=>p.id))
  assert.deepEqual(points.map(p=>p.name),selection.map(p=>p.name))
  assert.deepEqual(['mountain','town','sea'].map(group=>points.filter(p=>p.group===group).length),[1,7,4])
  assert.deepEqual(points.filter(p=>p.sample!==null).map(p=>[p.label,p.sample,p.address]),[
    ['角山',0,'河北省秦皇岛市山海关区关城北路北营子村'],['天下第一关',29,'东大街1号'],['老龙头',68,'龙海大道1号']
  ])
  assert.deepEqual(samples[29].center,[119.75411,40.00967])
  assert.equal(samples.length,69)
  assert.equal(length,10154.39)
  assert.deepEqual([0,10,29,53,68].map(i=>[samples[i].s,samples[i].h]),
    [[0,321.86],[1507.34,66.39],[4371.29,21.1],[7930.12,3.69],[10154.39,17.99]])
  assert.ok(samples.every(p=>Number.isFinite(p.h)))
  assert.equal(raw.sampleSpacingMeters,152.87)
  assert.equal(raw.verticalAccuracyMeters,null)
})

test('the pass loader rejects shifted sections, extra anchors and inconsistent places',()=>{
  for (const change of [
    d=>{d.samples[0][0]=1},d=>d.samples.splice(25,1),d=>{d.samples[12][0]+=1},
    d=>{d.samples[1][1]+=0.01},d=>{d.samples[21][3]=Infinity},d=>{d.samples[29][3]='21.10'},
    d=>{d.points[9].sample=68},d=>{d.points[4].center=[119.74944,40.00567]},
    d=>{d.points[4].sample=28},d=>{d.points[1].id=d.points[2].id},d=>{d.points[8].group='town'},
    d=>{d.points[8].address=''},d=>{d.sourceCRS=''},d=>{d.dataset='glo90'},d=>{d.sampleSpacingMeters=0}
  ]) {
    const data = structuredClone(raw)
    change(data)
    assert.throws(()=>load(data),/Invalid Shanhaiguan/)
  }
})

// Exercise the importer without a gateway, local captures or extra fixtures.
const sha = s=>createHash('sha256').update(s).digest('hex')
function batch() {
  const points = raw.points.map(({id,name,address,center},i)=>({
    name,address,center,hotPointID:id,group:selection[i].group,countyCode:'156130303',lonlat:center.join(','),
    ignored:'unpublished details'
  }))
  const data = {source:raw.attribution,sourceCRS:raw.sourceCRS,gb:'156130303',points}
  const ids = [0,4,8].map(i=>points[i].hotPointID)
  const plan = section(data,raw.dataset,ids)
  const results = raw.samples.map(row=>({source:'cbdam-query',requestedSampleSpacingMeters:90,
    status:'limited',available:true,reasons:['source-level'],sampleSpacingMeters:raw.sampleSpacingMeters,
    heightMeters:row[3],verticalAccuracyMeters:null,cacheHit:true}))
  function run() {
    const bytes = JSON.stringify(data)
    const planBytes = JSON.stringify({...plan,sourceSHA256:sha(bytes)})
    return snapshot(bytes,planBytes,{results,planSHA256:sha(planBytes)},raw.acquired)
  }
  return {run,data,plan,results}
}

test('the common two-arc plan regenerates the compact snapshot and preserves gaps and zero',()=>{
  const {run,results} = batch()
  assert.deepEqual(run(),raw)
  results[10] = {...results[10],status:'unavailable',available:false,heightMeters:null,
    sampleSpacingMeters:null,reasons:['no-data']}
  results[11].heightMeters = 0
  const {samples} = load(run())
  assert.equal(samples[10].h,null)
  assert.equal(samples[11].h,0)
  results[10].reasons = ['request-failed']
  assert.throws(run,/Resample/)
})

test('the importer refuses mixed batches, partial samples and mismatched source fields',()=>{
  assert.throws(()=>snapshot('{}','{}',{},raw.acquired),/batch mismatch/)
  for (const change of [
    b=>{b.data.points[1].countyCode='156130000'},b=>{b.data.points[0].lonlat='119,40'},
    b=>{b.plan.samples[12].coordinate[0]+=.001},b=>{b.plan.anchors[0].id='other'},
    b=>b.results.pop(),b=>{b.results[3].heightMeters=null},b=>{b.results[3].sampleSpacingMeters=95}
  ]) {
    const b = batch()
    change(b)
    assert.throws(b.run)
  }
})
