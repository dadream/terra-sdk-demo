'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {isDeepStrictEqual} = require('node:util')
const {selection} = require('../../../../../tools/showcase/examples/shanhaiguan.json')
const {section} = require('../../../../../tools/showcase/section')
const {load} = require('../model')

const labels = [
  ['角山','Mount Jiao'],['古城','Old Town'],['古城西门','West Gate'],['钟鼓楼','Bell & Drum Tower'],
  ['天下第一关','First Pass'],['古城北门','North Gate'],['古城南门','South Gate'],['长城博物馆','Great Wall Museum'],
  ['老龙头','Old Dragon’s Head'],['宁海城','Ninghai Fort'],['澄海楼','Chenghai Tower'],['南海口关','Nanhaikou Pass']
]
const groups = {'角山':'mountain','关城':'town','海口':'sea'}
const sha = bytes=>createHash('sha256').update(bytes).digest('hex')
const round = (n,digits=2)=>Number(n.toFixed(digits))

function snapshot(indexBytes,planBytes,measurements,acquired,sourceBytes=indexBytes) {
  const data = JSON.parse(indexBytes), plan = JSON.parse(planBytes)
  if (sha(sourceBytes)!==plan.sourceSHA256 || sha(planBytes)!==measurements.planSHA256)
    throw Error('Sampling batch mismatch')
  if (data.gb!=='156130303' || data.sourceCRS!==plan.sourceCRS || data.points.length!==selection.length)
    throw Error('Expected the reviewed Shanhaiguan selection')
  // A plan made before final POI review can reference the original search file.
  // Rebuild both arcs from the current selection and compare every sample.
  const expected = section(data,plan.dataset,[0,4,8].map(i=>selection[i].id),150)
  if (['anchors','method','segments','samples','length'].some(k=>!isDeepStrictEqual(expected[k],plan[k])) ||
      !Array.isArray(measurements.results) || measurements.results.length!==plan.samples.length)
    throw Error('Inconsistent observation section')

  const points = data.points.map(({hotPointID:id,name,address,group,center,lonlat,countyCode},i)=>{
    const ref = selection[i]
    if (countyCode!==data.gb || id!==ref.id || name!==ref.name || group!==ref.group ||
        !isDeepStrictEqual(center,lonlat.split(',').map(Number))) throw Error('Check selected place '+i)
    const [label,en] = labels[i]
    const sample = plan.anchors.find(a=>a.id===id)?.index??null
    return {id,name,label,en,address,center,group:groups[group],sample}
  })
  const spacings = new Set()
  const samples = plan.samples.map(({s,coordinate},i)=>{
    const r = measurements.results[i]
    if (r.reasons.includes('request-failed') || r.requestedSampleSpacingMeters!==90)
      throw Error('Resample point '+i)
    if (r.available===true && r.source==='cbdam-query' && r.status==='limited' &&
        r.reasons.includes('source-level') && r.verticalAccuracyMeters===null &&
        Number.isFinite(r.heightMeters) && Number.isFinite(r.sampleSpacingMeters)) {
      spacings.add(round(r.sampleSpacingMeters))
    } else if (!(r.available===false && r.status==='unavailable' && r.heightMeters===null &&
                 r.sampleSpacingMeters===null)) throw Error('Review terrain result '+i)
    return [round(s),...coordinate.map(n=>round(n,7)),r.available?round(r.heightMeters):null]
  })
  if (spacings.size!==1) throw Error('Review terrain resolution')
  const result = {schema:'terra.shanhaiguan.v1',acquired,attribution:data.source,sourceCRS:data.sourceCRS,
    dataset:plan.dataset,sampleSpacingMeters:[...spacings][0],verticalAccuracyMeters:null,points,samples}
  load(result)
  return result
}

if (require.main===module) {
  const [index,terrain,date,output,source] = process.argv.slice(2)
  if (!output) throw Error('Usage: node import.js INDEX.json TERRAIN_DIR YYYY-MM-DD NEW_FILE.json [PLAN_SOURCE.json]')
  const result = snapshot(fs.readFileSync(index),fs.readFileSync(path.join(terrain,'plan.json')),
    JSON.parse(fs.readFileSync(path.join(terrain,'samples.json'))),date,source?fs.readFileSync(source):undefined)
  fs.writeFileSync(output,JSON.stringify(result)+'\n',{flag:'wx'})
}
module.exports = {snapshot}
