'use strict'

;(() => {
  const $=id=>document.getElementById(id)
  const en=TerraSiteI18n.language==='en', tr=(zh,us)=>en?us:zh
  const canvas=$('globe'), body=document.body.dataset
  const distance=s=>s>=1000?(s/1000).toFixed(2)+' km':Math.round(s)+' m'
  const height=h=>h==null?'—':Math.round(h)+' m'
  const lifetime=new AbortController(), {signal}=lifetime
  const revision=new URL(document.currentScript.src).search
  const events=['statechange','camerachange','cameramotion','surfacechange']
  const hints={
    size:tr('文件超过 10 MiB','File exceeds 10 MiB'),
    points:tr('轨迹点多于 5 万个','Track exceeds 50,000 points'),
    position:tr('轨迹含有无效的经纬度','Invalid track point coordinates'),
    empty:tr('未找到连续 1 米以上的轨迹段，请选择含 trkseg 的 GPX','No track of at least one metre. Choose a GPX with trkseg elements.'),
    xml:tr('请选择有效的 UTF-8 GPX 文件','Choose a valid UTF-8 GPX file')
  }
  let source,track,part,display,profile,selected=0,index=0,loadId=0
  let viewer,controller,request,batch,deadline,frame,flight,playing,stroke,playS
  const strip=RoadPanel.create({signal,pause})
  let rendered=[],projection,hoverFrame,dragStart,overview=false
  const enabled=id=>$(id).getAttribute('aria-pressed')==='true'
  const ready=()=>body.map==='ready'
  const warn=message=>{
    $('notice').hidden=!message
    $('message').textContent=message||''
  }

  // The graph uses the entire original trace. Only the interactive guide
  // moves while scrubbing. Repaint curves on resize, sampling or mode changes.
  function draw() {
    const plot=$('plot'),ctx=plot.getContext('2d')
    const w=plot.clientWidth,h=plot.clientHeight,dpr=Math.min(2,devicePixelRatio)
    if (!w || !h) {projection=null;inspect(selected);return}
    plot.width=Math.round(w*dpr)
    plot.height=Math.round(h*dpr)
    projection=null
    const showGPX=enabled('record'), showDEM=enabled('ground')
    const stats=profile && Transect.summarize(profile.samples)
    const values=[]
    if (part && showGPX && part.low!=null) values.push(part.low,part.high)
    if (stats?.count && showDEM) values.push(stats.min.h,stats.max.h)
    $('noheights').hidden=!!values.length
    $('noheights').textContent=!part?tr('打开 GPX 或查看示例轨迹','Open a GPX or try the sample'):
      body.terrain==='loading' && showDEM?tr('正在查询地形…','Querying terrain…'):
      tr('没有可用的海拔数据','No available elevations')
    if (part && values.length && w>60 && h>50) {
      const low=Math.min(...values),high=Math.max(...values)
      const step=Math.max(1,Math.ceil((high-low)/2)),min=Math.floor((low+high)/2)-step
      const left=46,right=w-20,bottom=h-22,top=9
      const x=s=>left+s/part.length*(right-left)
      const y=v=>bottom-((v-min)/(2*step))*(bottom-top)
      projection={x,y,toDistance:p=>(p-left)*part.length/(right-left)}
      ctx.scale(dpr,dpr)
      ctx.font='11px system-ui'
      ctx.fillStyle='#b0c8bb'
      ctx.strokeStyle='#96cdb832'
      ctx.textAlign='right'
      for (let i=0;i<3;i++) {
        const v=min+step*i,row=y(v)
        ctx.fillText(v+' m',left-6,row+3)
        ctx.beginPath()
        ctx.moveTo(left,row)
        ctx.lineTo(right,row)
        ctx.stroke()
      }
      const n=Math.max(2,Math.min(8,Math.floor((right-left)/90)))
      for (let i=0;i<=n;i++) {
        ctx.textAlign=i===0?'left':i===n?'right':'center'
        const s=part.length*i/n
        ctx.fillText(distance(s),x(s),h-4)
      }
      function curve(points,color,fill) {
        ctx.strokeStyle=color
        ctx.fillStyle=color
        ctx.lineJoin='round'
        ctx.lineWidth=2
        const paint=ctx.createLinearGradient(0,top,0,bottom)
        paint.addColorStop(0,color+'45')
        paint.addColorStop(1,color+'05')
        let start=-1
        for (let i=0;i<=points.length;i++) {
          const p=points[i]
          if (p?.h==null) {
            if (start<0) continue
            if (i===start+1) {
              const point=points[start]
              ctx.fillRect(x(point.s)-1.5,y(point.h)-1.5,3,3)
            } else {
              ctx.stroke()
              if (fill) {
                ctx.lineTo(x(points[i-1].s),bottom)
                ctx.lineTo(x(points[start].s),bottom)
                ctx.fillStyle=paint
                ctx.fill()
                ctx.fillStyle=color
              }
            }
            start=-1
          } else if (start<0) {
            ctx.beginPath()
            ctx.moveTo(x(p.s),y(p.h))
            start=i
          } else ctx.lineTo(x(p.s),y(p.h))
        }
      }
      if (showDEM) curve(profile.samples,'#76e5ba',true)
      if (showGPX) curve(part.points,'#f6cb84',!showDEM)
    }
    inspect(selected)
  }

  function inspect(value) {
    const samples=profile?.samples
    const p=samples?.[value]
    selected=p?value:0
    const at=playS??p?.s??0
    strip.progress(at,part?.length||1)
    $('current').textContent=part?distance(at)+' / '+distance(part.length):''
    const gap=p?.h==null || p.record==null ? null : Math.round(p.record-p.h)
    $('distance').textContent=p?distance(p.s):'—'
    $('elevation').textContent='GPX '+height(p?.record)
    $('terrain').textContent=tr('地形 ','DEM ')+height(p?.h)
    $('difference').textContent='Δ '+(gap>0?'+':'')+height(gap)
    const slider=$('slider')
    slider.setAttribute('aria-valuemin','0')
    slider.setAttribute('aria-valuemax',String((samples?.length||1)-1))
    slider.setAttribute('aria-valuenow',String(selected))
    slider.setAttribute('aria-valuetext',Array.from($('measure').children,c=>c.textContent).join(' · '))
    slider.tabIndex=p?0:-1
    const guide=$('guide')
    guide.hidden=!projection || !p
    if (!guide.hidden) guide.style.left=projection.x(p.s)+'px'
    for (const [id,v] of [['gpDot',enabled('record')?p?.record:null],['demDot',enabled('ground')?p?.h:null]]) {
      const node=$(id)
      node.hidden=guide.hidden || v==null
      if (!node.hidden) {
        node.style.left=guide.style.left
        node.style.top=projection.y(v)+'px'
      }
    }
    if (stroke) pins()
  }

  function progress() {
    const samples=profile.samples, stats=Transect.summarize(samples)
    const notes=[]
    if (part.missing) notes.push(tr('GPX 缺测 ','GPX gaps ')+part.missing)
    if (body.terrain==='loading') notes.push(tr('采样中 ','Sampling ')+batch.done+' / '+samples.length)
    else if (body.terrain==='ready' || body.terrain==='partial') {
      const spacing=samples.filter(p=>p.h!=null && p.spacing>0).map(p=>p.spacing)
      notes.push(tr('地形 ','DEM ')+stats.count+' / '+samples.length)
      if (spacing.length) notes.push(tr('最大间距 ','Max spacing ')+height(Math.max(...spacing)))
      if (stats.limited) notes.push(tr('受限 ','Limited ')+stats.limited)
      if (stats.count<samples.length) notes.push(tr('缺测 ','Gaps ')+(samples.length-stats.count))
    } else notes.push(tr('等待地形','Waiting for terrain'))
    $('progress').textContent=notes.join(' · ')
  }
  function abortSamples() {
    if (!batch) return
    clearTimeout(batch.timeout)
    batch.controller.abort()
    batch=null
  }

  async function measure() {
    if (!profile || !ready() || document.hidden || batch) return
    const samples=profile.samples.filter(p=>p.h==null)
    if (!samples.length) return
    const current=batch={controller:new AbortController(),done:profile.samples.length-samples.length}
    const {signal}=current.controller
    current.timeout=setTimeout(()=>current.controller.abort(),45000)
    $('retry').hidden=true
    body.terrain='loading'
    progress()
    await Transect.sample(viewer,{samples},signal,()=>{
      if (batch!==current) return
      current.done++
      if (current.done%8===0) { progress(); draw() }
    })
    if (batch!==current) return
    clearTimeout(current.timeout)
    batch=null
    const gaps=samples.some(p=>p.h==null)
    body.terrain=gaps?'partial':'ready'
    $('retry').hidden=!gaps
    progress()
    draw()
    if (part.missing) outline()
  }

  function dropStroke() {
    stroke?.destroy()
    stroke=null
    rendered=[]
    for (const id of ['outline','track','highlight']) $(id).setAttribute('d','')
    for (const id of ['start','finish','cursor']) $(id).setAttribute('visibility','hidden')
  }

  function outline() {
    dropStroke()
    // Keep the SDK's surface route throughout. The thicker guide projects
    // recorded heights, or the sampled positions for a heightless file.
    const rows=part.missing?profile.samples:display
    if (rows.some(p=>p.h==null)) return
    const trail={
      points:rows.map(p=>[...p.coordinate,p.h,p.s]),
      stations:[rows[0],rows.at(-1)],sections:[],
      at:s=>rows[GpxTrack.nearest(rows,s)]
    }
    stroke=createTrailStroke({viewer,trail,signal:controller.signal,track:$('track'),
      highlight:$('highlight'),outline:$('outline'),onSegments:edges=>{ rendered=edges }})
    schedule()
  }
  function pins() {
    if (!profile || !viewer) return
    const samples=profile.samples
    for (const [id,p] of [['start',samples[0]],['finish',samples.at(-1)],['cursor',samples[selected]]]) {
      const node=$(id)
      const xy=stroke?.at(p.s)
      const show=xy && xy.x>0 && xy.x<canvas.clientWidth && xy.y>0 && xy.y<canvas.clientHeight
      node.setAttribute('visibility',show?'visible':'hidden')
      if (show) node.setAttribute('transform','translate('+xy.x+' '+xy.y+')')
    }
  }
  function controls() {
    const state=playing ? playing.paused?'paused':'playing':
      playS==null?'play':playS===part?.length?'done':'paused'
    $('play').dataset.state=state
    $('play').lastElementChild.textContent={
      playing:tr('暂停','Pause'),paused:tr('继续','Resume'),play:tr('回放','Play'),done:tr('重播','Replay')
    }[state]
    $('play').querySelector('path').setAttribute('d',state==='playing'?'M6 4h4v16H6ZM14 4h4v16h-4Z':'M6 4l13 8-13 8Z')
    $('play').disabled=!part || !ready()
    $('tools').hidden=!ready() || !part
  }
  function pause() {
    if (playing && !playing.paused) play()
  }
  function stop(keepPosition=false) {
    overview=false
    if (!keepPosition) playS=undefined
    stroke?.cancel()
    playing=null
    const handle=flight
    flight=null
    handle?.cancel()
    viewer?.camera.stopMotion()
    controls()
  }
  function fit() {
    if (!part || !ready()) return
    stop(true)
    viewer.interaction.cancel()
    const view=viewer.getRouteView({paddingPixels:Math.min(60,Math.floor(canvas.clientHeight*.16))})
    overview=true
    viewer.camera.setView(GpxTrack.frame(part,view,canvas.clientWidth,canvas.clientHeight))
    schedule()
  }
  async function locate() {
    if (!ready() || !part) return
    stop()
    viewer.interaction.cancel()
    const p=profile.samples[selected]
    let handle
    try {
      handle=flight=viewer.camera.flyTo(p.coordinate,{altitudeMode:'surface',
        rangeMeters:2600,tiltDegrees:42,headingDegrees:-15,durationMs:1050,surfaceTimeoutMs:1000})
      const result=await handle
      if (handle===flight && result.status==='failed') throw result.error
    } catch {
      if (!handle || flight===handle) warn(tr('暂时无法定位到采样点','Unable to locate this sample'))
    } finally {
      if (flight===handle) { flight=null; schedule() }
    }
  }
  function play() {
    if (!part || !ready()) return
    const camera=viewer.camera
    if (!playing || playing.paused) strip.collapse()
    if (playing) {
      playing.paused=!playing.paused
      if (playing.paused) camera.pauseMotion()
      else camera.resumeMotion()
    } else {
      const from=playS!=null && playS<part.length ? playS : 0
      stop()
      viewer.interaction.cancel()
      playS=from
      inspect(GpxTrack.nearest(profile.samples,from))
      const path=GpxTrack.remaining(display,from)
      playing={at:GpxTrack.playback(path),paused:false}
      try {
        const duration=Math.min(90000,Math.max(12000,part.length*6))
        camera.playRoute(path.map(p=>p.h==null?p.coordinate:[...p.coordinate,p.h]),{
          durationMs:Math.max(300,duration*(1-from/part.length)),
          tiltDegrees:34,rangeMeters:Math.max(3200,part.length*.08),
          lookAheadMeters:Math.min(680,(part.length-from)*.4)
        })
      } catch {
        stop()
        warn(tr('无法回放此段轨迹','Unable to play this segment'))
      }
    }
    controls()
    schedule()
  }
  function showTrack() {
    if (!part || !ready()) return
    try {
      viewer.setRoute({id:'local-track',coordinates:display.map(p=>p.coordinate),
        color:'#76e5ba',widthPixels:3,altitudeMode:'surface'})
      fit()
      outline()
      measure()
    } catch { mapError() }
  }
  function schedule() {
    if (!viewer || frame!=null || document.hidden) return
    frame=requestAnimationFrame(render)
  }
  function render() {
    frame=null
    if (!viewer || document.hidden) return
    try {
      const {scene,imageryId}=viewer.getStatus()
      const fault=scene.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')
      if (scene.status==='failed' || (scene.error && !fault)) return mapError()
      document.documentElement.dataset.scene=scene.status
      if (!ready()) {
        if (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
        clearTimeout(deadline)
        body.map='ready'
        controls()
        showTrack()
        if (!viewer) return
      }
      $('status').hidden=!fault
      if (fault) {
        $('state').textContent=tr('部分影像未加载','Some imagery unavailable')
        $('reload').hidden=false
      }
      const view=viewer.camera.getView()
      if (playing) {
        const motion=viewer.camera.getMotionState()
        if (motion.mode==='route-playing') {
          playS=playing.at(motion.progress)
          strip.progress(playS,part.length)
          const next=GpxTrack.nearest(profile.samples,playS)
          if (selected!==next) inspect(next)
        } else {
          if (motion.progress===1 || motion.reason==='route-playing_complete') playS=part.length
          playing=null
          controls()
          inspect(GpxTrack.nearest(profile.samples,playS))
        }
      }
      if (stroke?.draw(view,scene,canvas.clientWidth,canvas.clientHeight,null,pins,!!playing || !!flight)) pins()
    } catch { mapError() }
  }

  function closeMap() {
    clearTimeout(deadline)
    abortSamples()
    stop()
    dropStroke()
    if (viewer) for (const event of events) viewer.off(event,schedule)
    controller?.abort()
    viewer=null
    cancelAnimationFrame(frame)
    frame=null
  }
  function mapError() {
    body.map='failed'
    document.documentElement.dataset.scene='failed'
    closeMap()
    if (body.terrain==='loading') body.terrain='idle'
    $('state').textContent=tr('地形或影像暂不可用','Terrain or imagery unavailable')
    $('status').hidden=$('reload').hidden=false
    $('retry').hidden=true
    if (part) progress()
  }
  function arm() {
    clearTimeout(deadline)
    if (!document.hidden && body.map==='loading') deadline=setTimeout(mapError,45000)
  }
  async function openMap() {
    const current=controller=new AbortController()
    body.map='loading'
    $('state').textContent=tr('正在加载三维地形…','Loading terrain…')
    $('status').hidden=false
    $('reload').hidden=true
    arm()
    try {
      const instance=await ShowcaseGlobe.create({
      adjustCamera:action=>{stop(true);viewer.interaction.cancel();action(viewer.camera);schedule()},
      canvas,credit:$('credit'),signal:current.signal,
        initialView:{schema:'terra.view-state.v2',mode:'globe',target:{
          longitudeDegrees:118.808,latitudeDegrees:30.14,heightMeters:800},
          headingDegrees:0,tiltDegrees:28,rangeMeters:11000},
        maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
        onStart:()=>{ stop(true); schedule() },
        onResize:()=>{ if (overview) fit(); schedule() }
      })
      if (current.signal.aborted) return
      viewer=instance
      for (const event of events) viewer.on(event,schedule)
      if (document.hidden) viewer.pause()
      schedule()
    } catch {
      if (!current.signal.aborted) mapError()
    }
  }

  function choose(i) {
    abortSamples()
    stop()
    dropStroke()
    index=i
    part=track.segments[index]
    display=GpxTrack.simplify(part.points)
    profile=GpxTrack.sampling(part)
    const high=part.points.find(p=>p.h===part.high)
    selected=GpxTrack.nearest(profile.samples,high?.s??part.length/2)
    const count=track.segments.length
    $('prev').disabled=index===0
    $('next').disabled=index===count-1
    $('segment').value=String(index)
    $('parts').hidden=count===1
    $('position').textContent=(index+1)+' / '+count
    $('name').textContent=source
    $('metadata').textContent=distance(part.length)+' · '+part.points.length+tr(' 点',' pts')+
      (count>1 ? tr(' · 合计 ',' · Total ')+distance(track.total) : '')
    for (const key of ['record','ground']) $(key).setAttribute('aria-pressed','true')
    $('retry').hidden=true
    $('empty').hidden=true
    $('clear').disabled=false
    $('profile').hidden=$('route').hidden=false
    body.track='ready'
    body.terrain='idle'
    controls()
    progress()
    draw()
    showTrack()
  }
  function clear() {
    loadId++
    request?.abort()
    abortSamples()
    body.track='empty'
    body.terrain='idle'
    source=part=track=display=profile=null
    stop()
    dropStroke()
    if (viewer) viewer.clearRoute()
    $('segment').replaceChildren()
    $('name').textContent=$('metadata').textContent=$('progress').textContent=''
    $('profile').hidden=$('route').hidden=$('retry').hidden=$('clear').disabled=true
    strip.collapse()
    $('empty').hidden=false
    $('file').value=''
    warn()
    draw()
  }
  async function open(file) {
    const id=++loadId
    warn()
    request?.abort()
    request=new AbortController()
    let result
    try {
      if (file) {
        if (!/\.gpx$/i.test(file.name)) throw Error('xml')
        if (file.size>GpxTrack.maxBytes) throw Error('size')
        const bytes=await file.arrayBuffer()
        if (id!==loadId) return
        result=GpxTrack.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
      } else {
        result=GpxTrack.prepare(await ShowcaseGlobe.loadData('./sample.json'+revision,request.signal,10000))
      }
    } catch (e) {
      if (id!==loadId) return
      if (!part) clear()
      warn(file?hints[e.message]||hints.xml:tr('无法读取示例，请重试','Sample unavailable. Please retry.'))
      return
    }
    if (id!==loadId) return
    source=file?file.name:tr('徽杭古道 · 示例轨迹','Huihang Trail · Sample')
    track=result
    $('segment').replaceChildren()
    const options=document.createDocumentFragment()
    result.segments.forEach((seg,i)=>options.append(new Option((i+1)+' · '+distance(seg.length),String(i))))
    $('segment').append(options)
    choose(0)
    if (result.skipped) warn(tr('已略过不足 1 米的轨迹段 · ','Skipped sections under 1 m · ')+result.skipped)
  }

  for (const id of ['open','browse']) $(id).onclick=()=>{pause();$('file').click()}
  $('file').onchange=e=>{
    const file=e.target.files[0]
    e.target.value=''
    if (file) open(file)
  }
  $('sample').onclick=$('try-sample').onclick=()=>open()
  $('clear').onclick=clear
  $('dismiss').onclick=()=>warn()
  $('source').onclick=()=>{pause();$('info').showModal()}
  $('prev').onclick=()=>choose(index-1)
  $('next').onclick=()=>choose(index+1)
  $('segment').onchange=e=>choose(Number(e.target.value))
  $('play').onclick=play
  $('retry').onclick=measure
  $('reload').onclick=()=>{
    if (!viewer) openMap()
    else { viewer.retryFailed(); schedule() }
  }
  $('reset').onclick=fit
  for (const id of ['record','ground']) $(id).onclick=()=>{
    const other=id==='record'?'ground':'record'
    $(id).setAttribute('aria-pressed',String(!enabled(id)))
    if (!enabled(id)) $(other).setAttribute('aria-pressed','true')
    draw()
  }

  function scrub(x) {
    if (!projection) return
    const s=projection.toDistance(x-$('slider').getBoundingClientRect().left)
    const next=GpxTrack.nearest(profile.samples,s)
    if (selected!==next) inspect(next)
  }
  $('slider').onpointermove=e=>{
    if (!playing && projection) {
      cancelAnimationFrame(hoverFrame)
      hoverFrame=requestAnimationFrame(()=>{ if (!playing) scrub(e.clientX) })
    }
  }
  $('slider').onclick=e=>{
    if (!projection) return
    scrub(e.clientX)
    locate()
  }
  $('slider').onkeydown=e=>{
    if (!profile) return
    const last=profile.samples.length-1
    const next={ArrowLeft:selected-1,ArrowRight:selected+1,Home:0,End:last}[e.key]
    if (Number.isFinite(next)) {
      e.preventDefault()
      stop()
      inspect(Math.max(0,Math.min(last,next)))
    } else if (e.key==='Enter') locate()
  }
  canvas.onpointerdown=e=>{ dragStart=e.isPrimary && e.button===0?e:null }
  canvas.onpointercancel=()=>{ dragStart=null }
  canvas.onpointermove=e=>{
    if (dragStart && Math.hypot(dragStart.clientX-e.clientX,dragStart.clientY-e.clientY)>6) dragStart=null
  }
  canvas.onpointerup=e=>{
    if (!dragStart || dragStart.pointerId!==e.pointerId || !profile) return
    dragStart=null
    const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
    let closest=11,distance
    for (const [a,b] of rendered) {
      const dx=b.x-a.x,dy=b.y-a.y
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy)))
      const gap=Math.hypot(a.x+t*dx-x,a.y+t*dy-y)
      if (gap<closest) { closest=gap; distance=a.s+(b.s-a.s)*t }
    }
    if (distance!=null) inspect(GpxTrack.nearest(profile.samples,distance))
  }

  window.addEventListener('dragover',e=>{
    e.preventDefault()
    if (e.dataTransfer?.types.includes('Files')) {
      e.dataTransfer.dropEffect='copy'
      $('drop').hidden=false
    }
  },{signal})
  window.addEventListener('dragleave',e=>{ if (!e.relatedTarget) $('drop').hidden=true },{signal})
  window.addEventListener('drop',e=>{
    e.preventDefault()
    $('drop').hidden=true
    const files=e.dataTransfer?.files
    if (files?.length===1) open(files[0])
    else warn(tr('请一次拖入一个 GPX 文件','Drop one GPX at a time'))
  },{signal})

  let redraw
  const resize=new ResizeObserver(()=>{
    cancelAnimationFrame(redraw)
    redraw=requestAnimationFrame(draw)
  })
  resize.observe($('chart'))
  document.addEventListener('visibilitychange',()=>{
    arm()
    if (!viewer) return
    if (document.hidden) {
      if (playing) stop(true)
      stroke?.cancel()
      abortSamples()
      if (body.terrain==='loading') body.terrain='idle'
      viewer.pause()
    } else {
      viewer.resume()
      if (body.terrain==='idle') measure()
      schedule()
    }
  },{signal})
  window.addEventListener('pagehide',()=>{
    lifetime.abort()
    resize.disconnect()
    cancelAnimationFrame(redraw)
    cancelAnimationFrame(hoverFrame)
    closeMap()
    clear()
  },{once:true})
  window.addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })
  window.addEventListener('terra-language-change',()=>location.reload(),{signal})
  openMap()
  open()
})()
