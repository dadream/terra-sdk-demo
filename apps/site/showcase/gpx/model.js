'use strict'

const GpxTrack = (() => {
  const maxBytes=10*1024*1024, maxPoints=50000
  const rad=Math.PI/180
  const fail=code=>{ throw Error(code) }
  const valid=(n,limit)=>Number.isFinite(n) && Math.abs(n)<=limit
  function meters(a,b) {
    const x=Math.sin((b[0]-a[0])*rad/2), y=Math.sin((b[1]-a[1])*rad/2)
    return 12742000*Math.asin(Math.sqrt(Math.min(1,y*y+x*x*Math.cos(a[1]*rad)*Math.cos(b[1]*rad))))
  }

  // Restrict parsing to direct GPX track children. Ignore descriptions,
  // extensions, timestamps, links and waypoints, even if they mimic tracks.
  function parse(text,parser=new DOMParser()) {
    if (text.length>maxBytes) fail('size')
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) fail('xml')
    const doc=parser.parseFromString(text,'application/xml')
    const root=doc.documentElement, ns=root?.namespaceURI
    if (doc.doctype || root?.localName!=='gpx' || doc.querySelector('parsererror') ||
        (ns && !['http://www.topografix.com/GPX/1/1','http://www.topografix.com/GPX/1/0'].includes(ns)))
      fail('xml')
    function* children(node,name) {
      for (const child of node.children)
        if (child.localName===name && child.namespaceURI===ns) yield child
    }
    function number(value) {
      return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value?.trim()) ? Number(value) : NaN
    }
    const parts=[]
    let count=0
    for (const track of children(root,'trk')) for (const seg of children(track,'trkseg')) {
      const rows=[]
      for (const p of children(seg,'trkpt')) {
        if (++count>maxPoints) fail('points')
        const ele=children(p,'ele').next().value
        const h=number(ele?.textContent)
        rows.push([number(p.getAttribute('lon')),number(p.getAttribute('lat')),Number.isFinite(h)?h:null])
      }
      parts.push(rows)
    }
    return prepare(parts)
  }

  function prepare(parts) {
    const segments=[]
    let total=0, skipped=0, count=0
    for (const rows of parts) {
      const points=[]
      let length=0, low=Infinity, high=-Infinity, missing=0
      for (const [lon,lat,h] of rows) {
        if (++count>maxPoints) fail('points')
        if (!valid(lon,180) || !valid(lat,90)) fail('position')
        const coordinate=[lon,lat]
        if (points.length) {
          const d=meters(points.at(-1).coordinate,coordinate)
          if (d<1e-6) continue
          length+=d
        }
        const elevation=valid(h,100000) ? h : null
        if (elevation==null) missing++
        else {
          low=Math.min(low,h)
          high=Math.max(high,h)
        }
        points.push({s:length,coordinate,h:elevation})
      }
      if (length<1) { skipped++; continue }
      const present=missing<points.length
      segments.push({points,length,missing,low:present?low:null,high:present?high:null})
      total+=length
    }
    if (!segments.length) fail('empty')
    return {total,segments,skipped}
  }

  // Both series are read at the exact same original position. Never
  // interpolate a missing measurement or measure between adjacent segments.
  function nearest(rows,s) {
    let a=0,b=rows.length-1
    while (a+1<b) {
      const i=(a+b)>>>1
      if (rows[i].s<s) a=i
      else b=i
    }
    return s-rows[a].s<=rows[b].s-s ? a : b
  }
  function sampling({points,length}) {
    const intervals=Math.min(128,Math.max(2,Math.ceil(length/90)))
    const samples=[]
    for (let j=0;j<=intervals;j++) {
      const source=points[nearest(points,length*j/intervals)]
      if (samples.at(-1)?.s!==source.s) samples.push({
        s:source.s,coordinate:source.coordinate,record:source.h,h:null,spacing:null,limited:false
      })
    }
    return {samples}
  }

  // Preserve endpoints and sharp bends when scaling the displayed line.
  // Each bucket contributes the vertex furthest from its neighbours' chord.
  function simplify(points,limit=1024) {
    if (points.length<=limit) return points
    const result=[points[0]],step=(points.length-2)/(limit-2)
    const wrap=d=>((d+540)%360)-180
    for (let k=0;k<limit-2;k++) {
      const a=1+Math.floor(k*step), b=k===limit-3 ? points.length-1 : 1+Math.floor((k+1)*step)
      const [x,y]=result.at(-1).coordinate,[x2,y2]=points[b].coordinate
      const scale=Math.cos(y*rad), dx=wrap(x2-x)*scale,dy=y2-y
      let largest=-1,next
      for (let j=a;j<b;j++) {
        const [u,v]=points[j].coordinate
        const delta=Math.abs(wrap(u-x)*scale*dy-(v-y)*dx)
        if (delta>largest) { largest=delta; next=points[j] }
      }
      if (meters(result.at(-1).coordinate,next.coordinate)>1e-6) result.push(next)
    }
    if (meters(result.at(-1).coordinate,points.at(-1).coordinate)<=1e-6) result.pop()
    result.push(points.at(-1))
    return result
  }

  // A camera gesture ends SDK playback. Keep its exact chainage, even on
  // a sparse track with no terrain sampling point near the interruption.
  function remaining(points,s) {
    if (!(s>0) || s>=points.at(-1).s) return points
    const next=points.findIndex(p=>p.s>s)
    const a=points[next-1],b=points[next]
    if (s===a.s) return points.slice(next-1)
    const t=(s-a.s)/(b.s-a.s)
    const [lon,lat]=a.coordinate,[x,y]=b.coordinate
    const longitude=((lon+((x-lon+540)%360-180)*t+540)%360)-180
    const h=a.h==null || b.h==null ? null : a.h+(b.h-a.h)*t
    return [{coordinate:[longitude,lat+(y-lat)*t],h,s},...points.slice(next)]
  }

  // playRoute measures distance along its simplified line. Transfer progress
  // back to original segment chainage, including out-and-back sections.
  function playback(points) {
    let length=0
    const marks=points.map((p,i)=>{
      if (i) length+=meters(points[i-1].coordinate,p.coordinate)
      return {s:length,original:p.s}
    })
    return progress=>{
      if (progress<=0) return points[0].s
      if (progress>=1) return points.at(-1).s
      const s=progress*length
      let i=nearest(marks,s)
      if (marks[i].s>s) i--
      const a=marks[i], b=marks[i+1]
      return b ? a.original+(b.original-a.original)*(s-a.s)/(b.s-a.s) : a.original
    }
  }
  // For local tracks fit the projected vertices, keeping the playback
  // controls and attribution clear. Use the SDK fit on global extents.
  function frame(segment,fallback,width,height) {
    const {points,low,high}=segment
    let west=180,east=-180,north=-90,south=90
    for (const {coordinate:[x,y]} of points) {
      west=Math.min(west,x)
      east=Math.max(east,x)
      north=Math.max(north,y)
      south=Math.min(south,y)
    }
    if (east-west>3 || north-south>3 || !width || !height) return fallback
    const x=(east+west)/2,y=(north+south)/2,z=low==null?fallback.target.heightMeters:(low+high)/2
    const mx=111195*Math.cos(y*rad),my=111195
    const [a,b]=points[0].coordinate,[u,v]=points.at(-1).coordinate
    const bearing=Math.atan2((u-a)*mx,(v-b)*my)/rad
    const heading=(bearing-(width>height?76:30)+540)%360-180
    const sin=Math.sin(heading*rad),cos=Math.cos(heading*rad)
    const tilt=28,up=Math.sin(tilt*rad),forward=Math.cos(tilt*rad)
    const focal=height/(2*Math.tan(15*rad))
    let range=2300
    for (const {coordinate:[lon,lat],h} of points) {
      const dx=(lon-x)*mx,dy=(lat-y)*my,dz=h==null?0:h-z
      const side=dx*cos-dy*sin,along=dx*sin+dy*cos
      const depth=along*up-dz*forward
      const hFit=Math.abs(side)/Math.max(width*.26,width*.44-54)
      const vFit=Math.abs(along*forward+dz*up)/Math.max(height*.17,height*.45-115)
      range=Math.max(range,Math.max(hFit,vFit)*focal-depth)
    }
    return {...fallback,headingDegrees:heading,tiltDegrees:tilt,rangeMeters:range,
      target:{longitudeDegrees:x,latitudeDegrees:y,heightMeters:z}}
  }
  return {maxBytes,parse,prepare,meters,nearest,sampling,simplify,remaining,playback,frame}
})()
if (typeof module!=='undefined') module.exports=GpxTrack
