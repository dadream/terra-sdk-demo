'use strict'

;(async function() {
  const $=id=>document.getElementById(id)
  const tr=(cn,en)=>TerraSiteI18n.language==='en'?en:cn
  const label=p=>tr(p.name,p.en)
  const rev=new URL(document.currentScript.src).search
  const lifetime=new AbortController(),{signal}=lifetime
  const state={stationId:'zhanlu',peakId:'yuhuang',eye:90,overview:false}
  const start={...state}
  const chart=$('profile-plot'),plot=$('plot')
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
  function select(changes) {
    Object.assign(state,changes)
    ShowcaseScene.update({station:state.stationId,peak:state.peakId,eye:state.eye,overview:state.overview?1:null})
    for (const b of $('stations').children)
      b.setAttribute('aria-pressed',b.dataset.station===state.stationId)
    for (const b of document.querySelectorAll('[data-eye]'))
      b.setAttribute('aria-pressed',Number(b.dataset.eye)===state.eye)
    for (const b of $('peaks').children) {
      const sight=SkylineModel.sight(data,state.stationId,b.dataset.peak,state.eye)
      const chosen=state.peakId===b.dataset.peak
      if (chosen) path=sight
      b.setAttribute('aria-pressed',chosen)
      b.dataset.blocked=sight.blocked
      b.lastElementChild.textContent=sight.bearing.toFixed(1)+'° · '+distance(sight.distance)
      b.title=label(sight.peak)+' · '+meters(sight.peak.h)+' · '+decision(sight.blocked)
    }
    $('mode').lastElementChild.textContent=state.overview?tr('回到观景台','Eye view'):tr('俯瞰视线','Overview')
    $('guide').textContent=state.overview?tr('沿剖面移动，查看地形样点','Inspect the profile to locate samples'):
      tr('拖动环视 · 点选山峰对准目标','Drag to look around · Select a peak')
    $('path').textContent=label(path.station)+' → '+label(path.peak)
    $('angle').textContent=tr('俯仰 ','Pitch ')+signed(path.elevation)+'° · '+tr('高差 ','Rise ')+signed(path.rise)+' m'
    $('result').textContent=decision(path.blocked)
    $('result').dataset.blocked=path.blocked
    $('critical').textContent=tr('最小净空 ','Min gap ')+signed(path.clearance)+' m ↗'
    chart.setAttribute('aria-valuemin',0)
    chart.setAttribute('aria-valuemax',path.samples.length-1)
    map?.set(state)
    index=path.critical
    draw()
  }
  function controls() {
    for (const p of data.stations) {
      const b=document.createElement('button')
      b.textContent=label(p)
      b.dataset.station=p.id
      b.onclick=()=>select({stationId:p.id})
      $('stations').append(b)
    }
    for (const p of data.peaks) {
      const b=document.createElement('button')
      b.dataset.peak=p.id
      b.append(label(p),document.createElement('small'))
      b.onclick=()=>select({peakId:p.id})
      $('peaks').append(b)
    }
    for (const b of document.querySelectorAll('[data-eye]')) b.onclick=()=>select({eye:Number(b.dataset.eye)})
    $('mode').onclick=()=>select({overview:!state.overview})
    $('critical').onclick=()=>inspect(path.critical)
    $('left').onclick=()=>map?.rotate(-10)
    $('right').onclick=()=>map?.rotate(10)
    $('reset').onclick=()=>map?.reset()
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
  // Only update the compass when the displayed heading changes.
  const ticks=Array.from({length:19},()=>{
    const tick=document.createElement('span')
    $('ticks').append(tick)
    return tick
  })
  function compass({heading,overview}) {
    $('bearing').hidden=overview
    const degrees=Math.round(heading)%360
    if (overview || $('heading').textContent===degrees+'°') return
    $('heading').textContent=degrees+'°'
    ticks.forEach((tick,i)=>{
      const d=Math.floor(degrees/5)*5+(i-9)*5
      const angle=(d+360)%360
      tick.style.left=(d-degrees)*4+'px'
      tick.textContent=angle%15===0?(['N','E','S','W'][angle/90]||angle):''
    })
  }
  function insets() {
    const small=innerWidth<=880
    return {left:12,right:small?50:82,top:small?156:125,bottom:small?60:40}
  }
  function failure(error) {
    if (signal.aborted) return
    console.error(error)
    map=null
    document.documentElement.dataset.scene='failed'
    $('tools').hidden=$('quality').hidden=$('bearing').hidden=$('mode').disabled=true
    $('status').hidden=false
    $('status').textContent=data?tr('三维地图暂不可用，仍可查看视线剖面。','Map unavailable. Explore sight lines below.'):
      tr('视线数据未能加载。','Could not load the sight lines.')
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
    const response=await fetch('./tai.json'+rev,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
    if (!response.ok) throw Error('Skyline HTTP '+response.status)
    data=SkylineModel.load(await response.json())
    signal.throwIfAborted()
    const query=ShowcaseScene.initial
    if (data.stations.some(s=>s.id===query.get('station'))) state.stationId=query.get('station')
    if (data.peaks.some(s=>s.id===query.get('peak'))) state.peakId=query.get('peak')
    if ([30,45,60,90].includes(+query.get('eye'))) state.eye=+query.get('eye')
    state.overview=query.get('overview')==='1'
    Object.assign(start,state)
    $('sampling').textContent=tr('源地形间距约 ','Terrain spacing ≈ ')+Math.round(data.spacing)+' m · '+data.dataset+' · '+data.acquired
    controls()
    map=await SkylineMap.create({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),signal,
      data,...start,label,insets,onPeak:peakId=>select({peakId}),onError:failure,onView:compass,
      onImageryFailure:bad=>{ $('quality').hidden=!bad }})
    signal.throwIfAborted()
    $('status').hidden=true
    $('tools').hidden=$('mode').disabled=false
    // Keep the initial frame unless a selection changed while the globe loaded.
    if (Object.keys(start).some(key=>start[key]!==state[key])) map.set(state)
    map.move(index)
  } catch (error) { failure(error) }
})()
