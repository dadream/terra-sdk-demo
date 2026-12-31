(async () => {
  'use strict'
  const $ = id=>document.getElementById(id)
  const rev = new URL(document.currentScript.src).search
  const tr = (zh,en)=>TerraSiteI18n.language==='en'?en:zh
  const km = s=>(s/1000).toFixed(2)+' km'
  const meters = h=>Math.round(h)+' m'
  const lifetime = new AbortController(), {signal}=lifetime
  const buttons = [...document.querySelectorAll('[data-section]')]
  const stories = {
    all:[tr('从绩溪翻山到临安','From Jixi to Lin’an'),
      tr('从江南村附近出发，循溪谷向东，在雪堂一带翻过山岭，再经永来村走向浙江浙基田。',
        'Follow the valley east from Jiangnan, climb past Xuetang and descend via Yonglai toward Zhejitian. Choose a chapter to see the crossing.')],
    valley:[tr('沿谷入山','Into the valley'),
      tr('由江南村向东，经过岩口亭附近，再往黄茅培村去。绩溪文保资料从岩口亭开始计算古道里程，它在这条轨迹起点之后约 1.15 公里。',
        'Head east from Jiangnan past Yankou Pavilion toward Huangmaopei. The heritage record starts near the pavilion, about 1.15 km into this track.')],
    turn:[tr('山路相隔四十三米','A 43-metre gap'),
      tr('对比 7.31 与 8.08 公里处。两点直线相隔约 43 米，沿轨迹却要走约 770 米。俯视这段折返，再看剖面中的起伏。',
        'At 7.31 and 8.08 km, the points are about 43 m apart in a straight line but 770 m apart on the track. Switch to a top view to see the bend.')],
    climb:[tr('过雪堂，翻山岭','Up past Xuetang'),
      tr('从折返后的低点开始，路线经过下雪堂、上雪堂附近。短短 2.83 公里净升约 434 米，在全程约 11 公里处到达轨迹最高点。',
        'The route passes near Lower and Upper Xuetang. It gains 434 m in elevation over 2.83 km to reach the track high point at kilometre 11.')],
    descent:[tr('越岭东下，走向浙基田','Down to Zhejitian'),
      tr('越过高点后，山路向东下行。永来村在安徽绩溪，浙基田是浙江临安浙川村下辖的自然村。两处地名之间，就是这趟跨省徒步的最后一段。',
        'Descend east via Yonglai in Anhui toward Zhejitian, a hamlet of Zhechuan in Zhejiang. These places frame the final stretch across the provincial border.')]
  }
  const labels = {start:tr('起点','Start'),peak:tr('最高点','High point'),end:tr('终点','Finish')}
  let trail,section,profile,map,places,selected,locked,retryTimer

  const notes = {
    江南村:tr('轨迹从绩溪伏岭镇的江南村附近起步，沿溪谷向东入山。','The walk begins near Jiangnan in Fuling, Jixi, and follows the valley east.'),
    岩口亭:tr('绩溪县文保资料从岩口亭算起。沿这条轨迹，走约 1.15 公里才到它附近。','The heritage record starts near Yankou Pavilion, about 1.15 km into this track.'),
    黄茅培村:tr('到黄茅培村附近，山路已比起点高约 346 米。向东看，前方还有一段折返。','Near Huangmaopei the trail is about 346 m higher than at the start. The bend is farther east.'),
    下雪堂:tr('折返后，山路重新爬升。到下雪堂附近，轨迹高程约 830 米。','After the bend the trail climbs again, reaching about 830 m near Lower Xuetang.'),
    上雪堂:tr('从上雪堂附近到轨迹最高点，沿山路还有约一公里，净升约 130 米。','From Upper Xuetang the track gains about 130 m over the next kilometre to its high point.'),
    永来村:tr('永来村位于安徽绩溪。山路经过村庄附近时，已比轨迹最高点低约 358 米。','Near Yonglai in Jixi, Anhui the track lies about 358 m below its highest point.'),
    浙基田:tr('浙基田隶属浙江临安的浙川村。从山路上离它最近的位置到终点，还有约 310 米。','Zhejitian is part of Zhechuan in Lin’an, Zhejiang. The track continues for about 310 m past the closest point.')
  }
  let drawer
  const strip=RoadPanel.create({close:()=>panel(null),change:()=>map?.refreshPins(),signal})
  const small=strip.compact
  function panel(view) {
    const changed=drawer!==view
    drawer=view
    if(view) strip.collapse()
    $('scene').classList.toggle('with-drawer',!!view)
    $('panel').hidden=!view
    $('story').hidden=view!=='guide'
    $('localities').hidden=view!=='places'
    $('toggle-guide').setAttribute('aria-expanded',String(view==='guide'))
    $('toggle-places').setAttribute('aria-expanded',String(view==='places'))
    $('drawer-title').textContent=view==='guide'?tr('古道导览','Trail guide'):tr('周边地名','Nearby places')
    if (changed && map) map.refreshPins()
  }
  function insets() {
    const scene=$('scene').getBoundingClientRect()
    const panel=$('panel').getBoundingClientRect()
    const bar=$('profile').getBoundingClientRect()
    const footer=document.querySelector('footer').getBoundingClientRect()
    const nav=document.querySelector('nav').getBoundingClientRect()
    const actions=document.querySelector('.actions').getBoundingClientRect()
    return {left:drawer && panel.width<scene.width*.6?panel.right-scene.left+10:8,
      right:$('tools').hidden?64:scene.right-$('tools').getBoundingClientRect().left+6,
      top:Math.max(actions.bottom,nav.bottom)-scene.top+6,
      bottom:Math.max(28,scene.bottom-footer.top+6,!drawer && bar.top>scene.top?scene.bottom-bar.top+6:0)}
  }
  function resetLayout() {
    panel(small.matches?null:'guide')
  }
  resetLayout()
  $('toggle-guide').onclick=()=>panel(drawer==='guide'?null:'guide')
  $('toggle-places').onclick=()=>panel(drawer==='places'?null:'places')
  $('close').onclick=()=>{
    const trigger=$('toggle-'+drawer)
    panel(null)
    trigger.focus({preventScroll:true})
  }
  $('back-guide').onclick=()=>panel('guide')
  small.addEventListener('change',resetLayout,{signal})
  for (const id of ['source','help']) $(id).onclick = ()=>{
    $('heading').textContent=$(id).querySelector('span').textContent
    $('methods').hidden = id!=='help'
    $('info').querySelector('.case-guide details').open = id==='help'
    $('sources').hidden = id!=='source'
    $('info').showModal()
  }
  addEventListener('keydown',e=>{
    if (e.key==='Escape' && !$('info').open) panel(null)
  },{signal})
  addEventListener('pagehide',()=>{
    clearTimeout(retryTimer)
    lifetime.abort()
    profile?.destroy()
  },{once:true})
  addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })

  function failure(cause) {
    if (signal.aborted) return
    console.error(cause)
    map=null
    document.documentElement.dataset.scene='failed'
    $('tools').hidden=true
    $('quality').hidden=true
    $('to-trail').hidden=$('nearest').hidden=true
    $('status').hidden=false
    $('status').textContent=trail?tr('地形暂不可用，仍可浏览剖面与地名。','Terrain unavailable. Profile and places remain available.'):
      tr('路线数据加载失败。','Trail data unavailable.')
    const retry=document.createElement('button')
    retry.textContent=tr('重试','Retry')
    retry.onclick=()=>location.reload()
    $('status').append(retry)
  }
  function read(s=locked) {
    const point=trail.at(s)
    $('distance').textContent=km(point.s)
    $('elevation').textContent=meters(point.h)
    strip.progress(point.s,trail.length)
    profile.move(point.s,point.h)
    map?.move(point.s)
  }
  function update() {
    ShowcaseScene.update({section:section.id==='all'?null:section.id,place:selected?.id,
      radius:$('radius').value==='2'?null:$('radius').value})
    $('places').value=selected?.id || ''
    $('place-name').textContent=selected?.name || tr('沿途与周边','Along the trail')
    $('kind').textContent=selected?.kind || ''
    $('note').textContent=selected?.featured?notes[selected.name]:''
    $('to-trail').hidden=$('nearest').hidden=!selected || !map
    const chapter=buttons.find(button=>button.dataset.section===section.id)
    $('summary-name').textContent=selected?.name || (locked===trail.peak?labels.peak:chapter.querySelector('span').textContent)
    for (const b of $('stops').children)
      b.setAttribute('aria-pressed',String(b.dataset.id===(selected?.id || (locked===trail.peak?'peak':''))))
    $('details').textContent=selected?
      [selected.county,selected.town].filter(Boolean).join(' · ')+'　'+tr('距线 ','Offset ')+selected.offset.toFixed(1)+' m'+
        '\n'+tr('最近里程 ','Nearest ')+km(selected.s)+'\n'+selected.lon.toFixed(5)+'° E, '+selected.lat.toFixed(5)+'° N':
      tr('按轨迹外包框筛选。选择地名查看原坐标与最近里程，放大地图可看更多标注。',
        'Filter by the track bounding box. Select a place for its coordinates and nearest distance along the trail.')
    for (const b of $('markers').children) {
      const station=trail.stations.find(p=>p.id===b.dataset.id)
      b.setAttribute('aria-pressed',String(station.s===locked))
    }
    map?.update({section,places,selected,s:locked})
    read()
  }
  function showSection(id) {
    if(section?.id!==id) $('story').scrollTop=0
    section=trail.sections.find(s=>s.id===id)
    const {startS,endS,rise}=section
    for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.section===id))
    $('focus-turn').setAttribute('aria-pressed',String(id==='turn'))
    $('focus-turn').textContent=id==='turn'?tr('看全程 ↗','Overview ↗'):tr('看折返 ↗','View bend ↗')
    const [heading,text]=stories[id]
    $('kicker').textContent=id==='all'?tr('安徽绩溪　→　浙江临安','ANHUI　→　ZHEJIANG'):km(startS)+'　→　'+km(endS)
    $('chapter').textContent=heading
    $('text').textContent=text
    $('length').textContent=km(endS-startS)
    $('rise').textContent=(rise>0?'+':'')+meters(rise)
    $('high').textContent=meters(Math.max(...trail.points.filter(p=>p[3]>=startS && p[3]<=endS).map(p=>p[2])))
    profile.highlight(id==='all'?null:section)
  }
  function chapter(id,close=true) {
    showSection(id)
    selected=null
    locked=id==='all'?trail.peak:(section.startS+section.endS)/2
    if (close) panel(small.matches?null:'guide')
    update()
    if (id==='all') map?.overview()
    else map?.frame(section)
  }
  function locate(s,place=null) {
    if (section.id!=='all' && (s<section.startS || s>section.endS))
      showSection(trail.sections.slice(1).find(c=>s>=c.startS && s<=c.endS).id)
    if (!place && drawer) panel(small.matches?null:'guide')
    selected=place
    locked=s
    update()
    map?.fly(s,place)
  }
  function choose(id) {
    const place=places.find(p=>p.id===id)
    if (place) {
      panel(small.matches?null:'places')
      $('localities').scrollTop=0
      locate(place.s,place)
    }
    else chapter(section.id)
  }
  function filter() {
    places=trail.within(Number($('radius').value))
    $('places').replaceChildren(new Option(tr('选择地名','Select place'),''))
    for (const [title,rows] of [[tr('距线 100 米内','Within 100 m'),places.filter(p=>p.offset<=100)],
      [tr('周边','Nearby'),places.filter(p=>p.offset>100)]]) {
      const group=document.createElement('optgroup')
      group.label=title
      for (const p of rows) group.append(new Option(p.name+' · '+p.county,p.id))
      $('places').append(group)
    }
    $('count').textContent=places.length
    const stops=[...places.filter(p=>p.featured),{id:'peak',s:trail.peak,name:labels.peak}]
    $('stops').replaceChildren(...stops.sort((a,b)=>a.s-b.s).map(p=>{
      const b=document.createElement('button'),distance=document.createElement('span')
      b.dataset.id=p.id
      b.textContent=p.name
      distance.textContent=(p.s/1000).toFixed(2)
      b.append(distance)
      b.onclick=()=>p.id==='peak'?locate(p.s):choose(p.id)
      return b
    }))
  }
  try {
    trail=HuihangTrail.load(await ShowcaseGlobe.loadData('./huihang.json'+rev,signal))
    if (signal.aborted) return
    const query=ShowcaseScene.initial
    if ([...$('radius').options].some(o=>o.value===query.get('radius')))
      $('radius').value=query.get('radius')
    filter()
    profile=createTrailProfile({chart:$('chart'),data:{...trail,sections:[]},trail,
      label:id=>labels[id] || trail.stations.find(p=>p.id===id).name,
      select:p=>p.name?choose(p.id):locate(p.s),preview:read})
    $('radius').onchange=()=>{
      filter()
      if (selected && !places.includes(selected)) chapter(section.id,false)
      else update()
    }
    $('places').onchange=()=>choose($('places').value)
    $('to-trail').onclick=$('nearest').onclick=()=>{if (small.matches) panel(null); map?.fly(locked)}
    for (const b of buttons) {
      const part=trail.sections.find(s=>s.id===b.dataset.section)
      b.querySelector('small').textContent=km(part.endS-part.startS)
      b.onclick=()=>chapter(part.id)
    }
    $('focus-turn').onclick=()=>chapter(section.id==='turn'?'all':'turn')
    const initial=query.get('section')
    chapter(trail.sections.find(s=>s.id===initial)?.id || 'all')
    if (places.some(p=>p.id===query.get('place'))) choose(query.get('place'))
    $('status').textContent=tr('正在加载三维地形…','Loading terrain…')
    map=await HuihangMap.create({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),signal,trail,
      onPlace:choose,onSelect:s=>locate(s),onError:failure,insets,
      onBlank:()=>{if(small.matches && drawer) panel(null)},
      onImageryFailure:failed=>{ $('quality').hidden=!failed }})
    if (signal.aborted) return
    $('status').hidden=true
    $('tools').hidden=false
    $('retry-images').onclick=()=>{
      $('retry-images').disabled=true
      map.retry()
      retryTimer=setTimeout(()=>{ $('retry-images').disabled=false },5000)
    }
    $('reset').onclick=()=>{
      if(small.matches) panel(null)
      if(section.id==='all') map.overview()
      else map.frame(section)
    }
    update()
    if (selected) map.fly(locked,selected)
    else if (section.id!=='all') map.frame(section)
  } catch (error) {failure(error)}
})()
