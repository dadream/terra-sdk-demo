'use strict'

// Only the three observation points have a position on the section.
// Other map labels keep their own coordinates, including close neighbours.
;(function() {
  function check(ok,field) {
    if (!ok) throw Error('Invalid Shanhaiguan snapshot: '+field)
  }
  const local = xy=>Array.isArray(xy) && xy.length===2 && xy.every(Number.isFinite) &&
    xy[0]>119.72 && xy[0]<119.81 && xy[1]>39.96 && xy[1]<40.06
  const anchors = new Map([[0,0],[4,29],[8,68]])
  const text = s=>typeof s==='string' && s.trim().length>0

  function load(raw) {
    check(raw?.schema==='terra.shanhaiguan.v1' && text(raw.attribution) && raw.attribution.includes('天地图') &&
      raw.sourceCRS==='EPSG:4490' && /^\d{4}-\d\d-\d\d$/.test(raw.acquired),'source')
    check(/^globe-[a-f0-9]{16}$/.test(raw.dataset) && Number.isFinite(raw.sampleSpacingMeters) &&
      raw.sampleSpacingMeters>0 && raw.verticalAccuracyMeters===null,'terrain')
    check(Array.isArray(raw.samples) && raw.samples.length===69,'samples')
    const samples = raw.samples.map((row,i)=>{
      check(Array.isArray(row) && row.length===4,'sample '+i)
      const [s,x,y,h] = row
      check(local([x,y]) && Number.isFinite(s) && (h===null || Number.isFinite(h) && h>=-100 && h<1500),'sample '+i)
      if (!i) check(s===0,'origin')
      else {
        const [prev,a,b] = raw.samples[i-1]
        const meters = Math.PI/180*6371000
        const gap = meters*Math.hypot((x-a)*Math.cos((b+y)*Math.PI/360),y-b)
        check(s>prev && Math.abs(gap-(s-prev))<.05 && Math.abs(gap-150)<3,'spacing '+i)
      }
      return {s,center:[x,y],h}
    })
    const {points} = raw
    check(Array.isArray(points) && points.length===12,'places')
    const ids = new Set()
    for (const [i,p] of points.entries()) {
      check(text(p?.id) && /^[A-F0-9]{16}$/.test(p.id) && !ids.has(p.id) &&
        [p.name,p.label,p.en,p.address].every(text) && p.name.includes(p.label) && local(p.center),'place '+i)
      ids.add(p.id)
      check(p.group===(i===0?'mountain':i<8?'town':'sea') &&
        p.sample===(anchors.get(i)??null),'group or anchor '+i)
      if (p.sample!==null)
        check(p.center.every((n,j)=>samples[p.sample].center[j]===n),'anchor location '+i)
    }
    return {...raw,samples,length:samples.at(-1).s}
  }

  if (typeof module!=='undefined') module.exports = {load}
  else window.PassModel = {load}
})()
