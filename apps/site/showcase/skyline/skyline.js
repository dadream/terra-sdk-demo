'use strict'

;(async function() {
  const $=id=>document.getElementById(id)
  const tr=(cn,en)=>TerraSiteI18n.language==='en'?en:cn
  const label=p=>tr(p.name,p.en)
  const rev=new URL(document.currentScript.src).search
  const lifetime=new AbortController(),{signal}=lifetime
  const compact=window.matchMedia(ShowcaseCamera.compactQuery)
  const state={stationId:'gaoersi',peakId:'gongga',eye:60,overview:false,lens:'group',aim:false,outline:true,compare:false}
  const start={...state}
  const chart=$('profile-plot'),plot=$('plot')
  const photo=$('photo'),mix=$('mix'),toggle=$('toggle-analysis')
  let loadingPhoto=false,photoFailed=false
  const meters=v=>v.toFixed(1)+' m'
  const distance=d=>d<1000?Math.round(d)+' m':(d/1000).toFixed(2)+' km'
  const signed=v=>(v>0?'+':'')+v.toFixed(1)
  const decision=blocked=>blocked?tr('地形可能遮挡','Possibly blocked'):tr('采样未见遮挡','No sampled obstruction')
  let data,map,path,cursor,index,observer

  function svg(tag,attrs,parent=plot) {
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v)
    parent.append(el)
    return el
  }
  function inspect(next) {
    index=Math.max(0,Math.min(next,path.samples.length-1))
    const {s,h,line,gap}=path.samples[index]
    $('offset').textContent=distance(s)
    $('terrain').textContent=meters(h)
    $('ray-value').textContent=meters(line)
    $('gap').textContent=signed(gap)+' m'
    $('gap').dataset.negative=gap<0
    chart.setAttribute('aria-valuenow',index)
    chart.setAttribute('aria-valuetext',[distance(s),tr('地形 ','Terrain ')+meters(h),
      tr('视线 ','Sight line ')+meters(line),tr('净空 ','Gap ')+meters(gap)].join(', '))
    if (cursor) {
      const {mark,x,y,bottom}=cursor
      mark.replaceChildren()
      svg('path',{d:'M'+x(s)+' 6V'+bottom,stroke:gap<0?'var(--red)':'var(--muted)','stroke-dasharray':'3 3'},mark)
      for (const [v,color] of [[h,'var(--trail)'],[line,'var(--gold)']])
        svg('circle',{cx:x(s),cy:y(v),r:4,fill:color,stroke:'var(--base)'},mark)
    }
    map?.move(index)
  }
  function draw() {
    const width=chart.clientWidth,height=chart.clientHeight
    if (!width || !height) return
    const left=39,right=width-12,bottom=height-18
    const x=s=>left+(right-left)*s/path.distance
    const values=path.samples.flatMap(p=>[p.h,p.line])
    const low=Math.floor(Math.min(...values)/10)*10,high=Math.ceil(Math.max(...values)/10)*10
    const y=h=>bottom-(h-low)*(bottom-10)/(high-low)
    plot.replaceChildren()
    for (const v of [low,(high+low)/2,high]) {
      svg('path',{d:'M'+left+' '+y(v)+'H'+right,class:'grid'})
      svg('text',{x:left-6,y:y(v)+3,'text-anchor':'end'}).textContent=v
    }
    for (const t of [0,.5,1]) {
      svg('text',{x:x(path.distance*t),y:height-3,'text-anchor':t===1?'end':'middle'}).textContent=distance(path.distance*t)
    }
    const points=key=>path.samples.map(p=>x(p.s)+','+y(p[key])).join(' ')
    svg('polygon',{points:left+','+bottom+' '+points('h')+' '+right+','+bottom,fill:'var(--trail)',opacity:'.18'})
    svg('polyline',{points:points('h'),class:'curve',fill:'none'})
    svg('polyline',{points:points('line'),fill:'none',stroke:'var(--gold)','stroke-width':2})
    for (const p of path.samples) if (p.gap<0)
      svg('circle',{cx:x(p.s),cy:y(p.h),r:2.6,fill:'var(--red)'})
    cursor={mark:svg('g',{}),left,right,x,y,bottom}
    inspect(index)
  }
  function share() {
    const {stationId,peakId,eye,overview,lens,aim,outline}=state
    ShowcaseScene.update({station:stationId,peak:peakId,eye,overview:overview?1:null,
      lens:lens==='group'?null:lens,aim:aim?1:null,ridge:outline?null:0,
      panel:$('analysis').hidden?0:1,photo:state.compare?1:0,mix:state.compare?mix.value:null})
  }
  function panel(show) {
    $('analysis').hidden=!show
    toggle.setAttribute('aria-expanded',show)
    const title=show?tr('收起分析','Hide analysis'):tr('展开分析','Show analysis')
    toggle.title=toggle.lastElementChild.textContent=title
    toggle.setAttribute('aria-label',title)
    // The scene and profile ResizeObservers recompute their own geometry.
  }
  function opacity() {
    photo.style.opacity=mix.valueAsNumber/100
    $('percent').value=mix.value+'%'
    const message=mix.valueAsNumber===0?tr('仅看地形 · 仍对齐','Terrain only · Still aligned'):
      tr('照片已对齐 · 镜头锁定','Photo aligned · View locked')
    if ($('alignment').textContent!==message) $('alignment').textContent=message
  }
  compact.addEventListener('change',syncCompare,{signal})
  function syncCompare() {
    const enabled=state.stationId==='gaoersi' && !state.overview
    const active=state.compare
    $('compare').disabled=!enabled || !map || loadingPhoto
    $('compare').title=!enabled?tr('请先回到高尔寺山观景台','Return to the Gaoersi lookout'):
      active?tr('退出对比，恢复取景','Exit comparison and restore view'):tr('叠加高尔寺山照片','Overlay the Gaoersi photograph')
    $('compare').setAttribute('aria-pressed',active)
    $('compare').lastElementChild.textContent=active?tr('退出对比','Exit'):tr('实景对比','Compare photo')
    $('compare').setAttribute('aria-label',active?tr('退出对比，恢复取景','Exit comparison and restore view'):tr('实景对比','Compare photo'))
    $('scene').dataset.photo=active
    photo.hidden=$('blend').hidden=!active || loadingPhoto || !photo.naturalWidth
    $('tools').hidden=!map
    $('tools').toggleAttribute('data-locked',active)
    $('reset').setAttribute('aria-label',state.overview?tr('恢复俯瞰视线','Reset overview'):tr('恢复群峰全景','Reset panorama'))
    $('lenses').hidden=!map || active || state.overview
    for (const b of document.querySelectorAll('[data-eye]')) b.disabled=active
    $('guide').textContent=active?tr('高尔寺山实景 · 按山脊近似对齐','Gaoersi photo · Approximate ridge alignment'):
      state.overview?tr('沿剖面移动，查看地形样点','Inspect the profile to locate samples'):
      !compact.matches?tr('拖动环视 · 点选山峰对准目标','Drag to look around · Select a peak'):
      tr('上下拖动调整俯仰 · 点选山峰对准目标','Drag vertically to pitch · Select a peak')
    if (!enabled || (!loadingPhoto && !photoFailed)) $('photo-status').hidden=true
  }
  function setCompare(compare) {
    // Only a change in eye height affects the sight lines and profile.
    if (state.eye!==60) return select({compare})
    state.compare=compare
    syncCompare()
    share()
    map?.set(state)
  }
  async function loadPhoto() {
    loadingPhoto=true
    photoFailed=false
    syncCompare()
    const status=$('photo-status')
    status.textContent=tr('正在加载实景照片…','Loading photograph…')
    status.hidden=false
    try {
      if (!photo.naturalWidth) photo.src=photo.dataset.src
      await photo.decode()
    } catch {
      loadingPhoto=false
      if (signal.aborted) return
      photoFailed=true
      if (state.compare) setCompare(false)
      else syncCompare()
      if (state.overview || state.stationId!=='gaoersi') return
      status.textContent=tr('实景照片未加载，请重试','Photo unavailable. Try again.')
      status.hidden=false
      return
    }
    loadingPhoto=false
    if (signal.aborted) return
    syncCompare()
    return true
  }
  async function compare() {
    if (state.compare) return setCompare(false)
    if (!map || loadingPhoto || state.overview || state.stationId!=='gaoersi') return
    if (await loadPhoto() && map && state.stationId==='gaoersi' && !state.overview) setCompare(true)
  }
  function select(changes) {
    Object.assign(state,changes)
    if (state.overview || state.stationId!=='gaoersi') state.compare=false
    const eye=state.compare?60:state.eye
    const station=data.stations.find(p=>p.id===state.stationId)
    if (!station.peaks.includes(state.peakId)) state.peakId='gongga'
    share()
    for (const b of $('lenses').children)
      b.setAttribute('aria-pressed',b.dataset.lens===state.lens)
    $('ridge').setAttribute('aria-pressed',state.outline)
    $('ridge').disabled=state.overview || !map
    syncCompare()
    for (const b of $('stations').children)
      b.setAttribute('aria-pressed',b.dataset.station===state.stationId)
    for (const b of document.querySelectorAll('[data-eye]')) b.setAttribute('aria-pressed',Number(b.dataset.eye)===eye)
    for (const b of $('peaks').children) {
      const chosen=state.peakId===b.dataset.peak
      b.setAttribute('aria-pressed',chosen)
      b.hidden=!station.peaks.includes(b.dataset.peak)
      if (b.hidden) continue
      const sight=SkylineModel.sight(data,state.stationId,b.dataset.peak,eye)
      if (chosen) path=sight
      b.dataset.blocked=sight.blocked
      b.lastElementChild.textContent=sight.bearing.toFixed(1)+'° · '+distance(sight.distance)
      b.title=label(sight.peak)+' · '+sight.peak.altitude+' m · '+decision(sight.blocked)
    }
    $('mode').lastElementChild.textContent=state.overview?tr('回到观景台','Eye view'):tr('俯瞰视线','Overview')
    $('mode').setAttribute('aria-label',$('mode').lastElementChild.textContent)
    $('mode').setAttribute('aria-pressed',state.overview)
    $('path').textContent=label(path.station)+' → '+label(path.peak)
    $('angle').textContent=tr('俯仰 ','Pitch ')+signed(path.elevation)+'° · '+tr('高差 ','Rise ')+signed(path.rise)+' m'
    $('result').textContent=decision(path.blocked)
    $('result').dataset.blocked=path.blocked
    $('critical').textContent=tr('最小净空 ','Min gap ')+signed(path.clearance)+' m ↗'
    chart.setAttribute('aria-valuemin',0)
    chart.setAttribute('aria-valuemax',path.samples.length-1)
    map?.set({...state,eye})
    index=path.critical
    draw()
  }
  function controls() {
    $('compare').onclick=compare
    toggle.onclick=()=>{panel($('analysis').hidden);share()}
    mix.oninput=opacity
    mix.onchange=share
    for (const [id,value] of [['terrain-only',0],['photo-only',100]]) {
      $(id).onclick=()=>{mix.value=value;opacity();share()}
    }
    document.addEventListener('keydown',e=>{
      if (e.key==='Escape' && state.compare && !$('info').open) {
        setCompare(false)
        $('compare').focus()
      }
    },{signal})
    for (const p of data.stations) {
      const b=document.createElement('button')
      b.textContent=label(p)
      b.dataset.station=p.id
      b.onclick=()=>select({stationId:p.id,aim:false,lens:'group'})
      $('stations').append(b)
    }
    for (const p of data.peaks) {
      const b=document.createElement('button')
      b.dataset.peak=p.id
      const name=document.createElement('b')
      name.textContent=label(p)
      b.append(name,document.createElement('small'))
      b.onclick=()=>select({peakId:p.id,aim:!state.compare})
      $('peaks').append(b)
    }
    for (const b of document.querySelectorAll('[data-eye]')) b.onclick=()=>select({eye:Number(b.dataset.eye)})
    for (const b of $('lenses').children)
      b.onclick=()=>select({lens:b.dataset.lens,aim:b.dataset.lens==='detail'})
    $('ridge').onclick=()=>{
      state.outline=!state.outline
      $('ridge').setAttribute('aria-pressed',state.outline)
      share()
      map.setOutline(state.outline)
    }
    $('mode').onclick=()=>select({overview:!state.overview})
    $('critical').onclick=()=>inspect(path.critical)
    $('left').onclick=()=>map?.rotate(-5)
    $('right').onclick=()=>map?.rotate(5)
    $('reset').onclick=()=>state.overview?map.reset():select({lens:'group',aim:false})
    $('retry').onclick=()=>map?.retry()
    function scrub(e) {
      if (!cursor) return
      const x=e.clientX-chart.getBoundingClientRect().left
      inspect(Math.round((x-cursor.left)/(cursor.right-cursor.left)*(path.samples.length-1)))
    }
    chart.onpointerdown=chart.onpointermove=scrub
    chart.onkeydown=e=>{
      const next={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:path.samples.length-1}[e.key]
      if (Number.isInteger(next)) { e.preventDefault(); inspect(next) }
    }
    select({})
    observer=new ResizeObserver(draw)
    observer.observe(chart)
  }
  // The tick ring moves beneath a fixed pointer. Rotate one SVG group per
  // frame and keep north continuous across the 359° to 0° boundary.
  const directions=['N','NE','E','SE','S','SW','W','NW']
  for (let d=0;d<360;d+=2) {
    const g=svg('g',{transform:'rotate('+d+' 142 167)'},$('ticks'))
    svg('path',{d:'M142 12v'+(d%10===0?10:4),stroke:d%10===0?'var(--mint)':'var(--muted)'},g)
  }
  for (let d=0;d<360;d+=15) {
    const t=svg('text',{x:142,y:37,'text-anchor':'middle',transform:'rotate('+d+' 142 167)'},$('ticks'))
    t.textContent=d%45===0?directions[d/45]:d
  }
  function compass({heading,overview,altitude}) {
    $('bearing').hidden=overview
    if (overview) return
    const degrees=Math.round(heading)%360
    $('ticks').setAttribute('transform','rotate('+(-heading).toFixed(2)+' 142 167)')
    $('heading').textContent=degrees+'°'
    $('direction').textContent=directions[Math.round(heading/45)%8]
    $('altitude').textContent=tr('视点 ','Eye ')+Math.round(altitude)+' m'
  }
  function insets() {
    // Use the remaining map, not the full window, when analysis is docked.
    const scene=$('scene'),width=scene.clientWidth,height=scene.clientHeight
    const small=width<=880 || height<=450
    // Keep one layout for both layers of the calibrated view. The slider
    // replaces the camera controls without moving a single label or leader.
    const aligned=state.compare || (state.stationId==='gaoersi' && !state.overview && state.lens==='group' && !state.aim)
    const top=aligned?(small?129:156):(small?115:85)
    const right=(width>900?70:60)+(state.overview && height<430?54:0)
    return {left:small?8:18,right,top,bottom:small?89:104,toolsTop:height-232}
  }
  function sources() {
    const container=$('sources')
    container.textContent=data.attribution
    for (const p of [...data.stations,...data.peaks]) {
      const link=document.createElement('a')
      link.textContent=label(p)+' ↗'
      link.href=p.altitudeUrl || p.sourceUrl
      link.target='_blank'
      link.rel='noopener'
      container.append(' ',link)
    }
  }
  function failure(error) {
    if (signal.aborted) return
    console.error(error)
    map=null
    state.compare=false
    syncCompare()
    panel(true)
    if (data) share()
    document.documentElement.dataset.scene='failed'
    $('lenses').hidden=$('ridge').disabled=$('tools').hidden=$('quality').hidden=$('bearing').hidden=$('mode').disabled=true
    $('status').hidden=false
    $('status').textContent=data?tr('三维地图暂不可用，仍可查看视线剖面。','Map unavailable. Explore sight lines below.'):
      tr('视线数据未能加载。','Could not load the sight lines.')
    if (error?.name==='TimeoutError' || /timed?\s*out/i.test(error?.message))
      $('status').textContent=tr('加载超时，请检查网络后重试。','Loading timed out. Check your connection.')
    else if (/WebGL context is unavailable/i.test(error?.message))
      $('status').textContent=tr('无法启动 WebGL，请尝试用系统浏览器打开。','WebGL unavailable. Try opening in your system browser.')
    const retry=document.createElement('button')
    retry.textContent=tr('重试','Retry')
    retry.onclick=()=>location.reload()
    $('status').append(retry)
  }
  $('source').onclick=()=>$('info').showModal()
  addEventListener('pagehide',()=>{
    observer?.disconnect()
    lifetime.abort()
    map=null
  },{once:true})
  addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })
  try {
    data=SkylineModel.load(await ShowcaseGlobe.loadData('./gongga.json'+rev,signal,12000))
    if (signal.aborted) return
    const query=ShowcaseScene.initial
    panel(query.get('panel')==='1')
    if (/^(?:\d{1,2}|100)$/.test(query.get('mix'))) mix.value=query.get('mix')
    opacity()
    if (data.stations.some(s=>s.id===query.get('station'))) state.stationId=query.get('station')
    if (data.peaks.some(s=>s.id===query.get('peak'))) state.peakId=query.get('peak')
    if ([30,45,60,90].includes(+query.get('eye'))) state.eye=+query.get('eye')
    state.overview=query.get('overview')==='1'
    state.outline=query.get('ridge')!=='0'
    const explicitLens=['wide','group','detail'].includes(query.get('lens'))
    if (explicitLens) state.lens=query.get('lens')
    state.aim=query.get('aim')==='1' || state.lens==='detail'
    // Keep direct links to individual terrain lenses and peaks usable.
    state.compare=state.stationId==='gaoersi' && !state.overview && (query.get('photo')==='1' ||
      (query.get('photo')!=='0' && !explicitLens && !state.aim))
    const station=data.stations.find(p=>p.id===state.stationId)
    if (!station.peaks.includes(state.peakId)) state.peakId='gongga'
    Object.assign(start,state)
    sources()
    $('sampling').textContent=tr('源地形间距约 ','Terrain spacing ≈ ')+Math.round(data.spacing)+' m · '+data.dataset+' · '+data.acquired
    controls()
    // Decode in parallel with map startup. Use the calibrated pose from the
    // first terrain selection, avoiding both a lens jump and a second tile set.
    if (start.compare) loadPhoto()
    map=await SkylineMap.create({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),signal,photo,
      data,...start,eye:start.compare?60:start.eye,label,insets,
      onPeak:peakId=>select({peakId,aim:!state.compare}),onError:failure,onView:compass,
      onImageryFailure:(bad,notice)=>{
        $('quality').hidden=!bad
        if (bad) $('quality').firstElementChild.textContent=notice==='coarse'?
          tr('局部影像分辨率较低','Lower detail in some areas'):tr('部分影像未加载','Some imagery is unavailable')
      }})
    if (signal.aborted) return
    $('status').hidden=true
    $('mode').disabled=false
    $('ridge').disabled=state.overview
    syncCompare()
    // Keep the initial frame unless a selection changed while the globe loaded.
    if (Object.keys(start).some(key=>start[key]!==state[key])) map.set({...state,eye:state.compare?60:state.eye})
    map.move(index)
  } catch (error) { failure(error) }
})()
