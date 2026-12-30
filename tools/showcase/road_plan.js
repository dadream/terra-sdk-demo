'use strict'

// Resample by horizontal distance along each confirmed road. Keep the exact
// shared endpoint once, so there is no drift at a leg boundary.
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const rad=Math.PI/180
function gap([a,b],[x,y]) {
  const h=Math.sin((b-y)*rad/2)**2+Math.cos(b*rad)*Math.cos(y*rad)*Math.sin((a-x)*rad/2)**2
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)))
}

function plan(lines,dataset,step) {
  if (!/^globe-[0-9a-f]{16}$/.test(dataset) || !Number.isFinite(step) || step<=0 ||
      !Array.isArray(lines) || !lines.length) throw Error('Invalid plan parameters')
  const samples=[]
  let length=0
  for (const [leg,line] of lines.entries()) {
    const path=line?.coordinates
    if (line?.kind!=='planned-driving' || line.sourceCRS!=='EPSG:4490' ||
        !Array.isArray(path) || path.length<2 || path.some(p=>!Array.isArray(p) || p.length!==2 ||
        !p.every(Number.isFinite) || Math.abs(p[0])>180 || Math.abs(p[1])>90))
      throw Error('Invalid planned road')
    if (leg && gap(samples.at(-1).coordinate,path[0])>0) throw Error('Disconnected legs')
    if (!leg) samples.push({coordinate:path[0],leg,distance:0})
    const d=[0]
    for (let i=1;i<path.length;i++) {
      if (Math.abs(path[i-1][0]-path[i][0])>180) throw Error('Antimeridian not supported')
      d.push(d.at(-1)+gap(path[i-1],path[i]))
    }
    const meters=d.at(-1),count=Math.ceil(meters/step)
    if (!meters || samples.length+count>501) throw Error('Empty road or too many samples')
    let i=1
    for (let k=1;k<count;k++) {
      const s=meters*k/count
      while (d[i]<s) i++
      const t=(s-d[i-1])/(d[i]-d[i-1])
      const coordinate=path[i-1].map((v,j)=>v+(path[i][j]-v)*t)
      samples.push({coordinate,leg,distance:length+s})
    }
    length+=meters
    samples.push({coordinate:path.at(-1),leg,distance:length})
  }
  return {dataset,sourceCRS:'EPSG:4490',length,samples}
}

if (require.main===module) {
  const [output,dataset,step,...files]=process.argv.slice(2)
  if (!files.length) throw Error('Usage: node road_plan.js plan.json DATASET MAX_STEP_METERS LEG.json ...')
  const raw=files.map(file=>fs.readFileSync(file))
  const data=plan(raw.map(b=>JSON.parse(b)),dataset,Number(step))
  data.legSHA256=raw.map(b=>createHash('sha256').update(b).digest('hex'))
  fs.writeFileSync(output,JSON.stringify(data,null,2)+'\n',{flag:'wx'})
}
module.exports={plan}
