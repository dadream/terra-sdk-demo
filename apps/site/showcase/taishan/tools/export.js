'use strict'

// Review both sampling intervals before promoting a continuous, signed-off route.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {create} = require('../route')

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

function measured(query) {
  return query.available===true && query.source==='cbdam-query' &&
    ['ready','limited'].includes(query.status) && Number.isFinite(query.heightMeters) &&
    Number.isFinite(query.sampleSpacingMeters) && query.sampleSpacingMeters>0
}

function smooth(rows) {
  return rows.map((row,index)=>{
    const h = [rows[index-1]?.h,row.h,rows[index+1]?.h]
    return h.every(Number.isFinite) ? {...row,h:h.sort((a,b)=>a-b)[1]} : row
  })
}

function build(plan,results,approval) {
  const {dataset,vertices,samples} = plan
  const stations = plan.stations.map(({id,s})=>({id,s,partId:'main'}))
  const startS = stations.find(p=>p.id==='kaishan').s
  const endS = stations.find(p=>p.id==='nantianmen').s
  const end = vertices.at(-1)[2]
  if (samples.length!==results.length || samples.length!==1+Math.ceil(end/50) ||
      samples.some(({s},i)=>s!==Math.min(end,i*50))) throw Error('Incomplete or irregular 50 m plan')
  const raw = samples.map(({s},i)=>{
    const q = results[i]
    return measured(q) ?
      {partId:'main',s,h:q.heightMeters,spacing:q.sampleSpacingMeters,status:q.status} :
      {partId:'main',s,h:null,spacing:null,status:'unavailable'}
  })
  if (approval && raw.some(row=>row.h===null)) throw Error('Missing terrain measurements')
  const route = {schema:'terra.taishan.v1',routeId:'taishan',
    sourceCRS:'EPSG:4326',crs:'EPSG:4326',verified:Boolean(approval),
    version:approval?.version ?? 'review',credits:approval?.credits ?? 'Review only',
    parts:[{id:'main',vertices:vertices.map(([x,y,s])=>[x,y,s])}],stations,
    sections:[{id:'shibapan',partId:'main',startS,endS}],
    profile:{dataset,stepMeters:50,smoothing:'median3',samples:smooth(raw)}}

  function summary(data) {
    const trail = create(data)
    const full = trail.stats(0,end)
    const interval = trail.stats(startS,endS)
    const gains = stations.slice(1).map(({s},i)=>trail.stats(stations[i].s,s).gain)
    if (full.gain!==null && (gains.includes(null) ||
        Math.abs(gains.reduce((a,b)=>a+b)-full.gain)>1e-6)) throw Error('Inconsistent cumulative ascent')
    return {full,interval,gains,lengthShare:(endS-startS)/end,
      gainShare:full.gain>0 && interval.gain!==null ? interval.gain/full.gain : null}
  }
  const profile = {...route.profile,stepMeters:100,samples:smooth(raw.filter(({s})=>s===end || s%100===0))}
  const fine = summary(route), coarse = summary({...route,profile})
  const issues = raw.flatMap(({status,s},i)=>status==='ready'?[]:[{s,status,reasons:results[i].reasons}])
  const unstable = fine.gainShare===null || coarse.gainShare===null ||
    Math.sign(fine.gainShare-fine.lengthShare)!==Math.sign(coarse.gainShare-coarse.lengthShare)
  return {route,report:{issues,fine,coarse,unstable}}
}

function run(directory,release) {
  const read = name=>fs.readFileSync(path.join(directory,name+'.json'))
  const plan = read('plan'), samples = read('samples')
  const {results,planSHA256} = JSON.parse(samples)
  const samplesSHA256 = sha(samples)
  if (planSHA256!==sha(plan)) throw Error('Plan changed since sampling')
  const approval = release && JSON.parse(read('approval'))
  if (release && !(approval.planSHA256===planSHA256 && approval.samplesSHA256===samplesSHA256 &&
      approval.rights===true && approval.alignment===true && approval.profile===true &&
      typeof approval.credits==='string' && approval.credits.trim() &&
      typeof approval.version==='string' && /^[\w.-]{1,64}$/.test(approval.version)))
    throw Error('Missing release approvals or changed input')
  const {route,report} = build(JSON.parse(plan),results,approval)
  if (release) fs.writeFileSync(path.join(directory,'route.json'),JSON.stringify(route)+'\n',{flag:'wx'})
  return {planSHA256,samplesSHA256,...report}
}

if (require.main===module) console.log(JSON.stringify(run(process.argv[2],process.argv[3]==='--release'),null,2))
module.exports = {build,run}
