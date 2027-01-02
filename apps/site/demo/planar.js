'use strict'

// Only catalogued blocks can become service routes. Camera targets use local metres.
window.TerraPlanar = (() => {
  const names = {wellington:['惠灵顿','Wellington'], queenstown:['皇后镇','Queenstown']}
  const t = (zh,en) => window.TerraSiteI18n.language==='en' ? en : zh
  const base = '/demo/planar/'
  function route(city, block) {
    return base+(city?'?city='+city+(block?'&block='+block:''):'')
  }
  function selector(panel,city) {
    const select = document.createElement('select')
    select.id = 'planar-city'
    select.add(new Option('PS 1k',''))
    for (const id of Object.keys(names)) select.add(new Option('',id))
    select.value=city
    select.onchange=()=>location.assign(route(select.value))
    panel.prepend(select)
    return ()=>{
      select.setAttribute('aria-label',t('平面数据集','Planar dataset'))
      for (const opt of select.options) if (opt.value) opt.textContent=t(...names[opt.value])
    }
  }

  // Each overview tile at z=2 spans four 2048 m blocks. Its y axis runs south.
  function overview(info,city,part,canvas,go) {
    const parts = info.parts.map(p=>{
      const [x,y] = p.block.split('-').map(Number)
      return {p,x,y}
    })
    const w = 1+Math.max(...parts.map(a=>a.x)), h = 1+Math.max(...parts.map(a=>a.y))
    const unit = 64
    canvas.width=w*unit
    canvas.height=h*unit
    const context=canvas.getContext('2d')
    const images=[]
    let hover
    function draw() {
      context.clearRect(0,0,canvas.width,canvas.height)
      for (const [img,x,y] of images) context.drawImage(img,x,y)
      for (const {p,x,y} of parts) {
        context.lineWidth=p===part?6:p===hover?4:1
        context.strokeStyle=p===part?'#ffd075':p===hover?'#92d6b9':'#95b4a777'
        context.strokeRect(x*unit+2,(h-1-y)*unit+2,unit-4,unit-4)
      }
    }
    for (const key of info.images) {
      const [,x,y]=key.split('/').map(Number)
      const img=new Image()
      img.onload=()=>{images.push([img,x*256,y*256-(16-h)*unit]);draw()}
      img.src='/terra/v1/planar/'+city+'/'+key+'.webp'
    }
    function at(e) {
      const box=canvas.getBoundingClientRect()
      const x=Math.floor(w*(e.clientX-box.left)/box.width)
      const y=h-1-Math.floor(h*(e.clientY-box.top)/box.height)
      return parts.find(a=>a.x===x && a.y===y)?.p
    }
    canvas.onpointermove=e=>{
      const next=at(e)
      if (hover===next) return
      hover=next
      canvas.title=hover?.block || ''
      draw()
    }
    canvas.onpointerleave=()=>{hover=null; draw()}
    canvas.onclick=e=>{
      const next=at(e)
      if (next && next!==part) go(next)
    }
    draw()
    return p=>{part=p; draw()}
  }

  async function open(params,origin,signal) {
    const panel=document.querySelector('.planar-info')
    const city=params.get('city') || ''
    if (!Object.hasOwn(names,city) && city) throw Error('Unknown planar dataset')
    const translate=selector(panel,city)
    translate()
    window.addEventListener('terra-language-change',translate,{signal})
    if (!city) return null
    const result=await fetch('/terra/v1/planar/catalog',{signal})
    if (!result.ok) throw Error('Planar catalog unavailable')
    const info=(await result.json()).cities[city]
    const id=params.get('block') || info.home
    let part=info.parts.find(p=>p.block===id)
    if (!part || !/^nz-0[12]-pair-\d\d-\d\d-[a-f0-9]{16}$/.test(part.id))
      throw Error(t('该分块不可用，请重新选择城市。','Block unavailable. Choose a city again.'))
    const dataset=info.dataset
    if (dataset!=='nz-city-'+info.revision || !/^nz-city-[a-z0-9-]+$/.test(dataset))
      throw Error('Invalid planar city revision')
    const root='/terra/v1/imagery/'+dataset+'/'
    const resolveTile=({level,column,row})=>origin+root+level+'/'+column+'/'+row+'.jpg'
    const imagery={id:dataset,tileScheme:'planar-tms',resolveTile,urlForTile:resolveTile,
      attribution:'LINZ · '+(city==='wellington'?'WCC':'QLDC')+' · CC BY 4.0'}
    const [east,north]=info.origin
    const at=(x,y)=>info.parts.find(p=>x+east>=p.bounds[0] && x+east<p.bounds[2] &&
      y+north>p.bounds[1] && y+north<=p.bounds[3])
    const viewFor=p=>({schema:'terra.view-state.v2',mode:'planar',
      target:{x:p.bounds[0]-east+1024,y:p.bounds[1]-north+1024,
        heightMeters:(p.low+p.high)/2},
      rangeMeters:5350,headingDegrees:0,tiltDegrees:32})
    const initial=viewFor(part)
    let viewer
    function go(p) {
      if (viewer && p) viewer.camera.setView(viewFor(p))
    }
    function track(view,scene) {
      const levels=scene?.imagery?.coherence
      const a=levels?.minimumLevel,b=levels?.maximumLevel
      const size=z=>128/(2**z)
      const reading=scene?.coverage.current && Number.isInteger(a) && Number.isInteger(b)
        ? (a===b?size(a):size(b)+'–'+size(a))+' m/px' : '…'
      const row=t('当前纹理 ','Visible imagery ')+reading
      if (resolution.textContent!==row) resolution.textContent=row
      if (!view?.target) return
      const found=at(view.target.x,view.target.y)
      if (!found || found===part) return
      pick.hidden=true
      part=found
      blocks.value=part.block
      mark(part)
      localize()
      history.replaceState(null,'',route(city,part.block))
    }
    function restore(camera) {
      if (params.get('atlas')!=='1') {
        camera.target.x+=part.bounds[0]-east
        camera.target.y+=part.bounds[1]-north
        if (!camera.target.heightMeters) camera.target.heightMeters=initial.target.heightMeters
      }
      return camera
    }
    const pixel=document.createElement('canvas')
    pixel.width=pixel.height=1
    const ctx=pixel.getContext('2d',{willReadFrequently:true})
    let mask
    async function valid(p,x,y) {
      const src='/terra/v1/imagery/'+p.id+'/coverage.png'
      if (mask?.getAttribute('src')!==src) {mask=new Image(); mask.src=src}
      const image=mask
      await image.decode()
      ctx.clearRect(0,0,1,1)
      ctx.drawImage(image,Math.floor(x),Math.floor(2048-y),1,1,0,0,1,1)
      return ctx.getImageData(0,0,1,1).data[0]!==0
    }
    const header=document.querySelector('.workspace-heading-copy')
    for (const element of header.children) element.removeAttribute('data-i18n')
    const picker=panel.querySelector('select')
    panel.replaceChildren(picker)
    const blocks=document.createElement('select')
    blocks.id='planar-block'
    const grid=document.createElement('canvas')
    grid.className='nz-overview'
    const stats=document.createElement('p'), hint=document.createElement('p')
    const source=document.createElement('details'), summary=document.createElement('summary')
    const credits=document.createElement('p')
    source.append(summary,credits)
    const resolution=document.createElement('div'), fit=document.createElement('button')
    resolution.id='planar-resolution'
    fit.id='planar-fit'
    fit.type='button'
    fit.onclick=()=>{
      if (!viewer) return
      const canvas=document.getElementById('terra-canvas')
      const aspect=canvas.clientWidth/Math.max(canvas.clientHeight,1)
      const lo=i=>Math.min(...info.parts.map(p=>p.bounds[i]))
      const hi=i=>Math.max(...info.parts.map(p=>p.bounds[i]))
      const span=Math.max((hi(2)-lo(0))/aspect,hi(3)-lo(1))
      const heightMeters=Math.max(...info.parts.map(p=>p.high))
      viewer.camera.setView({...initial,tiltDegrees:0,
        target:{x:(lo(0)+hi(2))/2-east,y:(lo(1)+hi(3))/2-north,heightMeters},
        rangeMeters:span*.55/Math.tan(viewer.camera.getVerticalFovRadians()/2)+heightMeters})
      pick.hidden=true
    }
    panel.append(stats,resolution,grid,blocks,fit,hint,source)
    for (const p of info.parts) blocks.add(new Option('',p.block))
    blocks.value=id
    blocks.onchange=()=>go(info.parts.find(p=>p.block===blocks.value))
    const mark=overview(info,city,part,grid,go)
    const label=()=>t(...names[city])
    function localize() {
      document.title=label()+' · '+t('平面地形','Planar terrain')+' | Terra'
      header.firstElementChild.textContent=label()+' · '+part.block
      header.lastElementChild.textContent=t('选区与视角','Area & camera')
      fit.textContent=t('全城范围','Fit city')
      stats.textContent=t('地形 1 m · 航片 0.25 m','Terrain 1 m · Aerial 0.25 m')+' · '+info.area.toFixed(1)+' km²'
      blocks.setAttribute('aria-label',t('切换地形块','Select a block'))
      for (const [i,opt] of Array.from(blocks.options).entries()) {
        const p=info.parts[i]
        opt.textContent=t('分块 ','Block ')+p.block+'　'+p.low+' – '+p.high+' m'
      }
      hint.textContent=t('拖动可跨区浏览，点选上图快速定位。点击地表查看高程与航片。','Pan across the city or choose a location above. Tap the surface for elevation and imagery.')
      summary.textContent=t('来源与年份','Sources & dates')+' · '+(city==='wellington'?'2025':'2021 / 2026')
      credits.textContent=(city==='wellington'?
        'Wellington City Council · Aerial Surveys · 2025':
        'Queenstown Lakes District Council · Landpro (DEM 2021) · Aerial Surveys (RGB 2026)')+
        ' · LINZ · CC BY 4.0 · EPSG:2193. '+t('已裁切、重采样和编码，仅供制图。','Cropped, resampled and encoded for visualization.')
    }
    localize()
    window.addEventListener('terra-language-change',localize,{signal})
    const detail=document.createElement('img')
    detail.className='nz-detail'
    detail.alt='64 m × 64 m · 0.25 m/px'
    const wrap=document.createElement('div')
    wrap.className='nz-inset'
    wrap.hidden=true
    wrap.append(detail)
    document.querySelector('.viewer-shell').append(wrap)
    const pick=document.getElementById('ground-pick')
    new MutationObserver(()=>{if(pick.hidden) wrap.hidden=true}).observe(pick,{attributes:true,attributeFilter:['hidden']})
    let previous
    async function inspect(hit,viewer) {
      wrap.hidden=true
      previous=hit
      if (!hit) return
      const p=at(hit.x,hit.y)
      const coord='E '+(east+hit.x).toFixed(1)+'  N '+(north+hit.y).toFixed(1)
      const x=p && east+hit.x-p.bounds[0], y=p && north+hit.y-p.bounds[1]
      const inside=p && await valid(p,x,y).catch(()=>null)
      if (p && inside===null && previous===hit) {pick.textContent=t('覆盖信息读取失败','Coverage unavailable');return}
      if (previous!==hit) return
      if (!inside) {
        pick.textContent=coord+' · '+t('覆盖范围外','Outside coverage')
        return
      }
      const u=x/64, v=(2048-y)/64
      const tile='/terra/v1/imagery/'+p.id+'/5/'+Math.floor(u)+'/'+Math.floor(v)+'.jpg'
      const show=()=>{if (hit===previous && !pick.hidden) wrap.hidden=false}
      detail.onload=show
      detail.src=tile
      wrap.style.setProperty('--u',(u%1)*100+'%')
      wrap.style.setProperty('--v',(v%1)*100+'%')
      pick.textContent=coord+' · ≈ '+hit.heightMeters.toFixed(1)+' m'
      viewer.queryTerrain([hit.x,hit.y],{sampleSpacingMeters:1,signal}).then(r=>{
        if (r.available && previous===hit && r.dataLevel===10)
          pick.textContent=coord+' · '+r.heightMeters.toFixed(1)+' m'
      }).catch(()=>{}) // A cancelled detail request leaves the rendered surface reading.
    }
    return {dataset,imagery,label,inspect,initial,restore,track,attach:v=>{viewer=v},
      get url(){return route(city,part.block)+'&atlas=1'}}
  }
  return {open}
})()
