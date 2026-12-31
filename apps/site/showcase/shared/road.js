(async()=>{
  'use strict'
  const rev=new URL(document.currentScript.src).search
  const id=document.body.dataset.case,ride=id==='cycling'
  const $=id=>document.getElementById(id)
  const tr=(zh,en)=>TerraSiteI18n.language==='en'?en:zh
  const label=p=>tr(p.name,p.en)
  const km=s=>(s/1000).toFixed(2)+' km',meters=h=>Math.round(h)+' m'
  const grade=v=>(v>0?'+':'')+v.toFixed(1)+'%'
  const pressed=(el,active)=>el.setAttribute('aria-pressed',String(active))
  const life=new AbortController(),{signal}=life
  const chart=$('chart')
  const plot=$('plot')
  let trail,map,observer,resize,deadline,focus=null,position=0,range=null,station=null
  let span=500,climbs,gradient=ride,hover,playMode='play',activeLeg=null
  let x,y,inverse
  const total=()=>trail.sections.reduce((sum,leg)=>sum+leg.distanceKm,0)
  const windowAt=s=>climbs.measure(s-span/2)
  const middle=r=>(r.startS+r.endS)/2
  const strip=RoadPanel.create({signal,pause:()=>map?.pause(),close:()=>panel(false),
    change:()=>{if (trail) read()}})
  const small=strip.compact
  function panel(open) {
    if (open) {
      map?.pause()
      strip.collapse()
    }
    $('panel').hidden=!open
    $('guide').setAttribute('aria-expanded',open)
    map?.refresh()
  }
  function insets() {
    const box=$('panel')
    const bottomSheet=small.matches && $('scene').clientWidth<600
    const left=bottomSheet||box.hidden?14:box.offsetLeft+box.offsetWidth+10
    const nav=document.querySelector('nav'),tools=$('tools')
    const right=tools.hidden?(small.matches?64:82):$('scene').clientWidth-tools.offsetLeft+10
    return {left,right,top:nav.offsetTop+nav.offsetHeight+22,
      bottom:bottomSheet&&!box.hidden?$('scene').clientHeight-box.offsetTop+6:42}
  }
  panel(!small.matches)
  $('close').onclick=()=>{panel(false);$('guide').focus({preventScroll:true})}
  $('guide').onclick=()=>panel($('panel').hidden)
  $('source').onclick=()=>{ map?.pause(); $('info').showModal() }
  addEventListener('keydown',e=>{ if (e.key==='Escape' && !$('info').open) {
    if (!$('panel').hidden) $('close').click()
    else strip.collapse()
  }},{signal})
  addEventListener('pagehide',()=>{
    life.abort()
    observer?.disconnect()
    cancelAnimationFrame(resize)
    clearTimeout(deadline)
  },{once:true})
  addEventListener('pageshow',e=>{if(e.persisted) location.reload()})

  // Both charts have the same abscissa, including the unsampled half-window
  // at the ends. Hovering previews the cursor without changing the selection.
  function svg(tag,attrs) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value)
    plot.append(node)
    return node
  }
  function draw() {
    const w=chart.clientWidth,h=chart.clientHeight
    if (!trail) return
    if (w<120 || h<56) {read();return}
    const left=w<500?39:46,right=w-35,top=13,bottom=h-22
    const rows=gradient?climbs.rows.map(p=>({s:middle(p),h:p.grade})):trail.profile.samples
    const heights=rows.map(p=>p.h)
    const step=gradient?5:ride?100:500
    const low=Math.floor(Math.min(...heights)/step)*step
    const high=Math.max(low+step,Math.ceil(Math.max(...heights)/step)*step)
    const length=trail.analysisLength
    x=s=>left+(right-left)*s/length
    y=v=>bottom-(bottom-top)*(v-low)/(high-low)
    inverse=u=>Math.max(0,Math.min(length,(u-left)*length/(right-left)))
    plot.replaceChildren()
    const count=h>140?4:2
    for (let i=0;i<=count;i++) {
      const value=low+(high-low)*i/count
      svg('path',{class:'rule',d:'M'+left+' '+y(value)+'H'+right})
      svg('text',{x:left-7,y:y(value)+4,'text-anchor':'end'}).textContent=
        gradient?Number(value.toFixed(2))+'%':Math.round(value)
    }
    const dx=Math.ceil(length/(1000*Math.max(1,Math.floor((right-left)/86))))*1000
    for (let s=0;s<length-dx*.65;s+=dx)
      svg('text',{x:x(s),y:bottom+17,'text-anchor':'middle'}).textContent=s/1000
    svg('text',{x:w-3,y:bottom+17,'text-anchor':'end'}).textContent=km(length)
    const path='M'+rows.map(p=>x(p.s).toFixed(2)+','+y(p.h).toFixed(2)).join('L')
    const base=gradient?y(0):bottom
    if (gradient) svg('path',{class:'zero',d:'M'+left+' '+base+'H'+right})
    svg('path',{class:'fill',d:path+'V'+base+'H'+x(rows[0].s)+'Z'})
    svg('path',{class:'curve',d:path,fill:'none'})
    if (range) {
      const a=x(range.startS),b=x(range.endS)
      svg('rect',{class:'band',x:a,width:b-a,y:top,height:bottom-top})
      svg('path',{class:'limits',d:'M'+a+' '+top+'V'+bottom+'M'+b+' '+top+'V'+bottom})
    }
    if (!gradient) for (const p of trail.stations) {
      if (p.s>length) continue
      const px=x(p.s),py=y(trail.at(p.s).h)
      svg('circle',{cx:px,cy:py,r:4,class:'station'})
      if (w>650) svg('text',{x:px,y:Math.max(11,py-10),class:'landmark',
        'text-anchor':p.s===0?'start':p.s===trail.length?'end':'middle'}).textContent=label(p)
    }
    read()
  }
  function read() {
    const s=Math.min(hover??position,trail.analysisLength),point=trail.at(s),part=ride?windowAt(s):null
    const text=gradient?km(part.startS)+' – '+km(part.endS)+'　'+grade(part.grade):
      km(s)+'　'+meters(point.h)+(ride?'　'+grade(part.grade):'')
    const summary=ride?km(s)+' · '+grade(part.grade):km(s)+' · '+meters(point.h)
    $('readout').textContent=playMode==='blocked'?tr('等待地形，点继续','Waiting for terrain'):
      small.matches&&!strip.open?summary:text
    strip.progress(s,trail.analysisLength)
    chart.setAttribute('aria-valuenow',Math.round(s))
    chart.setAttribute('aria-valuetext',text)
    map?.move(s)
    if (!x || !strip.open) return
    const line=$('line')
    line.hidden=false
    line.style.left=x(gradient?middle(part):s)+'px'
    line.style.setProperty('--point-y',y(gradient?part.grade:point.h)+'px')
  }
  function controls() {
    chart.setAttribute('aria-valuemin','0')
    chart.setAttribute('aria-valuemax',Math.round(trail.analysisLength))
    const where=e=>inverse(e.clientX-chart.getBoundingClientRect().left)
    chart.addEventListener('pointermove',e=>{
      if (e.pointerType!=='touch' && playMode!=='playing') { hover=where(e); read() }
    },{signal})
    chart.addEventListener('pointerleave',()=>{hover=null;read()},{signal})
    chart.addEventListener('click',e=>{if (inverse) select(where(e))},{signal})
    chart.addEventListener('keydown',e=>{
      const step=ride?50:500
      const s=hover??position
      const dest={ArrowLeft:s-step,ArrowRight:s+step,Home:0,End:trail.analysisLength,
        ArrowUp:s+step,ArrowDown:s-step}[e.key]
      if (dest!=null) {
        e.preventDefault()
        map?.pause()
        hover=Math.min(trail.analysisLength,trail.at(dest).s)
        read()
      } else if (e.key==='Enter') select(s)
    },{signal})
    observer=new ResizeObserver(()=>{
      cancelAnimationFrame(resize)
      resize=requestAnimationFrame(draw)
    })
    observer.observe(chart)
  }
  function update(animate=true) {
    hover=null
    ShowcaseScene.update({stop:station?.id,leg:activeLeg,window:ride?span:null,
      at:focus && !station && (ride || focus!==range)?Math.round(position):null})
    pressed($('overview'),!focus)
    for (const b of $('stops').children) pressed(b,b.dataset.stop===station?.id)
    if (ride) {
      for (const b of document.querySelectorAll('[data-window]')) pressed(b,+b.dataset.window===span)
      $('chapter').textContent=km(range.startS)+' – '+km(range.endS)
      const spur=station?.s>trail.analysisLength
      $('summary').textContent=(station?label(station)+' · ':'')+
        (spur?tr('接线前 · ','Before spur · '):'')+
        (range.climbing?tr('连续上坡','Continuous climb'):tr('区间有起伏','Mixed terrain'))+
        '　'+meters(range.from)+' → '+meters(range.to)
      $('grade').textContent=grade(range.grade)
      $('rise').textContent=(range.rise>0?'+':'')+meters(range.rise)
      $('span').textContent=span<1000?span+' m':span/1000+' km'
      for (const b of $('ranks').children)
        pressed(b,Math.abs(range.startS-climbs.best[+b.dataset.rank].startS)<.01)
      pressed($('continuous'),Math.abs(range.startS-climbs.continuous?.startS)<.01)
    } else {
      for (const b of document.querySelectorAll('[data-leg]')) pressed(b,activeLeg===+b.dataset.leg)
      $('chapter').textContent=station?label(station):activeLeg===0?tr('翻越折多山','Over Zheduo Pass'):
        activeLeg===1?tr('从高地驶向河谷','Down to the valley'):tr('康定 → 雅江','Kangding → Yajiang')
      const summary=station?km(station.s)+' · '+meters(trail.at(station.s).h)+' · '+
        tr('距规划线约 ','Road offset ')+meters(station.offset):
        activeLeg===0?tr('从康定向西，沿弯道上行，经折多山口附近前往新都桥。','Follow the bends west from Kangding to Zheduo Pass and Xinduqiao.'):
        activeLeg===1?tr('从新都桥镇继续向西，沿山路进入雅江河谷。','Travel west of Xinduqiao and trace the descent into the Yajiang valley.'):
        tr('从康定向西翻过折多山，经新都桥前往雅江。选一段山路，沿途可随时暂停。','Head west over Zheduo Pass via Xinduqiao. Choose a leg and pause at any bend.')
      $('summary').textContent=summary
      $('distance').textContent=(range?.distanceKm??total()).toFixed(2)+' km'
      const heights=trail.profile.samples.filter(p=>!range||p.s>=range.startS&&p.s<=range.endS)
      $('high').textContent=meters(Math.max(...heights.map(p=>p.h)))
      playState('play')
    }
    if (small.matches) panel(false)
    map?.mark(range,station)
    if (map) map.focus(focus,animate)
    draw()
  }
  function overview(animate=true) {
    station=activeLeg=focus=null
    if (ride) {
      range=climbs.best[0]
      position=middle(range)
    } else {
      range=null
      position=0
    }
    update(animate)
  }
  function select(s,p=null) {
    map?.stop()
    station=p
    position=Math.min(s,trail.analysisLength)
    if (ride) range=focus=windowAt(s)
    else {
      if (range && (s<range.startS || s>range.endS)) activeLeg=range=null
      focus={startS:Math.max(0,s-2900),endS:Math.min(trail.length,s+2900)}
    }
    update()
  }
  function windows(size,first=false) {
    span=size
    climbs=RoadModel.climbs(trail,span)
    $('ranks').replaceChildren(...climbs.best.map((part,i)=>{
      const b=document.createElement('button')
      b.dataset.rank=i
      if (!i) b.id='steepest'
      const number=document.createElement('i'),value=document.createElement('strong')
      number.textContent='0'+(i+1)
      value.textContent=grade(part.grade)
      b.append(number,km(part.startS)+' → '+km(part.endS),value)
      b.onclick=()=>select(middle(part))
      return b
    }))
    const c=climbs.continuous
    $('continuous').disabled=!c
    $('continuous').textContent=c?tr('连续上坡  ','Continuous climb  ')+grade(c.grade)+' ↗':
      tr('该长度内无连续上坡','No continuous climb at this length')
    $('continuous').onclick=()=>{ if(c) select(middle(c)) }
    if (!first) select(middle(climbs.best[0]))
  }
  function stepClimb(delta) {
    const best=climbs.best
    const current=best.findIndex(r=>Math.abs(range.startS-r.startS)<.01)
    const index=current===-1?(delta>0?0:best.length-1):(current+delta+best.length)%best.length
    select(middle(best[index]))
  }
  function playState(mode) {
    if (ride) return
    playMode=mode
    const b=$('play')
    b.dataset.state=mode
    b.querySelector('span').textContent={
      play:tr('播放','Play'),playing:tr('暂停','Pause'),paused:tr('继续','Resume'),
      blocked:tr('继续','Resume'),done:tr('重播','Replay')
    }[mode]
    b.querySelector('path').setAttribute('d',mode==='playing'?'M6 4h4v16H6ZM14 4h4v16h-4Z':'M6 4l13 8-13 8Z')
    if (trail) read()
  }
  function setup() {
    const query=ShowcaseScene.initial
    for (const p of trail.stations) {
      const b=document.createElement('button'),distance=document.createElement('span')
      b.dataset.stop=p.id
      distance.textContent=(p.s/1000).toFixed(2)
      b.append(label(p),distance)
      b.onclick=()=>select(p.s,p)
      $('stops').append(b)
    }
    if (ride) {
      windows([500,1000,2000].includes(+query.get('window'))?+query.get('window'):span,true)
      $('previous-climb').onclick=()=>stepClimb(-1)
      $('next-climb').onclick=()=>stepClimb(1)
      for (const b of document.querySelectorAll('[data-window]')) b.onclick=()=>windows(+b.dataset.window)
      for (const b of $('series').children) b.onclick=()=>{
        gradient=b.id==='gradient'
        pressed($('height'),!gradient)
        pressed($('gradient'),gradient)
        draw()
      }
    } else {
      for (const b of document.querySelectorAll('[data-leg]')) b.onclick=()=>{
        map?.stop()
        activeLeg=+b.dataset.leg
        station=null
        focus=range=trail.sections[activeLeg]
        position=range.startS
        update()
      }
      $('play').onclick=()=>{
        if (!map) return
        if (playMode==='playing') return map.pause()
        strip.collapse()
        const end=range?.endS??trail.length
        if (position>=end-2 || playMode==='done') position=range?.startS??0
        station=hover=null
        for(const b of $('stops').children) pressed(b,false)
        if (small.matches) panel(false)
        map.mark(range,null)
        map.play(position,end)
      }
    }
    const reset=()=>{map?.stop();overview(false)}
    $('overview').onclick=reset
    $('reset').onclick=()=>map?.focus(focus,false)
    controls()
    overview(false)
    if (!ride && ['0','1'].includes(query.get('leg')))
      document.querySelector('[data-leg="'+query.get('leg')+'"]').click()
    const stop=trail.stations.find(p=>p.id===query.get('stop'))
    if (stop) select(stop.s,stop)
    else if (/^\d+$/.test(query.get('at')) && +query.get('at')<=trail.analysisLength)
      select(+query.get('at'))
  }
  function failure(error) {
    if (signal.aborted) return
    map=null
    document.documentElement.dataset.scene='failed'
    $('status').hidden=false
    $('quality').hidden=$('tools').hidden=true
    if (!ride) $('play').disabled=true
    $('status').textContent=trail?tr('地形加载失败，仍可查看剖面。','Terrain unavailable. Profile still available.'):
      tr('路线数据不可用。','Road data unavailable.')
    const retry=document.createElement('button')
    retry.textContent=tr('重试','Retry')
    retry.onclick=()=>location.reload()
    $('status').append(retry)
    console.error(error)
  }
  try {
    const data=await ShowcaseGlobe.loadData('./route.json'+rev,signal)
    if (signal.aborted) return
    trail=RoadModel.load(data,id)
    const n=trail.profile.samples.length,spacing=meters(Math.max(...trail.profile.samples.map(p=>p.spacing)))
    $('sampling').textContent=data.date+' · '+tr('规划 ','Planned ')+total().toFixed(2)+' km · '+
      tr('折线 ','Polyline ')+km(trail.length)+' · '+tr('最大顶点间距 ','Largest vertex gap ')+meters(trail.maxGap)+
      ' · '+tr('地形采样 ','Samples ')+n+' · '+tr('地形间距约 ','Terrain spacing up to ')+spacing+' · '+trail.profile.dataset
    setup()
    map=await RoadMap.create({trail,signal,canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),
      insets,select,label,playState,progress:s=>{position=s; read()},failed:failure,
      blank:()=>{if (small.matches) panel(false)},
      quality:failed=>{ $('quality').hidden=!failed }})
    if (signal.aborted) return
    $('status').hidden=true
    $('tools').hidden=false
    if (!ride) $('play').disabled=false
    $('retry').onclick=()=>{
      $('retry').disabled=true
      map.retry()
      deadline=setTimeout(()=>{ $('retry').disabled=false },4000)
    }
    map.mark(range,station)
    map.move(position)
    if (focus) map.focus(focus)
  } catch(e) { failure(e) }
})()
