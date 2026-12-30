'use strict'

// Prepare an ordered batch for sample.js and verify the returned terrain
// before exporting the small subset that the public page needs.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const {plan}=require('../../apps/site/showcase/transect/profile')
const landmarks=require('../../apps/site/showcase/taishan/landmarks.json')

function prepare() {
  const samples=[],index=new Map()
  function add(coordinate) {
    const id=coordinate.join(',')
    if (!index.has(id)) {
      index.set(id,samples.length)
      samples.push({coordinate})
    }
    return index.get(id)
  }
  function place(id,name) {
    const matches=landmarks.points.filter(p=>p.name===name)
    if (matches.length!==1) throw Error('Check Taishan place '+name)
    const [{lon,lat,en,id:sourceId}]=matches
    const center=[lon,lat]
    return {id,name,en,center,sourceId,index:add(center)}
  }
  const stations=[place('zhongtian','中天门'),place('zhanlu','瞻鲁台'),place('wangmu','王母池')]
  const peaks=[place('yuhuang','玉皇顶'),place('riguan','日观峰'),place('zhangren','丈人峰')]
  const paths=[]
  for (const a of stations) for (const b of peaks) {
    const section=plan(a.center,b.center)
    paths.push({station:a.id,peak:b.id,indices:section.samples.map(p=>add(p.coordinate))})
  }
  if (samples.length>501) throw Error('Too many terrain queries')
  return {dataset:landmarks.terrain,sourceCRS:landmarks.crs,acquired:landmarks.acquired,stations,peaks,paths,samples}
}

function snapshot(bytes,{planSHA256,results}) {
  if (createHash('sha256').update(bytes).digest('hex')!==planSHA256) throw Error('Sampling plan checksum mismatch')
  const data=JSON.parse(bytes)
  if (!isDeepStrictEqual(data,prepare())) throw Error('Sampling locations changed')
  if (!Array.isArray(results) || results.length!==data.samples.length) throw Error('Incomplete sampling batch')
  const intervals=new Set()
  const measured=results.map((r,i)=>{
    if (r?.available!==true || r.source!=='cbdam-query' || !['ready','limited'].includes(r.status) ||
        !Array.isArray(r.reasons) || r.reasons.includes('request-failed') ||
        !Number.isFinite(r.heightMeters) || r.requestedSampleSpacingMeters!==90 ||
        !Number.isFinite(r.sampleSpacingMeters) || r.sampleSpacingMeters<=0 || r.verticalAccuracyMeters!==null)
      throw Error('Check terrain sample '+i)
    intervals.add(Number(r.sampleSpacingMeters.toFixed(2)))
    return Number(r.heightMeters.toFixed(2))
  })
  if (intervals.size!==1) throw Error('Mixed data spacing')
  const place=({index,...p})=>({...p,h:measured[index]})
  const paths=data.paths.map(({indices,...pair})=>({...pair,points:indices.map(i=>[
    ...data.samples[i].coordinate.map(x=>Number(x.toFixed(8))),measured[i]])}))
  const out={schema:'terra.skyline.tai.v1',dataset:data.dataset,acquired:data.acquired,sourceCRS:data.sourceCRS,
    spacing:[...intervals][0],verticalAccuracyMeters:null,
    stations:data.stations.map(place),peaks:data.peaks.map(place),paths}
  require('../../apps/site/showcase/skyline/model').load(out)
  return out
}

if (require.main===module) {
  const [command,batch,output]=process.argv.slice(2)
  if (!batch || !(command==='plan' && !output || command==='snapshot' && output))
    throw Error('Usage: node skyline.js plan BATCH | snapshot BATCH NEW_JSON')
  const file=path.join(batch,'plan.json')
  const data=command==='plan'?prepare():snapshot(fs.readFileSync(file),
    JSON.parse(fs.readFileSync(path.join(batch,'samples.json'))))
  fs.writeFileSync(output||file,JSON.stringify(data)+'\n',{flag:'wx'})
}
module.exports={prepare,snapshot}
