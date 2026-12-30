(async()=>{
  'use strict'
  const $=id=>document.getElementById(id)
  const english=TerraSiteI18n.language==='en'
  const tr=(zh,en)=>english?en:zh
  const label=pair=>tr(...pair)
  const id=document.body.dataset.atlas
  const city=id==='historic-cities',heritage=id==='heritage-sites'
  const rev=new URL(document.currentScript.src).search
  const controller=new AbortController(),{signal}=controller
  const narrow=matchMedia('(max-width:720px),(max-height:540px)')
  const views=[...document.querySelectorAll('[data-view]')]
  const categories=city?
    {town:tr('城与河','Old town'),district:tr('历史街区','Districts')}:
    heritage?{building:tr('古建筑','Buildings'),tomb:tr('古墓葬','Tombs')}:{'5A':'5A','4A':'4A'}
  const roles={site:tr('定位','Site'),landmark:tr('地标','Landmark'),gate:tr('门址','Gate'),
    near:tr('周边','Nearby'),view:tr('取景','View')}
  const batch=n=>tr(n===1?'第一批':'第三批','List '+n)
  const pad=n=>String(n).padStart(2,'0')
  const pointLabel=p=>label(p.label)
  const linked={
    'historic-cities':['changle','guanghui','yanghe','kaiyuan','longxing','xumi','bell','rongguo'],
    'heritage-sites':['longxing','guanghui','xumi','bell','anji','qingwest','qingeast','puning','lizheng'],
    attractions:['longxing','changle','yanghe','kaiyuan','rongguo','anji','qingwest','qingeast','puning','lizheng']
  }
  const titles={'historic-cities':tr('正定古城','Old city'),'heritage-sites':tr('河北国保','Heritage'),
    attractions:tr('河北景区','Attractions')}
  const fields=[],buttons=[]
  let data,map,results,entry,selected,mode,filters,retryTimer
  function element(type,text) {
    const node=document.createElement(type)
    if(text!=null) node.textContent=text
    return node
  }
  function anchor(text,href,external=false) {
    const a=element('a',text+(external?' ↗':' →'))
    a.href=href
    if(external) {a.target='_blank';a.rel='noopener'}
    return a
  }
  function showPanel(open,refresh=true) {
    $('panel').hidden=!open
    $('toggle-panel').setAttribute('aria-expanded',String(open))
    if(open) reveal()
    if(refresh) map?.refresh()
  }
  function reveal() {
    if($('panel').hidden) return
    const button=$('directory').querySelector('[aria-pressed=true]')
    if(!button) return
    const bounds=$('directory').getBoundingClientRect(),box=button.getBoundingClientRect()
    if(box.bottom>bounds.bottom) $('directory').scrollTop+=box.bottom-bounds.bottom+3
    if(box.top<bounds.top) $('directory').scrollTop+=box.top-bounds.top-3
  }
  function insets() {
    const panel=$('panel'),tools=$('tools')
    return {left:panel.hidden?9:panel.offsetLeft+panel.offsetWidth+10,
      top:document.querySelector('nav').getBoundingClientRect().bottom+8,
      bottom:Math.max(33,document.querySelector('footer').offsetHeight+12),
      right:tools.hidden?62:$('scene').clientWidth-tools.offsetLeft+8}
  }
  function pose() {
    const markers=new Map()
    let points
    if(mode==='all') {
      for(const e of results) {
        const p=data.byId.get(e.stops[0].id)
        markers.set(p.id,{p,text:city?pointLabel(p):label(e.name)})
      }
      points=[...markers.values()].map(item=>item.p)
      if(!points.length) points=data.points
    } else {
      points=entry.stops.map(s=>data.byId.get(s.id))
      for(const p of points) markers.set(p.id,{p,text:pointLabel(p)})
      if(mode==='spot') points=[selected]
    }
    return {markers:[...markers.values()],mode,points,active:selected?.id}
  }
  function place(id) {
    const candidate=mode==='all'?results.find(e=>e.stops[0].id===id):entry
    if(candidate) visit(candidate,mode==='all'?'group':'spot',id)
  }
  function links() {
    const links=$('links')
    links.replaceChildren()
    links.append(anchor(tr('名录依据','Reference'),data.references[entry.source].href,true))
    for(const [key,ids] of Object.entries(linked)) {
      if(key!==id && ids.includes(selected.id))
        links.append(anchor(titles[key],'/showcase/'+key+'/?place='+selected.id))
    }
    if(entry.id==='shanhai') links.append(anchor(tr('山海关专题','Shanhai Pass'),'/showcase/passes/'))
  }
  function stops() {
    const nodes=entry.stops.map(({id,role})=>{
      const b=element('button')
      b.dataset.id=id
      b.append(element('small',roles[role]),pointLabel(data.byId.get(id)))
      b.onclick=()=>visit(entry,'spot',id)
      return b
    })
    $('stops').replaceChildren(...nodes)
  }
  function update(next,view,point) {
    const changed=entry!==next
    entry=next
    mode=view
    selected=entry?data.byId.get(point || entry.stops[0].id):null
    const first=entry===results[0] && selected?.id===entry?.stops[0].id
    const home=first && mode===(city?'all':'group')
    ShowcaseScene.update({category:filters.category,era:filters.era,region:filters.region,batch:filters.batch,
      place:home?null:selected?.id,entry:first?null:entry?.id,view:home||mode==='spot'?null:mode})
    for(const b of views) {
      b.setAttribute('aria-pressed',String(mode===b.dataset.view))
      b.disabled=!entry
    }
    $('guide').hidden=!entry
    if(!entry) {
      $('address').textContent=tr('筛选无结果','No matching entries')
      return
    }
    for(const b of $('directory').children) b.setAttribute('aria-pressed',String(b.dataset.entry===entry.id))
    const index=results.indexOf(entry)
    $('previous').disabled=$('next').disabled=results.length<2
    $('page').textContent=pad(index+1)+' / '+pad(results.length)
    const meta=city?[tr('正定 · '+entry.year+' 年入选','Zhengding · Listed '+entry.year),categories[entry.category]]:
      heritage?[label(entry.region),categories[entry.category],label(entry.era),batch(entry.batch),entry.year]:
      [label(entry.region),entry.category,entry.category==='4A'?tr('2026 年 1 月名录','Jan 2026 list'):
        entry.id==='shanhai'?'2007 / 2018':entry.year]
    $('meta').textContent=meta.join('  ·  ')
    $('title').textContent=label(entry.name)
    $('description').textContent=label(entry.story)
    $('name').textContent=pointLabel(selected)
    const [x,y]=selected.center
    $('coords').textContent=x.toFixed(5)+'° E   '+y.toFixed(5)+'° N   ·   '+tr('地面 ','Ground ')+Math.round(selected.h)+' m'
    $('address').textContent=[selected.name,selected.county,selected.address].join(' · ')
    if(changed) stops()
    for(const b of $('stops').children) b.setAttribute('aria-pressed',String(b.dataset.id===selected.id && mode==='spot'))
    links()
    if(changed) $('guide').scrollTop=0
    reveal()
  }
  function visit(next,view,point) {
    if(narrow.matches) showPanel(false,false)
    update(next,view,point)
    map?.travel()
  }
  function step(offset) {
    visit(results[(results.indexOf(entry)+offset+results.length)%results.length],'group')
  }
  function directory() {
    results=HebeiModel.filter(data.entries,filters)
    const total=new Set(results.flatMap(e=>e.stops.map(s=>s.id))).size
    const unit=city?tr(' 章',' chapters'):heritage?tr(' 项',' listings'):tr(' 家',' attractions')
    $('count').textContent=tr('已收录 ','Showing ')+results.length+unit+'  ·  '+total+tr(' 处地点',' places')
    const items=results.map((e,i)=>{
      const b=element('button')
      b.dataset.entry=e.id
      const key=city?pad(data.entries.indexOf(e)+1):heritage?label(e.era):e.category
      const text=element('span')
      const details=city?e.stops.map(s=>pointLabel(data.byId.get(s.id))).join(' · '):
        [label(e.region),heritage?batch(e.batch):'',e.stops.length+tr(' 处地点',' places')].filter(Boolean).join(' · ')
      text.append(element('strong',label(e.name)),element('small',details))
      b.append(element('b',key),text,element('i','›'))
      b.onclick=()=>visit(e,'group')
      return b
    })
    $('directory').replaceChildren(...items)
    $('directory').scrollTop=0
    $('directory').hidden=!items.length
    $('empty').hidden=!!items.length
    for(const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.filter===(filters.category || 'all')))
    for(const field of fields) field.value=filters[field.name] || ''
  }
  function select(name,title,key,display) {
    const field=element('select')
    field.name=name
    field.setAttribute('aria-label',title)
    field.add(new Option(title,''))
    const options=new Map(data.entries.map(e=>[key(e),display(e)]))
    for(const [value,text] of options) field.add(new Option(text,value))
    field.onchange=()=>filter(name,field.value)
    $('filters').append(field)
    fields.push(field)
  }
  function filter(key,value) {
    filters[key]=value
    directory()
    update(results[0],results.length===1?'group':'all')
    map?.travel()
  }
  function controls() {
    for(const [key,text] of Object.entries({all:tr('全部','All'),...categories})) {
      const b=element('button',text)
      b.dataset.filter=key
      b.onclick=()=>filter('category',key==='all'?'':key)
      buttons.push(b)
      $('filters').append(b)
    }
    if(heritage) {
      select('era',tr('各年代','All eras'),e=>e.era[0],e=>label(e.era))
      select('batch',tr('各批次','All lists'),e=>String(e.batch),e=>batch(e.batch))
    } else if(!city) select('region',tr('河北 · 全部地区','All Hebei areas'),e=>e.region[0],e=>label(e.region))
    for(const b of views) b.onclick=()=>visit(entry,b.dataset.view,selected.id)
    $('previous').onclick=()=>step(-1)
    $('next').onclick=()=>step(1)
    $('clear').onclick=()=>reset()
    $('reset').onclick=()=>reset()
    $('plus').onclick=()=>map?.zoom(.65)
    $('minus').onclick=()=>map?.zoom(1.55)
    $('north').onclick=()=>map?.north()
    $('tilt').onclick=()=>map?.tilt()
    $('retry').onclick=()=>{
      map?.retry()
      $('retry').disabled=true
      retryTimer=setTimeout(()=>{ $('retry').disabled=false },4000)
    }
  }
  function reset(query=new URLSearchParams()) {
    filters={}
    if(Object.hasOwn(categories,query.get('category'))) filters.category=query.get('category')
    for(const field of fields) {
      const value=query.get(field.name)
      if([...field.options].some(o=>o.value===value)) filters[field.name]=value
    }
    directory()
    const point=query.get('place'),requested=results.find(e=>e.id===query.get('entry'))
    const target=requested?.stops.some(p=>p.id===point)?requested:HebeiModel.locate(results,point)
    const next=target || requested || results[0]
    const view=query.get('view')
    showPanel(!narrow.matches,false)
    update(next,!next?'all':['group','all'].includes(view)?view:target?'spot':city?'all':'group',target?point:null)
    map?.travel(true)
  }
  function fail(error) {
    if(signal.aborted) return
    console.error(error)
    map=null
    document.documentElement.dataset.scene='failed'
    $('tools').hidden=$('quality').hidden=true
    $('status').hidden=false
    $('status').textContent=data?
      tr('三维地图暂不可用，仍可查看名录。','Map unavailable. The index is still available.'):
      tr('地名资料未能加载。','Could not load the index.')
    const retry=element('button',tr('重试','Retry'))
    retry.onclick=()=>location.reload()
    $('status').append(retry)
  }
  $('source').onclick=()=>$('info').showModal()
  $('toggle-panel').onclick=()=>showPanel($('panel').hidden)
  addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('info').open) showPanel(false) },{signal})
  narrow.addEventListener('change',()=>showPanel(!narrow.matches),{signal})
  addEventListener('pagehide',()=>{
    clearTimeout(retryTimer)
    controller.abort()
  },{once:true})
  addEventListener('pageshow',e=>{if(e.persisted) location.reload()})
  try {
    const response=await fetch('./atlas.json'+rev,{mode:'same-origin',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
    if(!response.ok) throw Error('Atlas HTTP '+response.status)
    data=HebeiModel.load(await response.json(),id)
    signal.throwIfAborted()
    for(const ref of Object.values(data.references))
      $('sources').append(anchor(label(ref.name),ref.href,true))
    controls()
    reset(ShowcaseScene.initial)
    map=HebeiMap.mount({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),
      signal,city,insets,pose,choose:place,fail,
      ready:()=>{$('tools').hidden=false;$('status').hidden=true},
      quality:bad=>{$('quality').hidden=!bad},
      viewChange:view=>{
        $('north').firstElementChild.style.transform='rotate('+(-view.headingDegrees)+'deg)'
        $('tilt').textContent=view.tiltDegrees>1?'2D':'3D'
      }})
  } catch(error) {fail(error)}
})()
