'use strict'

// The display line and the elevation profile share chainage, not vertex indices.
const TerraTrail = (() => {
  const radians = Math.PI / 180
  const radius = 6371000
  const finite = Number.isFinite
  const core = ['hongmen','zhongtianmen','kaishan','nantianmen','tianjie','yuhuangding']
  const routes = ['hongmen','dongyudao','tianwaicun','taohuayu']

  function check(ok,field) {
    if (!ok) throw Error('Invalid Taishan route: '+field)
  }

  function validate(data) {
    const {parts,stations,sections,profile,verified} = data
    check(data.schema==='terra.taishan.v1' && data.routeId==='taishan' &&
      typeof data.version==='string' && data.version.trim() && typeof verified==='boolean','metadata')
    check(data.crs==='EPSG:4326' && data.sourceCRS==='EPSG:4326','coordinates')
    // The first release supports one continuous walk. Never join separate GPX segments.
    check(Array.isArray(parts) && parts.length===1 && parts[0].id==='main','parts')
    const {vertices} = parts[0]
    check(Array.isArray(vertices) && vertices.length>=2 && vertices.length<=2048,'vertex count')
    for (const [i,v] of vertices.entries()) {
      const prev = vertices[i-1]
      check(Array.isArray(v) && v.length===3 && v.every(finite) && Math.abs(v[0])<=180 &&
        Math.abs(v[1])<=90 && (i===0 ? v[2]===0 :
          v[2]>prev[2] && (v[0]!==prev[0] || v[1]!==prev[1])),'vertex '+i)
    }
    const length = vertices.at(-1)[2]
    const within = s=>finite(s) && s>=0 && s<=length
    const ids = new Set()
    function anchor(item) {
      check(item.partId===parts[0].id && typeof item.id==='string' &&
        /^[a-z][a-z0-9-]*$/.test(item.id) && !ids.has(item.id),'anchor')
      ids.add(item.id)
    }
    check(Array.isArray(stations) && Array.isArray(sections),'markers')
    for (const [i,p] of stations.entries()) {
      anchor(p)
      check(within(p.s) && (!i || stations[i-1].s<p.s),'station '+p.id)
    }
    for (const section of sections) {
      anchor(section)
      check(within(section.startS) && within(section.endS) && section.startS<section.endS,'section')
    }
    check(profile && typeof profile.dataset==='string' && Array.isArray(profile.samples),'profile')
    const gpx = profile.dataset==='gpx'
    if (gpx) {
      check(!verified && routes.includes(data.id) && profile.stepMeters===null &&
        profile.smoothing==='none' && profile.samples.length===vertices.length,'GPX profile')
    } else {
      check(finite(profile.stepMeters) && profile.stepMeters>0 && profile.smoothing==='median3','profile')
    }
    const {samples} = profile
    check(samples.length>=2 && samples[0].s===0 && samples.at(-1).s===length,'profile bounds')
    for (const [i,p] of samples.entries()) {
      check(p.partId===parts[0].id && within(p.s) && (!i || samples[i-1].s<p.s),'sample '+i)
      if (gpx) {
        check(p.s===vertices[i][2] && p.status==='ready' && finite(p.h) && p.spacing===null,'GPX sample '+i)
        continue
      }
      if (verified && i) check(p.s-samples[i-1].s<=profile.stepMeters,'profile gap')
      check(p.status==='unavailable' ? !verified && p.h===null && p.spacing===null :
        (p.status==='ready' || p.status==='limited') && finite(p.h) &&
        finite(p.spacing) && p.spacing>0,'measurement '+i)
    }
    if (verified) {
      check(typeof data.credits==='string' && data.credits.trim() &&
        /^globe-[0-9a-f]{16}$/.test(profile.dataset),'provenance')
      const anchors = new Set(vertices.map(v=>v[2]))
      check(stations.length===core.length && stations.every((p,i)=>p.id===core[i] && anchors.has(p.s)) &&
        stations[0].s===0 && stations.at(-1).s===length,'checkpoints')
      check(sections.length===1 && sections[0].id==='shibapan' &&
        sections[0].startS===stations[2].s && sections[0].endS===stations[3].s,'Eighteen Bends')
    }
    return length
  }

  // Last entry at or before s. A missing measurement invalidates both adjacent edges.
  function index(rows,s,key='s') {
    let lo=0, hi=rows.length
    while (lo<hi) {
      const mid = (lo+hi)>>>1
      if (rows[mid][key]<=s) lo=mid+1
      else hi=mid
    }
    return lo-1
  }

  const mix = (a,b,t)=>a+(b-a)*t
  function angle(a,b) {
    const x = Math.sin((b[0]-a[0])*radians/2), y = Math.sin((b[1]-a[1])*radians/2)
    return 2*Math.asin(Math.min(1,Math.sqrt(y*y+x*x*Math.cos(a[1]*radians)*Math.cos(b[1]*radians))))
  }

  // GPX has a height at each original vertex, with no independent terrain
  // sampling interval. Keep this profile separate from reviewed GLO-90 samples.
  function fromGPX(route,anchors) {
    check(routes.includes(route?.id) && Object.keys(route).every(k=>k==='id' || k==='points') &&
      Array.isArray(route.points),'GPX track')
    const vertices = [], samples = []
    let s=0, maxGapMeters=0
    for (const [i,p] of route.points.entries()) {
      check(Array.isArray(p) && p.length===3 && finite(p[0]) && finite(p[1]) &&
        Math.abs(p[0])<=180 && Math.abs(p[1])<=90 && finite(p[2]),'GPX point '+i)
      const previous = vertices.at(-1)
      if (previous) {
        if (previous[0]===p[0] && previous[1]===p[1]) {
          check(samples.at(-1).h===p[2],'conflicting GPX heights')
          continue
        }
        const gap = angle(previous,p)*radius
        check(gap>0 && gap<=300,'GPX gap at '+i)
        s+=gap
        maxGapMeters=Math.max(maxGapMeters,gap)
      }
      vertices.push([p[0],p[1],s])
      samples.push({partId:'main',s,h:p[2],spacing:null,status:'ready'})
    }
    check(vertices.length>=2 && vertices.length<=2048,'GPX vertex count')
    check(Array.isArray(anchors) && anchors.length>=2 && anchors[0]?.index===0 &&
      anchors.at(-1)?.index===vertices.length-1,'GPX endpoints')
    const stations = anchors.map(anchor=>{
      const i = anchor?.index
      check(Number.isInteger(i) && i>=0 && i<vertices.length,'GPX anchor')
      return {id:anchor.id,partId:'main',s:vertices[i][2]}
    })
    const start = stations.find(p=>p.id==='kaishan'), end = stations.find(p=>p.id==='nantianmen')
    const sections = start && end ?
      [{id:'shibapan',partId:'main',startS:start.s,endS:end.s}] : []
    const data = {
      schema:'terra.taishan.v1',routeId:'taishan',id:route.id,version:'gpx-v1',
      sourceCRS:'EPSG:4326',crs:'EPSG:4326',credits:'GPX',verified:false,
      parts:[{id:'main',vertices}],stations,sections,
      profile:{dataset:'gpx',stepMeters:null,smoothing:'none',maxGapMeters,coarse:maxGapMeters>100,samples}
    }
    validate(data)
    return data
  }

  // A pick can be close to several traversals. Find the local minima on the
  // polyline, so a dense run of vertices doesn't produce dozens of choices.
  function candidates(vertices,[lon,lat],{point,project,maxMeters=35,maxPixels=12,currentS}) {
    if (!finite(lon) || !finite(lat) || !finite(point?.x) || !finite(point.y)) return []
    const dy = radius*radians, dx = dy*Math.cos(lat*radians)
    let previous = 1
    const hits = []
    for (let i=1;i<vertices.length;i++) {
      const a = vertices[i-1], b = vertices[i]
      const x = (lon-a[0])*dx, y = (lat-a[1])*dy
      const vx = (b[0]-a[0])*dx, vy = (b[1]-a[1])*dy
      const t = Math.min(1,Math.max(0,(x*vx+y*vy)/(vx*vx+vy*vy)))
      const minimum = (t!==0 || previous===1) && (t!==1 || i===vertices.length-1)
      previous=t
      const meters = Math.hypot(x-vx*t,y-vy*t)
      if (!minimum || !(meters<=maxMeters)) continue
      const screen = project([mix(a[0],b[0],t),mix(a[1],b[1],t)])
      if (!screen || screen.visible===false || !(Math.hypot(screen.x-point.x,screen.y-point.y)<=maxPixels)) continue
      // A hit on the current edge wins, then its immediate neighbours.
      let priority = 2
      if (finite(currentS)) {
        if (currentS>=a[2] && currentS<=b[2]) priority = 0
        else if (currentS>=(vertices[i-2] || a)[2] && currentS<=(vertices[i+1] || b)[2]) priority = 1
      }
      hits.push({s:mix(a[2],b[2],t),meters,priority})
    }
    hits.sort((a,b)=>a.priority-b.priority || a.meters-b.meters)
    return hits.filter(hit=>hit.priority===hits[0].priority).map(hit=>hit.s)
  }

  function create(data) {
    const length = validate(data)
    const {stations,profile:{samples}} = data
    const {vertices} = data.parts[0]

    function height(s) {
      const i = index(samples,s), a = samples[i], b = samples[i+1]
      if (s===a.s) return a.h
      return a.h===null || b.h===null ? null : mix(a.h,b.h,(s-a.s)/(b.s-a.s))
    }
    function at(s) {
      check(finite(s),'distance')
      s = Math.min(length,Math.max(0,s))
      const i = index(vertices,s,2), a = vertices[i], b = vertices[i+1]
      const t = b ? (s-a[2])/(b[2]-a[2]) : 0
      const coordinate = t ? [mix(a[0],b[0],t),mix(a[1],b[1],t)] : a.slice(0,2)
      const j = index(stations,s)
      return {s,coordinate,h:height(s),before:stations[j],after:stations[j+1]}
    }
    function stats(startS=0,endS=length) {
      check(finite(startS) && finite(endS) && 0<=startS && startS<=endS && endS<=length,'interval')
      const first = height(startS), last = height(endS)
      let gain=0, previous=first
      if (first===null || last===null) return {gain:null,rise:null}
      for (let i=index(samples,startS)+1;i<samples.length && samples[i].s<endS;i++) {
        const {h} = samples[i]
        if (h===null) return {gain:null,rise:null}
        gain+=Math.max(0,h-previous)
        previous=h
      }
      return {gain:gain+Math.max(0,last-previous),rise:last-first}
    }

    // playRoute advances uniformly along the shortened display line. Map that
    // angular distance back to original route meters, one clipped edge at a time.
    function playback(startS=0,endS=length) {
      check(finite(startS) && finite(endS) && 0<=startS && startS<endS && endS<=length,'playback')
      const marks = [startS]
      for (const [,,s] of vertices) if (s>startS && s<endS) marks.push(s)
      marks.push(endS)
      const coordinates = [], edges = []
      let total = 0
      for (const s of marks) {
        const {coordinate,h} = at(s)
        if (h!==null) coordinate.push(h)
        if (coordinates.length) total+=angle(coordinates.at(-1),coordinate)
        coordinates.push(coordinate)
        edges.push({s,total})
      }
      check(total>0,'playback distance')
      return {coordinates,at(progress) {
        check(finite(progress),'progress')
        if (progress<=0) return startS
        if (progress>=1) return endS
        const distance = total*progress
        const i = index(edges,distance,'total'), a = edges[i], b = edges[i+1]
        return b ? mix(a.s,b.s,(distance-a.total)/(b.total-a.total)) : endS
      }}
    }
    return {length,at,stats,playback,match:(coordinate,options)=>candidates(vertices,coordinate,options)}
  }
  return {create,fromGPX}
})()

if (typeof module !== 'undefined') module.exports = TerraTrail
if (typeof window !== 'undefined') window.TerraTrail = TerraTrail
