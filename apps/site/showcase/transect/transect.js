(async () => {
  'use strict'
  const $ = id=>document.getElementById(id)
  const english = TerraSiteI18n.language==='en'
  const tr = (zh,en)=>english ? en : zh
  const canvas = $('globe')
  const pins = [$('a'),$('b')]
  const example = [[100.098,27.254],[100.17,27.206]]
  const lifetime = new AbortController(), {signal} = lifetime
  const events = ['statechange','camerachange','cameramotion']
  const distance = s=>s>=1000 ? (s/1000).toFixed(2)+' km' : Number(s.toFixed(1))+' m'
  const meters = h=>h==null ? '—' : Math.round(h)+' m'
  const hint = message=>{ $('hint').textContent = message }
  const home = ()=>({
    schema:'terra.view-state.v2',mode:'globe',
    target:{longitudeDegrees:100.134,latitudeDegrees:27.23,heightMeters:3000},
    headingDegrees:37,tiltDegrees:28,
    rangeMeters:Math.max(13500,26100*canvas.clientHeight/canvas.clientWidth)
  })
  let viewer, ready, pending, batch, cursor, drag, editing, pressed, resume
  let endpoints = example, line, previous
  const plot = createTransectPlot({chart:$('chart'),distance,signal,
    describe:point=>[distance(point.s),point.h==null ? tr('缺测','Gap') : meters(point.h),
      tr('数据间距 ','Data spacing ')+meters(point.spacing)].join(' · '),
    select(point,text) {
      cursor = point
      $('readout').textContent = batch ? '' : text
      schedule()
    }
  })

  function stop() {
    if (batch) {
      clearTimeout(batch.deadline)
      batch.controller.abort()
      batch = null
    }
  }
  function destroy() {
    if (signal.aborted) return
    clearTimeout(startup)
    stop()
    if (viewer) for (const name of events) viewer.off(name,schedule)
    lifetime.abort()
  }
  function fail(message,cause) {
    if (signal.aborted) return
    console.error(message,cause)
    destroy()
    document.documentElement.dataset.scene = 'failed'
    const reload = document.createElement('button')
    reload.textContent = tr('重新加载','Reload')
    reload.onclick = ()=>location.reload()
    $('status').replaceChildren(message,reload)
    $('status').hidden = false
    $('progress').textContent = ''
    $('home').disabled = true
    for (const id of ['picker','tools','pins','retry']) $(id).hidden = true
  }
  const startup = setTimeout(()=>fail(tr('地形或影像加载超时','Terrain or imagery timed out')),45000)
  window.addEventListener('pagehide',destroy,{once:true})
  window.addEventListener('pageshow',e=>{if (e.persisted) location.reload()})
  window.addEventListener('terra-language-change',()=>location.reload(),{signal})
  $('help').onclick = ()=>$('info').showModal()

  function route(profile) {
    line = profile.samples.map(p=>p.coordinate)
    viewer.setRoute({id:'transect',altitudeMode:'surface',color:'#90ffcf',widthPixels:3,coordinates:line})
  }

  async function measure(profile) {
    stop()
    const current = batch = {controller:new AbortController()}
    const points = profile.samples, count = points.length
    current.deadline = setTimeout(()=>current.controller.abort(),40000)
    $('profile').dataset.state = 'loading'
    $('distance').textContent = distance(profile.length)
    $('low').textContent = $('high').textContent = $('relief').textContent = '—'
    $('retry').hidden = true
    plot(profile,Transect.summarize(points))
    const progress = n=>{
      $('progress').textContent = tr('正在采样 ','Sampling ')+n+' / '+count
      if (n<count && (n===1 || n===4 || n>0 && n%12===0)) plot(profile,Transect.summarize(points))
    }
    progress(0)
    await Transect.sample(viewer,profile,current.controller.signal,progress)
    if (batch!==current) return
    clearTimeout(current.deadline)
    batch = null
    const stats = Transect.summarize(points)
    const gap = count-stats.count
    $('profile').dataset.state = stats.count===0 ? 'empty' : gap ? 'partial' : 'ready'
    $('retry').hidden = !gap
    $('low').textContent = meters(stats.min?.h)
    $('high').textContent = meters(stats.max?.h)
    if (stats.count>1) $('relief').textContent = meters(stats.max.h-stats.min.h)
    const notes = [tr('测线步长 ','Step ')+distance(profile.step)]
    if (stats.limited) notes.push(tr('受限样本 ','Limited ')+stats.limited)
    if (gap) notes.push(tr('缺测 ','Gaps ')+gap)
    if (current.controller.signal.aborted) notes.push(tr('超时','Timed out'))
    $('progress').textContent = notes.join(' · ')
    plot(profile,stats)
  }

  function start(points) {
    const profile = Transect.plan(...points)
    if (!profile) {
      hint(tr('请另选一点，端点至少相距 1 米','Choose another point at least 1 m away'))
      return
    }
    if (points!==endpoints) previous=endpoints
    endpoints = points
    editing = drag = null
    resume = false
    $('place').textContent = points===example ? tr('虎跳峡 · 示例断面','Tiger Leaping Gorge · Sample') :
      tr('自选断面','Custom transect')
    controls()
    route(profile)
    measure(profile).catch(error=>fail(tr('采样失败','Sampling failed'),error))
    schedule()
  }

  function project(coordinate) {
    const surface = coordinate && viewer.sampleRenderedSurface(coordinate)
    if (!Number.isFinite(surface?.heightMeters)) return null
    return viewer.project([...coordinate,surface.heightMeters])
  }
  // WebGL line widths vary by device, and the terrain can hide segments
  // between vertices. Outline the same points in the last presented frame.
  // Worker surface samples may arrive after the camera and revision settle.
  function outline() {
    let d = '', command = 'M'
    for (const coordinate of line) {
      const p = project(coordinate)
      if (!p?.visible) { command = 'M'; continue }
      d += command+p.x.toFixed(1)+','+p.y.toFixed(1)
      command = 'L'
    }
    const path = $('section-line')
    if (path.getAttribute('d')!==d) path.setAttribute('d',d)
  }
  function position(node,coordinate) {
    const p = project(coordinate)
    node.hidden = !p?.visible || p.x<0 || p.y<0 || p.x>canvas.clientWidth || p.y>canvas.clientHeight
    if (!node.hidden) {
      node.style.left = p.x+'px'
      node.style.top = p.y+'px'
    }
  }
  function schedule() {
    if (!viewer || signal.aborted || document.hidden || pending) return
    pending = true
    queueMicrotask(render)
  }
  function render() {
    pending = false
    if (signal.aborted || document.hidden) return
    const {scene,imageryId} = viewer.getStatus()
    if (scene.error || scene.status==='failed')
      return fail(tr('地形或影像加载失败','Terrain or imagery unavailable'),scene.error)
    if (!ready) {
      if (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
      ready = true
      clearTimeout(startup)
      $('status').hidden = true
      $('home').disabled = false
      $('picker').hidden = $('tools').hidden = false
      start(example)
    }
    document.documentElement.dataset.scene = scene.status
    const points = editing?.points || endpoints
    pins.forEach((pin,i)=>{
      if (drag?.pin!==pin) position(pin,points[i])
    })
    position($('cursor'),!editing && !drag && cursor?.h!=null ? cursor.coordinate : null)
    const view = viewer.camera.getView()
    if (!editing && !drag?.moved) outline()
    const scale = TerraViewerStatus.scale(view,6371000,c=>viewer.project(c))
    $('scale').hidden = !scale
    if (scale) {
      $('scale').textContent = distance(scale.meters)
      $('scale').style.width = scale.pixels+'px'
    }
  }

  function controls() {
    $('draw').setAttribute('aria-pressed',String(!!editing))
    $('draw').querySelector('span').textContent = editing ? tr('取消','Cancel') : tr('重选两点','New line')
    canvas.classList.toggle('choosing',!!editing)
    for (const pin of pins) pin.disabled = !!editing
    $('move-a').hidden=$('move-b').hidden=!!editing
    $('undo').hidden=editing ? editing.points.length!==1 : !previous
    if (editing) hint(editing.index===0 ? tr('点地面选起点 A','Tap to set A') :
      tr('点地面选终点 B','Tap to set B'))
    else hint(tr('也可拖动端点','Or drag an endpoint'))
    $('retry').disabled = !!editing
    schedule()
  }
  function cancel() {
    drag = editing = pressed = null
    if (resume) return start(endpoints)
    controls()
    route(Transect.plan(...endpoints))
  }
  function edit(index,points) {
    viewer.interaction.cancel()
    if (batch) {
      resume = true
      stop()
      $('progress').textContent = tr('等待选点','Waiting for endpoints')
    }
    viewer.clearRoute()
    $('section-line').setAttribute('d','')
    editing = {index,points}
    controls()
  }
  function moveEndpoint(i) {
    const points=endpoints.slice()
    points[i]=null
    edit(i,points)
  }
  function pick(e) {
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX-rect.left, y = e.clientY-rect.top
    if (x<0 || x>=rect.width || y<0 || y>=rect.height) return null
    return Transect.pick(viewer.pickGround({x,y}))
  }
  function invalid() {
    hint(tr('请点选已加载的地面','Choose a point on loaded terrain'))
  }
  function setupInput() {
    $('move-a').addEventListener('click',()=>moveEndpoint(0),{signal})
    $('move-b').addEventListener('click',()=>moveEndpoint(1),{signal})
    $('undo').addEventListener('click',()=>{
      if (editing) return edit(0,[])
      const last=previous
      if (last) {
        start(last)
        previous=null
        controls()
      }
    },{signal})
    $('draw').addEventListener('click',()=>editing ? cancel() : edit(0,[]),{signal})
    $('retry').addEventListener('click',()=>start(endpoints),{signal})
    $('home').addEventListener('click',()=>{
      viewer.interaction.cancel()
      viewer.camera.setView(home())
      start(example)
    },{signal})
    $('reset').addEventListener('click',()=>{
      viewer.interaction.cancel()
      const view=endpoints===example || editing ? home() :
        viewer.getRouteView({paddingPixels:Math.min(68,Math.floor(canvas.clientHeight*.16))})
      viewer.camera.setView(view)
    },{signal})
    window.addEventListener('keydown',e=>{
      if (e.key==='Escape' && !$('info').open && (editing || drag)) cancel()
    },{signal})
    canvas.addEventListener('pointerdown',e=>{
      pressed = editing && e.isPrimary && e.button===0 ? e : null
    },{signal})
    canvas.addEventListener('pointermove',e=>{
      if (pressed && Math.hypot(pressed.clientX-e.clientX,pressed.clientY-e.clientY)>5) pressed = null
    },{signal})
    canvas.addEventListener('pointercancel',()=>{pressed=null},{signal})
    canvas.addEventListener('pointerup',e=>{
      if (!editing || pressed?.pointerId!==e.pointerId) return
      const begin = pressed
      pressed = null
      if (Math.hypot(begin.clientX-e.clientX,begin.clientY-e.clientY)>5) return
      const p = pick(e)
      if (!p) return invalid()
      const {index,points} = editing
      if (!points.length) return edit(1,[p])
      const next = points.slice()
      next[index] = p
      start(next)
    },{signal})
    pins.forEach((pin,i)=>{
      pin.addEventListener('click',e=>{if (!e.detail && !editing) moveEndpoint(i)},{signal})
      pin.addEventListener('pointerdown',e=>{
        if (editing || drag || !e.isPrimary || e.button!==0) return
        viewer.interaction.cancel()
        pin.setPointerCapture(e.pointerId)
        drag = {pin,begin:e}
      },{signal})
      pin.addEventListener('pointermove',e=>{
        if (drag?.begin.pointerId!==e.pointerId) return
        if (!drag.moved) {
          if (Math.hypot(e.clientX-drag.begin.clientX,e.clientY-drag.begin.clientY)<4) return
          drag.moved = true
          if (batch) { resume = true; stop() }
          viewer.clearRoute()
          $('section-line').setAttribute('d','')
          $('cursor').hidden = true
        }
        const rect = canvas.getBoundingClientRect()
        pin.style.left = (e.clientX-rect.left)+'px'
        pin.style.top = (e.clientY-rect.top)+'px'
      },{signal})
      pin.addEventListener('pointerup',e=>{
        if (drag?.begin.pointerId!==e.pointerId) return
        const {moved} = drag
        drag = null
        if (!moved) return moveEndpoint(i)
        const p = pick(e)
        const next = endpoints.slice()
        next[i] = p
        if (!p || !Transect.plan(...next)) {
          cancel()
          invalid()
        } else start(next)
      },{signal})
      pin.addEventListener('lostpointercapture',e=>{
        if (drag?.begin.pointerId===e.pointerId) cancel()
      },{signal})
    })
  }

  try {
    viewer = await ShowcaseGlobe.create({
      adjustCamera:action=>{viewer.interaction.cancel();action(viewer.camera);schedule()},
      canvas,initialView:home(),signal,credit:$('credit'),onResize:schedule})
    if (signal.aborted) return
    for (const name of events) viewer.on(name,schedule)
    setupInput()
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {
        if (batch) { resume = true; stop() }
        viewer.pause()
      } else {
        viewer.resume()
        if (resume && !editing && !drag) start(endpoints)
        schedule()
      }
    },{signal})
    if (document.hidden) viewer.pause()
    schedule()
  } catch (cause) {
    fail(tr('地图初始化失败','Map unavailable')+' · '+cause.message,cause)
  }
})()
