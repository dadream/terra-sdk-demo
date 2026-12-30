'use strict'

const fs = require('node:fs')
const {byId: poiIndex} = require('../../../../../tools/showcase/tianditu')
const path = require('node:path')
const {createHash} = require('node:crypto')
const review = require('./landmark_review.json')

// Join only explicitly reviewed IDs. No fuzzy-name fallback or snapping.
function plan(pages,dataset,catalog=review) {
  if (!/^globe-[0-9a-f]{16}$/.test(dataset)) throw Error('Invalid terrain revision')
  if (pages.some(row=>row.status!==1000 || row.received<row.points.length)) throw Error('Invalid search page')
  const byId = poiIndex(pages.flatMap(row=>row.points))
  const ids = new Set(), coords = new Set()
  const samples = catalog.map(({id,name})=>{
    const p = byId.get(id)
    if (!p || p.name!==name || !['156370902','156370911'].includes(p.countyCode) ||
        !['180400','190401','260204','180306','160205'].includes(p.typeCode))
      throw Error('Unmatched landmark '+name)
    const coordinate = p.lonlat.split(',').map(Number)
    const [x,y] = coordinate
    if (coordinate.length!==2 || !(x>=117 && x<=117.18 && y>=36.20 && y<=36.30) ||
        ids.has(id) || coords.has(String(coordinate))) throw Error('Unexpected or duplicate position '+name)
    ids.add(id)
    coords.add(String(coordinate))
    return {id,coordinate}
  })
  return {dataset,samples}
}

function snapshot(bytes,saved,acquired,catalog=review) {
  const {dataset,samples} = JSON.parse(bytes)
  if (createHash('sha256').update(bytes).digest('hex')!==saved.planSHA256 ||
      samples.length!==catalog.length || samples.length!==saved.results.length)
    throw Error('Terrain samples do not match the plan')
  const points = catalog.map((p,i)=>{
    const q = saved.results[i], {id,coordinate:[lon,lat]} = samples[i]
    if (id!==p.id || !q.available || q.source!=='cbdam-query' || !['ready','limited'].includes(q.status) ||
        !Number.isFinite(q.heightMeters) || !(q.sampleSpacingMeters>0)) throw Error('Missing terrain at '+p.name)
    return {...p,lon,lat,h:Math.round(q.heightMeters)}
  })
  return {schema:'terra.taishan-landmarks.v1',source:'Tianditu Search V2',acquired,
    crs:'EPSG:4490',adjustment:'none',terrain:dataset,points}
}

if (require.main===module) {
  const [dir,mode,value] = process.argv.slice(2)
  const read = file=>fs.readFileSync(path.join(dir,file))
  const write = (file,text)=>fs.writeFileSync(path.join(dir,file),text+'\n',{flag:'wx'})
  if (mode==='plan') {
    const pages = ['category.json','names.json'].flatMap(file=>JSON.parse(read(file)))
    write('plan.json',JSON.stringify(plan(pages,value)))
  } else if (mode==='export' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const file = snapshot(read('plan.json'),JSON.parse(read('samples.json')),value)
    write('landmarks.json',JSON.stringify(file))
  } else throw Error('Expected plan DATASET or export YYYY-MM-DD')
}
module.exports = {plan,snapshot}
