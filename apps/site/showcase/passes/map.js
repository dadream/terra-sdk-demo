'use strict'

window.PassesMap = (() => {
  const rad = Math.PI/180
  const north = 6371000*rad
  const events = ['statechange','camerachange','cameramotion']
  const imageFailure = scene=>!!scene.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')
  const view = (lon,lat,h,rangeMeters,headingDegrees,tiltDegrees)=>({
    schema:'terra.view-state.v2',mode:'globe',rangeMeters,headingDegrees,tiltDegrees,
    target:{longitudeDegrees:lon,latitudeDegrees:lat,heightMeters:h}
  })

  // Fit in the free area between panels. Translate the target in camera
  // coordinates to keep the subject centred in that area even at a tilt.
  function fit(canvas,{left,right,top,bottom},labelMargin,subject,heading,tilt,range,points=[],bothSides=false) {
    const {center:[lon,lat],h=0} = subject
    const east = north*Math.cos(lat*rad)
    const sin = Math.sin(heading*rad),cos = Math.cos(heading*rad)
    const up = Math.sin(tilt*rad),forward = Math.cos(tilt*rad)
    const focal = Math.max(1,canvas.clientHeight)/(2*Math.tan(15*rad))
    const w = Math.max(100,canvas.clientWidth-left-right)
    const hPx = Math.max(105,canvas.clientHeight-top-bottom)
    const cx = (left-right)/2,cy = (bottom-top-36)/2
    const halfWidth = Math.max(.20*w,w/2-labelMargin)
    const halfHeight = hPx/2-35
    for (const p of points) {
      const x = (p.center[0]-lon)*east,y = (p.center[1]-lat)*north,z = p.h==null?0:p.h-(h??0)
      const across = x*cos-y*sin,along = x*sin+y*cos
      const depth = along*up-z*forward
      const horizontal = Math.abs(focal*across-cx*depth)/halfWidth
      const vertical = Math.abs(focal*(along*forward+z*up)-cy*depth)/halfHeight
      // Fit the nearer side in both directions so the comparison never zooms.
      range = Math.max(range,Math.max(horizontal,vertical)+(bothSides?Math.abs(depth):-depth))
    }
    const offset = -cx*range/focal,advance = -cy*range/(focal*forward)
    return view(lon+(offset*cos+advance*sin)/east,lat+(-offset*sin+advance*cos)/north,
      h??0,range+advance*up,heading,tilt)
  }

  function artwork(overlay) {
    function svg(tag,attrs) {
      const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
      for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,value)
      return el
    }
    const layer=svg('svg',{width:'100%',height:'100%','aria-hidden':'true',fill:'none','stroke-linecap':'round'})
    const track=svg('path',{id:'observation','stroke-width':2.5,'stroke-dasharray':'6 6'})
    const cursor=svg('circle',{id:'cursor',r:6,'stroke-width':3,visibility:'hidden'})
    layer.append(track,cursor)
    overlay.replaceChildren(layer)
    return {track,cursor,highlight:svg('path',{})}
  }

  function create({canvas,overlay,credit,signal,data,onPlace,onError,onImageryFailure,onView,onInteraction,
    label=p=>p.label,insets=()=>({left:0,right:0,top:0,bottom:0})}) {
    const life = new AbortController()
    const {points,samples} = data
    const anchors = points.filter(p=>p.sample!=null)
    const [mountain,town,sea] = anchors.map(p=>samples[p.sample])
    const {track,cursor,highlight} = artwork(overlay)
    const {promise,resolve,reject} = Promise.withResolvers()
    let viewer,stroke,flight,raf,deadline,ready=false
    let heading,tiltAngle,layout,pose,autoFit=true
    let pins=[],labels=[],dirty=true,index=null,inspecting=false
    let tick=0,retryTimer
    const heights = new Map()

    const size = ({left,right,top,bottom})=>[canvas.clientWidth,canvas.clientHeight,left,right,top,bottom].join('/')
    function framing() {
      const margins = insets()
      layout = size(margins)
      const labelMargin=Math.max(55,...pins.map(pin=>pin.half+6))
      const frame = (...args)=>fit(canvas,margins,labelMargin,...args)
      const {scene,side,point,sample} = pose
      if (sample) return frame(sample,0,35,3800)
      if (scene==='china') return view(104.5,35.5,0,
        Math.max(10400000,11900000*canvas.clientHeight/Math.max(1,canvas.clientWidth)),0,0)
      if (scene==='mountain') return frame(samples[10],154,45,6800,[mountain,town])
      if (scene==='town') {
        const heading=side==='east'?238:58
        if (point?.sample===null) return frame(point,heading,35,2400)
        // Look down the same axis from either end, centred just inside the gate.
        const center=town.center.map((n,i)=>n+(points[2].center[i]-n)*.32)
        return frame({center,h:town.h},heading,35,4300,points.filter(p=>p.group==='town'),true)
      }
      if (scene==='sea') return frame(point?.sample===null?point:sea,side==='land'?325:145,41,
        point?.sample===null?1450:2800)
      const center=mountain.center.map((n,i)=>(n+sea.center[i])/2)
      return frame({center,h:((mountain.h??0)+(sea.h??0))/2},0,25,25300,[mountain,town,sea])
    }

    function choose(scene,side,id,sample) {
      const group=scene==='china'?'town':scene
      const point=points.find(p=>p.id===id) || anchors.find(p=>p.group===group)
      pose={scene,side,point,sample}
      const candidates=scene==='china'?[point]:scene==='all'?anchors:scene==='mountain'?
        anchors.slice(0,2):points.filter(p=>p.group===scene)
      // The generic old-town label otherwise crowds out the bell tower in both views.
      const rank=p=>p===point?0:p.sample!=null?1:p.label.endsWith('门')?2:p.label==='钟鼓楼'?3:4
      for (const {button} of pins) button.remove()
      pins=[...candidates].sort((a,b)=>rank(a)-rank(b)).map(p=>{
        const button=document.createElement('button')
        button.type='button'
        button.className='map-pin'
        button.dataset.id=p.id
        button.textContent=label(p,scene)
        button.setAttribute('aria-pressed',String(p===point))
        button.onclick=()=>onPlace(p.id)
        overlay.append(button)
        return {p,button}
      })
      measure()
      dirty=true
    }
    // Measure real label widths once per set or resize, never inside a camera frame.
    function measure() {
      for (const {button} of pins) button.hidden=false
      for (const pin of pins) {
        pin.half=pin.button.offsetWidth/2+5
        pin.height=pin.button.offsetHeight+12
      }
      for (const {button} of pins) button.hidden=true
    }

    function surfaceChanged() {
      for (const [key,entry] of heights) if (entry.height==null) heights.delete(key)
      redraw()
    }
    function drawPins(scene) {
      const {left,right,top,bottom,panel}=insets()
      const w=canvas.clientWidth-right,h=canvas.clientHeight-bottom
      const moving=!!flight || !scene.coverage.current || scene.waitingReasons?.includes('interaction') ||
        scene.camera.mode!=='idle' && !scene.camera.paused
      // A mobile drawer covers the bottom of the map temporarily. Hide
      // obscured controls from the tab order without disturbing the camera.
      const occupied=panel?[panel]:[]
      const model=scene.revisions.model
      let pending=Infinity
      clearTimeout(retryTimer)
      tick++
      labels=[]
      dirty=moving
      const visible=new Set()
      for (const {p,button,half,height} of pins) {
        if (stroke.obscured(p.id)) continue
        let z=samples[p.sample]?.h
        if (z==null) {
          let entry=heights.get(p.id)
          if (!moving && (entry?.model!==model || entry.height==null)) {
            if (entry?.model===model && tick<entry.next) pending=Math.min(pending,entry.next)
            else {
              const value=viewer.sampleRenderedSurface(p.center).heightMeters
              if (Number.isFinite(value)) entry={model,height:value}
              else {
                // A surface sample can arrive later than the rendered cut.
                // Retry next frame, then back off on subsequent state events.
                const delay=entry?.model===model?Math.min(32,entry.delay*2):1
                entry={model,next:tick+delay,delay}
                if (delay===1) schedule()
              }
              heights.set(p.id,entry)
            }
          }
          if (entry?.height==null) { dirty=true; continue }
          z=entry.height
        }
        const xyz=[...p.center,z]
        const screen=viewer.project(xyz)
        const {x,y}=screen
        if (!screen.visible || x-half<left || x+half>w || y-height<top || y+7>h ||
            occupied.some(r=>x-half<r.right && x+half>r.left && y-height<r.bottom && y+7>r.top)) continue
        occupied.push({left:x-half,right:x+half,top:y-height,bottom:y+7})
        button.style.transform='translate('+x+'px,'+y+'px)'
        visible.add(button)
        labels.push({s:p.id,screen,xyz})
      }
      for (const {button} of pins) button.hidden=!visible.has(button)
      // Do not lose the final state event, or poll an off-screen point forever.
      if (Number.isFinite(pending)) retryTimer=setTimeout(()=>{
        tick=pending
        redraw()
      },16*(pending-tick))
    }

    // Only project the two observation segments during profile inspection.
    // A missing elevation breaks the stroke. No route is registered in the SDK.
    function rebuildStroke() {
      stroke?.destroy()
      track.setAttribute('d','')
      inspecting=index!=null
      const trail={
        stations:inspecting?anchors.map(p=>({s:p.sample})):[],sections:[],
        points:inspecting?samples.map(({center,h},i)=>[...center,h,i]):[],
        at:i=>({coordinate:samples[i].center,h:samples[i].h})
      }
      stroke=window.createTrailStroke({trail,track,highlight,
        signal:life.signal,viewer:{
          project:xyz=>xyz[2]==null?{visible:false}:viewer.project(xyz),
          pickGround:xy=>viewer.pickGround(xy),
          getStatus:()=>viewer.getStatus()
        }})
    }
    function move(i) {
      if (!viewer) return
      index=samples[i]?i:null
      schedule()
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
        onImageryFailure?.(missing)
        if (!ready && (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId)) return
        document.documentElement.dataset.scene=scene.status
        if (!stroke || inspecting!==(index!=null)) rebuildStroke()
        const view=viewer.camera.getView()
        const changed=stroke.draw(view,scene,canvas.clientWidth,canvas.clientHeight,null,redraw,!!flight)
        if (changed || dirty) drawPins(scene)
        stroke.labels(labels)
        const dot=inspecting && stroke.at(index)
        cursor.setAttribute('visibility',dot?'visible':'hidden')
        if (dot) {
          cursor.setAttribute('cx',dot.x)
          cursor.setAttribute('cy',dot.y)
        }
        if (heading!==view.headingDegrees || tiltAngle!==view.tiltDegrees) {
          heading=view.headingDegrees
          tiltAngle=view.tiltDegrees
          onView?.({headingDegrees:heading,tiltDegrees:tiltAngle})
        }
        if (!ready) {
          ready=true
          clearTimeout(deadline)
          resolve({frame,focus,move,overview,refresh,retry,
            tilt:()=>adjust(camera=>camera.getView().tiltDegrees>1?camera.topDown():camera.setTilt(40)),
            zoom:factor=>adjust(camera=>camera.zoomBy(factor)),north:()=>adjust(camera=>camera.northUp())})
        }
      } catch (error) { dispose(error) }
    }

    function stop() {
      clearTimeout(retryTimer)
      stroke?.cancel()
      const current=flight
      flight=null
      current?.cancel()
      viewer?.camera.stopMotion()
    }
    function adjust(action,automatic=false) {
      if (!viewer) return
      autoFit=automatic
      stop()
      viewer.interaction.cancel()
      action(viewer.camera)
      redraw()
    }
    async function travel() {
      let current
      try {
        adjust(camera=>{
          const goal=framing()
          const national=Math.max(goal.rangeMeters,camera.getView().rangeMeters)>1000000
          current=flight=camera.flyTo(goal,{durationMs:national?1900:1100})
        },true)
        if (!current) return
        const result=await current
        if (flight===current && result.status==='failed') throw result.error
      } catch (error) {
        if (!current || flight===current) dispose(error)
      } finally {
        if (flight===current) { flight=null; redraw() }
      }
    }
    function frame(scene,side,id) {
      if (!viewer) return
      index=null
      choose(scene,side,id)
      return travel()
    }
    function focus(i) {
      if (!viewer || !samples[i]) return
      index=i
      choose('all',null,anchors.find(p=>p.sample===i)?.id,samples[i])
      return travel()
    }
    function overview() {
      if (!viewer) return
      index=null
      choose('all')
      adjust(camera=>camera.setView(framing()),true)
    }
    function refresh() {
      if (!viewer) return
      if (autoFit && layout!==size(insets()))
        adjust(camera=>camera.setView(framing()),true)
      redraw()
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
      if (viewer) {
        for (const event of events) viewer.off(event,schedule)
        viewer.off('surfacechange',surfaceChanged)
      }
      stop()
      cancelAnimationFrame(raf)
      stroke?.destroy()
      life.abort()
      viewer=null
      overlay.replaceChildren()
      if (!ready) reject(error)
      else if (!signal.aborted) onError(error)
    }
    function startupDeadline() {
      if (!ready && !document.hidden) deadline=setTimeout(()=>dispose(Error('Terrain or imagery timed out')),45000)
    }
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        clearTimeout(deadline)
        cancelAnimationFrame(raf)
        raf=null
        stop()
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
      choose('all')
      ShowcaseGlobe.create({canvas,credit,signal:life.signal,initialView:framing(),
        maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
        onStart:()=>{ autoFit=false; stop(); redraw(); onInteraction?.() },
        onResize:()=>{ measure(); refresh() }
      }).then(instance=>{
        if (life.signal.aborted) return
        viewer=instance
        for (const event of events) viewer.on(event,schedule)
        viewer.on('surfacechange',surfaceChanged)
        if (document.hidden) viewer.pause()
        refresh()
      }).catch(dispose)
    }
    return promise
  }
  return {create}
})()
