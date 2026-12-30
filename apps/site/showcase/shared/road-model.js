'use strict'

// The road geometry and DEM are independent. Both are addressed by cumulative
// horizontal distance on a 6371 km sphere, never by the provider's km total.
const RoadModel = (() => {
  const rad=Math.PI/180
  function distance([x,y],[u,v]) {
    const a=Math.sin((v-y)*rad/2),b=Math.sin((u-x)*rad/2)
    return 12742000*Math.asin(Math.sqrt(a*a+b*b*Math.cos(y*rad)*Math.cos(v*rad)))
  }
  function check(ok,what) {
    if (!ok) throw Error('Invalid road data: '+what)
  }
  // Return the containing edge. Interpolate distance and terrain separately.
  function edge(rows,s) {
    let i=0,j=rows.length-1
    while (i+1<j) {
      const m=(i+j)>>1
      if (rows[m].s>s) j=m
      else i=m
    }
    const a=rows[i],b=rows[j]
    return [a,b,(s-a.s)/(b.s-a.s)]
  }
  function nearest(rows,coordinate) {
    const [lon,lat]=coordinate
    const east=111195*Math.cos(lat*rad),north=111195
    let offset=Infinity,s
    for (let i=1;i<rows.length;i++) {
      const a=rows[i-1],b=rows[i],x=(lon-a.x)*east,y=(lat-a.y)*north
      const dx=(b.x-a.x)*east,dy=(b.y-a.y)*north
      const f=Math.min(1,Math.max(0,(x*dx+y*dy)/(dx*dx+dy*dy)))
      const d=Math.hypot(x-dx*f,y-dy*f)
      if (d<offset) { offset=d; s=a.s+(b.s-a.s)*f }
    }
    return {s,offset}
  }
  function load(data,id) {
    const cycling=id==='cycling'
    check((cycling || id==='sichuan-drive') && data?.id===id && data.schema==='terra.road.v1' &&
      data.source==='天地图驾车路线规划' && data.sourceCRS==='EPSG:4490' &&
      /^\d{4}-\d{2}-\d{2}$/.test(data.date),'source')
    const {coordinates,profile,legs}=data
    const valid=p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
      (cycling ? p[0]>115.9 && p[0]<116.2 && p[1]>39.9 && p[1]<40.2 :
        p[0]>100.9 && p[0]<102.1 && p[1]>29.8 && p[1]<30.3)
    check(Array.isArray(coordinates) && coordinates.length>=2 && coordinates.length<=2048,'vertices')
    let length=0,maxGap=0
    const geometry=coordinates.map((p,i)=>{
      check(valid(p),'coordinate '+i)
      if (i) {
        const gap=distance(coordinates[i-1],p)
        check(gap>0 && gap<=(cycling?500:3000),'gap '+i)
        maxGap=Math.max(maxGap,gap)
        length+=gap
      }
      return {s:length,x:p[0],y:p[1]}
    })
    check(Array.isArray(legs) && legs.length===(cycling?1:2) &&
      legs.at(-1)?.endIndex===geometry.length-1,'leg count')
    const sections=legs.map(({endIndex,distanceKm},i)=>{
      const from=i?legs[i-1].endIndex:0
      check(Number.isInteger(endIndex) && endIndex>from && endIndex<geometry.length,'leg endpoint')
      const startS=geometry[from].s,endS=geometry[endIndex].s
      check(Number.isFinite(distanceKm) && distanceKm>0 &&
        Math.abs((endS-startS)/1000-distanceKm)<distanceKm*.03,'planner distance')
      return {startS,endS,distanceKm}
    })
    check(/^globe-[0-9a-f]{16}$/.test(profile?.dataset) && Array.isArray(profile.samples) &&
      profile.samples.length>=2 && profile.samples.length<=501,'profile')
    const samples=profile.samples.map((p,i)=>{
      check(Array.isArray(p) && p.length===3 && p.every(Number.isFinite),'sample '+i)
      const [s,h,spacing]=p
      check(h>0 && h<6000 && spacing>0 && spacing<=500 && s>=0 &&
        (i===0 ? s===0 : s>profile.samples[i-1][0] && s-profile.samples[i-1][0]<=(cycling?150:600)),
      'profile coverage '+i)
      return {s,h,spacing}
    })
    check(Math.abs(samples.at(-1).s-length)<.05 && samples.at(-2).s<length,'profile endpoint')
    samples.at(-1).s=length
    const ids=cycling?['danli','jiangou','miaofeng']:['kangding','zheduo','xinduqiao','yajiang']
    check(Array.isArray(data.stations) && data.stations.length===ids.length,'landmarks')
    const stations=data.stations.map((p,i)=>{
      check(p?.id===ids[i] && valid(p.coordinate) && /^[A-F0-9]{16}$/.test(p.hotPointID) &&
        [p.name,p.en].every(n=>typeof n==='string' && n.length && n.length<=40),'landmark '+i)
      const snap=nearest(geometry,p.coordinate)
      check(snap.offset<=100,'distant landmark')
      return {...p,...snap}
    })
    check(stations[0].s===0 && length-stations.at(-1).s<5 &&
      stations.every((p,i)=>!i || stations[i-1].s<p.s) &&
      (cycling || Math.abs(stations[2].s-sections[0].endS)<1),'landmark order')
    stations.at(-1).s=length

    function at(s) {
      check(Number.isFinite(s),'position')
      s=Math.min(length,Math.max(0,s))
      const [a,b,t]=edge(geometry,s),[c,d,f]=edge(samples,s)
      return {s,h:c.h+f*(d.h-c.h),coordinate:[a.x+t*(b.x-a.x),a.y+t*(b.y-a.y)]}
    }
    // Keep all bends, adding terrain samples on the widely spaced mountain roads.
    const marks=geometry.map(p=>p.s)
    for (const {s} of samples) {
      const [a,b]=edge(geometry,s)
      if (Math.min(s-a.s,b.s-s)>1) marks.push(s)
    }
    const points=marks.sort((a,b)=>a-b).map(s=>{
      const p=at(s)
      return [...p.coordinate,p.h,s]
    })
    function slice(startS,endS) {
      check(startS>=0 && startS<endS && endS<=length,'range')
      const xyz=s=>{
        const p=at(s)
        return [...p.coordinate,p.h]
      }
      return [xyz(startS),...points.filter(p=>p[3]>startS+1 && p[3]<endS-1).map(p=>p.slice(0,3)),xyz(endS)]
    }
    // The final straight connection to the scenic POI is only a map reference.
    // End both charts at the last real DEM sample before that connector.
    const usable=cycling?samples.filter(p=>p.s<=geometry.at(-2).s):samples
    const analysisLength=usable.at(-1).s
    check(!cycling || (analysisLength>20000 && length-analysisLength>400 &&
      length-analysisLength<550 && length-geometry.at(-2).s>400),'connector')
    return {length,maxGap,points,profile:{samples:usable,dataset:profile.dataset},
      sections,stations,analysisLength,at,slice}
  }

  function climbs(trail,span) {
    const {analysisLength:length,at,profile:{samples}}=trail
    check(Number.isFinite(span) && span>0 && span<=length,'window')
    function measure(start) {
      check(Number.isFinite(start),'window start')
      const startS=Math.min(length-span,Math.max(0,start)),endS=startS+span
      const from=at(startS).h,to=at(endS).h,rise=to-from
      const between=samples.filter(p=>p.s>startS && p.s<endS)
      const climbing=to>from && [...between,{h:to}].every((p,i)=>p.h>=(i?between[i-1].h:from))
      return {startS,endS,from,to,rise,grade:100*rise/span,climbing}
    }
    // For a piecewise linear profile the change over a fixed distance is
    // linear until either edge meets a sample. Test both sets of breakpoints.
    const starts=new Set([0,length-span])
    for (const p of samples) {
      if (p.s+span<=length) starts.add(p.s)
      if (p.s>=span) starts.add(p.s-span)
    }
    const rows=[...starts].sort((a,b)=>a-b).map(measure)
    const ranked=[...rows].sort((a,b)=>b.grade-a.grade || a.startS-b.startS)
    const best=[]
    for (const row of ranked) {
      if (best.length===3 || row.grade<=0) break
      if (!best.some(p=>Math.abs(p.startS-row.startS)<span-.001)) best.push(row)
    }
    return {measure,rows,best,continuous:ranked.find(row=>row.climbing)}
  }
  return {load,climbs,distance}
})()

if (typeof module!=='undefined') module.exports=RoadModel
