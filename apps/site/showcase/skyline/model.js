'use strict'

const SkylineModel=(()=>{
  // Spherical Earth for surface distances and for the straight ray between
  // the observer's eye and the sampled terrain at the target's coordinates.
  const radius=6371000
  const rad=Math.PI/180
  const check=(ok,detail)=>{
    if (!ok) throw Error('Invalid Taishan skyline: '+detail)
  }
  const height=h=>Number.isFinite(h) && h>0 && h<2000
  const local=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
    p[0]>117 && p[0]<117.2 && p[1]>36.1 && p[1]<36.3

  function arc([lon,lat],[x,y]) {
    const a=lat*rad,b=y*rad,c=(x-lon)*rad
    const east=Math.sin(c)*Math.cos(b)
    const north=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(c)
    const dot=Math.sin(a)*Math.sin(b)+Math.cos(a)*Math.cos(b)*Math.cos(c)
    const angle=Math.atan2(Math.hypot(east,north),dot)
    return {angle,distance:radius*angle,bearing:(Math.atan2(east,north)/rad+360)%360}
  }

  function load(data) {
    check(data?.schema==='terra.skyline.tai.v1' && data.sourceCRS==='EPSG:4490' &&
      /^globe-[0-9a-f]{16}$/.test(data.dataset) && /^\d{4}-\d\d-\d\d$/.test(data.acquired) &&
      data.verticalAccuracyMeters===null && Number.isFinite(data.spacing) && data.spacing>0,'metadata')
    const sources=new Set()
    function places(list,ids) {
      check(Array.isArray(list) && list.length===ids.length,'place count')
      list.forEach((p,i)=>{
        check(p?.id===ids[i] && /^[A-F0-9]{16}$/.test(p.sourceId) && !sources.has(p.sourceId) &&
          [p.name,p.en].every(s=>typeof s==='string' && s.trim()) && local(p.center) && height(p.h),'place')
        sources.add(p.sourceId)
      })
    }
    places(data.stations,['zhongtian','zhanlu','wangmu'])
    places(data.peaks,['yuhuang','riguan','zhangren'])
    check(Array.isArray(data.paths) && data.paths.length===data.stations.length*data.peaks.length,'path count')
    for (const a of data.stations) for (const b of data.peaks) {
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
    check(station && peak && Number.isFinite(eye) && eye>=0 && eye<=500,'viewpoint')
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
  return {load,sight}
})()

if (typeof module!=='undefined') module.exports=SkylineModel
else window.SkylineModel=SkylineModel
