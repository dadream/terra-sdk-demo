'use strict'

const HuihangTrail = (() => {
  const kinds = ['乡镇级地名','行政村','自然村','村屯级地名']
  const features = new Set(['绩溪县/江南村','绩溪县/岩口亭','绩溪县/黄茅培村','绩溪县/下雪堂',
    '绩溪县/上雪堂','绩溪县/永来村','临安区/浙基田'])
  const finite = Number.isFinite
  function check(ok,field) {
    if (!ok) throw Error('Invalid Huihang snapshot: '+field)
  }

  function load(data) {
    check(data?.schema==='terra.huihang.v1' && /^[a-f0-9]{64}$/.test(data.gpxSHA256) &&
      /^\d{4}-\d\d-\d\d$/.test(data.acquired) && data.attribution?.includes('天地图'),'source')
    const {points,places} = data
    check(Array.isArray(points) && points.length>=2 && points.length<=2048,'points')
    const local = (x,y)=>finite(x) && finite(y) && x>118.7 && x<118.9 && y>30.1 && y<30.19
    for (const [i,row] of points.entries()) {
      check(Array.isArray(row) && row.length===4,'row')
      const [lon,lat,h,s] = row
      check(local(lon,lat) && finite(h) && finite(s),'coordinates')
      if (i===0) { check(s===0,'origin'); continue }
      const [x,y,,prev] = points[i-1]
      const gap = Math.hypot((lon-x)*96345,(lat-y)*110855)
      check(gap>0 && s>prev && s-prev<=300 && Math.abs(s-prev-gap)<.5,'chainage')
    }
    const length = points.at(-1)[3]
    function at(s) {
      check(finite(s),'distance')
      s=Math.max(0,Math.min(s,length))
      let lo=0,hi=points.length-1
      while (lo+1<hi) {
        const mid=(lo+hi)>>>1
        if (points[mid][3]>s) hi=mid
        else lo=mid
      }
      const a=points[lo],b=points[hi],f=(s-a[3])/(b[3]-a[3])
      const mix = i=>a[i]+(b[i]-a[i])*f
      return {s,h:mix(2),coordinate:[mix(0),mix(1)]}
    }
    check(Array.isArray(places) && places.length<=300,'places')
    const ids = new Set(), landmarks = new Set()
    const refs = places.map(p=>{
      check(/^[A-F0-9]{16}$/.test(p.id) && !ids.has(p.id) && typeof p.name==='string' &&
        p.name.trim() && kinds.includes(p.kind) &&
        ['绩溪县','临安区'].includes(p.county) && typeof p.town==='string','place')
      ids.add(p.id)
      const key = p.county+'/'+p.name
      const featured = features.has(key)
      if (featured) {
        check(!landmarks.has(key),'ambiguous checkpoint')
        landmarks.add(key)
      }
      check(local(p.lon,p.lat) && [0,1,2,3].includes(p.box) && finite(p.s) && p.s>=0 &&
        p.s<=length && finite(p.offset) && p.offset>=0,'reference')
      const [x,y]=at(p.s).coordinate
      check(Math.abs(Math.hypot((p.lon-x)*96345,(p.lat-y)*110855)-p.offset)<5,'offset')
      return {...p,featured}
    })
    for (const name of features) check(landmarks.has(name),name)

    const summit = points.reduce((a,b)=>a[2]>=b[2]?a:b)
    // The western turn and the foot of the climb are reviewed GPX vertices.
    // A changed track must be reviewed again before reusing these chapters.
    const turn = 7310.93, foot = 8175.19, peak = summit[3]
    check([turn,foot].every(s=>points.some(p=>p[3]===s)) && foot<peak && peak<length,'chapters')
    const sections = [
      ['all',0,length],['valley',0,turn],['turn',turn,foot],['climb',foot,peak],['descent',peak,length]
    ].map(([id,startS,endS])=>({id,startS,endS,rise:at(endS).h-at(startS).h}))
    const stations = [{id:'start',s:0},{id:'peak',s:peak},{id:'end',s:length},
      ...refs.filter(p=>p.featured && p.s>0 && p.offset<=100)]
      .sort((a,b)=>a.s-b.s)
    const samples = points.map(([,,h,s])=>({h,s}))
    return {points,length,at,peak,sections,stations,profile:{samples},places:refs,
      within(km){return refs.filter(p=>p.box<=km)}}
  }
  return {load}
})()

if (typeof module!=='undefined') module.exports=HuihangTrail
