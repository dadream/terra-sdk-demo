'use strict'

;(function () {
  const modes=['historic-cities','heritage-sites','attractions']
  const text=v=>typeof v==='string' && !!v.trim()
  const pair=v=>Array.isArray(v) && v.length===2 && v.every(text)
  const key=v=>text(v) && /^[a-z][a-z-]{1,25}$/.test(v)
  const list=v=>Array.isArray(v) && v.length && v.length<=256
  function check(ok,label) {
    if (!ok) throw Error('Invalid Hebei atlas: '+label)
  }

  // Listings and reference locations have separate identities. A single
  // national listing can have multiple sites and one place can belong to
  // more than one local chapter.
  function load(raw,id) {
    check(modes.includes(id) && id===raw?.id && raw.schema==='terra.hebei-atlas.v1' &&
      raw.sourceCRS==='EPSG:4490' && text(raw.attribution) && raw.attribution.includes('天地图') &&
      /^\d{4}-\d\d-\d\d$/.test(raw.acquired) && /^globe-[a-f0-9]{16}$/.test(raw.dataset) &&
      list(raw.entries) && list(raw.points),'header')
    const points=new Map(),sourceIds=new Set(),entries=new Set(),used=new Set()
    for(const p of raw.points) {
      check(key(p?.id) && !points.has(p.id) && /^[A-F0-9]{16}$/.test(p.sourceId) &&
        !sourceIds.has(p.sourceId) && pair(p.label) && text(p.name) && p.name.includes(p.label[0]) &&
        /^15613\d{4}$/.test(p.gb) && text(p.county) && text(p.address) &&
        Array.isArray(p.center) && p.center.length===2 && p.center.every(Number.isFinite) &&
        p.center[0]>113 && p.center[0]<120 && p.center[1]>36 && p.center[1]<43 &&
        Number.isFinite(p.h) && p.h>=-100 && p.h<3000,'point')
      points.set(p.id,p)
      sourceIds.add(p.sourceId)
    }
    check(raw.references && Object.values(raw.references).every(ref=>pair(ref?.name) &&
      typeof ref.href==='string' && /^https:\/\/[a-z0-9.\-]+\.gov\.cn\//.test(ref.href)),'references')
    for(const e of raw.entries) {
      check(key(e?.id) && !entries.has(e.id) && pair(e.name) && pair(e.story) && pair(e.region) &&
        Number.isInteger(e.year) && e.year>=1961 && e.year<=Number(raw.acquired.slice(0,4)) &&
        key(e.source) && Object.hasOwn(raw.references,e.source) && list(e.stops),'listing')
      entries.add(e.id)
      if(id==='historic-cities') check(['town','district'].includes(e.category),'chapter')
      if(id==='heritage-sites') check(pair(e.era) && ['building','tomb'].includes(e.category) &&
        ({1:1961,3:1988})[e.batch]===e.year,'heritage')
      if(id==='attractions') check(['4A','5A'].includes(e.category),'rating')
      const ids=new Set()
      for(const s of e.stops) {
        check(points.has(s?.id) && !ids.has(s.id) &&
          ['site','gate','view','near','landmark'].includes(s.role),'place reference')
        ids.add(s.id)
        used.add(s.id)
      }
    }
    check(points.size===used.size,'unused place')
    return {...raw,byId:points}
  }

  function filter(entries,{category,region,era,batch}={}) {
    return entries.filter(e=>(!category || e.category===category) &&
      (!region || region===e.region[0]) && (!era || era===e.era?.[0]) &&
      (!batch || batch===String(e.batch)))
  }

  function locate(entries,point) {
    if(!key(point)) return null
    return entries.find(e=>e.stops.some(s=>s.id===point)) || null
  }

  const model={load,filter,locate}
  if (typeof module!=='undefined') module.exports=model
  else window.HebeiModel=model
})()
