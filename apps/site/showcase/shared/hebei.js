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
  const narrow=matchMedia('(max-width:900px),(max-height:600px)')
  const views=[...document.querySelectorAll('[data-view]')]
  const categories=city?
    {town:tr('城与河','Old town'),district:tr('历史街区','Districts')}:
    heritage?{building:tr('古建筑','Buildings'),tomb:tr('古墓葬','Tombs')}:{'5A':'5A','4A':'4A'}
  const roles={site:tr('定位','Site'),landmark:tr('地标','Landmark'),gate:tr('门址','Gate'),
    near:tr('周边','Nearby'),view:tr('取景','View')}
  const batch=n=>tr(n===1?'第一批':'第三批','List '+n)
  const pad=n=>String(n).padStart(2,'0')
  const count=(n,zh,en)=>n+tr(' '+zh,' '+en+(n===1?'':'s'))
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
  let sheet,filtering=false,revealEntry=false,folded=false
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
  // Only one large surface occupies the compact layout. Keep the list in
  // place while reading details so its scroll position and filters survive.
  function showSheet(next,refresh=true) {
    sheet=next
    const index=sheet==='index',expanded=narrow.matches?sheet==='detail':!folded
    document.querySelector('main').dataset.sheet=sheet || ''
    $('panel').hidden=!index
    $('guide').hidden=!entry || (index && narrow.matches)
    $('guide').classList.toggle('folded',!expanded)
    $('details').hidden=!expanded
    $('filters').hidden=narrow.matches && !filtering
    $('toggle-panel').setAttribute('aria-expanded',String(index))
    $('toggle-guide').setAttribute('aria-expanded',String(expanded))
    $('toggle-filters').setAttribute('aria-expanded',String(filtering))
    $('toggle-filters').textContent=filtering?tr('完成','Done'):tr('筛选','Filter')
    $('guide-action').textContent=expanded?tr('收起',narrow.matches?'Close':'Collapse'):
      entry?.stops.length>1?tr('换点','Stops'):tr('介绍','Info')
    if(index && revealEntry) reveal()
    if(refresh) map?.refresh(true)
  }
  function reveal() {
    if($('panel').hidden) return
    const button=$('directory').querySelector('[aria-pressed=true]')
    if(!button) return
    revealEntry=false
    const bounds=$('directory').getBoundingClientRect(),box=button.getBoundingClientRect()
    if(box.bottom>bounds.bottom) $('directory').scrollTop+=box.bottom-bounds.bottom+3
    if(box.top<bounds.top) $('directory').scrollTop+=box.top-bounds.top-3
  }
  function insets() {
    const panel=$('panel').hidden?$('guide'):$('panel')
    const scene=$('scene').getBoundingClientRect()
    const rect=panel.getBoundingClientRect()
    const side=rect.width && rect.width<scene.width*.6 && rect.height>80
    const footer=document.querySelector('footer').getBoundingClientRect()
    return {left:side?rect.right-scene.left+9:9,
      top:Math.max(...[document.querySelector('nav'),document.querySelector('.actions')]
        .map(el=>el.getBoundingClientRect().bottom-scene.top))+6,
      bottom:Math.max(24,scene.bottom-footer.top+6,side || !rect.width?0:scene.bottom-rect.top+8),
      right:$('tools').hidden?62:scene.width-$('tools').offsetLeft+6}
  }
  function pose() {
    const markers=new Map()
    let points
    if(mode==='all') {
      for(const e of results) {
        const p=data.byId.get(e.stops[0].id)
        markers.set(p.id,{p,text:city?pointLabel(p):label(e.name)})
      }
      // Keep a chosen gate or secondary address when switching to the region.
      if(selected && !markers.has(selected.id))
        markers.set(selected.id,{p:selected,text:pointLabel(selected)})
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
    const candidate=mode==='all' && selected?.id!==id?results.find(e=>e.stops[0].id===id):entry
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
    showSheet(sheet,false)
    if(!entry) {
      $('address').textContent=tr('筛选无结果','No matching entries')
      return
    }
    for(const b of $('directory').children) b.setAttribute('aria-pressed',String(b.dataset.entry===entry.id))
    const index=results.indexOf(entry)
    $('previous').disabled=$('next').disabled=results.length<2
    $('page').textContent=pad(index+1)+' / '+pad(results.length)
    $('summary-title').textContent=label(entry.name)
    $('summary-point').textContent=$('page').textContent+' · '+pointLabel(selected)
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
    if(changed) {
      $('details').scrollTop=0
      revealEntry=true
    }
    reveal()
  }
  function visit(next,view,point) {
    const fromIndex=sheet==='index'
    if(narrow.matches) sheet=null
    update(next,view,point)
    if(fromIndex) revealEntry=false
    map?.travel()
  }
  function step(offset) {
    visit(results[(results.indexOf(entry)+offset+results.length)%results.length],'group')
  }
  function directory() {
    results=HebeiModel.filter(data.entries,filters)
    $('toggle-filters').classList.toggle('applied',Object.values(filters).some(Boolean))
    const total=new Set(results.flatMap(e=>e.stops.map(s=>s.id))).size
    const unit=city?['章','chapter']:heritage?['项','listing']:['家','attraction']
    $('count').textContent=tr('已收录 ','Showing ')+count(results.length,...unit)+'  ·  '+count(total,'处地点','place')
    const items=results.map(e=>{
      const b=element('button')
      b.dataset.entry=e.id
      const key=city?pad(data.entries.indexOf(e)+1):heritage?label(e.era):e.category
      const text=element('span')
      const details=city?e.stops.map(s=>pointLabel(data.byId.get(s.id))).join(' · '):
        [label(e.region),heritage?batch(e.batch):'',count(e.stops.length,'处地点','place')].filter(Boolean).join(' · ')
      text.append(element('strong',label(e.name)),element('small',details))
      b.append(element('b',key),text,element('i','›'))
      b.onclick=()=>visit(e,'group',e===entry?selected.id:null)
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
    if(key) filters[key]=value
    else filters={}
    directory()
    const keep=results.includes(entry)
    update(keep?entry:results[0],results.length===1?'group':'all',keep?selected.id:null)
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
    $('clear').onclick=()=>filter()
    $('reset').onclick=()=>map?.travel(true)
    $('retry').onclick=()=>{
      map?.retry()
      $('retry').disabled=true
      retryTimer=setTimeout(()=>{ $('retry').disabled=false },4000)
    }
  }
  function restore(query) {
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
    sheet=narrow.matches && next?null:'index'
    update(next,!next?'all':['group','all'].includes(view)?view:target?'spot':city?'all':'group',target?point:null)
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
  $('toggle-panel').onclick=()=>showSheet(sheet==='index'?null:'index')
  $('toggle-guide').onclick=()=>{
    if(narrow.matches) showSheet(sheet==='detail'?null:'detail')
    else {
      folded=!folded
      showSheet(sheet,false)
    }
  }
  $('toggle-filters').onclick=()=>{
    filtering=!filtering
    showSheet('index',false)
  }
  $('close-panel').onclick=()=>{
    showSheet(null)
    $('toggle-panel').focus({preventScroll:true})
  }
  addEventListener('keydown',e=>{ if(e.key==='Escape' && !$('info').open) showSheet(null) },{signal})
  narrow.addEventListener('change',()=>showSheet(narrow.matches?null:'index'),{signal})
  addEventListener('pagehide',()=>{
    clearTimeout(retryTimer)
    controller.abort()
  },{once:true})
  addEventListener('pageshow',e=>{if(e.persisted) location.reload()})
  try {
    data=HebeiModel.load(await ShowcaseGlobe.loadData('./atlas.json'+rev,signal),id)
    if(signal.aborted) return
    for(const ref of Object.values(data.references))
      $('sources').append(anchor(label(ref.name),ref.href,true))
    controls()
    restore(ShowcaseScene.initial)
    map=HebeiMap.mount({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),
      signal,city,insets,pose,choose:place,fail,
      dismiss:()=>{if(narrow.matches && sheet) showSheet(null)},
      ready:()=>{$('tools').hidden=false;$('status').hidden=true},
      quality:bad=>{$('quality').hidden=!bad}})
  } catch(error) {fail(error)}
})()
