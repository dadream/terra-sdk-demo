'use strict'

const TaiLandmarks = (() => {
  const zones = {
    hongmen:['红门','Red Gate'],zhongtianmen:['中天门','Midway Gate'],summit:['岱顶','Summit'],
    tianwaicun:['天外村','Tianwaicun'],taohuayu:['桃花峪','Taohuayu'],dongyudao:['东御道','East Imperial']
  }
  const kinds = {
    nature:['山石古木','Nature'],temple:['寺观祠庙','Temples'],water:['溪泉水景','Water'],
    gate:['关隘交通','Gates & transport'],heritage:['人文古迹','Culture']
  }
  const stations = ['zhongtianmen','kaishan','nantianmen','tianjie','yuhuangding']
  function load(file) {
    if (file.schema!=='terra.taishan-landmarks.v1' || file.crs!=='EPSG:4490' ||
        file.source!=='Tianditu Search V2' || file.adjustment!=='none' ||
        !/^globe-[0-9a-f]{16}$/.test(file.terrain) || !/^\d{4}-\d\d-\d\d$/.test(file.acquired) ||
        !Array.isArray(file.points) || !file.points.length || file.points.length>300)
      throw Error('Invalid landmark catalog')
    const ids = new Set(), positions = new Set()
    for (const p of file.points) {
      const {id,name,en,kind,zone,lon,lat,h,rank,stop} = p
      const key = lon+','+lat
      if (Object.keys(p).some(k=>!['id','name','en','kind','zone','rank','stop','lon','lat','h','intro','reference'].includes(k)) ||
          !/^[A-F0-9]{16}$/.test(id) || ids.has(id) || positions.has(key) ||
          ![name,en].every(s=>typeof s==='string' && s.trim() && s.length<70) ||
          !Array.isArray(p.intro) || p.intro.length!==2 ||
          !p.intro.every(s=>typeof s==='string' && s.trim() && s.length<=180) ||
          (p.reference!==undefined && !/^https:\/\/(?:tsgw\.taian\.gov\.cn|tzb\.taian\.gov\.cn|shandong-chorography\.org)\/[^\s\\]+$/.test(p.reference)) ||
          !Object.hasOwn(zones,zone) || !Object.hasOwn(kinds,kind) || ![1,2,3].includes(rank) ||
          (stop!==undefined && !stations.includes(stop)) || ![lon,lat,h].every(Number.isFinite) ||
          lon<117 || lon>117.18 || lat<36.20 || lat>36.30 || h<0 || h>1800)
        throw Error('Invalid landmark '+id)
      ids.add(id)
      positions.add(key)
    }
    return file.points
  }

  // The cursor's route distance is a cross-reference. The map always uses
  // the unmodified POI coordinates, even when the nearest edge is far away.
  function nearest({lon,lat},vertices) {
    const north = 6371000*Math.PI/180, east = north*Math.cos(lat*Math.PI/180)
    let distance = Infinity, s
    for (let i=1;i<vertices.length;i++) {
      const [x,y,start] = vertices[i-1], [u,v,end] = vertices[i]
      const dx = (u-x)*east, dy = (v-y)*north
      const a = (lon-x)*east, b = (lat-y)*north
      const t = Math.max(0,Math.min(1,(a*dx+b*dy)/(dx*dx+dy*dy)))
      const gap = Math.hypot(a-t*dx,b-t*dy)
      if (gap<distance) { s=start+(end-start)*t; distance=gap }
    }
    return {s,distance}
  }

  function candidates(points,data) {
    const stops = new Set(data.stations.map(p=>p.id))
    return points.map(landmark=>({
      landmark,...nearest(landmark,data.parts[0].vertices),duplicate:stops.has(landmark.stop)
    })).sort((a,b)=>a.landmark.rank-b.landmark.rank ||
      Number(b.landmark.zone===data.id)-Number(a.landmark.zone===data.id) || a.distance-b.distance)
  }

  function filter(rows,zone,query) {
    const term = query.trim().toLowerCase()
    return rows.filter(({landmark:p})=>(!zone || zone===p.zone) &&
      (!term || p.name.includes(term) || p.en.toLowerCase().includes(term)))
  }

  function alongSegment(row,start,end) {
    return row.distance<=100 && row.s>=start && row.s<=end
  }

  // Keep the original slot numbers so gaps line up with the profile axis.
  function profileGroups(rows,length,slots) {
    if (!Number.isFinite(length) || length<=0 || !Number.isInteger(slots) || slots<=0) return []
    const ordered = rows.filter(row=>alongSegment(row,0,length)).sort((a,b)=>a.s-b.s)
    const groups = []
    for (const row of ordered) {
      const slot = Math.min(slots-1,Math.floor(row.s*slots/length))
      const group = groups.at(-1)
      if (group?.slot!==slot) {
        groups.push({slot,lead:row,rows:[row]})
        continue
      }
      group.rows.push(row)
      const {lead} = group, center = (slot+.5)*length/slots
      const order = row.landmark.rank-lead.landmark.rank ||
        Number(!!row.duplicate)-Number(!!lead.duplicate) ||
        Math.abs(row.s-center)-Math.abs(lead.s-center) || row.distance-lead.distance
      if (order<0) group.lead = row
    }
    return groups
  }

  // Use playback distance, never timers. Pausing or skipping part of the
  // route must not advance the story. Leave sparse stretches quiet.
  function chapters(rows,start,end,durationMs,preferred) {
    const count = Math.max(1,Math.floor(durationMs/4200))
    const span = (end-start)/count
    const slots = new Array(count).fill(null)
    const scores = new Array(count).fill(Infinity)
    const index = s=>Math.min(count-1,Math.floor((s-start)/span))
    for (const row of rows) {
      if (!alongSegment(row,start,end)) continue
      const i = index(row.s)
      const score = row===preferred ? -1 : row.landmark.rank +
        Math.abs(row.s-start-span*(i+.5))/span + row.distance/250
      if (score<scores[i]) {
        scores[i] = score
        slots[i] = row
      }
    }
    return s=>s>=start && s<=end ? slots[index(s)] : null
  }
  return {load,nearest,candidates,filter,profileGroups,chapters,zones,kinds}
})()
if (typeof module!=='undefined') module.exports = TaiLandmarks
