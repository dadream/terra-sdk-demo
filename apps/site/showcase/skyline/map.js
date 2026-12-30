'use strict'

window.SkylineMap=(()=>{
  const rad=Math.PI/180
  const events=['camerachange','cameramotion','statechange']
  const clamp=(x,min,max)=>Math.max(min,Math.min(x,max))
  const imageFailure=scene=>!!scene.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')

  function eyeView({station,eye,bearing,elevation}) {
    const [longitudeDegrees,latitudeDegrees]=station.center
    return {schema:'terra.eye-view.v1',mode:'globe',headingDegrees:bearing,pitchDegrees:elevation,
      position:{longitudeDegrees,latitudeDegrees,heightMeters:station.h+eye}}
  }

  // Fit the station and all summits between the compass and the bottom controls.
  // At zero tilt the depth of each point is its height below the camera.
  function overviewView(canvas,{left,right,top,bottom},points) {
    const mid=values=>(Math.min(...values)+Math.max(...values))/2
    const lon=mid(points.map(p=>p.center[0])),lat=mid(points.map(p=>p.center[1]))
    const heightMeters=mid(points.map(p=>p.h))
    const north=6371000*rad,east=north*Math.cos(lat*rad)
    const focal=canvas.clientHeight/(2*Math.tan(15*rad))
    const halfWidth=Math.max(60,(canvas.clientWidth-left-right)/2-54)
    const halfHeight=Math.max(30,(canvas.clientHeight-top-bottom)/2-48)
    const dx=(left-right)/2,dy=(bottom-top)/2
    let rangeMeters=600
    for (const p of points) {
      const x=(p.center[0]-lon)*east,y=(p.center[1]-lat)*north,z=p.h-heightMeters
      rangeMeters=Math.max(rangeMeters,z+Math.max(Math.abs(focal*x+dx*z)/halfWidth,
        Math.abs(focal*y+dy*z)/halfHeight))
    }
    return {schema:'terra.view-state.v2',mode:'globe',headingDegrees:0,tiltDegrees:0,rangeMeters,
      target:{longitudeDegrees:lon-dx*rangeMeters/(focal*east),
        latitudeDegrees:lat-dy*rangeMeters/(focal*north),heightMeters}}
  }

  function svg(tag,attrs) {
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,value)
    return el
  }
  function dot(el,point) {
    el.setAttribute('visibility',point?.visible?'visible':'hidden')
    if (point?.visible) {
      el.setAttribute('cx',point.x)
      el.setAttribute('cy',point.y)
    }
  }

  // Small angular separations are common even when the peaks are far apart.
  // Prefer a row in azimuth order. Wrap individual labels on narrow screens.
  function placeLabels(pins,bounds) {
    const {left,right,top,bottom}=bounds
    const gap=8
    const peaks=pins.filter(p=>!p.station).sort((a,b)=>a.point.x-b.point.x)
    const occupied=[]
    const total=peaks.reduce((sum,p)=>sum+p.width+gap,0)-gap
    if (peaks.length && total<=right-left) {
      let start=left,end=right-total
      for (const [i,p] of peaks.entries()) {
        // A tight cluster shares the necessary displacement across its labels.
        let ideal=Infinity,offset=0,sum=0
        for (let j=i;j<peaks.length;j++) {
          const q=peaks[j]
          sum+=q.point.x-q.width/2-offset
          ideal=Math.min(ideal,sum/(j-i+1))
          offset+=q.width+gap
        }
        p.preferred=clamp(ideal,start,end)
        start=p.preferred+p.width+gap
        end+=p.width+gap
      }
    } else for (const [i,p] of peaks.entries())
      p.preferred=i===0?left:i===peaks.length-1?right-p.width:p.point.x-p.width/2
    for (const pin of pins) {
      const {point:{x,y},width,height,station}=pin
      pin.box=null
      if (width>right-left || height>bottom-top) continue
      const a=clamp(station?x-width/2:pin.preferred,left,right-width)
      const above=y-height-48,below=y+32
      const low=station || (total>right-left && peaks.length===3 && peaks[1]===pin)
      const rows=[...(low?[below,above]:[above,below]),above-height-gap,below+height+gap,top,bottom-height]
      for (const row of rows) {
        const b=clamp(row,top,bottom-height)
        if (occupied.some(r=>r.x<a+width+gap && r.right>a-gap && r.y<b+height+gap && r.bottom>b-gap) ||
            pins.some(p=>p.point.x>a-gap && p.point.x<a+width+gap && p.point.y>b-gap && p.point.y<b+height+gap))
          continue
        pin.box={x:a,y:b,right:a+width,bottom:b+height}
        occupied.push(pin.box)
        break
      }
    }
  }

  function create({canvas,overlay,credit,signal,data,stationId=data.stations[0].id,
    peakId=data.peaks[0].id,eye=2,overview=false,insets=()=>({left:0,right:0,top:0,bottom:0}),
    label=p=>p.name,onPeak,onView,onInteraction,onImageryFailure,onError}) {
    const life=new AbortController()
    const {promise,resolve,reject}=Promise.withResolvers()
    let viewer,ready=false,raf,deadline,sight,index=null,autoFit=true,previous,dirty=true
    let cursorDirty=true,missingImagery
    const gold='var(--gold)',mint='var(--mint)',red='var(--red)',base='var(--base)'
    const layer=svg('svg',{class:'sky-lines',width:'100%',height:'100%',fill:'none',
      'aria-hidden':'true','stroke-linecap':'round'})
    const ray=svg('path',{'stroke-width':2,'stroke-dasharray':'5 5'})
    const cursor=svg('circle',{class:'sample',r:6,fill:base,stroke:mint,'stroke-width':2,visibility:'hidden'})
    layer.append(ray)
    overlay.replaceChildren(layer)
    function makePin(peak) {
      const el=document.createElement(peak?'button':'span')
      el.className='map-pin'
      el.hidden=true
      if (peak) {
        el.type='button'
        el.addEventListener('click',()=>onPeak?.(peak.id),{signal:life.signal})
      } else el.dataset.station='true'
      const line=svg('path',{'stroke-width':1.5})
      const mark=svg('circle',{r:4,stroke:base,'stroke-width':2})
      layer.append(line,mark)
      overlay.append(el)
      return {el,mark,line,place:peak,station:!peak}
    }
    const peaks=data.peaks.map(makePin)
    const station=makePin()
    const pins=[...peaks,station]
    layer.append(cursor)

    function choose() {
      for (const pin of peaks) {
        const {el,place}=pin
        const path=SkylineModel.sight(data,stationId,place.id,eye)
        pin.active=place.id===peakId
        if (pin.active) sight=path
        el.setAttribute('aria-pressed',String(pin.active))
        el.dataset.blocked=String(path.blocked)
        pin.line.setAttribute('stroke-dasharray',path.blocked?'3 4':'none')
        pin.mark.setAttribute('r',pin.active?6:4)
        pin.color=path.blocked?red:pin.active?gold:mint
      }
      station.place=sight.station
      station.color=mint
      ray.setAttribute('stroke',sight.blocked?red:gold)
      for (const {el,place,color,line,mark} of pins) {
        el.dataset.id=place.id
        el.textContent=label(place)
        line.setAttribute('stroke',color)
        mark.setAttribute('fill',color)
      }
      measure()
    }
    function measure() {
      for (const {el} of pins) el.hidden=false
      for (const p of pins) {
        p.width=p.el.offsetWidth
        p.height=p.el.offsetHeight
      }
      for (const {el} of pins) el.hidden=true
    }
    function framing() {
      return overview?overviewView(canvas,insets(),[sight.station,...data.peaks]):eyeView(sight)
    }
    function drawPins() {
      const {left,right,top,bottom}=insets()
      for (const p of pins) {
        p.point=(!p.station || overview) && viewer.project([...p.place.center,p.place.h])
        p.box=null
        dot(p.mark,p.point)
      }
      const visible=pins.filter(p=>p.point?.visible).sort((a,b)=>Number(!!b.active)-Number(!!a.active))
      placeLabels(visible,{top,left,right:canvas.clientWidth-right,bottom:canvas.clientHeight-bottom})
      for (const {box,el,line,point,width} of pins) {
        el.hidden=!box
        line.setAttribute('d',box?'M'+point.x+' '+point.y+'L'+(box.x+width/2)+' '+
          (box.y>point.y?box.y:box.bottom):'')
        if (box) el.style.transform='translate('+box.x+'px,'+box.y+'px)'
      }
      const a=station.point,b=peaks.find(p=>p.active).point
      ray.setAttribute('d',a?.visible && b?.visible?'M'+a.x+' '+a.y+'L'+b.x+' '+b.y:'')
    }

    function schedule() {
      if (viewer && raf==null && !document.hidden) raf=requestAnimationFrame(render)
    }
    function redraw() {
      dirty=true
      schedule()
    }
    function render() {
      raf=null
      if (!viewer || document.hidden) return
      try {
        const {scene,imageryId}=viewer.getStatus()
        const missing=imageFailure(scene)
        if (scene.status==='failed' || (scene.error && !missing)) throw Error(scene.error || 'Scene failed')
        if (missingImagery!==missing) {
          missingImagery=missing
          onImageryFailure?.(missing)
        }
        if (!ready && (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId)) return
        const dataset=document.documentElement.dataset
        if (dataset.scene!==scene.status) dataset.scene=scene.status
        if (dirty) {
          dirty=false
          cursorDirty=true
          drawPins()
          const view=viewer.camera.getView()
          const heading=(view.headingDegrees+360)%360,pitch=view.pitchDegrees??(view.tiltDegrees-90)
          if (!previous || previous.heading!==heading || previous.pitch!==pitch ||
              previous.overview!==overview || previous.eye!==eye) {
            previous={heading,pitch,overview,eye}
            onView?.(previous)
          }
        }
        if (cursorDirty) {
          cursorDirty=false
          const sample=sight.samples[index]
          if (sample) cursor.setAttribute('stroke',sample.gap<0?red:mint)
          dot(cursor,sample && viewer.project([...sample.coordinate,sample.h]))
        }
        if (!ready) {
          ready=true
          clearTimeout(deadline)
          resolve({set,reset,rotate,refresh,retry,move})
        }
      } catch (error) { dispose(error) }
    }
    function adjust(action,fit) {
      if (!viewer) return
      autoFit=fit
      viewer.camera.stopMotion()
      viewer.interaction.cancel()
      action(viewer.camera)
      redraw()
    }
    function reset() {
      adjust(camera=>camera.setView(framing(),{animate:false}),true)
    }
    function set(options) {
      if (!viewer) return
      stationId=options.stationId??stationId
      peakId=options.peakId??peakId
      eye=options.eye??eye
      overview=options.overview??overview
      index=null
      choose()
      reset()
    }
    function rotate(degrees,pitchDelta=0) {
      // In eye mode Terra applies these deltas as yaw and pitch at a fixed
      // position. The shared SDK input adapter already handles pointer drags.
      adjust(camera=>camera.orbitBy({headingDegrees:degrees,tiltDegrees:pitchDelta}),false)
    }
    function move(i) {
      if (index===i || !viewer) return
      index=i
      cursorDirty=true
      schedule()
    }
    function refresh() {
      if (!viewer) return
      measure()
      if (overview && autoFit) reset()
      else redraw()
    }
    function retry() {
      if (viewer && imageFailure(viewer.getStatus().scene)) {
        viewer.retryFailed()
        schedule()
      }
    }
    function dispose(error) {
      if (life.signal.aborted) return
      clearTimeout(deadline)
      cancelAnimationFrame(raf)
      if (viewer) for (const event of events) viewer.off(event,event==='statechange'?schedule:redraw)
      life.abort()
      viewer=null
      overlay.replaceChildren()
      if (!ready) reject(error)
      else if (!signal.aborted) onError?.(error)
    }
    function startupDeadline() {
      if (!ready && !document.hidden) deadline=setTimeout(()=>dispose(Error('Terrain or imagery timed out')),45000)
    }
    canvas.addEventListener('keydown',e=>{
      if (!ready || e.altKey || e.ctrlKey || e.metaKey) return
      const step=e.shiftKey?15:3
      const delta={ArrowLeft:[-step],ArrowRight:[step],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key]
      if (!delta) return
      e.preventDefault()
      onInteraction?.()
      rotate(...delta)
    },{signal:life.signal})
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        clearTimeout(deadline)
        cancelAnimationFrame(raf)
        raf=null
        viewer?.pause()
      } else {
        startupDeadline()
        viewer?.resume()
        redraw()
      }
    },{signal:life.signal})
    if (signal.aborted) dispose(signal.reason)
    else {
      signal.addEventListener('abort',()=>dispose(signal.reason),{signal:life.signal,once:true})
      startupDeadline()
      choose()
      ShowcaseGlobe.create({canvas,credit,signal:life.signal,initialView:framing(),
        maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
        onStart:()=>{autoFit=false;onInteraction?.()},
        onResize:refresh
      }).then(instance=>{
        if (life.signal.aborted) return
        viewer=instance
        for (const event of events) viewer.on(event,event==='statechange'?schedule:redraw)
        if (document.hidden) viewer.pause()
        refresh()
      }).catch(dispose)
    }
    return promise
  }
  return {create}
})()
