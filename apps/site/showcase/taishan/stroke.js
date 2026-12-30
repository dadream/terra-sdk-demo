'use strict'

// project() is a CPU transform. pickGround() reads a pixel back from WebGL,
// so reserve it for clicks and sparse visibility checks after movement ends.
function createTrailStroke({viewer,track,highlight,outline,data,trail,signal,onSegments}) {
  const {stations,sections} = data || trail
  const distances = new Set(stations.map(p=>p.s))
  for (const {startS,endS} of sections) {
    distances.add(startS)
    distances.add(endS)
  }
  const anchors = new Set(distances)
  if (data) for (const [,,s] of data.parts[0].vertices) distances.add(s)
  else for (const [,,,s] of trail.points) distances.add(s)
  const points = [...distances].sort((a,b)=>a-b).map(s=>{
    const {coordinate,h} = trail.at(s)
    return {s,xyz:[...coordinate,h],anchor:anchors.has(s)}
  })
  let key, model, timer, frame, probes, active, limit, onChecked
  let paused=true, pendingResults=false
  const hidden = new Set()
  const checkedLabels = new Set(), pendingLabels = new Map()
  // A pointer press or a tab switch need not change the view. Suspend work
  // until draw() can compare the new camera and terrain with the previous cut.
  function cancel() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    frame = timer = null
    paused = true
  }
  signal.addEventListener('abort',cancel,{once:true})
  function paths() {
    const segments = onSegments && []
    let path='', focus='', pen=false, inside=false, previous
    for (const p of points) {
      if (!p.screen || hidden.has(p.s)) { pen=inside=false; continue }
      path += (pen?'L':'M')+p.xy
      if (segments) {
        const next = {x:p.screen.x,y:p.screen.y,s:p.s}
        if (pen) segments.push([previous,next])
        previous = next
      }
      pen = true
      if (active && p.s>=active.startS && p.s<=active.endS) {
        focus += (inside?'L':'M')+p.xy
        inside = true
      }
    }
    track.setAttribute('d',path)
    highlight.setAttribute('d',focus)
    outline?.setAttribute('d',path)
    onSegments?.(segments)
  }
  function moving(scene) {
    return !scene.coverage.current || scene.waitingReasons?.includes('interaction') ||
      scene.camera.mode!=='idle' && !scene.camera.paused
  }
  function sample({screen,xyz,group}) {
    const hit = viewer.pickGround({x:screen.x,y:screen.y})
    pendingResults = true
    if (hit?.source==='rendered-surface') {
      const gap = 111195*Math.hypot((hit.coordinate[0]-xyz[0])*Math.cos(xyz[1]*Math.PI/180),
        hit.coordinate[1]-xyz[1])
      if (gap>limit) for (const p of group) hidden.add(p.s)
    }
  }
  function check() {
    frame = null
    if (document.hidden) return cancel()
    if (paused || signal.aborted) return
    // A queued probe may run before the frame for a new camera event.
    const scene = viewer.getStatus?.().scene
    if (scene && (moving(scene) || scene.revisions.model!==model ||
        scene.revisions.presented!==presented)) return cancel()
    if (probes.length) sample(probes.shift())
    else if (pendingLabels.size) {
      const pin = pendingLabels.values().next().value
      pendingLabels.delete(pin.s)
      checkedLabels.add(pin.s)
      sample({...pin,group:[pin]})
    }
    if (probes.length || pendingLabels.size) frame = requestAnimationFrame(check)
    else if (pendingResults) {
      pendingResults = false
      paths()
      onChecked?.()
    }
  }
  let presented
  function draw(view,scene,width,height,selected,done,playing=false) {
    const section = selected===true ? sections[0] : selected || null
    const {longitudeDegrees:x,latitudeDegrees:y,heightMeters:z} = view.target
    const next = [x,y,z,view.rangeMeters,view.headingDegrees,view.tiltDegrees,
      width,height,scene.revisions.presented,scene.coverage.current].join('/')
    const changed = next!==key
    const invalidated = changed || scene.revisions.model!==model
    let repaint = changed || active!==section
    onChecked = done
    if (invalidated) {
      cancel()
      probes = null
      pendingResults = false
      checkedLabels.clear()
      pendingLabels.clear()
      model = scene.revisions.model
      presented = scene.revisions.presented
      if (hidden.size) repaint = true
      hidden.clear()
    }
    if (changed) {
      key = next
      limit = Math.max(65,view.rangeMeters*.007)
      for (const p of points) {
        const q = viewer.project(p.xyz)
        p.screen = q.visible && q.x>=0 && q.x<width && q.y>=0 && q.y<height ? q : null
        if (p.screen) p.xy = q.x.toFixed(1)+' '+q.y.toFixed(1)
      }
    }
    if (repaint) {
      active = section
      paths()
    }
    // The SDK depth-tests its own line throughout the motion. Once the
    // rendered cut catches up, check the contrast stroke in short spans.
    if (playing || moving(scene) || view.tiltDegrees<=5) {
      cancel()
      return invalidated
    }
    if (!probes) {
      probes = []
      let last
      for (const p of points) {
        if (!p.screen) { last=null; continue }
        if (last && !p.anchor && Math.hypot(p.screen.x-last.screen.x,p.screen.y-last.screen.y)<32) {
          last.group.push(p)
        } else {
          last = {...p,group:[p]}
          probes.push(last)
        }
      }
    }
    if (paused) {
      timer = setTimeout(()=>{
        timer = null
        if (probes.length || pendingLabels.size || pendingResults) frame = requestAnimationFrame(check)
      },180)
    }
    paused = false
    return invalidated
  }
  // Late arrivals and replacements can appear after the trail has settled.
  // Share its single-read queue without repeating already checked labels.
  function labels(pins) {
    if (paused) return
    pendingLabels.clear()
    for (const pin of pins) if (!checkedLabels.has(pin.s)) pendingLabels.set(pin.s,pin)
    if (pendingLabels.size && timer==null && frame==null) frame = requestAnimationFrame(check)
  }
  function at(s) {
    if (hidden.has(s)) return
    // An interpolated cursor needs a continuous edge between its two vertices.
    if (hidden.size) {
      let lo=0, hi=points.length-1
      while (lo+1<hi) {
        const mid=(lo+hi)>>>1
        if (points[mid].s<=s) lo=mid
        else hi=mid
      }
      const a=points[lo].s, b=points[hi].s
      if (a<s && s<b && (hidden.has(a) || hidden.has(b))) return
    }
    const {coordinate,h} = trail.at(s)
    const p = viewer.project([...coordinate,h])
    if (p.visible) return p
  }
  function destroy() {
    cancel()
    signal.removeEventListener('abort',cancel)
  }
  return {draw,at,destroy,labels,cancel,obscured:id=>hidden.has(id)}
}
if (typeof module!=='undefined') module.exports = createTrailStroke
