(async () => {
  'use strict'
  const $ = id=>document.getElementById(id)
  const english = TerraSiteI18n.language==='en'
  const tr = (zh,en)=>english?en:zh
  const canvas = $('globe')
  const buttons = Array.from(document.querySelectorAll('[data-view]'))
  const lifetime = new AbortController()
  const {signal} = lifetime
  const events = ['statechange','camerachange','cameramotion']
  let viewer,flight,pending,ready,feedbackTimer,deadline,pausedByZoom=false

  // Heights frame the terrain, not surveyed elevations. The diagonal axis and
  // southeast shoulder were checked against the GLO-90 terrain around Q1460797.
  const shots = {
    overview:{center:[100.14,27.23,2100],range:28000,heading:0,tilt:0,
      story:tr('从高空看，金沙江在两道山脊间向东北转弯。','Trace the Jinsha River as it bends northeast between the ridges.')},
    valley:{center:[100.14,27.23,2100],range:10500,heading:36,tilt:62,
      story:tr('顺着江面望去，找一找两岸靠得最近的地方。','Look down the river. Where do the walls draw closest?')},
    ridge:{center:[100.158,27.212,3900],range:21000,heading:126,tilt:52,
      story:tr('目光越过江面，沿着支脊爬上东南侧的高山。','Follow the spurs up from the river to the southeast ridge.')}
  }
  function frame(id) {
    const {center:[longitudeDegrees,latitudeDegrees,heightMeters],range,heading,tilt} = shots[id]
    const stretch = Math.max(1,Math.min(1.65,canvas.clientHeight/canvas.clientWidth))
    return {schema:'terra.view-state.v2',mode:'globe',
      target:{longitudeDegrees,latitudeDegrees,heightMeters},
      rangeMeters:range*stretch,headingDegrees:heading,tiltDegrees:tilt}
  }
  function fromHash() {
    const id = location.hash.slice(1)
    return Object.hasOwn(shots,id) ? id : 'overview'
  }
  let selected = fromHash()
  function describe() {
    $('story').textContent = shots[selected].story
    for (const button of buttons) {
      const active=button.dataset.view===selected
      button.setAttribute('aria-pressed',String(active))
      if (active) $('view-name').textContent=button.textContent
    }
  }
  function presets(show) {
    $('views').setAttribute('aria-expanded',String(show))
  }
  function motionState() {
    const motion = viewer.camera.getMotionState()
    const state = pausedByZoom ? 'paused' : motion?.mode!=='orbiting' ? 'idle' : motion.paused ? 'paused' : 'playing'
    if ($('orbit').dataset.state===state) return
    $('orbit').dataset.state = state
  }
  function stop() {
    pausedByZoom=false
    const previous = flight
    flight = null
    previous?.cancel()
    viewer.camera.stopMotion()
    motionState()
  }
  function zoom(factor) {
    if (!ready) return
    // zoomBy interrupts the SDK orbit. Resume from the adjusted view, never
    // from a stale orbit whose saved range would undo the zoom.
    const resume=pausedByZoom || viewer.camera.getMotionState()?.mode==='orbiting'
    stop()
    viewer.interaction.cancel()
    viewer.camera.zoomBy(factor)
    pausedByZoom=resume
    motionState()
    schedule()
  }
  function controls(enabled) {
    ready = enabled
    for (const button of [...buttons,$('home'),$('orbit')]) button.disabled = !enabled
    $('tools').hidden = !enabled
  }
  function release() {
    if (signal.aborted) return
    clearTimeout(deadline)
    if (viewer) {
      for (const event of events) viewer.off(event,schedule)
      stop()
    }
    controls(false)
    lifetime.abort()
  }
  function fail(message,cause) {
    if (signal.aborted) return
    console.error(message,cause)
    release()
    document.documentElement.dataset.scene = 'failed'
    canvas.hidden = $('scale').hidden = true
    $('message').textContent = message
    $('status').hidden = $('retry').hidden = false
  }
  function schedule() {
    if (pending || signal.aborted || !viewer || document.hidden) return
    pending = true
    queueMicrotask(render)
  }
  function render() {
    pending = false
    if (signal.aborted || document.hidden) return
    const {scene,imageryId} = viewer.getStatus()
    if (scene.error || scene.status==='failed') {
      fail(tr('GLO-90 地形或 Bing 航拍影像加载失败','Could not load GLO-90 terrain or Bing Aerial imagery'),scene.error)
      return
    }
    if (!ready) {
      if (!scene.coverage.current || imageryId!==ShowcaseGlobe.imageryId) return
      clearTimeout(deadline)
      controls(true)
      $('status').hidden = true
    }
    document.documentElement.dataset.scene = scene.status
    motionState()
    const view = viewer.camera.getView()
    const scale = TerraViewerStatus.scale(view,6371000,c=>viewer.project(c))
    $('scale').hidden = !scale
    if (scale) {
      $('scale').textContent = TerraViewerStatus.distance(scale.meters,english)
      $('scale').style.width = scale.pixels+'px'
    }
  }

  async function choose(id,instant=false) {
    if (!ready) return
    presets(false)
    stop()
    viewer.interaction.cancel()
    selected = id
    describe()
    history.replaceState(null,'','#'+id)
    let handle
    try {
      if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        viewer.camera.setView(frame(id))
        schedule()
        return
      }
      handle = viewer.camera.flyTo(frame(id),{durationMs:1400})
      flight = handle
      const result = await handle
      if (flight!==handle) return
      if (result.status==='failed') throw result.error
      flight = null
      schedule()
    } catch (cause) {
      if (!handle || flight===handle) fail(tr('视角切换失败','Could not change the view'),cause)
    }
  }
  function startOrbit(camera) {
    const {target,rangeMeters,tiltDegrees} = camera.getView()
    const {longitudeDegrees,latitudeDegrees,heightMeters=0} = target
    camera.startOrbit([longitudeDegrees,latitudeDegrees,heightMeters],{
      rangeMeters,tiltDegrees,speedDegreesPerSecond:5,direction:'clockwise'
    })
  }
  function orbit() {
    if (!ready) return
    presets(false)
    const camera = viewer.camera
    const motion = camera.getMotionState()
    try {
      if (motion?.mode==='orbiting') {
        if (motion.paused) camera.resumeMotion()
        else camera.pauseMotion()
      } else {
        stop()
        viewer.interaction.cancel()
        startOrbit(camera)
      }
      motionState()
    } catch (cause) {
      fail(tr('无法开始环绕','Could not orbit the scene'),cause)
    }
  }
  function pause() {
    if (!ready) return
    if (flight) stop()
    else if (viewer.camera.getMotionState()?.mode==='orbiting') {
      viewer.camera.pauseMotion()
      motionState()
    }
  }

  describe()
  $('example').textContent = startOrbit.toString()+'\nstartOrbit(viewer.camera)'
  $('help').onclick = ()=>{ pause(); $('info').showModal() }
  $('retry').onclick = ()=>location.reload()
  $('share').onclick = async ()=>{
    const link = location.origin+'/showcase/gorge/#'+selected
    try {
      await navigator.clipboard.writeText(link)
      $('feedback').hidden = false
      clearTimeout(feedbackTimer)
      feedbackTimer = setTimeout(()=>{ $('feedback').hidden = true },2200)
    } catch {
      pause()
      $('url').value = link
      $('copy').showModal()
      $('url').select()
    }
  }
  window.addEventListener('pagehide',()=>{
    clearTimeout(feedbackTimer)
    release()
  },{once:true})
  window.addEventListener('pageshow',event=>{if (event.persisted) location.reload()})
  window.addEventListener('terra-language-change',()=>location.reload())
  window.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || !ready || $('info').open || $('copy').open) return
    if ($('views').getAttribute('aria-expanded')==='true') {
      presets(false)
      $('views').focus()
    } else stop()
  },{signal})
  window.addEventListener('hashchange',()=>choose(fromHash()),{signal})
  for (const button of buttons) button.addEventListener('click',()=>choose(button.dataset.view),{signal})
  $('home').addEventListener('click',()=>choose('overview',true),{signal})
  $('views').onclick=()=>presets($('views').getAttribute('aria-expanded')!=='true')
  $('plus').onclick=()=>zoom(ShowcaseGlobe.zoomIn)
  $('minus').onclick=()=>zoom(ShowcaseGlobe.zoomOut)
  $('reset').onclick=()=>choose(selected,true)
  canvas.addEventListener('pointerdown',()=>presets(false),{signal})
  $('orbit').addEventListener('click',orbit,{signal})

  function waitForCoverage() {
    if (ready || document.hidden) return
    deadline = setTimeout(()=>fail(tr('等待峡谷地形和影像超时','Terrain and imagery timed out')),45000)
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) {
      clearTimeout(deadline)
      pause()
      viewer?.pause()
    } else {
      waitForCoverage()
      viewer?.resume()
      schedule()
    }
  },{signal})
  try {
    waitForCoverage()
    viewer = await ShowcaseGlobe.create({
      adjustCamera:action=>{stop();viewer.interaction.cancel();action(viewer.camera);schedule()},
      canvas,initialView:frame(selected),credit:$('credit'),signal,
      onStart:()=>{if (viewer) stop()},onResize:schedule
    })
    if (signal.aborted) return
    for (const event of events) viewer.on(event,schedule)
    if (document.hidden) viewer.pause()
    schedule()
  } catch (cause) {
    const status = cause.message?.match(/HTTP \d+/)?.[0]
    const message = tr('峡谷地图初始化失败','Could not initialize the gorge map')
    fail(status ? message+' · '+status : message,cause)
  }
})()
