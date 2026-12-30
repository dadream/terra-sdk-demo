'use strict'

window.HuihangMap = (() => {
  const rad = Math.PI/180
  const north = 6371000*rad
  const events = ['statechange','camerachange','cameramotion']
  const missingImages = scene=>!!scene.limitationReasons?.some(reason=>
    reason==='image-failure' || reason==='imagery-source-data')

  // Fit the selected GPX vertices, including cuts between the original samples.
  // Rotate the long axis up the screen in portrait and reserve room for labels.
  function framing(canvas,trail,section,{left,right,top,bottom}) {
    const part = section && section.id!=='all'
    const points = trail.points
    let rows = points
    if (part) {
      const endpoint = s=>{
        const point = trail.at(s)
        return [...point.coordinate,point.h]
      }
      rows = [endpoint(section.startS),...points.filter(p=>p[3]>section.startS && p[3]<section.endS),
        endpoint(section.endS)]
    }
    const midpoint = i=>{
      const values = rows.map(p=>p[i])
      return (Math.min(...values)+Math.max(...values))/2
    }
    const lon = midpoint(0),lat = midpoint(1),height = midpoint(2)
    const east = north*Math.cos(lat*rad)
    const width = Math.max(1,canvas.clientWidth-left-right)
    const heightPx = Math.max(1,canvas.clientHeight-top-bottom)
    const aspect = width/heightPx
    const axis = Math.atan2((rows.at(-1)[0]-rows[0][0])*east,(rows.at(-1)[1]-rows[0][1])*north)/rad
    const heading = aspect<1 ? axis-8 : axis+(axis<0 ? 90 : -90)+10
    const tilt = part ? 43 : 30
    const sin = Math.sin(heading*rad),cos = Math.cos(heading*rad)
    const up = Math.sin(tilt*rad),forward = Math.cos(tilt*rad)
    const focal = Math.max(1,canvas.clientHeight)/(2*Math.tan(15*rad))
    const cx = (left-right)/2,cy = (bottom-top)/2
    let range = 2300
    // In the camera basis each vertex is at range + depth. Compensate for
    // its perspective displacement from the center of the unobstructed area.
    for (const [x,y,z] of rows) {
      const dx = (x-lon)*east,dy = (y-lat)*north,dz = z-height
      const across = dx*cos-dy*sin,along = dx*sin+dy*cos
      const depth = along*up-dz*forward
      const horizontal = Math.abs(focal*across-cx*depth)/(width*.4)
      const vertical = Math.abs(focal*(along*forward+dz*up)-cy*depth)/(heightPx*.36)
      range = Math.max(range,Math.max(horizontal,vertical)-depth)
    }
    // Translate the target on the ground while retaining the center's depth.
    const lateral = -cx*range/focal,along = -cy*range/(focal*forward)
    return {schema:'terra.view-state.v2',mode:'globe',headingDegrees:heading,tiltDegrees:tilt,
      target:{longitudeDegrees:lon+(lateral*cos+along*sin)/east,
        latitudeDegrees:lat+(-lateral*sin+along*cos)/north,heightMeters:height},
      rangeMeters:range+along*up}
  }

  function artwork(overlay) {
    function svg(tag,attrs) {
      const node = document.createElementNS('http://www.w3.org/2000/svg',tag)
      for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value)
      return node
    }
    const layer = svg('svg',{id:'stroke',width:'100%',height:'100%','aria-hidden':'true',
      fill:'none','stroke-linejoin':'round','stroke-linecap':'round'})
    const outline = svg('path',{id:'outline','stroke-width':8})
    const track = svg('path',{id:'track','stroke-width':4})
    const highlight = svg('path',{id:'highlight','stroke-width':5})
    const cursor = svg('circle',{id:'cursor',r:6,'stroke-width':3,visibility:'hidden'})
    layer.append(outline,track,highlight,cursor)
    overlay.replaceChildren(layer)
    return {outline,track,highlight,cursor}
  }

  function create({canvas,overlay,credit,signal,trail,onPlace,onSelect,onError,onImageryFailure,onView,
    insets=()=>({left:0,right:0,top:0,bottom:0})}) {
    const life = new AbortController()
    const bindings = {signal:life.signal}
    const pins = new Map(),heights = new Map(),labels = []
    const trailColor = getComputedStyle(overlay).getPropertyValue('--trail').trim()
    const {outline,track,highlight,cursor} = artwork(overlay)
    let viewer,deadline,raf,flight,stroke,ready=false
    let section,places=[],selected,distance,segments=[]
    let heading,tiltAngle,pinsDirty=true
    let retryTimer,waitFrames=0,missFrames=0
    let fit = {id:'all'}
    const {promise,resolve,reject} = Promise.withResolvers()

    function stop() {
      resetHeightRetry()
      stroke?.cancel()
      const previous = flight
      flight = null
      previous?.cancel()
      viewer?.camera.stopMotion()
    }
    function dispose(error) {
      if (life.signal.aborted) return
      clearTimeout(deadline)
      cancelAnimationFrame(raf)
      if (viewer) {
        for (const event of events) viewer.off(event,schedule)
        viewer.off('surfacechange',surfaceChanged)
        stop()
      }
      stroke?.destroy()
      life.abort()
      viewer = null
      stroke = null
      segments = []
      overlay.replaceChildren()
      pins.clear()
      heights.clear()
      labels.length = 0
      if (!ready) reject(error)
      else if (!signal.aborted) onError(error)
    }
    function armTimeout() {
      if (ready || document.hidden) return
      deadline = setTimeout(()=>dispose(Error('Terrain or imagery timed out')),45000)
    }

    function move(s) {
      if (!stroke) return
      distance = s
      const point = s==null ? null : stroke.at(s)
      cursor.setAttribute('visibility',point ? 'visible' : 'hidden')
      if (point) {
        cursor.setAttribute('cx',point.x)
        cursor.setAttribute('cy',point.y)
      }
    }
    function refreshPins() {
      pinsDirty = true
      schedule()
    }
    function surfaceChanged() {
      for (const [id,entry] of heights) if (!entry.xyz) heights.delete(id)
      refreshPins()
    }
    function resetHeightRetry() {
      clearTimeout(retryTimer)
      retryTimer = null
      waitFrames = missFrames = 0
    }
    // The worker can publish late ground samples through statechange alone.
    // Count coalesced updates, with a trailing attempt if updates then stop.
    function retryMissingHeights() {
      if (!waitFrames) return false
      if (++missFrames>=waitFrames) return true
      if (retryTimer==null) retryTimer = setTimeout(refreshPins,16*waitFrames)
      return false
    }
    function drawPins(range,scene) {
      const width = canvas.clientWidth,height = canvas.clientHeight
      const bounds = insets()
      const limit = Math.min(width<600?11:20,Math.round((width<600?5:9)+13000/range))
      const occupied = [{left:width-65,right:width,top:height-188,bottom:height}]
      const visible = new Set()
      labels.length = 0
      const moving = !!flight || !scene.coverage.current || scene.waitingReasons?.includes('interaction') ||
        scene.camera.mode!=='idle' && !scene.camera.paused
      const model = scene.revisions.model
      resetHeightRetry()
      let fewestMisses = Infinity
      pinsDirty = moving
      for (const place of places) {
        if (visible.size>=limit) break
        // A village and its nearest GPX point can share chainage but differ in
        // location. Only the original village position participates in depth checks.
        const key = 'place-'+place.id
        if (stroke.obscured(key)) continue
        let cached = heights.get(place.id)
        if (!moving && (!cached?.xyz || cached.model!==model)) {
          const h = viewer.sampleRenderedSurface([place.lon,place.lat]).heightMeters
          if (!Number.isFinite(h)) {
            const misses = cached && cached.model===model ? cached.misses+1 : 1
            heights.set(place.id,{model,misses})
            fewestMisses = Math.min(fewestMisses,misses)
            continue
          }
          cached = {model,xyz:[place.lon,place.lat,h]}
          heights.set(place.id,cached)
        }
        if (!cached?.xyz) continue
        const screen = viewer.project(cached.xyz)
        if (!screen.visible) continue
        const {x,y} = screen
        const halfWidth = place.name.length*6+13
        const left=x-halfWidth,right=x+halfWidth,top=y-42,bottom=y+7
        if (left<bounds.left || top<bounds.top || right>width-bounds.right ||
            bottom>height-Math.max(36,bounds.bottom) ||
            occupied.some(r=>r.left<right && r.right>left && r.top<bottom && r.bottom>top)) continue
        let button = pins.get(place.id)
        if (!button) {
          button = document.createElement('button')
          button.type = 'button'
          button.className = 'map-pin'
          button.dataset.id = place.id
          button.textContent = place.name
          button.onclick = ()=>onPlace(place.id)
          overlay.append(button)
          pins.set(place.id,button)
        }
        button.setAttribute('aria-pressed',String(selected?.id===place.id))
        button.style.left = x+'px'
        button.style.top = y+'px'
        occupied.push({left,right,top,bottom})
        visible.add(place.id)
        labels.push({s:key,screen,xyz:cached.xyz})
      }
      for (const [id,button] of pins) if (!visible.has(id)) {
        button.remove()
        pins.delete(id)
      }
      // Try once next frame, then back off to one attempt per 32 SDK frames.
      // No recurring timers for off-screen or permanently unavailable points.
      if (fewestMisses===1) refreshPins()
      else if (Number.isFinite(fewestMisses)) waitFrames = 2**Math.min(5,fewestMisses-2)
    }
    function schedule() {
      if (!viewer || raf!=null || document.hidden) return
      raf = requestAnimationFrame(render)
    }
    function render() {
      raf = null
      if (!viewer || document.hidden) return
      try {
        const {scene,imageryId} = viewer.getStatus()
        const imageFailure=missingImages(scene)
        if (scene.status==='failed' || (scene.error && !imageFailure)) throw Error(scene.error || 'Terrain or imagery failed')
        onImageryFailure?.(imageFailure)
        if (!ready) {
          if (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
          stroke = window.createTrailStroke({viewer,track,highlight,outline,trail,signal:life.signal,
            onSegments:rows=>{ segments=rows }})
          viewer.setRoute({id:'huihang',coordinates:trail.points.map(([x,y,h])=>[x,y,h]),
            altitudeMode:'absolute',color:trailColor,widthPixels:3})
          clearTimeout(deadline)
        }
        document.documentElement.dataset.scene = scene.status
        const view = viewer.camera.getView()
        const changed = stroke.draw(view,scene,canvas.clientWidth,canvas.clientHeight,section,refreshPins)
        // A surface-relative flight may still be preparing its target while the
        // last rendered scene reports an idle camera.
        if (flight) stroke.cancel()
        if (changed || pinsDirty || retryMissingHeights()) {
          drawPins(view.rangeMeters,scene)
          move(distance)
        }
        stroke.labels(labels)
        if (view.headingDegrees!==heading || view.tiltDegrees!==tiltAngle) {
          heading = view.headingDegrees
          tiltAngle = view.tiltDegrees
          onView?.({headingDegrees:heading,tiltDegrees:tiltAngle})
        }
        if (!ready) {
          ready = true
          resolve({update,move,fly,overview,frame,tilt,zoom,retry,refreshPins,north:()=>adjust(camera=>camera.northUp())})
        }
      } catch (error) { dispose(error) }
    }

    function retry() {
      if (viewer && missingImages(viewer.getStatus().scene)) {
        viewer.retryFailed()
        schedule()
      }
    }
    function update(state) {
      if (!viewer) return
      section = state.section?.id==='all' ? null : state.section
      selected = state.selected
      distance = state.s
      function rank(place) {
        return place.id===selected?.id ? 0 : place.featured ? 1 : place.offset<=100 ? 2 :
          place.kind==='行政村' || place.kind==='乡镇级地名' ? 3 : 4
      }
      places = [...state.places].sort((a,b)=>rank(a)-rank(b) || a.offset-b.offset)
      refreshPins()
    }
    function adjust(action) {
      if (!viewer) return
      fit = null
      stop()
      viewer.interaction.cancel()
      action(viewer.camera)
      refreshPins()
    }
    function overview() {
      adjust(camera=>{
        fit = {id:'all'}
        camera.setView(framing(canvas,trail,fit,insets()))
      })
    }
    function tilt() {
      adjust(camera=>camera.getView().tiltDegrees>1 ? camera.topDown() : camera.setTilt(48))
    }
    function zoom(factor) {
      adjust(camera=>camera.zoomBy(factor))
    }
    async function travel(target,options,framed) {
      let handle
      try {
        adjust(camera=>{
          fit = framed
          handle = flight = camera.flyTo(target,options)
        })
        if (!handle) return
        const result = await handle
        if (flight===handle && result.status==='failed') throw result.error
      } catch (error) {
        if (!handle || flight===handle) dispose(error)
      } finally {
        if (flight===handle) {
          flight = null
          refreshPins()
        }
      }
    }
    function fly(s,place) {
      const target = place ? [place.lon,place.lat] : trail.at(s).coordinate
      // Keep the place centered, leaving space for the closest point on the trail.
      const rangeMeters = Math.max(3200,(place?.offset ?? 0)*5.5*Math.max(1,canvas.clientHeight/canvas.clientWidth))
      return travel(target,{altitudeMode:'surface',surfaceTimeoutMs:900,rangeMeters,
        headingDegrees:-15,tiltDegrees:40,durationMs:1100})
    }
    function frame(part) {
      return travel(framing(canvas,trail,part,insets()),{durationMs:1100},part)
    }

    // Hit-test only the same visible edges used for the overlaid stroke.
    function pick(x,y) {
      if (!onSelect) return
      let best=11,s
      for (const [a,b] of segments) {
        const dx=b.x-a.x,dy=b.y-a.y
        const t = Math.min(1,Math.max(0,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy || 1)))
        const pixels = Math.hypot(x-a.x-dx*t,y-a.y-dy*t)
        if (pixels<best) { best=pixels; s=a.s+t*(b.s-a.s) }
      }
      if (s!=null && viewer.pickGround({x,y})?.source==='rendered-surface') onSelect(s)
    }
    let press
    const dragged = e=>Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>5
    canvas.addEventListener('pointerdown',e=>{ press=e.isPrimary && e.button===0 ? e : null },bindings)
    canvas.addEventListener('pointercancel',()=>{ press=null },bindings)
    canvas.addEventListener('pointermove',e=>{ if (press && dragged(e)) press=null },bindings)
    canvas.addEventListener('pointerup',e=>{
      if (ready && press && e.pointerId===press.pointerId && !dragged(e)) {
        const rect = canvas.getBoundingClientRect()
        pick(e.clientX-rect.left,e.clientY-rect.top)
      }
      press=null
    },bindings)
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        clearTimeout(deadline)
        cancelAnimationFrame(raf)
        raf = null
        stop()
        viewer?.pause()
      } else {
        armTimeout()
        viewer?.resume()
        refreshPins()
      }
    },bindings)
    const abort = ()=>dispose(signal.reason)
    if (signal.aborted) abort()
    else {
      signal.addEventListener('abort',abort,{...bindings,once:true})
      armTimeout()
      ShowcaseGlobe.create({canvas,credit,signal:life.signal,initialView:framing(canvas,trail,fit,insets()),
        maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
        onStart:()=>{ fit=null; stop(); refreshPins() },
        onResize:()=>{
          stroke?.cancel()
          if (viewer && fit) {
            stop()
            viewer.camera.setView(framing(canvas,trail,fit,insets()))
          }
          refreshPins()
        }
      }).then(instance=>{
        if (life.signal.aborted) return
        viewer = instance
        for (const event of events) viewer.on(event,schedule)
        viewer.on('surfacechange',surfaceChanged)
        if (document.hidden) viewer.pause()
        schedule()
      }).catch(dispose)
    }
    return promise
  }
  return {create}
})()
