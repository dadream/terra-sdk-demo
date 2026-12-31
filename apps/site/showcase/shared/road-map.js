'use strict'

const RoadMap=(()=>{
  const rad=Math.PI/180
  const events=['statechange','surfacechange','cameramotion','camerachange']
  function framing(rows,width,height,{left,right,top,bottom},close) {
    const w=Math.max(40,width-left-right),h=Math.max(55,height-top-bottom)
    const center=i=>{
      const a=rows.map(p=>p[i])
      return (Math.min(...a)+Math.max(...a))/2
    }
    const lon=center(0),lat=center(1),z=center(2)
    const north=111195,east=north*Math.cos(lat*rad)
    const axis=Math.atan2((rows.at(-1)[0]-rows[0][0])*east,(rows.at(-1)[1]-rows[0][1])*north)
    // Keep increasing distances to the right (or towards the top in portrait).
    const angle=axis-(w>h?Math.PI*.47:.12)
    const tilt=close?40:26
    const sin=Math.sin(angle),cos=Math.cos(angle),up=Math.sin(tilt*rad),ahead=Math.cos(tilt*rad)
    const focal=height/(2*Math.tan(15*rad)),cx=(left-right)/2,cy=(bottom-top)/2
    let range=close?2500:4500
    for(const [x,y,v] of rows) {
      const a=(x-lon)*east,b=(y-lat)*north
      const lateral=a*cos-b*sin,along=a*sin+b*cos
      const depth=along*up-(v-z)*ahead
      // Fit perspective bounds in the region free of cards and controls.
      range=Math.max(range,Math.abs(focal*lateral-cx*depth)/(.41*w)-depth,
        Math.abs(focal*(along*ahead+(v-z)*up)-cy*depth)/(.36*h)-depth)
    }
    const dx=-cx*range/focal,dy=-cy*range/(focal*ahead)
    return {schema:'terra.view-state.v2',mode:'globe',headingDegrees:angle/rad,tiltDegrees:tilt,
      target:{longitudeDegrees:lon+(dx*cos+dy*sin)/east,latitudeDegrees:lat+(-dx*sin+dy*cos)/north,
        heightMeters:z},rangeMeters:range+dy*up}
  }

  async function create({trail,signal,canvas,overlay,credit,insets,select,label,playState,progress,
    quality,failed,blank}) {
    const life=new AbortController(),options={signal:life.signal}
    let resolve,reject
    const promise=new Promise((accept,fail)=>{resolve=accept;reject=fail})
    const $=id=>document.getElementById(id)
    const pins=new Map()
    let viewer,raf,timeout,flight,stroke,tour,ready=false
    let fit=null,active=null,s=0,segments=[]
    const cursor=$('cursor')
    const missing=scene=>scene.limitationReasons?.some(r=>r==='image-failure'||r==='imagery-source-data')
    const full=trail.points.map(p=>p.slice(0,3))
    const frame=part=>framing(part?trail.slice(part.startS,part.endS):full,canvas.clientWidth,
      canvas.clientHeight,insets(),!!part && part.endS-part.startS<20000)

    function stop() {
      const old=flight
      flight=null
      old?.cancel()
      if (tour) {
        playState('paused')
        tour=null
      }
      viewer?.camera.stopMotion()
      stroke?.cancel()
    }
    function dispose(error) {
      if (life.signal.aborted) return
      clearTimeout(timeout)
      cancelAnimationFrame(raf)
      if (viewer) for (const event of events) viewer.off(event,schedule)
      stop()
      stroke?.destroy()
      life.abort()
      viewer=stroke=null
      pins.clear()
      segments=[]
      overlay.replaceChildren()
      if (!ready) reject(error)
      else if (!signal.aborted) failed(error)
    }
    function deadline() {
      if (!ready && !document.hidden) timeout=setTimeout(()=>dispose(Error('Terrain timed out')),45000)
    }
    function schedule() {
      if (!viewer || raf!=null || document.hidden) return
      raf=requestAnimationFrame(render)
    }
    function move(distance) {
      s=distance
      const point=stroke?.at(s)
      cursor.hidden=!point
      if (point) cursor.style.transform='translate('+(point.x-7)+'px,'+(point.y-7)+'px)'
    }
    function drawPins() {
      const {left,right,top,bottom}=insets()
      const w=canvas.clientWidth-right,h=canvas.clientHeight-bottom,used=[]
      for (const [pin,station] of pins) {
        const p=stroke.at(station.s)
        const x=p?.x,y=p?.y,half=station.en.length*3+24
        pin.hidden=!p || x-half<left || x+half>w || y-45<top || y>h ||
          used.some(r=>Math.abs(y-r.y)<45 && Math.abs(x-r.x)<half+r.half)
        if (pin.hidden) continue
        used.push({x,y,half})
        pin.style.left=x+'px'
        pin.style.top=y+'px'
      }
    }
    function render() {
      raf=null
      if (!viewer || document.hidden) return
      try {
        const {scene,imageryId}=viewer.getStatus()
        const degraded=!!missing(scene)
        if (scene.status==='failed' || (scene.error&&!degraded)) throw Error('Terrain unavailable')
        quality(degraded)
        if (!ready) {
          if (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
          stroke=createTrailStroke({viewer,signal:life.signal,trail,outline:$('outline'),track:$('track'),
            highlight:$('highlight'),onSegments:edges=>{segments=edges}})
          viewer.setRoute({id:document.body.dataset.case,coordinates:full,altitudeMode:'absolute',
            color:getComputedStyle(overlay).getPropertyValue('--trail').trim(),widthPixels:3})
          for (const station of trail.stations) {
            const pin=document.createElement('button')
            pin.className='pin'
            pin.textContent=label(station)
            pin.addEventListener('click',()=>select(station.s,station),options)
            overlay.append(pin)
            pins.set(pin,station)
          }
          clearTimeout(timeout)
        }
        document.documentElement.dataset.scene=degraded?'degraded':scene.status
        if (tour) tick(scene)
        const view=viewer.camera.getView()
        stroke.draw(view,scene,canvas.clientWidth,canvas.clientHeight,active,schedule,!!flight||!!tour&&!tour.paused)
        drawPins()
        move(s)
        if (!ready) {
          ready=true
          resolve({focus,mark,move,play,pause,stop,refresh:schedule,
            retry:()=>{if (viewer && missing(viewer.getStatus().scene)) viewer.retryFailed()}})
        }
      } catch(e) { dispose(e) }
    }
    function mark(section,station) {
      active=section
      for (const [pin,p] of pins) pin.setAttribute('aria-pressed',String(p===station))
      schedule()
    }
    function adjust(fn) {
      if (!viewer) return
      stop()
      fit=undefined
      viewer.interaction.cancel()
      fn(viewer.camera)
      schedule()
    }
    function focus(part,animate=true) {
      adjust(camera=>{
        fit=part
        const target=frame(part)
        if (animate) fly(target)
        else camera.setView(target)
      })
    }
    async function fly(target,next) {
      let request
      try {
        request=flight=viewer.camera.flyTo(target,{durationMs:1050,quality:'performance'})
        const result=await request
        if (flight!==request) return
        flight=null
        if (result.status==='failed') throw result.error
        if (result.status==='arrived') next?.()
        else stop()
        schedule()
      } catch(error) {
        if (!life.signal.aborted && (!flight || flight===request)) dispose(error)
      }
    }
    function pause() {
      if (!tour || tour.paused) return
      tour.paused=true
      if (tour.started || flight) viewer.camera.pauseMotion()
      playState('paused')
      schedule()
    }
    function play(startS,endS) {
      if (!viewer) return
      if (tour) {
        if (!tour.paused) return pause()
        tour.paused=false
        tour.gate=null
        if (flight) viewer.camera.resumeMotion()
        playState('playing')
        return schedule()
      }
      adjust(()=>{
        const path=trail.slice(startS,endS)
        const rangeMeters=13200
        const lookAheadMeters=Math.min(2700,(endS-startS)*.5)
        const [x,y,h]=path[0],[u,v]=trail.at(startS+lookAheadMeters).coordinate
        const headingDegrees=Math.atan2((u-x)*Math.cos(y*rad),v-y)/rad
        const run=tour={startS,endS,rangeMeters,path,lookAheadMeters,paused:false,started:false}
        playState('playing')
        fly({schema:'terra.view-state.v2',mode:'globe',tiltDegrees:29,headingDegrees,rangeMeters,
          target:{longitudeDegrees:x,latitudeDegrees:y,heightMeters:h}},()=>{run.arrived=true})
      })
    }
    function tick(scene) {
      if (!tour.arrived || tour.paused) return
      const {camera}=viewer
      const {startS,endS,rangeMeters,path,lookAheadMeters,started}=tour
      const motion=camera.getMotionState()
      if (started && motion?.mode==='idle') {
        const done=motion.progress===1 || motion.reason==='route-playing_complete'
        if (done) progress(endS)
        tour=null
        playState(done?'done':'paused')
        return
      }
      const distance=started?startS+motion.progress*(endS-startS):startS
      if (started) progress(distance)
      // Share Mount Tai's bounded wait for a new terrain cut. This prevents
      // outrunning slow imagery without polling or reading every terrain pixel.
      tour.gate ??= MountTai.coverageGate(rangeMeters,canvas.clientWidth/canvas.clientHeight)
      const action=tour.gate(scene,distance,performance.now())
      if (action==='blocked') { pause(); playState('blocked'); return }
      if (action==='wait') {
        if (started && !motion.paused) camera.pauseMotion()
        schedule()
      } else if (!started) {
        tour.started=true
        camera.playRoute(path,{rangeMeters,lookAheadMeters,tiltDegrees:29,
          durationMs:Math.max(6000,(endS-startS)*.68)})
      } else if (motion.paused) camera.resumeMotion()
    }

    // Only a deliberate, stationary click can select a visible stroke segment.
    let press
    const dragged=e=>Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>5
    canvas.addEventListener('pointerdown',e=>{ press=e.isPrimary&&e.button===0?e:null },options)
    canvas.addEventListener('pointermove',e=>{ if (press && dragged(e)) press=null },options)
    canvas.addEventListener('pointercancel',()=>{press=null},options)
    canvas.addEventListener('pointerup',e=>{
      if (!press || press.pointerId!==e.pointerId || dragged(e) || !ready) return
      press=null
      const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
      let best=11,hit
      for (const [a,b] of segments) {
        const dx=b.x-a.x,dy=b.y-a.y
        const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy || 1)))
        const d=Math.hypot(x-a.x-t*dx,y-a.y-t*dy)
        if (d<best) { best=d; hit=a.s+t*(b.s-a.s) }
      }
      if (hit!=null && viewer.pickGround({x,y})?.source==='rendered-surface') select(hit)
      else blank?.()
    },options)
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        // Pausing the viewer may discard a paused camera motion. End the
        // old run and retain the last distance reported to the route UI.
        if (tour) stop()
        clearTimeout(timeout)
        cancelAnimationFrame(raf)
        raf=null
        stroke?.cancel()
        viewer?.pause()
      } else {
        deadline()
        viewer?.resume()
        schedule()
      }
    },options)
    signal.addEventListener('abort',()=>dispose(signal.reason),{...options,once:true})
    deadline()
    ShowcaseGlobe.create({canvas,credit,adjustCamera:adjust,signal:life.signal,initialView:frame(null),maxDpr:1.5,
      terrainPixelError:1.5,imageryPixelError:2,onStart:()=>{stop();fit=undefined;schedule()},
      onResize:()=>{
        stroke?.cancel()
        if (viewer && fit!==undefined) focus(fit,false)
        schedule()
      }}).then(v=>{
        if (life.signal.aborted) return
        viewer=v
        for (const event of events) viewer.on(event,schedule)
        if (document.hidden) viewer.pause()
        schedule()
      }).catch(dispose)
    return promise
  }
  return {create,framing}
})()

if (typeof module!=='undefined') module.exports=RoadMap
