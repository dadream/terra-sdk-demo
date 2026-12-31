(async () => {
  'use strict'
  const $ = id=>document.getElementById(id)
  const rev = new URL(document.currentScript.src).search
  const english = TerraSiteI18n.language==='en'
  const tr = (zh,en)=>english?en:zh
  const canvas = $('globe')
  const lifetime = new AbortController(), {signal} = lifetime
  const names = {
    dongyudao:['东御道','East Imperial'], tianwaicun:['天外村','Tianwaicun'], taohuayu:['桃花峪','Taohuayu'],
    climb:['爬升段','Key climb'],
    hongmen:['红门','Red Gate'], zhongtianmen:['中天门','Midway Gate'],
    kaishan:['十八盘起点碑','Trail stele'], shibapan:['十八盘','Eighteen Bends'],
    nantianmen:['南天门','South Heavenly Gate'], tianjie:['天街','Heavenly Street'],
    yuhuangding:['玉皇顶','Jade Emperor Peak']
  }
  const stories = {
    hongmen:['从关帝庙起步，沿石阶经中天门、十八盘登顶。里程不含岱庙至关帝庙一段。','Climb the steps from Guandi Temple via Midway Gate and the Eighteen Bends. Distance excludes the approach from Dai Temple.'],
    dongyudao:['东御道牌坊立在泰山东溪起始处。这条轨迹沿东侧山谷上行，在中天门附近汇入红门线。','The East Imperial arch marks the start of the eastern stream. The trail joins the Red Gate ascent near Midway Gate.'],
    taohuayu:['从泰山西麓入山，沿谷地上行。这一带的彩石溪，河床岩石上有浅白与黑绿相间的条纹。','Climb through the western valley. Pale and dark green bands of rock stripe the bed of nearby Caishi Stream.'],
    tianwaicun:['这条轨迹从西侧接近南天门。景区介绍的天外村游览线包含乘车路段，与图中轨迹走向有别。','Approach South Heavenly Gate from the west. The scenic area’s visitor route includes a bus ride and follows a different course.'],
    zhongtianmen:['中天门坐落在黄岘岭的山脊上。转动视角，看看山路怎样从这里折入山谷。','Midway Gate stands on Huangxian Ridge. Turn the view to follow the path into the valley.'],
    kaishan:['用起点碑附近的轨迹点标记十八盘下端。顺着石壁谷向上看，南天门就在谷口。','The Eighteen Bends begin here. Look up the slope toward South Heavenly Gate.'],
    nantianmen:['这里是十八盘上端。转身回望，看看来路怎样穿过两侧山崖。','Look down between the cliffs from the top of the Eighteen Bends.'],
    tianjie:['走出南天门，沿天街继续向玉皇顶前进。','Follow Heavenly Street toward Jade Emperor Peak.'],
    yuhuangding:['极顶的玉皇庙有迎旭亭和望河亭。图中读数为轨迹高程，随所选路线略有差异。','The summit temple has two pavilions. GPX heights here vary slightly between trails.']
  }
  const label = id=>id.startsWith('km') ? id.slice(2)+' km' : tr(...names[id])
  const km = s=>(s/1000).toFixed(2)+' km'
  const meters = h=>h==null?'—':Math.round(h)+' m'
  const percent = value=>(value*100).toFixed(1)+'%'
  const pins = new Map()
  const sightPins = new Map()
  let sights = [], rows = [], visibleSights = [], touring = null
  let directoryRows, previewSight, readingTour=false
  const clusters = []
  const sightName = p=>tr(p.name,p.en)
  const zoneName = p=>tr(...TaiLandmarks.zones[p.zone])
  const kindName = p=>tr(...TaiLandmarks.kinds[p.kind])
  const offset = d=>d<5 ? '< 5 m' : d>=1000 ? km(d) : meters(d)
  const colors = {hongmen:'#ffbd53',dongyudao:'#76d9ff',tianwaicun:'#68f3ba',taohuayu:'#ffa2be'}
  let data,trail,section,profile,viewer,flight,playing,selected,hover,playS,deadline
  let showingOverview = false, reverse = false, ready = false, frame, stroke, totalGain, updateImagery
  const events = ['statechange','camerachange','cameramotion']
  const strip = RoadPanel.create({signal,pause,close:()=>expand(false),change:schedule})
  const narrow = strip.compact
  function layout() {
    $('panel').classList.remove('dismissed')
    if (narrow.matches) $('close').before($('directory'),$('panorama'))
    else {
      $('rail').append($('directory'))
      $('play').before($('panorama'))
    }
    $('find').autofocus = !narrow.matches
    schedule()
  }
  layout()
  narrow.addEventListener('change',layout,{signal})

  function element(tag,text,action) {
    const node = document.createElement(tag)
    node.textContent = text
    if (action) node.onclick = action
    return node
  }
  function directory() {
    const list = $('sights')
    const source = directoryRows || rows
    const found = TaiLandmarks.filter(source,$('zone').value,$('find').value)
    if (!directoryRows) found.sort((a,b)=>a.distance-b.distance)
    list.replaceChildren()
    for (const row of found) {
      const p = row.landmark
      const button = element('button','',()=>{
        $('atlas').close()
        select(row)
      })
      button.dataset.sight = p.id
      button.className = p.kind
      const title = element('span',sightName(p))
      title.append(element('small',zoneName(p)+' · '+kindName(p)))
      button.append(title,element('small',directoryRows ? km(row.s) : offset(row.distance)))
      list.append(button)
    }
    if (!found.length) list.append(element('p',tr('没有找到匹配的景点','No matching sights')))
    $('matches').textContent = found.length+' / '+source.length
    list.scrollTop = 0
  }
  function openDirectory() { browse() }
  function browse(subset) {
    pause()
    const previous = !directoryRows && !subset ? $('sights').scrollTop : 0
    if (subset || directoryRows) {
      $('find').value = $('zone').value = ''
    }
    directoryRows = subset
    $('all-sights').hidden = !subset
    $('atlas-title').textContent = subset ? tr('沿线景点','Trail sights') : tr('泰山景点','Sights on Mount Tai')
    $('catalog-note').textContent = subset ?
      tr('距路线 100 米内 · 里程按最近的 GPX 点位计算','Within 100 m of the trail · Distance along the GPX track at the nearest point') :
      tr('天地图地名 · 到所选路线的直线距离估算','Tianditu · Approximate straight-line distance to this trail')
    directory()
    if (!$('atlas').open) $('atlas').showModal()
    else $('find').focus()
    $('sights').scrollTop = previous
  }
  $('all-sights').onclick = openDirectory
  function indexSights() {
    rows = TaiLandmarks.candidates(sights,data)
    for (const pin of sightPins.values()) pin.remove()
    sightPins.clear()
    for (const row of rows) {
      const p = row.landmark
      const pin = element('button',sightName(p),()=>select(row))
      pin.dataset.sight = p.id
      pin.className = 'sight '+p.kind
      pin.style.visibility = 'hidden'
      $('pins').append(pin)
      sightPins.set(row,pin)
    }
    visibleSights = []
    profile.redraw()
    if (playing) prepareTour(playing)
    schedule()
  }
  async function loadSights() {
    try {
      sights = TaiLandmarks.load(await ShowcaseGlobe.loadData('./landmarks.json'+rev,signal))
      if (signal.aborted) return
      $('count').textContent = sights.length
      $('directory').onclick = openDirectory
      $('find').placeholder = tr('搜索景点名称','Search sights')
      $('find').oninput = $('zone').onchange = directory
      $('show-sights').onchange = schedule
      for (const [key,text] of Object.entries(TaiLandmarks.zones))
        $('zone').add(new Option(tr(...text),key))
      indexSights()
    } catch (error) {
      if (signal.aborted) return
      console.error('Landmark data unavailable',error)
      $('count').textContent = tr('重试','Retry')
      $('directory').onclick = ()=>{ $('directory').hidden = true; loadSights() }
    }
    $('directory').hidden = false
  }
  function dialog(methods) {
    pause()
    $('methods').hidden = !methods
    $('info').querySelector('.case-guide details').open = methods
    $('sources').hidden = methods
    $('heading').textContent = methods ? $('help').textContent : $('source').querySelector('span').textContent
    $('info').showModal()
  }
  $('help').onclick = ()=>dialog(true)
  $('source').onclick = ()=>dialog(false)
  function switcher(open) {
    if (open) {
      pause()
      expand(false)
      strip.collapse()
    }
    $('switch-route').setAttribute('aria-expanded',String(open))
    $('rail').classList.toggle('choosing',open)
    schedule()
  }
  $('switch-route').onclick = ()=>switcher(!$('rail').classList.contains('choosing'))
  function expand(open,showDetail=false) {
    if (open) {
      pause()
      strip.collapse()
    }
    switcher(false)
    const panel=$('panel')
    if (open) panel.classList.remove('dismissed')
    if (panel.classList.contains('open') && !panel.classList.contains('inspecting'))
      panel.dataset.scroll=panel.scrollTop
    panel.classList.toggle('open',open)
    panel.classList.toggle('inspecting',showDetail)
    panel.scrollTop = showDetail?0:Number(panel.dataset.scroll)||0
    $('toggle').setAttribute('aria-expanded',String(open && !showDetail))
    schedule()
  }
  $('toggle').onclick = ()=>expand($('toggle').getAttribute('aria-expanded')!=='true')
  $('close').onclick = ()=>{
    if (readingTour) {
      readingTour=false
      detail(selected)
    }
    expand(false)
    if (!narrow.matches) $('panel').classList.add('dismissed')
    $('toggle').focus({preventScroll:true})
    schedule()
  }
  function destroyMap() {
    clearTimeout(deadline)
    cancelAnimationFrame(frame)
    if (viewer) {
      for (const event of events) viewer.off(event,schedule)
      stop()
      viewer = null
    }
    ready = false
    mapLife.abort()
    $('tools').hidden = true
    $('play').disabled = true
    $('pins').hidden = true
    canvas.hidden = true
  }
  const mapLife = new AbortController()
  const startupReady = createTrailStartup()
  function watchStartup() {
    clearTimeout(deadline)
    if (ready || document.hidden || mapLife.signal.aborted) return
    deadline = setTimeout(()=>{
      // A missing root tile has a dedicated retry path. Keep the Viewer
      // alive for manual recovery, even after the automatic retries end.
      if (viewer) {
        const {scene,imageryId} = viewer.getStatus()
        if (updateImagery(scene)) return
        if (imageryId===ShowcaseGlobe.imageryId && startupReady(viewer,scene,false,performance.now(),true))
          return openMap()
      }
      fail(tr('地形或影像加载超时','Terrain or imagery timed out'))
    },45000)
  }
  function fail(message,cause) {
    if (signal.aborted || mapLife.signal.aborted) return
    console.error(message,cause)
    destroyMap()
    document.documentElement.dataset.scene = 'failed'
    $('status').hidden = false
    $('status').replaceChildren(message,element('button',tr('重新加载','Reload'),()=>location.reload()))
  }
  window.addEventListener('pagehide',()=>{
    profile?.destroy()
    lifetime.abort()
    destroyMap()
  },{once:true})
  window.addEventListener('pageshow',e=>{if (e.persisted) location.reload()})
  window.addEventListener('terra-language-change',()=>location.reload(),{signal})

  function pair(a,b) {
    const row = document.createElement('div')
    row.className = 'pair'
    for (const [key,value] of [a,b]) {
      const cell = element('div',key)
      cell.append(element('b',value))
      row.append(cell)
    }
    return row
  }
  function storyCard(row) {
    const p = row.landmark
    const card = $('sight-card').content.firstElementChild.cloneNode(true)
    card.classList.add(p.kind)
    card.querySelector('small').textContent = zoneName(p)+' · '+kindName(p)
    card.querySelector('h2').textContent = sightName(p)
    card.querySelector('p').textContent = tr(...p.intro)
    return card
  }
  function prepareTour(run) {
    run.sightAt = TaiLandmarks.chapters(rows,run.from,run.end,run.durationMs,selected)
  }
  function showTour(row) {
    if (touring===row) return
    touring = row
    highlightSights()
    const box = $('tour')
    box.hidden = !row
    box.replaceChildren()
    if (!row) return
    const steps = element('div','')
    steps.className = 'steps'
    steps.append(element('span',tr('沿线 ','Near ')+km(row.s)),
      element('button',tr('查看景点 →','View sight →'),()=>{
        pause()
        readingTour=true
        detail(row)
        expand(true,true)
      }))
    const close = element('button','×',()=>{
      if (playing) playing.quiet = true
      showTour(null)
      schedule()
    })
    close.setAttribute('aria-label',tr('本次播放隐藏景点','Hide sights for this playback'))
    box.append(storyCard(row),steps,close)
  }
  function detail(item) {
    const box = $('detail')
    $('panel').classList.toggle('reading',!!item?.landmark)
    $('intro').hidden = !!item
    box.hidden = !item
    box.replaceChildren()
    if (!item) return
    if (item.landmark) {
      const p = item.landmark
      box.append(storyCard(item),
        pair([tr('距所选路线','From trail'),offset(item.distance)],[tr('地形高程','Terrain'),meters(p.h)]),
        element('p',tr('最近点 ','Nearest ')+km(item.s)+tr(' · 直距非步行距离',' · Straight-line offset')))
      const steps = element('div','')
      steps.className = 'steps'
      steps.append(element('button',tr('景点目录','All sights'),openDirectory))
      if (p.reference) {
        const source = element('a',p.reference.includes('.pdf')?'PDF ↗':tr('资料 ↗','Source ↗'))
        source.href = p.reference
        source.target = '_blank'
        source.rel = 'noopener noreferrer'
        steps.append(source)
      }
      steps.append(element('button',tr('查看最近点 →','Trail point →'),()=>select({s:item.s})))
      box.append(steps)
      return
    }
    box.append(element('h2',item.id ? label(item.id) : tr('沿线位置','Trail point')))
    if (item===section) {
      const bends = item.id==='shibapan'
      const {startS,endS} = item, stats = trail.stats(startS,endS)
      const complete = totalGain>0 && stats.gain!=null
      box.append(pair([tr('里程占比','Distance share'),percent((endS-startS)/trail.length)],
        [tr('爬升占比','Gain share'),complete?percent(stats.gain/totalGain):'—']),
        element('p',bends ? label('kaishan')+' → '+label('nantianmen') :
          tr('净高差最大的 1 公里','Greatest rise over 1 km')),
        element('p',km(startS)+' → '+km(endS)),
        element('p',km(endS-startS)+' · '+tr('净高差 ','Net rise ')+meters(stats.rise)),
        element('p',tr('累计爬升 ','Ascent ')+meters(stats.gain)))
      if (!complete) box.append(element('p',tr('缺少完整爬升数据','No complete ascent data')))
      const look = element('button',reverse ? tr('看上坡','Look uphill') :
        bends ? tr('从南天门回望','Look back from the gate') : tr('回望来路','Look back'),()=>select(section,!reverse))
      look.id = 'look'
      look.disabled = !ready
      box.append(look)
    } else {
      const point = trail.at(item.s)
      box.append(pair([tr('距起点','From start'),km(item.s)],[tr('GPX 高程','GPX elevation'),meters(point.h)]))
      const sight = item.id && rows.find(row=>row.landmark.stop===item.id && item.id!=='kaishan')
      const intro = sight?.landmark.intro || stories[item.id]
      if (intro) box.append(element('p',tr(...intro)))
      const steps = element('div','')
      steps.className = 'steps'
      const previous = data.stations.filter(p=>p.s<item.s).at(-1)
      if (previous) steps.append(element('button',tr('← 上一站','← Previous'),()=>select(previous)))
      if (point.after) steps.append(element('button',tr('下一站 →','Next →'),()=>select(point.after)))
      box.append(steps)
    }
  }
  // Reuse the plot's scales. Only the labels are grouped. Every symbol
  // stays at its original nearest-point distance and interpolated GPX height.
  function drawSights({x,y,left,span,svg}) {
    const rack = $('clusters')
    rack.replaceChildren()
    clusters.length = 0
    const labelWidth = narrow.matches ? tr(94,140) : tr(110,176)
    const slots = Math.max(1,Math.floor(span/labelWidth))
    const groups = TaiLandmarks.profileGroups(rows,trail.length,slots)
    $('scenic').hidden = !groups.length
    if (!groups.length) return
    const along = groups.flatMap(g=>g.rows)
    const count = $('along')
    count.textContent = along.length
    count.dataset.label = tr('景点','POI')
    count.title = tr('沿线景点 · '+along.length+' 处',along.length+' trail sights')
    count.setAttribute('aria-label',count.title)
    count.onclick = ()=>browse(along)
    count.style.width = left+'px'
    rack.style.width = span+'px'
    rack.style.gridTemplateColumns = 'repeat('+slots+',minmax(0,1fr))'
    const layer = svg('g',{class:'sight-marks'})
    for (const group of groups) {
      const box = element('div','')
      box.style.gridColumn = group.slot+1
      const name = element('button','')
      const marks = new Map()
      box.append(name)
      if (group.rows.length>1) {
        const more = element('button','+'+(group.rows.length-1),()=>browse(group.rows))
        more.title = tr('查看这段的 '+group.rows.length+' 处景点','Browse '+group.rows.length+' sights in this section')
        more.setAttribute('aria-label',more.title)
        more.setAttribute('aria-haspopup','dialog')
        more.setAttribute('aria-controls','atlas')
        box.append(more)
      }
      rack.append(box)
      for (const row of group.rows) {
        const h = trail.at(row.s).h
        if (h==null) continue
        const position = svg('g',{transform:'translate('+x(row.s)+' '+y(h)+')'},layer)
        const mark = svg('path',{d:'M0 -4 4 0 0 4 -4 0Z','data-sight':row.landmark.id},position)
        mark.onclick = event=>{event.stopPropagation();select(row)}
        mark.onpointermove = event=>{
          if (event.pointerType==='touch') return
          event.stopPropagation()
          preview(row.s,row)
        }
        marks.set(row,mark)
      }
      clusters.push({group,name,marks})
    }
    highlightSights()
  }
  function highlightSights() {
    const current = playing ? touring : selected
    for (const cluster of clusters) {
      const {group,name,marks} = cluster
      const active = group.rows.includes(current)
      const row = active ? current : group.lead
      name.setAttribute('aria-pressed',String(active))
      if (cluster.row===row) continue
      marks.get(cluster.row)?.classList.remove('lead')
      marks.get(row)?.classList.add('lead')
      cluster.row = row
      name.textContent = sightName(row.landmark)
      name.title = name.textContent+' · '+km(row.s)
      name.dataset.sight = row.landmark.id
      name.onclick = ()=>select(row)
      name.onpointerenter = e=>{ if (e.pointerType!=='touch') preview(row.s,row) }
      name.onpointerleave = ()=>preview()
      name.onfocus = ()=>preview(row.s,row)
      name.onblur = ()=>preview()
    }
  }
  function updateCursor() {
    const s = hover ?? playS ?? selected?.s
    const point = s!=null ? trail.at(s) : null
    strip.progress(s??0,trail.length)
    profile.move(s,point?.h)
    let text
    if (s!=null) {
      const {before,after,h} = point
      const where = previewSight ? sightName(previewSight.landmark) : [before,after].filter(Boolean).map(p=>label(p.id)).join(' → ')
      text = narrow.matches && !strip.open && playS!=null ?
        km(s)+' · '+(touring?sightName(touring.landmark):label((before||after).id)):
        [km(s),meters(h),where].join(' · ')
      if (selected?.landmark && hover==null && playS==null) text = tr('最近点 ','Nearest ')+text
    } else {
      text = km(trail.length)+' · '+(narrow.matches && !strip.open?'↑ ':tr('累计爬升 ','Ascent '))+meters(totalGain)
    }
    if (playing?.blocked) text = tr('地形尚未就绪，请点继续重试','Terrain pending. Resume to retry.')
    if ($('readout').textContent!==text) $('readout').textContent = text
    const screen = ready && s!=null && (!selected?.landmark || hover!=null || playS!=null) && stroke?.at(s)
    $('cursor').hidden = !screen
    if (screen) $('cursor').style.transform = 'translate('+(screen.x-6)+'px,'+(screen.y-6)+'px)'
  }
  function preview(s,row) {
    hover = s
    previewSight = row
    updateCursor()
  }
  function highlight() {
    highlightSights()
    for (const node of document.querySelectorAll('[data-id]')) {
      const point = data.stations.find(p=>p.id===node.dataset.id)
      const endpoint = selected===section && (point?.s===section.startS || point?.s===section.endS)
      node.setAttribute('aria-pressed',String(node.dataset.id===selected?.id ||
        (endpoint && !$('stops').contains(node))))
    }
    $('bends').setAttribute('aria-pressed',String(selected===section))
  }
  function select(item,back=false,changingRoute=false) {
    stop()
    readingTour=false
    selected = item
    reverse = back
    hover = previewSight = playS = undefined
    $('choices').hidden = true
    highlight()
    detail(item)
    expand(!!item,!!item)
    updateCursor()
    if (ready) {
      viewer.interaction.cancel()
      if (item) fly(item)
      else if (!changingRoute) showOverview()
    }
  }
  function buildPanel() {
    const metric = (id,value,unit)=>$(id).replaceChildren(value,element('small',' '+unit))
    metric('distance',(trail.length/1000).toFixed(2),'km')
    metric('gain',Math.round(totalGain).toLocaleString('en-US'),'m')
    $('route-title').textContent = label(data.id)+tr('线','')
    const list = $('stops')
    function add(item) {
      const button = element('button',label(item.id),()=>select(item))
      button.dataset.id = item.id
      if (item===section) button.className = 'section'
      button.append(element('small',km(item===section?item.endS-item.startS:item.s)))
      if (item===section) button.lastChild.prepend(tr('区间 ','Span '))
      list.append(button)
    }
    for (const station of data.stations) {
      add(station)
      if (station.s<=section.startS && trail.at(station.s).after?.s>section.startS) add(section)
      const pin = element('button',label(station.id),()=>select(station))
      pin.className = 'pin'
      pin.dataset.id = station.id
      if (station.id==='yuhuangding') pin.append(element('span',''))
      pin.style.visibility = 'hidden'
      $('pins').append(pin)
      pins.set(station,pin)
    }
    list.onkeydown = event=>{
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return
      const next = ['ArrowUp','ArrowLeft'].includes(event.key) ?
        event.target.previousElementSibling : event.target.nextElementSibling
      event.preventDefault()
      if (next) { next.click(); next.focus() }
    }
    $('bends').disabled = false
    $('bends').onclick = ()=>select(section)
    $('home').onclick = ()=>select()
    profile = createTrailProfile({chart:$('chart'),data,trail,label,select,preview,drawOverlay:drawSights})
    highlight()
    updateCursor()
  }

  function showOverview() {
    showingOverview = true
    viewer.camera.setView(overview())
  }
  function overview() {
    const left = narrow.matches ? 0 : $('panel').offsetWidth
    const right = narrow.matches ? 58 : $('routes').offsetWidth
    const offset = (left-right)/2
    if (data.id==='hongmen') {
      // The trailhead is much closer than the camera target. Limit the
      // horizontal shift to keep Red Gate clear of the map controls.
      const width = canvas.clientWidth
      return MountTai.redGateView(trail,width,canvas.clientHeight,Math.min(width*.055,offset))
    }
    const vertices = data.parts[0].vertices
    const center = i=>{
      const values = vertices.map(v=>v[i])
      return (Math.max(...values)+Math.min(...values))/2
    }
    const fit = viewer?.getRouteView({paddingPixels:35})
    const stretch = Math.max(1,canvas.clientHeight/canvas.clientWidth)
    const heading = data.id==='taohuayu'?16:data.id==='dongyudao'?-15:27
    let range = (fit?.rangeMeters ?? trail.length*2)*stretch
    // Center the climb between the trail guide and the route selector.
    const halfWidth = Math.max(60,(canvas.clientWidth-left-right)/2-30)
    const focal = canvas.clientHeight/(2*Math.tan(Math.PI/12))
    const angle = heading*Math.PI/180, tilt = 36*Math.PI/180
    const lon = center(0), lat = center(1), height = (trail.at(0).h+trail.at(trail.length).h)/2
    // On portrait screens the west-east Taohuayu route can run underneath
    // the controls. Bound the perspective X coordinate at every GPX vertex.
    if (narrow.matches) {
      const sin = Math.sin(angle), cos = Math.cos(angle)
      vertices.forEach(([x,y],i)=>{
        const east = (x-lon)*89900, north = (y-lat)*111195
        const across = east*cos-north*sin
        const depth = (east*sin+north*cos)*Math.sin(tilt)-(data.profile.samples[i].h-height)*Math.cos(tilt)
        range = Math.max(range,Math.abs(focal*across-offset*depth)/halfWidth-depth)
      })
    }
    const shift = offset*range/focal
    return {schema:'terra.view-state.v2',mode:'globe',
      target:{longitudeDegrees:lon-shift*Math.cos(angle)/89900,
        latitudeDegrees:lat+shift*Math.sin(angle)/111195,
        heightMeters:height},
      headingDegrees:heading,tiltDegrees:36,rangeMeters:range}
  }
  async function fly(item) {
    const p = item.landmark
    const point = p ? {coordinate:[p.lon,p.lat],h:p.h} : trail.at(item===section ? (item.startS+item.endS)/2 : item.s)
    const interval = item===section
    const direction = reverse ? 180 : 0
    let heading = -20
    if (interval) {
      const [x,y] = trail.at(item.startS).coordinate, [u,v] = trail.at(item.endS).coordinate
      heading = Math.atan2((u-x)*.81,v-y)*180/Math.PI
    }
    // Leave both ends of the climb above the compact details card.
    const padding = narrow.matches ? 1.55 : 1
    const options = {altitudeMode:'absolute',path:'direct',durationMs:1350,quality:'performance',
      rangeMeters:interval ? Math.max(2700,(item.endS-item.startS)*3.1)*padding : p ? 2150 : 2600,
      headingDegrees:heading+direction+(interval && !reverse?32:0),tiltDegrees:interval?48:42}
    const target = [...point.coordinate,point.h]
    if (p && narrow.matches && canvas.clientWidth<600 && $('panel').offsetTop>8) {
      // Center the pin in the gap above the bottom sheet. Offset only
      // the camera target, using the same 30° vertical FOV as overview().
      const height = canvas.clientHeight
      const dy = Math.max(0,(height-120-$('panel').offsetTop)/2)
      const shift = dy*options.rangeMeters*2*Math.tan(Math.PI/12)/height / Math.cos(options.tiltDegrees*Math.PI/180)
      const angle = options.headingDegrees*Math.PI/180
      target[0] -= shift*Math.sin(angle)/89900
      target[1] -= shift*Math.cos(angle)/111195
    }
    let handle
    try {
      handle = flight = viewer.camera.flyTo(target,options)
      const result = await handle
      if (flight===handle && result.status==='failed') throw result.error
    } catch (error) {
      if (flight===handle || !handle) fail(tr('相机飞行失败','Camera flight failed'),error)
    } finally {
      if (flight===handle) flight = null
    }
  }
  function playLabel(state) {
    const button = $('play')
    if (button.dataset.state===state) return
    button.dataset.state = state
    $('scene').classList.toggle('running',state==='playing')
    button.querySelector('span').textContent = {
      play:tr('播放','Play'),playing:tr('暂停','Pause'),paused:tr('继续','Resume'),done:tr('重播','Replay')
    }[state]
    button.querySelector('path').setAttribute('d',state==='playing'?'M6 4h4v16H6ZM14 4h4v16h-4Z':'M6 4l13 8-13 8Z')
  }
  function pause() {
    if (playing && !playing.paused) play()
  }
  function stop(keepPosition=false) {
    const interrupted = keepPosition && (playing || $('play').dataset.state==='paused')
    showingOverview = false
    const current = flight
    flight = playing = null
    showTour(null)
    current?.cancel()
    viewer?.camera.stopMotion()
    playLabel(interrupted?'paused':'play')
  }
  async function approach(run,target,options,next) {
    try {
      const handle = flight = viewer.camera.flyTo(target,{path:'direct',quality:'performance',...options})
      const result = await handle
      if (run!==playing || handle!==flight) return
      flight = null
      if (result.status==='failed') throw result.error
      if (result.status!=='arrived') return stop()
      // A flight may arrive before its terrain. Confirm this view before
      // moving the pivot or starting the route clock.
      run.coverage = null
      run.pending = next
      schedule()
    } catch (error) {
      if (playing===run) fail(tr('回放失败','Playback failed'),error)
    }
  }
  function play() {
    if (!ready) return
    const camera = viewer.camera
    if (readingTour) {
      readingTour=false
      detail(selected)
    }
    if (narrow.matches && (!playing || playing.paused)) {
      expand(false)
      strip.collapse()
    }
    if (playing) {
      // A short SDK pause for terrain is independent of the user's pause.
      playing.paused = !playing.paused
      if (playing.paused) {
        if (!playing.pending) camera.pauseMotion()
      } else if (flight) camera.resumeMotion()
      else playing.coverage = null
      playing.blocked = false
      playLabel(playing.paused?'paused':'playing')
      schedule()
      return
    }
    const start = selected===section ? section.startS : selected?.s ?? 0
    const end = selected===section ? section.endS : trail.length
    const from = playS!=null && playS<end ? playS : start<end ? start : 0
    stop()
    viewer.interaction.cancel()
    hover = previewSight = undefined
    playS = from
    playing = trail.playback(from,end)
    playing.end = end
    const run = playing
    run.from = from
    run.durationMs = Math.max(8500,(end-from)*6)
    prepareTour(run)
    try {
      const lookAheadMeters = Math.min(680,(end-from)*.5)
      const rangeMeters = selected===section ? 2900 : 3600, tiltDegrees = 35
      const [x,y,h] = run.coordinates[0]
      const [u,v] = trail.at(from+lookAheadMeters).coordinate
      const headingDegrees = Math.atan2((u-x)*.81,v-y)*180/Math.PI
      run.rangeMeters = rangeMeters
      const startRoute = ()=>camera.playRoute(run.coordinates,
        {durationMs:run.durationMs,tiltDegrees,rangeMeters,lookAheadMeters})
      const toStart = ()=>approach(run,[x,y,h],
        {durationMs:1100,altitudeMode:'absolute',rangeMeters,tiltDegrees,headingDegrees},startRoute)
      const view = camera.getView()
      const pullback = MountTai.returnRange(view,run.coordinates[0],canvas.clientWidth/canvas.clientHeight)
      playLabel('playing')
      // Drawing the route replaces the provisional overview with the fitted
      // one. An immediate click must not fly from the provisional mesh.
      if (pullback) {
        const wide = {...view,rangeMeters:Math.min(pullback,2*overview().rangeMeters)}
        run.pending = ()=>approach(run,wide,{durationMs:800},toStart)
      } else run.pending = toStart
      schedule()
    } catch (error) {
      if (playing===run) fail(tr('回放失败','Playback failed'),error)
    }
  }
  function progress(scene) {
    if (!playing) return
    const motion = viewer.camera.getMotionState()
    if (flight) {
      playLabel(playing.paused?'paused':'playing')
    } else if (playing.pending || motion?.mode==='route-playing') {
      if (!playing.pending) playS = playing.at(motion.progress)
      showTour(playing.quiet ? null : playing.sightAt(playS))
      if (!playing.paused) {
        playing.coverage ??= MountTai.coverageGate(playing.rangeMeters,canvas.clientWidth/canvas.clientHeight)
        const action = playing.coverage(scene,playS,performance.now())
        if (action==='move') {
          if (playing.pending) {
            const next = playing.pending
            playing.pending = null
            next()
          } else if (motion.paused) viewer.camera.resumeMotion()
        } else {
          if (!playing.pending && !motion.paused) viewer.camera.pauseMotion()
          if (action==='blocked') playing.blocked = playing.paused = true
          else schedule()
        }
      }
      playLabel(playing.paused?'paused':'playing')
    } else if (motion?.mode==='idle') {
      const done = motion.progress===1 || motion.reason==='route-playing_complete'
      if (done) playS = playing.end
      playing = null
      showTour(null)
      playLabel(done?'done':'paused')
    }
  }

  function renderPins(view) {
    const rect = canvas.getBoundingClientRect()
    const reserved = ['panel','tour','toggle','switch-route','tools','routes','credit','scale','layers','notice','directory']
      .map($).concat(document.querySelector('nav'),document.querySelector('header'))
      .filter(e=>e.offsetWidth).map(e=>{
        const r=e.getBoundingClientRect()
        return {left:r.left-rect.left,right:r.right-rect.left,top:r.top-rect.top,bottom:r.bottom-rect.top}
      })
    const score = p=>p===selected ? 0 : selected===section &&
      (p.s===section.startS || p.s===section.endS) ? 1 :
      p.id==='yuhuangding'?2 : p.id===data.id?3 : p.id==='zhongtianmen'?4 : p.id==='nantianmen'?5:6
    const widthPx = canvas.clientWidth, heightPx = canvas.clientHeight
    const occupied = []
    const widthByPin = new Map([...pins.values()].map(pin=>[pin,pin.offsetWidth]))
    const limit = Math.min(narrow.matches?3:15,Math.floor((narrow.matches?1:5)+19000/view.rangeMeters))
    // Dense labels have equivalent buttons in the guide. Keep a selected
    // point first, then reserve uninterrupted room for touch navigation.
    const capacity=narrow.matches ? Math.max(2,Math.floor(widthPx*heightPx/(english?66000:47000))) : Infinity
    const available = []
    const featured = playing ? touring : selected?.landmark ? selected : null
    function place(pin,screen,width,gap,lift=0) {
      if (!screen || occupied.length>=capacity) return false
      const {x,y} = screen
      if (occupied.some(p=>Math.hypot(x-p.x,y-p.y)<gap)) return false
      const top = y-14-lift, bottom = y+14-lift
      const options = lift ? [x-width/2] : [x+4,x-4-width]
      const left = options.find(left=>left>2 && left+width<widthPx-2 &&
        top>2 && bottom<heightPx-22 &&
        !reserved.some(r=>r.left<left+width+5 && r.right>left-5 && r.top<bottom+2 && r.bottom>top-2))
      if (left===undefined) return false
      occupied.push(screen)
      pin.classList.toggle('flip',!lift && left<x)
      if (lift) {
        pin.style.setProperty('--lift',lift+'px')
        reserved.push({left:x-5,right:x+5,top:bottom,bottom:y+5})
      }
      pin.style.transform = 'translate('+left+'px,'+top+'px)'
      reserved.push({left,right:left+width,top,bottom})
      return true
    }
    function sight(row) {
      const p = row.landmark, pin = sightPins.get(row)
      if (!pin || (row!==featured && stroke.obscured(p.id))) return
      const xyz = [p.lon,p.lat,p.h], screen = viewer.project(xyz)
      if (!screen.visible || screen.x<0 || screen.x>=widthPx) return
      const width = Math.min(180,Math.ceil(sightName(p).length*(english?7.8:12))+23)
      if (place(pin,screen,width,row===featured?0:36)) {
        pin.style.width = width+'px'
        pin.style.visibility = ''
        pin.setAttribute('aria-pressed',String(row===featured))
        available.push({pin,screen,xyz,s:p.id})
      }
    }
    if (featured && (!playing || $('show-sights').checked)) sight(featured)
    for (const station of [...pins.keys()].sort((a,b)=>score(a)-score(b))) {
      const pin = pins.get(station)
      const width = widthByPin.get(pin)
      const summit = station.id==='yuhuangding'
      let screen,raised=false
      if (summit && !playing && (!selected || station===selected)) {
        // Treat the summit as a destination while exploring. A foreground
        // ridge can hide the last GPX vertex. Keep the line depth-tested
        // and lift just the label above the projected endpoint.
        const point = trail.at(station.s)
        const peak = viewer.project([...point.coordinate,point.h])
        if (peak.visible && peak.y<heightPx) {
          screen = peak
          const lift = Math.max(30,Math.min(44,heightPx*.06))
          raised = place(pin,peak,width,25,lift) || place(pin,peak,width,25,24)
        }
      }
      if (summit) pin.classList.toggle('raised',raised)
      pin.style.visibility = raised || place(pin,screen ?? stroke.at(station.s),width,25)?'':'hidden'
    }
    if ($('show-sights').checked) {
      for (const row of rows) {
        if (available.length>=limit) break
        if (row===featured || row.duplicate || (view.rangeMeters>7500 && row.landmark.rank>1)) continue
        sight(row)
      }
    }
    for (const old of visibleSights)
      if (!available.some(p=>p.pin===old.pin)) old.pin.style.visibility = 'hidden'
    visibleSights = available
    stroke.labels(available)
  }
  function schedule() {
    if (frame!=null || !viewer || document.hidden || signal.aborted) return
    frame = requestAnimationFrame(render)
  }
  function openMap() {
    ready = true
    clearTimeout(deadline)
    drawRoute()
    $('status').hidden = true
    $('tools').hidden = $('play').disabled = false
    if ($('look')) $('look').disabled = false
    if (selected) fly(selected)
    schedule()
  }
  function render() {
    frame = null
    if (!viewer || document.hidden || signal.aborted) return
    const {scene,imageryId} = viewer.getStatus()
    const recoverable = updateImagery(scene)
    if (!recoverable && (scene.error || scene.status==='failed')) {
      fail(tr('地形或影像加载失败','Terrain or imagery unavailable'),scene.error)
      return
    }
    if (!ready) {
      const message = recoverable ? tr('暂时无法获取底图，等待重试…','Waiting to retry imagery…') :
        tr('正在加载泰山地形…','Loading Mount Tai…')
      if ($('status').textContent!==message) $('status').textContent = message
      if (imageryId!==ShowcaseGlobe.imageryId || !startupReady(viewer,scene,recoverable,performance.now())) return
      openMap()
    }
    document.documentElement.dataset.scene = recoverable ? 'degraded' : scene.status
    try { progress(scene) }
    catch (error) { return fail(tr('回放失败','Playback failed'),error) }
    const view = viewer.camera.getView()
    stroke.draw(view,scene,canvas.clientWidth,canvas.clientHeight,selected===section,schedule,!!playing && !playing.paused)
    renderPins(view)
    updateCursor()
    const scale = TerraViewerStatus.scale(view,6371000,c=>viewer.project(c))
    $('scale').hidden = !scale
    if (scale) {
      $('scale').style.width = scale.pixels+'px'
      $('scale').textContent = TerraViewerStatus.distance(scale.meters,english)
    }
  }
  function pick(point) {
    $('choices').hidden = true
    // The same occlusion test drives labels and picking. Field markers may
    // be crowded near the summit, so prefer the closest visible position.
    const nearby = data.stations.map(station=>{
      const screen = stroke.at(station.s)
      const pixels = screen ? Math.hypot(point.x-screen.x,point.y-screen.y) : Infinity
      return {station,pixels}
    }).sort((a,b)=>a.pixels-b.pixels)
    if (nearby[0].pixels<=12) return select(nearby[0].station)
    const ground = viewer.pickGround(point)
    if (ground?.source!=='rendered-surface') return
    const matches = trail.match(ground.coordinate,{point,project:c=>viewer.project([...c,ground.heightMeters]),currentS:playS ?? selected?.s})
    if (matches.length===1) select({s:matches[0]})
    if (!matches.length && narrow.matches) expand(false)
    if (matches.length>1) {
      $('choices').replaceChildren(tr('选择里程','Choose distance'),
        ...matches.map(s=>element('button',km(s),()=>select({s}))))
      $('choices').hidden = false
    }
  }
  function controls() {
    let press
    canvas.onpointerdown = e=>{press = e.isPrimary && e.button===0 ? e : null}
    canvas.onpointercancel = ()=>{ press = null }
    canvas.onpointermove = e=>{
      if (press && Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>5) press = null
    }
    canvas.onpointerup = e=>{
      if (!ready || !press || press.pointerId!==e.pointerId) return
      press = null
      const rect = canvas.getBoundingClientRect()
      pick({x:e.clientX-rect.left,y:e.clientY-rect.top})
    }
    $('play').onclick = play
    window.addEventListener('keydown',e=>{
      if (e.key==='Escape' && !$('info').open && !$('atlas').open) {
        stop(true)
        $('choices').hidden = true
        expand(false)
      }
    },{signal})
    document.addEventListener('visibilitychange',()=>{
      watchStartup()
      if (!viewer) return
      if (document.hidden) {
        // viewer.pause() can end the underlying camera motion. Keep the
        // distance so one tap can resume the same trail or selected climb.
        if (playing) stop(true)
        else viewer.camera.pauseMotion()
        viewer.pause()
      } else {
        viewer.resume()
        if (flight && !playing) viewer.camera.resumeMotion()
        schedule()
      }
    },{signal})
  }
  function drawRoute() {
    stroke?.destroy()
    stroke = createTrailStroke({viewer,track:$('track'),highlight:$('highlight'),data,trail,signal:mapLife.signal})
    const vertices = data.parts[0].vertices
    viewer.setRoute({id:data.id,altitudeMode:'absolute',color:colors[data.id],widthPixels:3,
      coordinates:vertices.map(([lon,lat],i)=>[lon,lat,data.profile.samples[i].h])})

    showOverview()
    schedule()
  }
  function chooseRoute(row) {
    switcher(false)
    if (row.data===data) return
    stop()
    profile?.destroy()
    for (const pin of pins.values()) pin.remove()
    pins.clear()
    $('stops').replaceChildren()
    data = row.data
    trail = row.trail
    rows = []
    totalGain = trail.stats().gain
    section = data.sections[0]
    $('current-route').textContent = label(data.id)
    $('panel').dataset.scroll = '0'
    $('trail-name').textContent = label(data.id)+' → '+tr('玉皇顶','Summit')
    document.documentElement.dataset.route = data.id
    ShowcaseScene.update({route:data.id})
    document.documentElement.style.setProperty('--trail',colors[data.id])
    for (const button of $('routes').children)
      button.setAttribute('aria-pressed',String(button.dataset.route===data.id))
    $('bends').textContent = section.id==='shibapan' ? tr('看十八盘','Eighteen Bends') : tr('看爬升段','Key climb')
    $('intro').textContent = tr(...stories[data.id])
    buildPanel()
    if (sights.length) indexSights()
    select(undefined,false,true)
    if (ready) drawRoute()
  }
  try {
    const routes = MountTai.load(await ShowcaseGlobe.loadData('./trails.json'+rev,signal))
    if (signal.aborted) return
    for (const row of routes) {
      const button = element('button',label(row.id),()=>chooseRoute(row))
      button.dataset.route = row.id
      button.style.setProperty('--route',colors[row.id])
      button.append(element('small',km(row.trail.length)))
      $('routes').append(button)
    }
    const initial=ShowcaseScene.initial.get('route')
    chooseRoute(routes.find(row=>row.id===initial) || routes[0])
    loadSights()
  } catch (error) {
    fail(tr('路线数据加载失败','Trail data unavailable'),error)
    return
  }
  try {
    $('status').textContent = tr('正在加载泰山地形…','Loading Mount Tai…')
    watchStartup()
    const instance = await ShowcaseGlobe.create({canvas,initialView:overview(),credit:$('credit'),
      maxDpr:1.5,terrainPixelError:1.5,imageryPixelError:2,
      adjustCamera:action=>{
        stop(true)
        viewer.interaction.cancel()
        action(viewer.camera)
        schedule()
      },
      signal:mapLife.signal,onStart:()=>stop(true),onResize(){
        if (playing) playing.coverage = null
        if (viewer && ready && showingOverview) showOverview()
        schedule()
      }})
    if (mapLife.signal.aborted) return
    viewer = instance
    updateImagery = createTrailImagery({viewer,notice:$('notice'),button:$('retry'),signal:mapLife.signal,schedule})
    for (const event of events) viewer.on(event,schedule)
    controls()
    schedule()
    if (document.hidden) viewer.pause()
  } catch (error) {
    fail(tr('无法加载 GLO-90 或 Bing 航拍影像','GLO-90 or Bing Aerial unavailable'),error)
  }
})()
