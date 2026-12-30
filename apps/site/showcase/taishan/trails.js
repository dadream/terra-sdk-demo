'use strict'

// Locate approximate editorial markers on the supplied polyline. A replacement
// GPX must still pass near every named anchor in order. Never stretch a route
// to force a match or put the Red Gate landmarks on an unrelated ascent.
const MountTai = (() => {
  const model = typeof module==='undefined' ? window.TerraTrail : require('./route')
  const ids = ['hongmen','dongyudao','tianwaicun','taohuayu']
  const anchors = {
    zhongtianmen:[117.10831,36.23878],
    kaishan:[117.10160,36.25092],
    nantianmen:[117.09836,36.25548],
    tianjie:[117.09857,36.25571]
  }
  function locate(points,id) {
    const [x,y] = anchors[id]
    let distance = Infinity, index
    points.forEach(([lon,lat],i)=>{
      const gap = Math.hypot((lon-x)*89900,(lat-y)*111195)
      if (gap<distance) { distance=gap; index=i }
    })
    if (distance>50) throw Error('Trail misses '+id)
    return {id,index}
  }

  // A piecewise linear profile's net rise over a fixed distance can change
  // slope only when either endpoint crosses a sample.
  function climb(trail,points) {
    let best = -Infinity, startS
    for (const [,,s] of points) {
      for (const start of [s,s-1000]) {
        if (start<0 || start+1000>trail.length) continue
        const rise = trail.at(start+1000).h-trail.at(start).h
        if (rise>best) { best=rise; startS=start }
      }
    }
    return {partId:'main',id:'climb',startS,endS:startS+1000}
  }
  function load(file) {
    if (file.schema!=='terra.taishan-trails.v1' || file.routes?.length!==ids.length)
      throw Error('Expected four Mount Tai trails')
    return file.routes.map((route,i)=>{
      const {id,points} = route
      if (id!==ids[i] || !Array.isArray(points)) throw Error('Unexpected trail')
      const via = id==='taohuayu' ? [] : id==='tianwaicun' ? ['nantianmen','tianjie'] :
        ['zhongtianmen','kaishan','nantianmen','tianjie']
      const stops = [{id,index:0},...via.map(name=>locate(points,name)),
        {id:'yuhuangding',index:points.length-1}]
      const data = model.fromGPX(route,stops)
      const trail = model.create(data)
      if (trail.length<1000) throw Error('Incomplete trail')
      if (!data.sections.length) {
        data.sections.push(climb(trail,data.parts[0].vertices))
        // Give long unnamed stretches a distance landmark for keyboard navigation.
        for (const km of id==='taohuayu'?[3,6,9]:[3]) {
          const s = km*1000
          if (s<trail.length && data.stations.every(p=>Math.abs(p.s-s)>500))
            data.stations.push({id:'km'+km,s,partId:'main'})
        }
        data.stations.sort((a,b)=>a.s-b.s)
      }
      return {id,data,trail:model.create(data)}
    })
  }
  // A return flight can leave a local summit mesh before the foot of the
  // mountain comes into view. Estimate the required span at Tai's latitude.
  function returnRange(view,[lon,lat,h],aspect) {
    const target = view.target
    const distance = Math.hypot((lon-target.longitudeDegrees)*89900,
      (lat-target.latitudeDegrees)*111195,h-target.heightMeters)
    const span = distance/Math.min(1,aspect)
    return span>view.rangeMeters/3 ? span*3.5 : null
  }

  // While moving, "current" can stay false even as the renderer presents
  // new terrain. Only guard against travelling too far on one stale cut
  // (e.g. a slow data source or SDK 0.3.0).
  function coverageGate(rangeMeters,aspect) {
    const step = rangeMeters*.24*Math.min(1,aspect)
    let anchor, since
    return function check(scene,s,now) {
      const {presented} = scene.revisions
      const covered = scene.coverage.available && Number.isInteger(presented) && presented>=0
      const current = covered && scene.coverage.current
      if (covered && since===undefined && anchor) {
        if (current || presented>anchor.presented) anchor = {s,presented}
        if (s-anchor.s<step) return 'move'
      }
      since ??= now
      const elapsed = now-since
      // Allow a few frames for local imagery. Do not wait for all edge
      // tiles or require full resolution from a limited source.
      if (current && (scene.ready || scene.settled || elapsed>=100)) {
        anchor = {s,presented}
        since = undefined
        return 'move'
      }
      if (elapsed>=6000) {
        since = anchor = undefined
        return 'blocked'
      }
      return 'wait'
    }
  }
  return {load,coverageGate,returnRange}
})()
if (typeof module!=='undefined') module.exports = MountTai
