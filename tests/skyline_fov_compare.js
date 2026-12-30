'use strict'

// Compare completed runs from skyline_fov_driver.js. The SDK version string can
// be the same for a local build and the release, so use the observed capability.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const runs=process.argv.slice(2).map(dir=>JSON.parse(fs.readFileSync(path.join(dir,'summary.json'))))
const old=runs.filter(r=>!r.initial.native),current=runs.filter(r=>r.initial.native)
assert(old.length && old.length===current.length,'Supply equally many crop and native run directories')
const median=values=>{
  const a=[...values].sort((x,y)=>x-y)
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}
const baseline=old[0]
// Archived runs have a narrower panorama. Do not mix framings in a comparison.
const fovs={wide:Math.abs(baseline.phases[0].horizontalDegrees-26.46)<.04?26.46:44,group:20.26,detail:12}
for (const r of runs) {
  assert.equal(r.phases.length,6)
  assert.deepEqual(r.viewport,baseline.viewport)
  for (const p of [r.initial,...r.phases]) {
    assert.equal(p.native,r.initial.native)
    assert.equal(p.creates,1)
    assert.equal(p.dataset,baseline.initial.dataset)
    assert.deepEqual(p.sceneCSS,baseline.initial.sceneCSS)
    assert.deepEqual(p.view.position,baseline.initial.view.position)
    assert.equal(Boolean(p.view.fixedPosition),p.native)
    if (p.native) assert.deepEqual(p.buffer,p.sceneCSS)
    assert.deepEqual(p.errors,[])
    assert.notEqual(p.status,'failed')
  }
}
function stats(group) {
  const values=fn=>median(group.map(fn))
  return {buffer:group[0].buffer,visibleHeight:group[0].visibleBufferHeight,
    p95Ms:values(p=>p.raf.p95Ms),over50Ms:group.reduce((n,p)=>n+p.raf.over50Ms,0),
    terrainFetches:values(p=>p.requestsDelta.terrain),imageryTiles:values(p=>p.requestsDelta.imageryTiles),
    current:group.filter(p=>p.current).length,ready:group.filter(p=>p.ready).length}
}
const rows=baseline.phases.map((ref,i)=>{
  const {lens,rotate}=ref
  const select=group=>group.map(r=>r.phases[i])
  let maxPeakErrorPx=0
  for (const p of select(runs)) {
    assert.equal(p.lens,lens)
    assert.equal(p.rotate,rotate)
    assert(Math.abs(p.horizontalDegrees-fovs[lens])<(p.native ? .01 : .04))
    for (const key of ['headingDegrees','pitchDegrees']) assert(Math.abs(p.view[key]-ref.view[key])<.001)
    assert.equal(p.peaks.length,6)
    assert.equal(p.peaks.filter(q=>q.anchor).length,lens==='detail'?3:6)
    for (const q of p.peaks) {
      const a=ref.peaks.find(v=>v.id===q.id)
      assert.equal(!!q.label,!!a.label)
      assert.equal(!!q.anchor,!!a.anchor)
      if (q.anchor) maxPeakErrorPx=Math.max(maxPeakErrorPx,
        Math.hypot(q.anchor[0]-a.anchor[0],q.anchor[1]-a.anchor[1]))
    }
  }
  assert(maxPeakErrorPx<1,lens+' peak alignment drift')
  const crop=stats(select(old)),native=stats(select(current))
  const area=p=>p.buffer[0]*p.buffer[1]
  return {lens,rotate,crop,native,maxPeakErrorPx,pixelReduction:1-area(native)/area(crop)}
})
function requests(group) {
  const last=group.map(r=>r.phases.at(-1).requests)
  return Object.fromEntries(Object.keys(last[0]).map(k=>[k,median(last.map(r=>r[k]))]))
}
console.log(JSON.stringify({runsPerVersion:old.length,rows,cumulativeMedian:{crop:requests(old),native:requests(current)}},null,2))
