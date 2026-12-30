'use strict'

;(async function() {
  const $=id=>document.getElementById(id)
  const tr=(cn,en)=>TerraSiteI18n.language==='en'?en:cn
  const label=p=>tr(p.label,p.en)
  const rev=new URL(document.currentScript.src).search
  const lifetime=new AbortController(),{signal}=lifetime
  const chart=$('chart'),plot=$('plot'),slider=$('slider')
  const num=n=>n==null?'—':n.toFixed(2)+' m'
  const signed=n=>(n>0?'+':'')+num(n)
  const km=n=>(n/1000).toFixed(2)+' km'
  const colors={h:'var(--trail)',k:'var(--gold)'}
  const extents={
    all:[0,68,tr('沿测线从角山到海边，比较山坡和低地上的差异。','Compare the hillside and the lowlands along a line to the sea.')],
    hill:[0,10,tr('放大角山前 1.51 公里，观察两条曲线在哪里逐渐靠拢。','Inspect the first 1.51 km. Where do the two profiles converge?')],
    coast:[29,68,tr('从关城走向海岸。留意差值图中，柱子在哪些地方穿过零线。','Look for sign changes in the differences between the pass and the coast.')]
  }
  let data,map,mode='both',range='all',index=0,locked=0,start=0,end=68,stats,geometry
  let observer,frame

  function node(tag,attributes,parent=plot) {
    const part=document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [k,v] of Object.entries(attributes)) part.setAttribute(k,v)
    parent.append(part)
    return part
  }
  function display(i) {
    if (!geometry) return
    const {x,y,mark,bottom}=geometry
    index=Math.min(end,Math.max(start,i))
    const sample=data.samples[index]
    const {s,h,k,delta}=sample
    $('location').textContent=km(s)
    $('glo').textContent=num(h)
    $('srtm').textContent=num(k)
    $('delta').textContent=signed(delta)
    slider.setAttribute('aria-valuenow',index)
    slider.setAttribute('aria-valuetext',[km(s),'GLO-90 '+num(h),'SRTM '+num(k),'Δ '+signed(delta)].join(', '))
    mark.replaceChildren()
    node('path',{d:'M'+x(index)+' 20V'+bottom,stroke:'var(--red)','stroke-dasharray':'3 3'},mark)
    for (const key of mode==='both'?['h','k']:['delta']) {
      if (sample[key]!=null) node('circle',{cx:x(index),cy:y(sample[key]),r:4.7,class:'marker',
        fill:colors[key]??(delta>=0?colors.h:colors.k)},mark)
    }
    map?.move(index)
  }
  function draw() {
    const w=chart.clientWidth,h=chart.clientHeight
    if (!w || !h) return
    const {samples}=data
    const left=w<580?39:52,right=w-(w<580?18:38),top=23,bottom=h-22
    const from=samples[start].s,dist=samples[end].s-from
    const x=i=>left+(right-left)*(samples[i].s-from)/dist
    const values=samples.slice(start,end+1).flatMap(p=>mode==='both'?[p.h,p.k]:[p.delta]).filter(Number.isFinite)
    const step=mode==='both'?(range==='coast'?5:50):range==='coast'?2:5
    const low=Math.floor(Math.min(...values,0)/step)*step
    const high=Math.ceil(Math.max(...values,step)/step)*step
    const y=v=>bottom-(v-low)*(bottom-top)/(high-low)
    const ticks=h<180?2:4
    plot.replaceChildren()
    function text(px,py,str,anchor='middle',cls='') {
      node('text',{x:px,y:py,'text-anchor':anchor,class:cls}).textContent=str
    }
    for(let t=0;t<=ticks;t++) {
      const v=low+(high-low)*t/ticks
      node('path',{d:'M'+left+' '+y(v)+'H'+right,class:'grid'})
      text(left-6,y(v)+4,Number(v.toFixed(2))+(t===ticks?' m':''),'end')
    }
    node('path',{d:'M'+left+' '+y(0)+'H'+right,class:'base'})
    const count=Math.max(2,Math.min(10,Math.floor((right-left)/80)))
    for(let t=0;t<=count;t++) {
      const s=from+dist*t/count
      text(left+(right-left)*t/count,bottom+17,t===count?km(s):Number((s/1000).toFixed(2)),t===count?'end':'middle')
    }
    for(const p of data.points) {
      if (p.sample<start || p.sample>end) continue
      const px=x(p.sample)
      node('path',{d:'M'+px+' 20V'+bottom,class:'anchor'})
      text(px,13,label(p),p.sample===start?'start':p.sample===end?'end':'middle','toponym')
    }
    if (mode==='both') {
      for (const key of ['h','k']) {
        for(const line of DemComparison.paths(samples,start,end,key,x,y)) {
          const d='M'+line.map(p=>p.join(',')).join('L')
          if(key==='h') node('path',{d:d+'V'+bottom+'H'+line[0][0]+'Z',fill:colors.h,opacity:.09})
          node('path',{d,fill:'none',stroke:colors[key],'stroke-width':2.4,'stroke-linejoin':'round',
            'stroke-dasharray':key==='k'?'7 4':'none','data-curve':key})
          if(line.length===1) node('circle',{cx:line[0][0],cy:line[0][1],r:2,fill:colors[key]})
        }
      }
    } else {
      const width=Math.min(25,(right-left)/(end-start)*.73)
      for(let i=start;i<=end;i++) {
        const v=samples[i].delta
        if (v==null) continue
        node('rect',{x:x(i)-width/2,y:y(Math.max(0,v)),width,height:Math.abs(y(0)-y(v)),
          fill:v<0?colors.k:colors.h,opacity:.82,'data-sample':i})
      }
    }
    geometry={left,right,x,y,bottom,mark:node('g',{})}
    slider.setAttribute('aria-valuemin',start)
    slider.setAttribute('aria-valuemax',end)
    display(index)
  }

  function extent(next,follow=true) {
    range=next
    ShowcaseScene.update({range,view:mode})
    const [first,last,note]=extents[range]
    start=first
    end=last
    $('note').textContent=note
    for(const b of document.querySelectorAll('[data-range]')) b.setAttribute('aria-pressed',String(b.dataset.range===range))
    stats=DemComparison.summary(data.samples,start,end)
    $('pairs').textContent=stats.count+tr(' 对',' pairs')
    $('mean').textContent=num(stats.mean)
    $('biggest').textContent=num(stats.peak==null?null:Math.abs(data.samples[stats.peak].delta))
    $('extreme').disabled=stats.peak==null
    index=locked=stats.peak??start
    if (follow && map) {
      if (range==='all') map.overview()
      else if (range==='hill') map.frame('mountain')
      else map.focus(index)
    }
    draw()
  }
  function locate(i) {
    if(i<start || i>end) extent('all',false)
    locked=i
    display(i)
    map?.focus(i)
  }
  function position(event) {
    const px=event.clientX-chart.getBoundingClientRect().left
    const {x}=geometry
    let i=start
    while (i<end && px>(x(i)+x(i+1))/2) i++
    return i
  }
  function controls() {
    for (const button of document.querySelectorAll('[data-range]')) button.onclick=()=>extent(button.dataset.range)
    for (const button of document.querySelectorAll('[data-view]')) button.onclick=()=>{
      mode=button.dataset.view
      ShowcaseScene.update({range,view:mode})
      for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b===button))
      draw()
    }
    $('extreme').onclick=()=>locate(stats.peak)
    $('reset').onclick=()=>extent('all')
    $('tilt').onclick=()=>map?.tilt()
    $('plus').onclick=()=>map?.zoom(.65)
    $('minus').onclick=()=>map?.zoom(1.55)
    $('north').onclick=()=>map?.north()
    $('retry').onclick=()=>map?.retry()
    slider.onpointermove=e=>{
      if (geometry && e.pointerType!=='touch') {
        const next=position(e)
        if (index!==next) display(next)
      }
    }
    slider.onpointerleave=()=>display(locked)
    slider.onclick=e=>{if(geometry)locate(position(e))}
    slider.onkeydown=e=>{
      const positions={ArrowRight:index+1,ArrowUp:index+1,ArrowDown:index-1,ArrowLeft:index-1,End:end,Home:start,
        PageUp:index+5,PageDown:index-5}
      if (Object.hasOwn(positions,e.key)) display(positions[e.key])
      else if(e.key==='Enter' || e.key===' ') locate(index)
      else return
      e.preventDefault()
    }
    const query=ShowcaseScene.initial
    extent(Object.hasOwn(extents,query.get('range'))?query.get('range'):'all')
    if (query.get('view')==='delta') document.querySelector('[data-view=delta]').click()
    observer=new ResizeObserver(()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(draw)
    })
    observer.observe(chart)
  }
  function insets() {
    const rect=$('summary').getBoundingClientRect(),narrow=$('summary').clientHeight<65
    return {top:Math.max(document.querySelector('nav').getBoundingClientRect().bottom,
      document.querySelector('h1').getBoundingClientRect().bottom)+6,left:narrow?10:rect.right+16,
      bottom:narrow?74:44,right:narrow?53:82,panel:rect}
  }
  function failure() {
    if (signal.aborted) return
    map=null
    $('tools').hidden=$('quality').hidden=true
    document.documentElement.dataset.scene='failed'
    $('status').hidden=false
    $('status').textContent=data?tr('三维地图暂不可用，剖面仍可对比。','Map unavailable. Compare the profiles below.'):
      tr('剖面未能加载。','Could not load the profiles.')
    const retry=document.createElement('button')
    retry.textContent=tr('重试','Retry')
    retry.onclick=()=>location.reload()
    $('status').append(retry)
  }
  $('source').onclick=()=>$('info').showModal()
  addEventListener('pagehide',()=>{
    observer?.disconnect()
    cancelAnimationFrame(frame)
    lifetime.abort()
    map=null
  },{once:true})
  addEventListener('pageshow',e=>{ if (e.persisted) location.reload() })
  try {
    const response=await fetch('./profiles.json'+rev,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
    if(!response.ok) throw Error()
    data=DemComparison.load(await response.json())
    signal.throwIfAborted()
    $('scale').textContent=tr('地形间距','Terrain spacing')+' · GLO-90 '+num(data.glo90.spacing)+' / SRTM '+num(data.srtm.spacing)
    $('revisions').textContent=['glo90','srtm'].map((key,i)=>(i?'SRTM':'GLO-90')+' · '+data[key].dataset+' · '+num(data[key].spacing)).join('\n')
    controls()
    map=await PassesMap.create({canvas:$('globe'),overlay:$('overlay'),credit:$('credit'),signal,data,label,insets,
      onPlace:id=>locate(data.points.find(p=>p.id===id).sample),onError:failure,
      onImageryFailure:failed=>{ $('quality').hidden=!failed },
      onView:({headingDegrees,tiltDegrees})=>{
        $('north').firstElementChild.style.transform='rotate('+(-headingDegrees)+'deg)'
        $('tilt').textContent=tiltDegrees>1?'2D':'3D'
      }})
    signal.throwIfAborted()
    $('status').hidden=true
    $('tools').hidden=false
    if (range==='hill' && locked===stats.peak) map.frame('mountain')
    else if (locked!==0) map.focus(locked)
    map.move(index)
  } catch { failure() }
})()
