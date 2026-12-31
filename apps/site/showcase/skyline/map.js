'use strict'

window.SkylineMap=(()=>{
  const rad=Math.PI/180
  const events=['camerachange','cameramotion','camerasettle','animationcancel','statechange']
  const clamp=(x,min,max)=>Math.max(min,Math.min(x,max))
  const imageFailure=scene=>!!scene.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')

  // With a fixed eye the SDK can temporarily draw the global base mesh
  // between two local selections. Keep just the last displayed terrain
  // during a discrete turn or lens change. No per-frame CPU pixel reads.
  function terrainHandoff(canvas) {
    let gl,still,timer
    async function open(options) {
      // Only the first context request can preserve a composited frame.
      // Leave WebGL version, fallback and all other attributes to the SDK.
      const get=canvas.getContext
      const own=Object.prototype.hasOwnProperty.call(canvas,'getContext')
      canvas.getContext=function(type,attrs) {
        if (type!=='webgl2' && type!=='webgl') return get.call(this,type,attrs)
        gl=get.call(this,type,{...attrs,preserveDrawingBuffer:true})
        return gl
      }
      try { return await ShowcaseGlobe.create(options) }
      finally {
        if (own) canvas.getContext=get
        else delete canvas.getContext
      }
    }
    function clear() {
      if (!still) return
      clearTimeout(timer)
      still.remove()
      still.width=still.height=0
      still=null
      canvas.removeAttribute('aria-busy')
    }
    function hold(current,onTimeout) {
      if (!still) {
        if (!current || !canvas.width || !canvas.height || !gl?.getContextAttributes()?.preserveDrawingBuffer) return
        const copy=document.createElement('canvas')
        copy.width=canvas.width
        copy.height=canvas.height
        const context=copy.getContext('2d',{alpha:false})
        if (!context) return
        // A lost context must not prevent the underlying camera action.
        try { context.drawImage(canvas,0,0) } catch { return }
        copy.className='previous-terrain'
        copy.setAttribute('aria-hidden','true')
        canvas.after(copy)
        canvas.setAttribute('aria-busy','true')
        still=copy
      }
      clearTimeout(timer)
      timer=setTimeout(()=>{clear();onTimeout()},3000)
    }
    return {open,hold,clear,get active(){return !!still}}
  }

  function eyeView({station,eye,bearing,elevation}) {
    const [longitudeDegrees,latitudeDegrees]=station.center
    return {schema:'terra.eye-view.v1',mode:'globe',fixedPosition:true,headingDegrees:bearing,pitchDegrees:elevation,
      position:{longitudeDegrees,latitudeDegrees,heightMeters:station.sdkHeight+eye}}
  }

  // Fit the station and all summits between the compass and the bottom controls.
  // At zero tilt the depth of each point is its height below the camera.
  function overviewView(canvas,{left,right,top,bottom},points,tanHalf) {
    const mid=values=>(Math.min(...values)+Math.max(...values))/2
    const lon=mid(points.map(p=>p.center[0])),lat=mid(points.map(p=>p.center[1]))
    const heightMeters=mid(points.map(p=>p.h))
    const north=6371000*rad,east=north*Math.cos(lat*rad)
    const focal=canvas.clientHeight/(2*tanHalf)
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
      const preferred=clamp(station?x-width/2:pin.preferred,left,right-width)
      const above=y-height-48,below=y+32
      const low=station || (total>right-left && peaks.length===3 && peaks[1]===pin)
      const rows=[...(low?[below,above]:[above,below]),above-height-gap,below+height+gap,top,bottom-height]
      // Overview can have several summits at nearly the same longitude.
      // Search the nearest free column before dropping a label.
      const columns=[preferred]
      for (let d=width+gap;d<right-left+width;d+=width+gap)
        columns.push(clamp(preferred-d,left,right-width),clamp(preferred+d,left,right-width))
      outer: for (const a of columns) for (const row of rows) {
        const b=clamp(row,top,bottom-height)
        if (occupied.some(r=>r.x<a+width+gap && r.right>a-gap && r.y<b+height+gap && r.bottom>b-gap) ||
            pins.some(p=>p.point.x>a-gap && p.point.x<a+width+gap && p.point.y>b-gap && p.point.y<b+height+gap))
          continue
        pin.box={x:a,y:b,right:a+width,bottom:b+height}
        occupied.push(pin.box)
        break outer
      }
    }
  }


  // On a shallow map the analysis panel can leave only one line of text
  // on either side of the summits. Stagger names in azimuth order.
  function staggeredLabels(ordered,{left,right,top,bottom}) {
    const gap=4
    const above=Math.min(...ordered.map(p=>p.point.y)),below=Math.max(...ordered.map(p=>p.point.y))
    const height=Math.max(...ordered.map(p=>p.height))
    if (above-top<height+6 || bottom-below<height+6) return false
    const rows=[[],[]]
    ordered.forEach((p,i)=>rows[i%2].push(p))
    const room=rows.map(row=>right-row.reduce((n,p)=>n+p.width+gap,-gap))
    if (Math.min(...room)<left) return false
    for (const [i,row] of rows.entries()) {
      let start=left
      for (const p of row) {
        const x=clamp(p.point.x-p.width/2,start,room[i])
        const y=i?Math.min(below+20,bottom-height):Math.max(above-height-20,top)
        p.box={x,y,bottom:y+p.height}
        start=x+p.width+gap
        room[i]+=p.width+gap
      }
    }
    return true
  }

  // Pack diagonal nameplates in the direction perpendicular to their text.
  // A shared baseline keeps adjacent leaders vertical unless the edge forces
  // them inward. All coordinates here refer to the visible CSS window.
  function slantedLabels(pins,bounds) {
    if (!pins.length) return
    const {left,right,top,bottom,toolsTop,upperRight}=bounds
    const room=right-left,small=room<610
    const ordered=pins.slice().sort((a,b)=>a.point.x-b.point.x)
    const width=Math.max(...pins.map(p=>p.width)),half=Math.max(...pins.map(p=>p.height))/2
    const angle=Math.min(small?54:42,Math.asin(clamp((bottom-top-2*half-6)/width,0,1))/rad)
    const sin=Math.sin(angle*rad),cos=Math.cos(angle*rad)
    const summit=Math.min(...pins.map(p=>p.point.y))
    const base=clamp(summit-(small?34:58),top+width*sin+half*cos,bottom-half*cos)
    // Use the whole width when the nameplates clear the camera controls.
    const edge=base+half*cos<=toolsTop?upperRight:right
    const min=left+half*sin,max=edge-width*cos-half*sin
    const step=(half*2+(small?4:10))/sin
    if (angle<16 || max-min<(pins.length-1)*step || base>summit-10) {
      if (pins.length>3 && staggeredLabels(ordered,bounds)) return
      return placeLabels(pins,bounds)
    }
    let next=min
    for (const [i,p] of ordered.entries()) {
      const x=clamp(p.point.x-half*cos,next,max-step*(pins.length-i-1))
      const y=base-p.height/2
      p.box={x,y,angle,anchorX:x+p.height/2*cos,anchorY:base-p.height/2*sin}
      next=x+step
    }
  }

  // Approximate pinhole fit to the GLO-90 skyline, before viewport cropping.
  // The original photograph is levelled by -0.35 degrees in skyline.css.
  const calibrated={bearing:130.73,elevation:2.99,horizontal:25.43,aspect:1657/1080}
  const lenses={
    gaoersi:{wide:[44,131.968,4],group:[20.26,calibrated.bearing,calibrated.elevation],detail:[12]},
    yaha:{wide:[82,116,2],group:[55,116,3.5],detail:[24]}
  }
  function create({canvas,overlay,credit,signal,data,stationId=data.stations[0].id,
    peakId='gongga',eye=60,overview=false,lens='group',aim=false,outline=true,
    photo,compare=false,
    insets=()=>({left:0,right:0,top:0,bottom:0}),
    label=p=>p.name,onPeak,onView,onInteraction,onImageryFailure,onError}) {
    const life=new AbortController()
    let resolve,reject
    const promise=new Promise((accept,fail)=>{resolve=accept;reject=fail})
    let viewer,ready=false,raf,deadline,sight,index=null,autoFit=true,previous,dirty=true
    let cursorDirty=true,imageryNotice,observer,layoutFrame,ridgePoints,ridgeKey
    // Leaving the fixed eye restores the creation FOV used to fit the overview.
    // Allow a small margin beyond the widest lens (tan(82° / 2) ≈ 0.87) for legacy crops.
    const tanHalf=clamp(.9*overlay.clientHeight/overlay.clientWidth,.18,1.5)
    let nativeFov=true,lensTanHalf=tanHalf,offset=0,halfAngle=0,frameHeight=0
    let comparing=!!(photo && compare && stationId==='gaoersi' && !overview),photoPitch,manualView
    canvas.inert=comparing
    const groupView=()=>stationId==='gaoersi' && !overview && lens==='group' && !aim
    const handoff=terrainHandoff(canvas)
    function sizeCanvas() {
      const width=overlay.clientWidth,height=overlay.clientHeight
      if (!width || !height) return
      frameHeight=height
      halfAngle=lenses[stationId][comparing?'group':lens][0]/2
      const horizontal=Math.tan(halfAngle*rad)
      if (comparing || groupView()) {
        // Fit the photograph to the group lens, including while it is hidden.
        // The slider and the toolbar must never influence the camera pose.
        const focal=width/(2*horizontal)
        photoPitch=Math.min(calibrated.elevation,2+Math.atan(.18*height/focal)/rad)
        if (photo) {
          const imageWidth=2*focal*Math.tan(calibrated.horizontal*rad/2)
          const top=height/2+focal*Math.tan((photoPitch-calibrated.elevation)*rad)
          photo.style.width=imageWidth+'px'
          photo.style.top=top+'px'
          photo.dataset.fade=String(imageWidth/calibrated.aspect<height+2*Math.abs(top-height/2))
        }
      }
      if (nativeFov) {
        // Projection uses the actual drawing buffer, which may be capped on
        // large screens. Before viewer creation only the CSS size is known.
        const ratio=viewer && canvas.width && canvas.height?canvas.height/canvas.width:height/width
        lensTanHalf=horizontal*ratio
      } else {
        // Older releases expose only the creation FOV. Centre the crop.
        const full=overview?height:Math.round(width*tanHalf/horizontal)
        canvas.style.height=full+'px'
        offset=(full-height)/2
        halfAngle=Math.atan(width*tanHalf/full)/rad
      }
    }
    function applyLens(camera) {
      if (!nativeFov || overview) return
      const fov=2*Math.atan(lensTanHalf)
      if (Math.fround(camera.getVerticalFovRadians())!==Math.fround(fov)) camera.setVerticalFovRadians(fov)
    }
    function project(pos) {
      const p=viewer.project(pos)
      const y=p.y-offset
      return {x:p.x,y,visible:p.visible && y>=0 && y<=frameHeight}
    }
    const gold='var(--gold)',mint='var(--mint)',red='var(--red)',base='var(--base)'
    const layer=svg('svg',{class:'sky-lines',width:'100%',height:'100%',fill:'none',
      'aria-hidden':'true','stroke-linecap':'round'})
    const ray=svg('path',{'stroke-width':2,'stroke-dasharray':'5 5'})
    const cursor=svg('circle',{class:'sample',r:6,fill:base,stroke:mint,'stroke-width':2,visibility:'hidden'})
    const ridge=svg('path',{class:'ridge','stroke-linejoin':'round'})
    layer.append(ray,ridge)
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
      sight=SkylineModel.sight(data,stationId,peakId,eye)
      station.place=sight.station
      station.color=mint
      station.enabled=overview
      for (const pin of peaks) {
        const {el,place}=pin
        pin.enabled=sight.station.peaks.includes(place.id)
        pin.active=place.id===peakId
        el.setAttribute('aria-pressed',String(pin.active))
        if (!pin.enabled) continue
        const path=pin.active?sight:SkylineModel.sight(data,stationId,place.id,eye)
        el.dataset.blocked=String(path.blocked)
        pin.line.setAttribute('stroke-dasharray',path.blocked?'3 4':'none')
        pin.mark.setAttribute('r',pin.active?5:3.5)
        pin.color=pin.active?gold:mint
      }
      ray.setAttribute('stroke',sight.blocked?red:gold)
      for (const {el,place,color,line,mark,enabled} of pins) {
        el.dataset.id=place.id
        if (!enabled) continue
        el.textContent=label(place)
        if (place.altitude) {
          const alt=document.createElement('span')
          alt.textContent=place.altitude+' m'
          el.title=label(place)+' · '+alt.textContent
          el.append(alt)
        }
        line.setAttribute('stroke',color)
        mark.setAttribute('fill',color)
      }
      overlay.dataset.overview=String(overview)
      sizeCanvas()
      measure()
    }
    function measure() {
      const hidden=pins.map(p=>p.el.hidden)
      for (const {el,enabled} of pins) el.hidden=!enabled
      for (const p of pins) {
        p.width=p.el.offsetWidth
        p.height=p.el.offsetHeight
      }
      pins.forEach((p,i)=>{p.el.hidden=!p.enabled || hidden[i]})
    }
    function framing() {
      if (overview) return overviewView(overlay,insets(),pins.filter(p=>p.enabled).map(p=>p.place),tanHalf)
      if (comparing || groupView()) return eyeView({...sight,bearing:calibrated.bearing,elevation:photoPitch})
      const [,heading,pitch]=lenses[stationId][lens]
      if (aim || lens==='detail') return eyeView(sight)
      // Reserve a strip of sky for the tallest diagonal label and its leader
      // on shallow windows. A wider angle needs more pitch for the same rise.
      const {top,left,right}=insets()
      const small=overlay.clientWidth-left-right<610
      const height=Math.max(...peaks.filter(p=>p.enabled).map(p=>
        p.width*Math.sin((small?54:42)*rad)+p.height/2))
      const focal=canvas.clientHeight/(2*lensTanHalf)
      const shift=top+height+(small?32:45)-frameHeight/2
      const high=stationId==='gaoersi'?2.25:7.3
      const elevation=Math.max(pitch,high+Math.atan(shift/focal)/rad)
      return eyeView({...sight,bearing:heading,elevation})
    }
    function drawRidge(heading,pitch) {
      if (!outline || overview) {
        ridge.setAttribute('d','')
        return
      }
      const key=stationId+'/'+eye
      if (key!==ridgeKey) {
        ridgePoints=SkylineModel.ridge(data,stationId,eye)
        ridgeKey=key
      }
      // Traverse only the facing sector, wrapping past north. Break the path
      // outside the frame so a turn never draws a chord across the sky.
      const n=ridgePoints.length,center=Math.round(heading*n/360)
      const span=Math.ceil(Math.min(180,halfAngle+5+Math.abs(pitch))*n/360)
      const step=Math.max(1,Math.round(span/300))
      let d='',pen=false
      for (let i=center-span;i<=center+span;i+=step) {
        const p=project(ridgePoints[(i+n)%n])
        if (p.visible) d+=(pen?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)
        pen=p.visible
      }
      ridge.setAttribute('d',d)
    }
    function drawPins() {
      const {left,right,top,bottom,toolsTop}=insets()
      for (const p of pins) {
        p.point=p.enabled && project([...p.place.center,p.place.sdkHeight])
        p.box=null
        dot(p.mark,p.point)
      }
      const visible=pins.filter(p=>p.point?.visible).sort((a,b)=>Number(!!b.active)-Number(!!a.active))
      const bounds={top,left,right:overlay.clientWidth-right,bottom:overlay.clientHeight-bottom,
        toolsTop,upperRight:overlay.clientWidth-left}
      if (overview) placeLabels(visible,bounds)
      else slantedLabels(visible,bounds)
      for (const {box,el,line,point,width} of pins) {
        el.hidden=!box
        if (!box) { line.setAttribute('d',''); continue }
        const {x,y,angle=0,anchorX=x+width/2,anchorY=y>point.y?y:box.bottom}=box
        line.setAttribute('d','M'+point.x+' '+point.y+'L'+anchorX+' '+anchorY)
        el.style.transform='translate('+x+'px,'+y+'px) rotate(-'+angle+'deg)'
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
        const {scene,imageryId,renderer}=viewer.getStatus()
        const missing=imageFailure(scene)
        if (scene.status==='failed' || (scene.error && !missing)) throw Error(scene.error || 'Scene failed')
        // A missing detail tile can leave a complete lower-resolution image.
        const quality=renderer?.quality
        const fallback=missing && quality?.covered && quality.missingCount===0 && quality.targetMet===false
        const notice=fallback?'coarse':missing?'missing':''
        if (imageryNotice!==notice) {
          imageryNotice=notice
          onImageryFailure?.(missing,notice)
        }
        if (!ready && (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId)) return
        const dataset=document.documentElement.dataset
        if (dataset.scene!==scene.status) dataset.scene=scene.status
        if (handoff.active) {
          if (!scene.coverage.current) return
          handoff.clear()
        }
        // Animated eye-view changes can emit only a state update between the
        // start and settle events. Reproject only if the camera actually moved.
        const view=viewer.camera.getView()
        const heading=(view.headingDegrees+360)%360,pitch=view.pitchDegrees??(view.tiltDegrees-90)
        if (dirty || previous?.heading!==heading || previous?.pitch!==pitch) {
          dirty=false
          cursorDirty=true
          drawPins()
          drawRidge(heading,pitch)
          if (!previous || previous.heading!==heading || previous.pitch!==pitch ||
              previous.overview!==overview || previous.eye!==eye || previous.stationId!==stationId) {
            previous={heading,pitch,overview,eye,stationId,altitude:view.position?.heightMeters}
            onView?.(previous)
          }
        }
        if (cursorDirty) {
          cursorDirty=false
          const sample=sight.samples[index]
          if (sample) cursor.setAttribute('stroke',sample.gap<0?red:mint)
          dot(cursor,sample && overview && project([...sample.coordinate,sample.h]))
        }
        if (!ready) {
          ready=true
          clearTimeout(deadline)
          resolve({set,reset,rotate,refresh,retry,move,setOutline})
        }
      } catch (error) { dispose(error) }
    }
    function adjust(action,fit,retain=true) {
      if (!viewer) return
      if (retain && nativeFov && ready && !overview && !comparing && !previous?.overview &&
          previous?.stationId===stationId && !document.hidden)
        handoff.hold(viewer.getStatus().scene.coverage.current,redraw)
      else handoff.clear()
      autoFit=fit
      viewer.camera.stopMotion()
      viewer.interaction.cancel()
      action(viewer.camera)
      redraw()
    }
    function frame(animate=false,retain=true) {
      adjust(camera=>{
        // Enter fixed eye mode before setting its lens. Never change the
        // orbit camera's FOV, even when entering directly via a shared URL.
        camera.setView(framing(),{animate,durationMs:300})
        applyLens(camera)
      },true,retain && !animate)
    }
    function reset() {
      frame()
    }
    function setOutline(value) {
      outline=value
      redraw()
    }
    function set(options) {
      if (!viewer) return
      const nextCompare=!!(photo && options.compare && (options.stationId??stationId)==='gaoersi' && !options.overview)
      const leaving=comparing && !nextCompare
      const toggleOnly=nextCompare!==comparing && autoFit && !manualView && groupView() &&
        (options.stationId??stationId)===stationId && (options.peakId??peakId)===peakId &&
        (options.eye??eye)===eye && (options.lens??lens)===lens && !(options.aim || options.overview) &&
        (options.outline??outline)===outline
      if (nextCompare && !comparing && !autoFit) manualView=viewer.camera.getView()
      comparing=nextCompare
      canvas.inert=comparing
      if (comparing && handoff.active) {
        handoff.clear()
        redraw()
      }
      if (toggleOnly) return
      const animate=!comparing && !leaving && !overview && !options.overview && options.aim && (!aim || options.peakId!==peakId) &&
        options.stationId===stationId && (options.eye??eye)===eye && options.lens===lens &&
        !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      stationId=options.stationId??stationId
      peakId=options.peakId??peakId
      eye=options.eye??eye
      overview=options.overview??overview
      setInput()
      lens=options.lens??lens
      aim=options.aim??aim
      outline=options.outline??outline
      index=null
      choose()
      if (leaving && manualView && !overview && stationId==='gaoersi') {
        adjust(camera=>{
          camera.setView(manualView)
          applyLens(camera)
        },false)
      } else frame(animate)
      if (leaving) manualView=null
    }
    const compact=window.matchMedia?.(ShowcaseCamera.compactQuery)
    function setInput() {
      viewer?.interaction.setOptions({rotateEnabled:overview || compact?.matches===false,mode:overview?'move':'look'})
    }
    compact?.addEventListener('change',setInput,{signal:life.signal})
    function rotate(degrees,pitchDelta=0) {
      if (comparing) return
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
      handoff.clear()
      sizeCanvas()
      measure()
      if (autoFit) frame(false,false)
      else {
        applyLens(viewer.camera)
        redraw()
      }
    }
    // Updating the canvas inside its sibling's ResizeObserver can immediately
    // invalidate the SDK's observer on the canvas at the same DOM depth.
    function resize() {
      cancelAnimationFrame(layoutFrame)
      layoutFrame=requestAnimationFrame(refresh)
    }
    function retry() {
      if (viewer && imageFailure(viewer.getStatus().scene)) {
        viewer.retryFailed()
        schedule()
      }
    }
    function dispose(error) {
      if (life.signal.aborted) return
      handoff.clear()
      clearTimeout(deadline)
      cancelAnimationFrame(raf)
      cancelAnimationFrame(layoutFrame)
      if (viewer) for (const event of events) viewer.off(event,event==='statechange'?schedule:redraw)
      observer?.disconnect()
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
      if (!ready || comparing || e.altKey || e.ctrlKey || e.metaKey) return
      const step=e.shiftKey?15:3
      const delta={ArrowLeft:[-step],ArrowRight:[step],ArrowUp:[0,step],ArrowDown:[0,-step]}[e.key]
      if (!delta) return
      e.preventDefault()
      onInteraction?.()
      if (overview || !delta[0] || compact?.matches===false) rotate(...delta)
    },{signal:life.signal})
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        handoff.clear()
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
      handoff.open({canvas,credit,signal:life.signal,initialView:framing(),
        maxDpr:1.5,verticalFovRadians:2*Math.atan(tanHalf),terrainPixelError:1.25,imageryPixelError:1.25,
        atmosphere:{sunAzimuthDegrees:285,sunZenithDegrees:40},
        adjustCamera:action=>adjust(action,false),
        onStart:()=>{handoff.clear();autoFit=false;onInteraction?.()},
        onResize:()=>{handoff.clear();redraw()}
      }).then(instance=>{
        if (life.signal.aborted) return
        viewer=instance
        setInput()
        nativeFov=typeof viewer.camera.setVerticalFovRadians==='function' &&
          typeof viewer.camera.getVerticalFovRadians==='function'
        if (!nativeFov) lensTanHalf=tanHalf
        observer=new ResizeObserver(resize)
        observer.observe(overlay)
        for (const event of events) viewer.on(event,event==='statechange'?schedule:redraw)
        if (document.hidden) viewer.pause()
        refresh()
      }).catch(dispose)
    }
    return promise
  }
  return {create}
})()
