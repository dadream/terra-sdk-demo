'use strict'

// Join the two authorised sampling batches without exposing raw SDK results.
const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const {load}=require('../../apps/site/showcase/dem-study/model')
const round=(value,places=2)=>Number(value.toFixed(places))

function readBatch(dir) {
  const bytes=fs.readFileSync(path.join(dir,'plan.json'))
  const {planSHA256,results}=JSON.parse(fs.readFileSync(path.join(dir,'samples.json')))
  if (createHash('sha256').update(bytes).digest('hex')!==planSHA256) throw Error('Plan checksum mismatch')
  return {plan:JSON.parse(bytes),results}
}

function compare(glo90,srtm) {
  const data={schema:'terra.shanhai-profiles.v1',sourceCRS:'EPSG:4490',requestedSpacing:90,rows:[]}
  const source=glo90.plan
  for (const [name,{plan,results}] of Object.entries({glo90,srtm})) {
    if ((plan.terrain??'glo90')!==name || plan.sourceCRS!==data.sourceCRS ||
        plan.sourceSHA256!==source.sourceSHA256 || plan.samples.length!==source.samples.length ||
        results.length!==source.samples.length || plan.anchors.map(p=>p.index).join()!=='0,29,68')
      throw Error('Unexpected comparison batch')
    const levels=new Set()
    for (let i=0;i<results.length;i++) {
      const {s,coordinate}=plan.samples[i],ref=source.samples[i],p=results[i]
      if (s!==ref.s || coordinate.length!==2 || coordinate.some((n,j)=>n!==ref.coordinate[j]))
        throw Error('Mismatched location '+i)
      if (name==='glo90') data.rows.push([round(s),...coordinate.map(n=>round(n,7))])
      if (p.available===true && p.source==='cbdam-query' && Number.isFinite(p.heightMeters) &&
          p.requestedSampleSpacingMeters===90 && Number.isFinite(p.sampleSpacingMeters)) {
        data.rows[i].push(round(p.heightMeters))
        levels.add(round(p.sampleSpacingMeters))
      } else if (p.available===false && p.status==='unavailable' && p.heightMeters===null &&
          !p.reasons.includes('request-failed')) data.rows[i].push(null)
      else throw Error('Unexpected measurement '+i)
    }
    if (levels.size!==1) throw Error('Expected one sampling interval per dataset')
    data[name]={dataset:plan.dataset,spacing:[...levels][0]}
  }
  load(data)
  return data
}

if (require.main===module) {
  const [a,b,file]=process.argv.slice(2)
  if (!file) throw Error('Usage: node compare.js GLO90_DIR SRTM_DIR NEW_JSON')
  fs.writeFileSync(file,JSON.stringify(compare(readBatch(a),readBatch(b)))+'\n',{flag:'wx'})
}
module.exports={compare}
