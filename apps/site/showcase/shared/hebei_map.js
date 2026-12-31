'use strict'

;(function () {
  // Use the measured ground anchors in the snapshot for both the camera
  // and the labels. Camera changes never kick off elevation queries.
  function fit({width,height,left,right,top,bottom},points,mode,city) {
    const rad=Math.PI/180, north=6371000*rad
    const middle=values=>(Math.max(...values)+Math.min(...values))/2
    const x=middle(points.map(p=>p.center[0])),y=middle(points.map(p=>p.center[1]))
    const h=middle(points.map(p=>p.h)),east=north*Math.cos(y*rad)
    const spread=points.some(p=>Math.hypot((p.center[0]-x)*east,(p.center[1]-y)*north)>50000)
    const tilt=spread?0:mode==='all'?18:mode==='group'?27:39
    const sin=Math.sin(tilt*rad),cos=Math.cos(tilt*rad)
    const f=height/(2*Math.tan(15*rad))
    const w=Math.max(120,width-left-right),available=Math.max(110,height-top-bottom)
    const halfWidth=Math.max(.26*w,w/2-97),halfHeight=Math.max(.2*available,available/2-35)
    const dx=(right-left)/2,dy=(top-bottom)/2+16
    let range=mode==='spot'?(city?680:1450):city?1800:3500
    for(const p of points) {
      const across=(p.center[0]-x)*east,along=(p.center[1]-y)*north,z=p.h-h
      const depth=along*sin-z*cos
      range=Math.max(range,Math.abs(f*across+dx*depth)/halfWidth-depth,
        Math.abs(f*(along*cos+z*sin)+dy*depth)/halfHeight-depth)
    }
    const advance=dy*range/(f*cos)
    return {schema:'terra.view-state.v2',mode:'globe',rangeMeters:range+advance*sin,
      tiltDegrees:tilt,headingDegrees:0,target:{longitudeDegrees:x+dx*range/(f*east),
        latitudeDegrees:y+advance/north,heightMeters:h}}
  }

  function mount({canvas,overlay,credit,signal,city,insets,pose,choose,dismiss,ready,fail,quality}) {
    const life=new AbortController(),events=['statechange','surfacechange','camerachange','cameramotion']
    const missing=scene=>!!scene.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')
    let viewer,frame,flight,deadline,started=false,auto=true,pins=[],visible=new Set()
    let layout,stamp,dragStart
    function size() {
      return {width:canvas.clientWidth,height:canvas.clientHeight,...insets()}
    }
    function goal() {
      const {mode,points}=pose()
      const dims=size()
      layout=JSON.stringify(dims)
      return fit(dims,points,mode,city)
    }
    function measure() {
      for (const {button} of pins) button.hidden=false
      for (const pin of pins) {
        pin.width=pin.button.offsetWidth
        pin.height=pin.button.offsetHeight
      }
      for (const {button} of pins) button.hidden=true
    }
    function labels() {
      overlay.replaceChildren()
      visible.clear()
      const {markers,active}=pose()
      pins=markers.map(({p,text})=>{
        const button=document.createElement('button')
        button.className='map-pin'
        button.dataset.id=p.id
        button.setAttribute('aria-pressed',String(active===p.id))
        button.textContent=text
        button.onclick=()=>choose(p.id)
        overlay.append(button)
        return {button,id:p.id,coordinate:[...p.center,p.h],priority:active===p.id?2:1}
      })
      pins.sort((a,b)=>b.priority-a.priority)
      measure()
      viewer.setPois(pins.map(({id,coordinate,priority})=>({id,coordinate,priority,altitudeMode:'absolute'})))
    }
    function drawPins(moving) {
      const {width,height,left,right,top,bottom}=size()
      const occupied=[]
      visible.clear()
      for (const pin of pins) {
        const {button,coordinate}=pin
        const projection=viewer.project(coordinate)
        const {x,y}=projection
        // Shift long labels at the edge, keeping the dot on the ground point.
        const x0=Math.max(left,Math.min(width-right-pin.width,x-pin.width/2))
        const x1=x0+pin.width,y0=y-pin.height-15,y1=y+6
        if (!projection.visible || x<x0+6 || x>x1-6 || x1>width-right || y0<top || y1>height-bottom ||
          occupied.some(r=>x1+5>r.x0 && x0-5<r.x1 && y1+4>r.y0 && y0-4<r.y1)) continue
        // During interaction only project. Test the settled surface for a
        // nearer ridge once per camera/model revision, never in a polling loop.
        if (!moving) {
          const hit=viewer.pickGround({x,y})
          if (hit?.heightMeters>coordinate[2]+55) continue
        }
        occupied.push({x0,y0,x1,y1})
        button.style.setProperty('--stem',Math.round(x-x0)+'px')
        button.style.transform='translate('+Math.round(x0)+'px,'+Math.round(y0)+'px)'
        visible.add(pin.id)
      }
      for(const pin of pins) pin.button.hidden=!visible.has(pin.id)
    }
    function schedule() {
      if(viewer && !document.hidden && frame==null) frame=requestAnimationFrame(render)
    }
    function dirty() {stamp=null;schedule()}
    function render() {
      frame=null
      if(!viewer || document.hidden) return
      try {
        const {scene,imageryId}=viewer.getStatus()
        if(scene.status==='failed' || (scene.error && !missing(scene))) throw Error(scene.error || 'Terrain unavailable')
        quality(missing(scene))
        if(!started) {
          if(!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
          started=true
          clearTimeout(deadline)
          ready()
          labels()
          refresh()
        }
        document.documentElement.dataset.scene=scene.status
        const view=viewer.camera.getView()
        const moving=!!flight || !scene.coverage.current || scene.waitingReasons?.includes('interaction') ||
          (scene.camera.mode!=='idle' && !scene.camera.paused)
        const next=JSON.stringify([view,moving,scene.revisions.model])
        if(next===stamp) return
        stamp=next
        drawPins(moving)
      } catch(error) {dispose(error)}
    }
    function stop() {
      const previous=flight
      flight=null
      previous?.cancel()
      viewer?.camera.stopMotion()
    }
    function move(change,automatic=false) {
      if(!viewer || !started) return
      auto=automatic
      stop()
      viewer.interaction.cancel()
      change(viewer.camera)
      dirty()
    }
    async function travel(immediate=false) {
      if(!viewer || !started) return
      let current
      try {
        labels()
        move(camera=>{
          const target=goal()
          if(immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) return camera.setView(target)
          const prev=camera.getView().target
          const far=Math.abs(prev.longitudeDegrees-target.target.longitudeDegrees)+
            Math.abs(prev.latitudeDegrees-target.target.latitudeDegrees)>.6
          current=flight=camera.flyTo(target,{durationMs:far?1550:920})
        },true)
        if(!current) return
        const result=await current
        if(flight===current && result.status==='failed') throw result.error
      } catch(error) {
        if(!current || current===flight) dispose(error)
      } finally {
        if(current===flight) {flight=null;dirty()}
      }
    }
    function refresh(keepView=false) {
      if(!viewer) return
      if(auto && JSON.stringify(size())!==layout) {
        const {width,height,left,right,top,bottom}=size()
        const fits=keepView && pins.length && pins.every(pin=>{
          const {x,y,visible}=viewer.project(pin.coordinate)
          return visible && x-pin.width/2>=left && x+pin.width/2<=width-right &&
            y-pin.height-15>=top && y+6<=height-bottom
        })
        if(!fits) move(camera=>camera.setView(goal()),true)
      }
      dirty()
    }
    function dispose(error) {
      if(life.signal.aborted) return
      clearTimeout(deadline)
      if(viewer) for(const event of events) viewer.off(event,schedule)
      stop()
      cancelAnimationFrame(frame)
      life.abort()
      viewer=null
      overlay.replaceChildren()
      if(!signal.aborted) fail(error)
    }
    function timeout() {
      if(!started && !document.hidden)
        deadline=setTimeout(()=>dispose(Error('Terrain or imagery timed out')),45000)
    }
    const options={signal:life.signal}
    signal.addEventListener('abort',()=>dispose(signal.reason),options)
    canvas.addEventListener('pointerdown',e=>{dragStart=e.isPrimary?[e.clientX,e.clientY]:null},options)
    canvas.addEventListener('pointercancel',()=>{dragStart=null},options)
    canvas.addEventListener('pointermove',e=>{
      if(dragStart && Math.hypot(e.clientX-dragStart[0],e.clientY-dragStart[1])>5) dragStart=null
    },options)
    canvas.addEventListener('click',e=>{
      if(!viewer || !dragStart || Math.hypot(e.clientX-dragStart[0],e.clientY-dragStart[1])>4) return
      const hit=viewer.pickPoi({x:e.offsetX,y:e.offsetY})
      if(hit && visible.has(hit.featureId)) choose(hit.featureId)
      else dismiss()
    },options)
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden) {
        clearTimeout(deadline)
        cancelAnimationFrame(frame)
        frame=null
        stop()
        viewer?.pause()
      } else {
        timeout()
        viewer?.resume()
        dirty()
      }
    },options)
    timeout()
    ShowcaseGlobe.create({canvas,credit,adjustCamera:move,initialView:goal(),signal:life.signal,
      maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
      onStart:()=>{auto=false;stop();dirty()},onResize:()=>{measure();refresh()}
    }).then(instance=>{
      if(life.signal.aborted) return
      viewer=instance
      for(const event of events) viewer.on(event,schedule)
      if(document.hidden) viewer.pause()
      dirty()
    }).catch(dispose)
    return {travel,refresh,retry:()=>{if(viewer && missing(viewer.getStatus().scene)) viewer.retryFailed()}}
  }
  if(typeof module!=='undefined') module.exports={fit}
  else window.HebeiMap={mount}
})()
