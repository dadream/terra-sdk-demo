'use strict'

// The arcs connect explicitly selected POIs for terrain observation only.
const fs = require('node:fs')
const {createHash} = require('node:crypto')
const {parseArgs} = require('node:util')
const Transect = require('../../apps/site/showcase/transect/profile')

function section(data,dataset,ids,step=150) {
  if (!Array.isArray(data?.points) || !Array.isArray(ids) || ids.length<2 ||
      ids.some(id=>typeof id!=='string' || !id.trim())) throw Error('Expected points and at least two anchor IDs')
  if (typeof dataset!=='string' || !/^globe-[0-9a-f]{16}$/.test(dataset)) throw Error('Invalid GLO-90 dataset')
  if (!Number.isFinite(step) || step<=0) throw Error('Expected a positive step in meters')
  const selected = new Set(ids), byId = new Map()
  for (const p of data.points) {
    if (!selected.has(p?.hotPointID)) continue
    if (byId.has(p.hotPointID)) throw Error('Ambiguous anchor '+p.hotPointID)
    byId.set(p.hotPointID,p)
  }
  const anchors = ids.map(id=>{
    const point = byId.get(id)
    if (!point) throw Error('Missing anchor '+id)
    return {name:point.name,id,coordinate:point.center}
  })
  const segments = [], samples = [{s:0,coordinate:anchors[0].coordinate}]
  anchors[0].index = 0
  let length = 0
  for (let i=1;i<anchors.length;i++) {
    const a = anchors[i-1].coordinate, b = anchors[i].coordinate
    const arc = Transect.plan(a,b,1)
    if (!arc) throw Error('Invalid endpoints for segment '+i)
    const count = Math.max(1,Math.round(arc.length/step))
    if (samples.length+count>501) throw Error('Section exceeds 501 samples, increase the step')
    const part = count===1 ? arc : Transect.plan(a,b,count)
    for (const point of part.samples.slice(1)) samples.push({s:length+point.s,coordinate:point.coordinate})
    length += part.length
    segments.push({length:part.length,count,step:part.step})
    anchors[i].index = samples.length-1
  }
  return {dataset,source:data.source,sourceCRS:data.sourceCRS,purpose:'锚点间地形观测剖面',
    method:'short great-circle arcs',length,anchors,segments,samples}
}

if (require.main===module) {
  try {
    const {values,positionals} = parseArgs({allowPositionals:true,options:{step:{type:'string',default:'150'}}})
    const [input,output,dataset,...ids] = positionals
    if (ids.length<2) throw Error('Usage: node section.js indexed.json plan.json DATASET ID ID... [--step 150]')
    const bytes = fs.readFileSync(input)
    const plan = section(JSON.parse(bytes),dataset,ids,Number(values.step))
    plan.sourceSHA256 = createHash('sha256').update(bytes).digest('hex')
    fs.writeFileSync(output,JSON.stringify(plan,null,2)+'\n',{flag:'wx'})
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
module.exports = {section}
