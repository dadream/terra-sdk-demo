(async () => {
  'use strict'
  const $=id=>document.getElementById(id)
  const tr=(zh,en)=>TerraSiteI18n.language==='en'?en:zh
  const rev=new URL(document.currentScript.src).search
  const lifetime=new AbortController(),{signal}=lifetime
  const small=matchMedia('(max-width:900px), (max-height:600px)')
  const panes=['guide','places','profile','detail']
  const views=[...document.querySelectorAll('nav button'),$('china')]
  const label=(p,scene)=>scene==='china'?tr('山海关','Shanhai Pass'):tr(p.label,p.en)
  const km=s=>(s/1000).toFixed(2)+' km'
  const meters=h=>h==null?tr('缺测','No data'):Math.round(h)+' m'
  const stories={
    all:[tr('山脚下的通道','A passage below the hills'),
      tr('山与海之间，关城为什么建在这里？从角山往海边看，山势在关城之前已明显降低。到关城两侧回望，找出山脚下的低地。',
        'Why build a gate here? Follow the slope down from Mount Jiao. The ground flattens well before the pass. Look back from both sides to find the low ground between the hills and the sea.')],
    mountain:[tr('从山脊望向关城','Down from Mount Jiao'),
      tr('从角山景区向东南看。沿观测线的前 1.51 公里，地面从约 322 米降至 66 米。点「看山坡」，找找坡度从哪里开始变缓。',
        'Look southeast from Mount Jiao. Over the first 1.51 km the elevation falls from about 322 to 66 metres. Select Slope to see where the ground levels out.')],
    town:[tr('从两侧看关城','Through the old town'),
      tr('古城东门名镇东，西门迎恩，南门望洋，北门威远。以天下第一关为参照，换到另一侧回望，再切到俯视，找一找钟鼓楼和四周的街巷。',
        'Zhendong faced east, Ying’en west, Wangyang south and Weiyuan north. Compare the two sides at the same scale, then look down to find the Bell and Drum Tower.')],
    sea:[tr('长城与海相接处','Where the wall meets the sea'),
      tr('老龙头一带的防御建筑包括宁海城、南海口关和入海石城。今天的景观包含修复成果。回望西北，看关城与远处的山地如何相接。',
        'Ninghai Fort, Nanhaikou Pass and a stone fortification reaching into the sea formed part of the coastal defences. Some structures have been restored. Look back to the northwest.')],
    china:[tr('河北的东北角','Northeastern Hebei'),
      tr('山海关在河北秦皇岛，北靠山地，南临渤海。点地图上的山海关，回到角山、关城和老龙头之间。',
        'Shanhai Pass lies in Qinhuangdao, between the hills and the Bohai Sea. Select the pin to return to the three viewpoints.')]
  }
  let data,anchors,profile,map,drawer,selected,locked,side,retryTimer
  let scene='all',inspecting=false,revealSelection=false

  function panel(view,refresh=true) {
    if (drawer==='profile' && view!=='profile') profile?.restore()
    drawer=view
    $('panel').hidden=!view || view==='profile'
    $('story').hidden=view!=='guide'
    $('places').hidden=view!=='places'
    $('detail').hidden=small.matches?view!=='detail':view!=='places' || !selected
    $('profile').hidden=small.matches && view!=='profile'
    $('panel-title').textContent=view==='guide'?tr('山海关导览','Pass guide'):
      view==='places'?tr('地名索引','Place index'):tr('地点详情','Place details')
    for (const name of panes) $('toggle-'+name).setAttribute('aria-expanded',String(view===name))
    if (view==='places' && refresh) revealPlace()
    if (refresh) map?.refresh()
  }
  function collapse() {
    const previous=drawer
    panel(null)
    if (previous) $('toggle-'+previous).focus({preventScroll:true})
  }
  function revealPlace() {
    if (!revealSelection) return
    const directory=$('directory')
    const button=directory.querySelector('[aria-pressed=true]')
    if (!button) return
    revealSelection=false
    const box=directory.getBoundingClientRect(),rect=button.getBoundingClientRect()
    if (rect.bottom>box.bottom) directory.scrollTop+=rect.bottom-box.bottom+2
    else if (rect.top<box.top) directory.scrollTop-=box.top-rect.top+2
  }
  function insets() {
    const narrow=small.matches
    const bounds=$('scene').getBoundingClientRect()
    const left=!narrow && drawer?$('panel').offsetLeft+$('panel').offsetWidth+12:narrow?8:20
    const top=($('sides').hidden?document.querySelector('nav'):$('sides')).getBoundingClientRect().bottom-bounds.top+9
    // The mobile sheet temporarily masks pins. Its bounds are canvas-local.
    // Do not refit the camera each time the sheet changes.
    const box=narrow && drawer && $(drawer==='profile'?'profile':'panel').getBoundingClientRect()
    const panel=box?{left:box.left-bounds.left,right:box.right-bounds.left,
      top:box.top-bounds.top,bottom:box.bottom-bounds.top}:null
    return {left,right:narrow?60:84,top,bottom:narrow?90:Math.max(36,$('credit').offsetHeight+15),panel}
  }
  function layout() { panel(null) }
  layout()
  small.addEventListener('change',layout,{signal})
  for (const name of panes) $('toggle-'+name).onclick=()=>panel(drawer===name?null:name)
  $('close').onclick=$('close-profile').onclick=collapse
  // A drag, pinch or cancelled touch must not dismiss the open sheet.
  const canvas=$('globe')
  let press
  const dragged=e=>Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>5
  canvas.addEventListener('pointerdown',e=>{ press=small.matches && drawer && e.isPrimary && e.button===0?e:null },{signal})
  canvas.addEventListener('pointermove',e=>{ if (press && dragged(e)) press=null },{signal})
  canvas.addEventListener('pointercancel',()=>{press=null},{signal})
  canvas.addEventListener('pointerup',e=>{
    if (press && press.pointerId===e.pointerId && !dragged(e)) panel(null)
    press=null
  },{signal})
  $('source').onclick=()=>$('info').showModal()
  $('retry').onclick=()=>{
    if (!map) return location.reload()
    $('retry').disabled=true
    map.retry()
    retryTimer=setTimeout(()=>{ $('retry').disabled=false },5000)
  }
  addEventListener('keydown',e=>{ if (e.key==='Escape' && !$('info').open) collapse() },{signal})
  addEventListener('pagehide',()=>{
    clearTimeout(retryTimer)
    lifetime.abort()
  },{once:true})
  addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })

  function failure(error) {
    if (signal.aborted) return
    console.error(error)
    map=null
    document.documentElement.dataset.scene='failed'
    $('tools').hidden=$('quality').hidden=$('legend').hidden=true
    $('status').hidden=false
    $('status').textContent=data?tr('三维地图暂不可用，仍可浏览地名和剖面。','Map unavailable. Places and elevations are still available.'):
      tr('地名和剖面未能加载。','Could not load places and elevations.')
    const retry=document.createElement('button')
    retry.textContent=tr('重试','Retry')
    retry.onclick=()=>location.reload()
    $('status').append(retry)
  }
  function read(i,preview) {
    const {s,h}=data.samples[i]
    const text=km(s)+'　'+meters(h)
    $('readout').textContent=text
    $('summary').textContent=text
    const show=(preview || inspecting) && !!map
    $('legend').hidden=!show
    map?.move(show?i:null)
    return text
  }
  function highlight() {
    ShowcaseScene.update({scene:scene==='all'?null:scene,side,
      place:selected?.sample==null?selected?.id:null,sample:inspecting?locked:null})
    const [title,description]=stories[scene]
    $('chapter').textContent=title
    $('text').textContent=description
    for (const b of views) b.setAttribute('aria-pressed',String(!inspecting && (b.dataset.scene||'china')===scene))
    $('sides').hidden=!side
    for (const b of $('sides').children) {
      b.hidden=!(scene==='town'?['west','east']:['sea','land']).includes(b.dataset.side)
      b.setAttribute('aria-pressed',String(side===b.dataset.side))
    }
    for (const b of document.querySelectorAll('#panel button[data-id]'))
      b.setAttribute('aria-pressed',String(b.dataset.id===selected?.id))
    $('toggle-detail').hidden=!selected
    $('summary').hidden=!!selected
    if (selected) {
      $('toggle-detail').firstElementChild.textContent=label(selected)
      $('toggle-detail').title=tr('查看','Details for ')+label(selected)
      $('place-name').textContent=selected.name
      $('address').textContent=selected.address
      $('coords').textContent=selected.center[0].toFixed(6)+'° E　'+selected.center[1].toFixed(6)+'° N'
    }
  }
  function fly() {
    if (inspecting) map?.focus(locked)
    else map?.frame(scene,side,selected?.id)
  }
  function visit(next,place=null) {
    if (scene!==next) $('story').scrollTop=0
    if (scene!==next || !place) side=next==='town'?'west':next==='sea'?'sea':null
    scene=next
    inspecting=false
    selected=place || anchors.find(p=>p.group===scene)
    revealSelection=!!selected
    // Only the three named endpoints have a measured position on the section.
    if (selected?.sample!=null) locked=selected.sample
    panel(small.matches?null:place?'places':drawer==='guide'?'guide':null,false)
    highlight()
    if (drawer==='places') revealPlace()
    profile.lock(locked,scene==='all' || scene==='china')
    fly()
  }
  function locate(i) {
    const anchor=anchors.find(p=>p.sample===i)
    if (anchor) return visit(anchor.group)
    locked=i
    inspecting=true
    scene='all'
    selected=side=null
    panel(!small.matches && drawer==='guide'?'guide':null,false)
    highlight()
    profile.lock(i)
    fly()
  }
  function directory() {
    for (const p of anchors) {
      const b=document.createElement('button'),height=document.createElement('span')
      b.dataset.id=p.id
      b.textContent=label(p)
      height.textContent=meters(data.samples[p.sample].h)
      b.append(height)
      b.onclick=()=>visit(p.group)
      $('anchors').append(b)
      const heading=document.createElement('h3')
      heading.textContent={mountain:tr('山地','Mountain'),town:tr('关城','Town'),sea:tr('海口','Coast')}[p.group]
      const group=document.createElement('div')
      for (const point of data.points.filter(v=>v.group===p.group)) {
        const item=document.createElement('button')
        item.dataset.id=point.id
        item.textContent=label(point)
        item.onclick=()=>visit(point.group,point)
        group.append(item)
      }
      $('directory').append(heading,group)
    }
  }
  try {
    data=PassModel.load(await ShowcaseGlobe.loadData('./shanhaiguan.json'+rev,signal))
    if (signal.aborted) return
    anchors=data.points.filter(p=>p.sample!=null)
    locked=anchors[1].sample
    $('distance').textContent=tr('两段直线地形观测','Two straight sections')+' · '+km(data.length)
    $('sampling').textContent=tr(
      '剖面共 '+data.samples.length+' 个样点，取自 GLO-90 地形。源数据间距约 '+Math.round(data.sampleSpacingMeters)+' 米，垂直精度未知。横轴为距角山的累计水平距离，纵轴随剖面范围调整。缺测处留空。',
      data.samples.length+' GLO-90 samples. Source spacing is about '+Math.round(data.sampleSpacingMeters)+' m. Vertical accuracy is unknown. Distance starts at Mount Jiao. Vertical scales vary by view. Gaps indicate missing data.')
    directory()
    profile=PassProfile.create({data,chart:$('chart'),label,read,select:locate,signal})
    profile.lock(locked)
    $('toggle-profile').disabled=false
    const query=ShowcaseScene.initial,initial=query.get('scene')
    if (['mountain','town','sea','china'].includes(initial)) {
      visit(initial,data.points.find(p=>p.group===initial && p.id===query.get('place')))
      if (initial==='town' && query.get('side')==='east' || initial==='sea' && query.get('side')==='land') {
        side=query.get('side')
        highlight()
      }
    } else if (/^\d+$/.test(query.get('sample')) && data.samples[+query.get('sample')]) {
      locate(+query.get('sample'))
    } else highlight()
    for (const b of views) b.onclick=()=>visit(b.dataset.scene || (scene==='china'?'all':'china'))
    for (const b of $('sides').children) b.onclick=()=>{
      side=b.dataset.side
      if (small.matches) panel(null,false)
      highlight()
      fly()
    }
    $('locate').onclick=()=>{ panel(null,false); fly() }
    map=await PassesMap.create({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),signal,data,insets,label,
      onError:failure,onImageryFailure:missing=>{ $('quality').hidden=!missing },
      onPlace:id=>{
        if (scene==='china') return visit('all')
        const point=data.points.find(p=>p.id===id)
        visit(point.group,point)
      }})
    if (signal.aborted) return
    $('tools').hidden=false
    $('status').hidden=true
    $('reset').onclick=()=>map.reset()
    if (scene!=='all' || inspecting) { fly(); profile.lock(locked) }
    else map.refresh()
  } catch (error) { failure(error) }
})()
