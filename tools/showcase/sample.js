'use strict'

// Input driver for scripts/run_chromium_evidence.js. Only the loopback
// workbench gets coordinates. Never install this script on the public site.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {setTimeout:wait} = require('node:timers/promises')

const spacing = 90

function checkResult(result) {
  if (!Array.isArray(result?.reasons) || result.reasons.some(reason=>typeof reason!=='string'))
    throw Error('Invalid terrain result')
  if (result.reasons.includes('request-failed')) throw Error('Terrain request failed, rerun to resume')
  const measured = result.available===true && result.source==='cbdam-query' &&
    ['ready','limited'].includes(result.status) && Number.isFinite(result.heightMeters) &&
    Number.isFinite(result.sampleSpacingMeters) && result.sampleSpacingMeters>0
  const missing = result.available===false && result.status==='unavailable' &&
    ['cbdam-query','reference-sphere'].includes(result.source) &&
    result.heightMeters===null && result.sampleSpacingMeters===null
  if (!(measured || missing) ||
      (result.requestedSampleSpacingMeters!==undefined && result.requestedSampleSpacingMeters!==spacing))
    throw Error('Invalid terrain result')
}

module.exports = async ({evaluate,deadline},batch='SHOWCASE_BATCH') => {
  const directory = process.env[batch]
  if (!directory) throw Error('Set '+batch+' to a sampling batch directory')
  const bytes = fs.readFileSync(path.join(directory,'plan.json'))
  const planSHA256 = createHash('sha256').update(bytes).digest('hex')
  const {dataset,samples,terrain='glo90'} = JSON.parse(bytes) ?? {}
  if (!['glo90','srtm'].includes(terrain) || typeof dataset!=='string' || !/^globe-[0-9a-f]{16}$/.test(dataset) ||
      !Array.isArray(samples) || !samples.length || samples.length>501)
    throw Error('Unexpected sampling plan')
  for (const [i,sample] of samples.entries()) {
    const xy = sample?.coordinate
    if (!Array.isArray(xy) || xy.length!==2 || !xy.every(Number.isFinite) ||
        Math.abs(xy[0])>180 || Math.abs(xy[1])>90) throw Error('Invalid coordinate at sample '+i)
  }
  const output = path.join(directory,'samples.json')
  const saved = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output)) : {planSHA256,results:[]}
  if (saved?.planSHA256!==planSHA256 || !Array.isArray(saved.results) || saved.results.length>samples.length)
    throw Error('Cannot resume with a different plan')
  saved.results.forEach(checkResult)

  let ready = false
  try {
    while (Date.now()<deadline-15000) {
      try {
        ready = await evaluate('!!window.__terraProductDemo')
      } catch (error) {
        if (!/execution context/i.test(error.message)) throw error
      }
      if (ready) break
      await wait(100)
    }
    if (!ready) throw Error('Globe workbench not ready')
    const ok = await evaluate(`location.hostname==='127.0.0.1' && location.pathname==='/demo/globe/' &&
      location.search==='?terrain=${terrain}&imagery=none' &&
      document.body.dataset.${terrain}==='${dataset}' &&
      performance.getEntriesByName(location.origin+'/terra/v1/datasets/${dataset}/manifest').length>0`)
    if (!ok) throw Error('Expected a matching local Globe workbench and '+terrain+' revision')
    for (const {coordinate} of samples.slice(saved.results.length)) {
      if (Date.now()>=deadline-15000) throw Error('Out of time, rerun to resume')
      const result = await evaluate(`window.__terraProductDemo.viewer.queryTerrain(${JSON.stringify(coordinate)},
        {sampleSpacingMeters:${spacing},timeoutMs:10000,signal:AbortSignal.timeout(11000)})`)
      checkResult(result)
      saved.results.push(result)
      const tmp = output+'.'+process.pid
      fs.writeFileSync(tmp,JSON.stringify(saved)+'\n',{flag:'wx'})
      fs.renameSync(tmp,output)
    }
  } finally {
    if (ready) await evaluate('window.__terraProductDemo.destroy()')
  }
  await evaluate("document.documentElement.dataset.terraStatus='passed'")
}
