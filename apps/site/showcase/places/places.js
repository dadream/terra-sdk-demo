(async () => {
  'use strict'
  const $ = id => document.getElementById(id)
  const canvas = $('globe'), sdk = window.TerraWebSdk
  const rev = new URL(document.currentScript.src).search
  const english = TerraSiteI18n.language === 'en'
  const tr = (zh,en) => english ? en : zh
  const lifetime = new AbortController()
  const {signal} = lifetime
  let viewer, input, observer, pending, data, next, flight, selected
  let counties = false, visible = [], recent = []
  const events = {statechange:schedule,camerachange:schedule,cameramotion:schedule}
  const heights = new Map()
  const points = new Map(), pins = new Map()
  const viewport = () => ({width:canvas.clientWidth, height:canvas.clientHeight,
    devicePixelRatio:Math.min(devicePixelRatio,2)})
  const home = () => ({
    schema:'terra.view-state.v2',mode:'globe',
    target:{longitudeDegrees:116.6,latitudeDegrees:39.17},
    rangeMeters:Math.max(1530000,1300000*canvas.clientHeight/canvas.clientWidth),
    headingDegrees:0,tiltDegrees:0
  })

  function error(message) {
    const retry = document.createElement('button')
    retry.textContent = tr('重新加载','Reload')
    retry.onclick = () => location.reload()
    $('status').replaceChildren(message,retry)
    $('status').hidden = false
    $('random').disabled = true
    document.documentElement.dataset.scene = 'failed'
  }
  function destroy() {
    lifetime.abort()
    observer?.disconnect()
    cancel()
    input?.destroy()
    if (viewer) {
      for (const [event,listener] of Object.entries(events)) viewer.off(event,listener)
      viewer.destroy()
    }
  }
  window.addEventListener('pagehide',destroy,{once:true})
  window.addEventListener('pageshow',e=>{if (e.persisted) location.reload()})

  // On HTTP LAN hosts keep the SDK origin loopback-only. Route every transport
  // back through the same browser origin, including batched imagery requests.
  async function createViewer() {
    const dataset = document.body.dataset.glo90
    const manifest = await fetch('/terra/v1/datasets/'+dataset+'/manifest',{signal}).then(r=>r.json())
    TerraGlobe.checkManifest({dataset,patchDim:128,name:'glo90'},manifest)
    const lan = location.protocol==='http:' && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)
    const origin = lan ? 'http://127.0.0.1' : location.origin
    function local(value) {
      if (!lan) return value
      const url = new URL(value, location.href)
      return url.origin===origin ? url.pathname+url.search : value
    }
    canvas.createImage = () => {
      const image = new Image()
      image.decoding = 'async'
      if (lan) {
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
        Object.defineProperty(image,'src',{get:()=>src.get.call(image),set:v=>src.set.call(image,local(v))})
      }
      return image
    }
    const options = {
      canvas, mode:'globe', manifest, serviceOrigin:origin, viewport:viewport(), initialView:home(),
      wasmUrl:'/assets/terra_sdk.wasm', workerUrl:'/assets/terra_worker.js'+rev,
      imagery:sdk.imagery.resolveImageryProfile('tianditu-img-c','','tianditu-img-c',origin),
      request:o=>sdk.transport.browserRequest({...o,url:local(o.url)}),
      fetchTextures:(url,init)=>fetch(local(url),init),
      configureImageTransport:(transport,platform)=>TerraDemoImagery(transport,platform,origin,options),
      attributionContainer:$('credit'), interaction:{inertiaEnabled:true}
    }
    return sdk.viewer.TerraViewer.create(options)
  }

  function path(point) {
    return [data.province.name, ...(point.level===2?[points.get(point.pgb).name]:[]), point.name]
  }
  function recommend() {
    const pool = data.places.filter(p=>p!==selected && !recent.includes(p))
    next = pool[Math.floor(Math.random()*pool.length)]
    $('destination').textContent = path(next).join(' · ')
  }
  function describe(p) {
    const siblings = data.places.filter(other=>other.pgb===p.pgb && other!==p)
    const [x,y] = p.center
    const distance = other => {
      const [lon,lat] = other.center
      return 111.2*Math.hypot((x-lon)*Math.cos((lat+y)*Math.PI/360), y-lat)
    }
    const neighbor = siblings.sort((a,b)=>distance(a)-distance(b))[0]
    const parent = points.get(p.pgb)
    const count = data.places.filter(i=>i.pgb===p.gb).length
    const intro = p.level===3
      ? tr('本次收录了'+p.name+'的 '+count+' 个县级地区。放大地图可查看县区。',
           'Zoom in to explore the '+count+' county-level places in '+p.name+'.')
      : tr(p.name+'隶属河北省'+parent.name+'，区划中心与市中心点直线距离约 '+distance(parent).toFixed(1)+' 公里。',
           p.name+' is in '+parent.name+', Hebei, about '+distance(parent).toFixed(1)+' km from its city marker.')
    return intro + tr('附近的'+neighbor.name+'距此约 '+distance(neighbor).toFixed(1)+' 公里。',
      ' The nearby '+neighbor.name+' marker is about '+distance(neighbor).toFixed(1)+' km away.')
  }
  function closeDetail() {
    selected = null
    $('detail').hidden = true
    schedule()
  }
  function show(p, arrived=false) {
    cancel()
    toggleList(false)
    selected = p
    $('name').textContent = p.name
    const kind = p.level===3 ? tr('地级市','City') : p.name.endsWith('区') ? tr('市辖区','District')
      : p.name.endsWith('市') ? tr('县级市','County-level city') : p.name.endsWith('自治县') ? tr('自治县','Autonomous county') : tr('县','County')
    $('area').textContent = (arrived ? tr('已到达 · ','Arrived · '):'') + path(p).slice(0,-1).concat(kind).join(' · ')
    $('story').textContent = describe(p)
    $('snapshot').textContent = tr('区划数据日期 · ','Data as of ')+data.source.snapshotTime.slice(0,10)
    $('fly').hidden = arrived
    $('detail').hidden = false
    schedule()
  }
  function cancel() {
    if (!flight) return
    const handle = flight.handle
    releaseFlight()
    handle?.cancel()
  }
  function releaseFlight() {
    flight = null
    $('random').disabled = false
    $('next').textContent = tr('随机下一站','Random destination')
    schedule()
  }
  async function fly(p) {
    if (!viewer || flight || !p) return
    closeDetail()
    toggleList(false)
    viewer.interaction.cancel()
    const trip = flight = {point:p}
    $('random').disabled = true
    $('next').textContent = p===next ? tr('正在飞往','Flying to') : tr('随机下一站','Random destination')
    try {
      const goal = PlaceIndex.destination(viewer,p)
      trip.handle = viewer.camera.flyTo(goal.coordinate,goal.options)
      const result = await trip.handle
      if (flight!==trip || signal.aborted) return
      if (result.status==='failed') throw result.error
      releaseFlight()
      if (result.status!=='arrived') return
      recent = [p,...recent].slice(0,5)
      show(p,true)
      recommend()
    } catch {
      if (flight!==trip || signal.aborted) return
      cancel()
      error(tr('飞行失败','Flight failed'))
    }
  }
  function toggleList(open) {
    $('visible').hidden = !open
    $('toggle').setAttribute('aria-expanded',String(open))
    if (open) closeDetail()
    schedule()
  }
  function renderList(rows) {
    if (visible.length===rows.length && visible.every((p,i)=>rows[i]===p) && $('visible').childNodes.length) return
    visible = rows
    $('count').textContent = rows.length
    $('visible').replaceChildren(...rows.map(p=>{
      const row = document.createElement('div')
      const info = document.createElement('button'), go = document.createElement('button')
      info.textContent = p.name
      info.onclick = ()=>show(p)
      go.textContent = tr('飞往 ↗','Fly ↗')
      go.setAttribute('aria-label',go.textContent+' '+p.name)
      go.onclick = ()=>fly(p)
      row.append(info,go)
      return row
    }))
    if (!rows.length) $('visible').textContent = tr('当前未标注地点，试试全省视角','No labels. Try the Hebei view.')
  }

  function renderMap(view) {
    const {width,height} = viewport(), focus = flight?.point || selected
    const range = view.rangeMeters
    counties = range < (counties ? 630000 : 520000)
    const candidates = PlaceIndex.candidates(data,view,width/height,counties)
    if (focus && !candidates.includes(focus)) candidates.push(focus)
    const reserved = ['header','#home','.tools','#detail','footer','#toggle']
      .map(s=>document.querySelector(s)).filter(el=>el.offsetWidth).map(el=>el.getBoundingClientRect())
    if (!$('visible').hidden) {
      const {bottom,left} = $('near').getBoundingClientRect()
      reserved.push({bottom,left,right:left+250,top:bottom-height*.38-53})
    }
    const projected = []
    for (const point of candidates) {
      const screen = PlaceIndex.project(viewer,point,heights)
      if (!screen) continue
      const {x,y} = screen
      const score = (point===focus ? -10 : point.gb==='156130100' ? -3 : point.level===3 ? -2 : 0)
        + Math.hypot(x-width/2,y-height/2)/Math.max(width,height) - (pins.has(point) ? .12 : 0)
      projected.push({point,x,y,score})
    }
    const rows = [], limit = width<700 ? 6 : counties ? 14 : 11
    for (const {point,x,y} of projected.sort((a,b)=>a.score-b.score)) {
      const city = point.level===3
      // Keep the marker on the projected coordinate, even if text switches sides.
      const radius = city?5:4, span = 22+point.name.length*(city?20:16)
      const top = y-16, bottom = y+16
      if (top<5 || bottom>height-8) continue
      const fits = left => left>=8 && left+span<=width-8 &&
        !reserved.some(r=>left<r.right+6 && left+span>r.left-6 && top<r.bottom+3 && bottom>r.top-3)
      let button = pins.get(point)
      const preferLeft = button?.classList.contains('flip')
      const flip = preferLeft ? fits(x+radius-span) : !fits(x-radius)
      const left = flip ? x+radius-span : x-radius
      if (!fits(left)) continue
      const right = left+span
      if (!button) {
        button = document.createElement('button')
        button.textContent = point.name
        button.className = city?'pin city':'pin'
        button.onclick = ()=>show(point)
        $('pins').append(button)
        pins.set(point,button)
      }
      button.classList.toggle('selected',point===focus)
      button.classList.toggle('flip',flip)
      button.style.transform = 'translate('+(flip?right:left)+'px,'+top+'px)' + (flip?' translateX(-100%)':'')
      reserved.push({left,right,top,bottom})
      rows.push(point)
      if (rows.length===limit) break
    }
    for (const [point,button] of pins) if (!rows.includes(point)) {
      button.remove()
      pins.delete(point)
    }
    renderList(rows)
    $('north').firstElementChild.style.transform = 'rotate('+(-view.headingDegrees)+'deg)'
    $('tilt').textContent = view.tiltDegrees>1 ? '2D':'3D'
    const scale = TerraViewerStatus.scale(view,6371000,c=>viewer.project(c))
    $('scale').hidden = !scale
    if (scale) {
      $('scale').textContent = TerraViewerStatus.distance(scale.meters,english)
      $('scale').style.width = scale.pixels+'px'
    }
  }

  function schedule() {
    if (pending || !viewer || signal.aborted || document.hidden) return
    // Project in the same frame as the SDK camera update.
    pending = true
    queueMicrotask(render)
  }
  function render() {
    pending = false
    if (signal.aborted || document.hidden || document.documentElement.dataset.scene==='failed') return
    const scene = viewer.getSceneState()
    if (scene.error) {
      cancel()
      error(tr('地形或影像加载失败','Terrain or imagery unavailable'))
      return
    }
    // Wait for the initial view to be presented before enabling the controls.
    if (!scene.coverage.current && !document.documentElement.dataset.scene) return
    $('status').hidden = true
    document.documentElement.dataset.scene = scene.status
    $('random').disabled = !!flight
    renderMap(viewer.camera.getView())
  }

  try {
    const response = await fetch('./hebei.json'+rev,{signal})
    data = await response.json()
    if (data.sourceCRS!=='EPSG:4490') throw Error('Unexpected place coordinates')
    for (const point of data.places) points.set(point.gb,point)
    recommend()
    const ready = await createViewer()
    if (signal.aborted) return ready.destroy()
    viewer = ready
    for (const [event,listener] of Object.entries(events)) viewer.on(event,listener)
    input = sdk.viewer.bindInteraction(viewer,canvas,{onStart:cancel})
    $('random').onclick = ()=>fly(next)
    $('fly').onclick = ()=>fly(selected)
    $('close').onclick = closeDetail
    $('toggle').onclick = ()=>toggleList($('visible').hidden)
    $('home').onclick = ()=>{
      cancel()
      closeDetail()
      toggleList(false)
      viewer.camera.setView(home())
    }
    $('in').onclick = ()=>{cancel(); viewer.camera.zoomBy(.62);schedule()}
    $('out').onclick = ()=>{cancel(); viewer.camera.zoomBy(1.6);schedule()}
    $('north').onclick = ()=>{cancel(); viewer.camera.northUp();schedule()}
    $('tilt').onclick = ()=>{
      cancel()
      if (viewer.camera.getView().tiltDegrees>1) viewer.camera.topDown()
      else viewer.camera.setTilt(50)
      schedule()
    }
    window.addEventListener('keydown',e=>{
      if (e.key==='Escape') {cancel();closeDetail();toggleList(false)}
    },{signal})
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {cancel();viewer.pause()}
      else {viewer.resume();schedule()}
    },{signal})
    let size = viewport()
    observer = new ResizeObserver(()=>{
      const now = viewport()
      if (now.width===size.width && now.height===size.height && now.devicePixelRatio===size.devicePixelRatio) return
      size = now
      viewer.resize(size)
      schedule()
    })
    observer.observe(canvas)
    if (document.hidden) viewer.pause()
    schedule()
  } catch (cause) {
    if (!signal.aborted) {
      console.error('Place viewer initialization failed',cause)
      error(tr('地图初始化失败','Map unavailable'))
      destroy()
    }
  }
})()
