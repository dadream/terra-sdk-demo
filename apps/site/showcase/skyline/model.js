'use strict'

const SkylineModel=(()=>{
  // Spherical Earth for surface distances and for the straight ray between
  // the observer's eye and the sampled terrain at the target's coordinates.
  const radius=6371000
  const rad=Math.PI/180
  const check=(ok,detail)=>{
    if (!ok) throw Error('Invalid Gongga skyline: '+detail)
  }
  const height=h=>Number.isFinite(h) && h>0 && h<9000
  const local=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
    p[0]>101.3 && p[0]<102 && p[1]>29.5 && p[1]<30.1
  const source=url=>typeof url==='string' &&
    /^https:\/\/(?:www\.openstreetmap\.org|lbs\.tianditu\.gov\.cn|www\.peakwiki\.org|www\.peakbagger\.com|www\.forestry\.gov\.cn)\//.test(url)

  function arc([lon,lat],[x,y]) {
    const a=lat*rad,b=y*rad,c=(x-lon)*rad
    const east=Math.sin(c)*Math.cos(b)
    const north=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(c)
    const dot=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(c)
    const angle=Math.atan2(Math.hypot(east,north),dot)
    return {angle,distance:radius*angle,bearing:(Math.atan2(east,north)/rad+360)%360}
  }

  function load(data) {
    check(data?.schema==='terra.skyline.gongga.v1' && data.source==='Copernicus DEM GLO-90' &&
      typeof data.attribution==='string' && data.attribution.trim() &&
      /^globe-[0-9a-f]{16}$/.test(data.dataset) && /^\d{4}-\d\d-\d\d$/.test(data.acquired) &&
      data.verticalAccuracyMeters===null && data.spacing===92.66,'metadata')
    const sources=new Set()
    function places(list,ids) {
      check(Array.isArray(list) && list.length===ids.length,'place count')
      list.forEach((p,i)=>{
        check(p?.id===ids[i] && !sources.has(p.sourceId) && source(p.sourceUrl) &&
          [p.name,p.en,p.sourceId].every(s=>typeof s==='string' && s.trim()) &&
          local(p.center) && height(p.h) && height(p.sdkHeight),'place')
        sources.add(p.sourceId)
      })
    }
    const ids=['jiazi','edgar','leduo','zhongshan','daduo','gongga']
    places(data.stations,['gaoersi','yaha'])
    places(data.peaks,ids)
    for (const p of data.peaks) check(height(p.altitude) && source(p.altitudeUrl),'reference altitude')
    for (const station of data.stations) {
      const targets=station.id==='gaoersi'?ids:['leduo','daduo','gongga']
      check(Array.isArray(station.peaks) && station.peaks.length===targets.length &&
        targets.every((id,i)=>station.peaks[i]===id),'station targets')
      const rays=data.ridges?.[station.id]
      check(Array.isArray(rays) && rays.length===7200,'ridge count')
      for (const row of rays) {
        check(Array.isArray(row) && row.length>0 && row.length<=8 && row.length%2===0,'ridge row')
        for (let i=0;i<row.length;i+=2) {
          const d=row[i]
          check(Number.isInteger(d) && d>(i?row[i-2]:0) && d<=78000 && d%45===0 && height(row[i+1]),'ridge')
        }
      }
    }
    const paths=data.stations.reduce((n,s)=>n+s.peaks.length,0)
    check(Array.isArray(data.paths) && data.paths.length===paths,'path count')
    for (const a of data.stations) for (const id of a.peaks) {
      const b=data.peaks.find(p=>p.id===id)
      const path=data.paths.find(p=>p?.station===a.id && p.peak===b.id)
      const {distance:total,bearing}=arc(a.center,b.center)
      const count=Math.max(2,Math.ceil(total/90))
      check(Array.isArray(path?.points) && total>1 && path.points.length===count+1,'missing or duplicate sightline')
      for (const [i,row] of path.points.entries()) {
        check(Array.isArray(row) && row.length===3,'sample')
        const [x,y,h]=row
        check(local([x,y]) && height(h),'terrain')
        if (i===0 || i===count) {
          const p=i===0?a:b
          check(p.center[0]===x && p.center[1]===y && p.h===h,'endpoint')
        } else {
          // Each point lies at a known angular fraction on the minor arc.
          // Compare arc lengths and the separation due to bearing alone.
          const point=arc(a.center,[x,y])
          check(Math.abs(point.distance-total*i/count)<.005 &&
            Math.abs(2*point.distance*Math.sin((point.bearing-bearing)*rad/2))<.005,'sampling line')
        }
      }
    }
    return data
  }

  function sight(data,stationId,peakId,eye=2) {
    const station=data.stations.find(p=>p.id===stationId)
    const peak=data.peaks.find(p=>p.id===peakId)
    check(station && peak && station.peaks.includes(peakId) &&
      Number.isFinite(eye) && eye>=0 && eye<=500,'viewpoint')
    const {points}=data.paths.find(p=>p.station===stationId && p.peak===peakId)
    const {distance,bearing,angle}=arc(station.center,peak.center)
    const step=distance/(points.length-1)
    const rise=peak.h-station.h-eye
    const a=radius+station.h+eye,b=radius+peak.h
    const elevation=Math.atan2(b*Math.cos(angle)-a,b*Math.sin(angle))/rad
    // Intersect the eye-to-peak chord with each radial at angle phi.
    // Subtracting ground gives vertical clearance. Endpoints never block.
    const samples=points.map(([x,y,h],i)=>{
      const phi=angle*i/(points.length-1)
      const line=i===0?station.h+eye:i===points.length-1?peak.h:
        a*b*Math.sin(angle)/(b*Math.sin(angle-phi)+a*Math.sin(phi))-radius
      return {s:i===points.length-1?distance:step*i,coordinate:[x,y],h,line,gap:line-h}
    })
    let critical=1
    for (let i=2;i<samples.length-1;i++)
      if (samples[i].gap<samples[critical].gap) critical=i
    const clearance=samples[critical].gap
    return {station,peak,eye,distance,bearing,rise,elevation,clearance,blocked:clearance<0,critical,step,samples}
  }
  // Samples are ordered clockwise from true north, excluding the duplicate
  // final azimuth. Cache this array between camera moves. The winning point
  // can change with eye height, especially when a nearby ridge hides a peak.
  function ridge(data,stationId,eye=60) {
    const station=data.stations.find(p=>p.id===stationId)
    check(station && [30,45,60,90].includes(eye),'ridge viewpoint')
    const rays=data.ridges[station.id]
    const [lon,lat]=station.center, sinLat=Math.sin(lat*rad), cosLat=Math.cos(lat*rad)
    const observer=radius+station.h+eye
    return rays.map((row,index)=>{
      let winner=0,best=-Infinity
      for (let i=0;i<row.length;i+=2) {
        const d=row[i]/radius,r=radius+row[i+1]
        const slope=(r*Math.cos(d)-observer)/(r*Math.sin(d))
        if (slope>best) {best=slope;winner=i}
      }
      const bearing=index*2*Math.PI/rays.length
      const d=row[winner]/radius, sinD=Math.sin(d), cosD=Math.cos(d)
      const sinY=sinLat*cosD+cosLat*sinD*Math.cos(bearing)
      const delta=Math.atan2(Math.sin(bearing)*sinD*cosLat,cosD-sinLat*sinY)
      return [lon+delta/rad,Math.asin(sinY)/rad,row[winner+1]]
    })
  }
  return {load,sight,ridge}
})()

if (typeof module!=='undefined') module.exports=SkylineModel
else window.SkylineModel=SkylineModel
