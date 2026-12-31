(async () => {
  'use strict'
  const $ = id => document.getElementById(id)
  const canvas = $('globe')
  const rev = new URL(document.currentScript.src).search
  const english = TerraSiteI18n.language === 'en'
  const tr = (zh,en) => english ? en : zh
  const lifetime = new AbortController()
  const {signal} = lifetime
  let viewer, pending, data, next, flight, selected
  let counties = false, visible = [], recent = []
  const events = {statechange:schedule,camerachange:schedule,cameramotion:schedule}
  const heights = new Map()
  const points = new Map(), pins = new Map()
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
    $('tools').hidden = true
    $('random').disabled = true
    document.documentElement.dataset.scene = 'failed'
  }
  function destroy() {
    if (signal.aborted) return
    cancel()
    if (viewer) for (const [event,listener] of Object.entries(events)) viewer.off(event,listener)
    lifetime.abort()
  }
  window.addEventListener('pagehide',destroy,{once:true})
  window.addEventListener('pageshow',e=>{if (e.persisted) location.reload()})

  function path(point) {
    return [data.province.name, ...(point.level===2?[points.get(point.pgb).name]:[]), point.name]
  }
  function recommend() {
    const pool = data.places.filter(p=>p!==selected && !recent.includes(p))
    next = pool[Math.floor(Math.random()*pool.length)]
    destination()
  }
  function destination() {
    const parts=path(next)
    // The province is already in the header. Keep city and county together.
    if(canvas.clientWidth<380 && parts.length>2) parts.shift()
    $('destination').textContent = parts.join(' · ')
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
    window.ShowcaseScene?.update({place:null})
    selected = null
    $('detail').hidden = true
    schedule()
  }
  function show(p, arrived=false) {
    window.ShowcaseScene?.update({place:p.gb})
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
    $('description').scrollTop = 0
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
    const {width,height} = ShowcaseGlobe.viewport(canvas), focus = flight?.point || selected
    const range = view.rangeMeters
    counties = range < (counties ? 630000 : 520000)
    const candidates = PlaceIndex.candidates(data,view,width/height,counties)
    if (focus && !candidates.includes(focus)) candidates.push(focus)
    const stage=canvas.getBoundingClientRect()
    const rect=el=>{
      const r=el.getBoundingClientRect()
      return {left:r.left-stage.left,right:r.right-stage.left,top:r.top-stage.top,bottom:r.bottom-stage.top}
    }
    const reserved = ['header','nav','#tools','#detail','footer','#toggle']
      .map(s=>document.querySelector(s)).filter(el=>el.offsetWidth).map(rect)
    if (!$('visible').hidden) {
      // Reserve the full list height to avoid a feedback loop between the
      // number of visible rows and the space available for map labels.
      const {bottom,left,right}=rect($('near'))
      const maxHeight=parseFloat(getComputedStyle($('visible')).maxHeight)
      reserved.push({bottom,left,right,top:bottom-maxHeight-$('toggle').offsetHeight-2})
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
    const rows = [], limit = width<380 ? 4 : width<700 || height<520 ? 6 : counties ? 14 : 11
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
    $('tools').hidden = false
    $('random').disabled = !!flight
    renderMap(viewer.camera.getView())
  }

  try {
    data = await ShowcaseGlobe.loadData('./hebei.json'+rev,signal)
    if (signal.aborted) return
    if (data.sourceCRS!=='EPSG:4490') throw Error('Unexpected place coordinates')
    for (const point of data.places) points.set(point.gb,point)
    recommend()
    viewer = await ShowcaseGlobe.create({
      adjustCamera:action=>{cancel();viewer.interaction.cancel();action(viewer.camera);schedule()},
      canvas,initialView:home(),credit:$('credit'),signal,onStart:cancel,onResize:()=>{destination();schedule()}
    })
    if (signal.aborted) return
    for (const [event,listener] of Object.entries(events)) viewer.on(event,listener)
    $('source').onclick = ()=>$('info').showModal()
    $('random').onclick = ()=>fly(next)
    $('fly').onclick = ()=>fly(selected)
    $('close').onclick = closeDetail
    $('toggle').onclick = ()=>toggleList($('visible').hidden)
    let press
    document.addEventListener('pointerdown',e=>{
      press=e.target===canvas && e.isPrimary && e.button===0?e:null
    },{signal})
    document.addEventListener('pointercancel',()=>{press=null},{signal})
    document.addEventListener('pointermove',e=>{
      if (press && Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>5) press=null
    },{signal})
    document.addEventListener('click',e=>{
      if (press && e.target===canvas && Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)<=5) {
        if (selected) closeDetail()
        if (!$('visible').hidden) toggleList(false)
      }
      press=null
    },{signal})
    $('home').onclick = ()=>{
      cancel()
      closeDetail()
      toggleList(false)
      viewer.camera.setView(home())
    }
    window.addEventListener('keydown',e=>{
      if (e.key==='Escape' && !$('info').open) {cancel();closeDetail();toggleList(false)}
    },{signal})
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {cancel();viewer.pause()}
      else {viewer.resume();schedule()}
    },{signal})
    if (document.hidden) viewer.pause()
    const target=points.get(window.ShowcaseScene?.initial.get('place'))
    if (target) fly(target)
    schedule()
  } catch (cause) {
    if (!signal.aborted) {
      console.error('Place viewer initialization failed',cause)
      error(tr('地图初始化失败','Map unavailable'))
      destroy()
    }
  }
})()
