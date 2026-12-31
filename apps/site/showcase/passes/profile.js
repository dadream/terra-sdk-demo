'use strict'

;(function() {
  // Distances along the two great-circle arcs are not evenly spaced.
  // Even in a detail view, x and the readout use the distance from Mount Jiao.
  function scale(data,range,width,height) {
    const {samples,points} = data
    const pass=points.find(p=>p.group==='town' && p.sample!=null).sample
    const start=range==='plain'?pass:0,end=range==='slope'?pass:samples.length-1
    const first=samples[start].s,last=samples[end].s
    const left=width<580?42:50,span=width-left-(width<580?30:43)
    const bottom=height-22,top=25
    const heights=samples.slice(start,end+1).map(p=>p.h).filter(Number.isFinite)
    const step=range==='plain'?8:100
    const low=Math.floor(Math.min(0,...heights)/step)*step
    const high=Math.max(low+step,Math.ceil(Math.max(0,...heights)/step)*step)
    const x=i=>left+span*(samples[i].s-first)/(last-first)
    const y=h=>bottom-(bottom-top)*(h-low)/(high-low)
    const clamp=i=>Math.min(end,Math.max(start,i))
    function nearest(px) {
      let i=start
      while (i<end && px>(x(i)+x(i+1))/2) i++
      return i
    }
    const lines=[]
    let run
    for (let i=start;i<=end;i++) {
      if (samples[i].h==null) { run=null; continue }
      if (!run) lines.push(run=[])
      run.push(i)
    }
    return {start,end,first,last,left,span,bottom,low,high,x,y,clamp,nearest,lines}
  }

  function create({data,chart,label,read,select,signal}) {
    const plot=chart.querySelector('#plot'),markers=chart.querySelector('#markers')
    const line=chart.querySelector('#line'),slider=chart.querySelector('#slider')
    const previous=document.getElementById('prev-sample'),next=document.getElementById('next-sample')
    const ranges=document.querySelectorAll('[data-range]')
    const {samples}=data
    let range='full',layout,locked,shown,raf
    const dots=data.points.filter(p=>p.sample!=null).map(p=>{
      const button=document.createElement('button')
      button.dataset.id=p.id
      button.dataset.index=p.sample
      const text=document.createElement('span')
      text.textContent=label(p)
      text.dataset.short=document.querySelector('nav [data-scene="'+p.group+'"] span').textContent
      button.setAttribute('aria-label',label(p))
      button.append(text)
      markers.append(button)
      return {button,i:p.sample}
    })
    function svg(name,attrs,parent=plot) {
      const el=document.createElementNS('http://www.w3.org/2000/svg',name)
      for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value)
      parent.append(el)
      return el
    }
    function move(index,preview=false) {
      shown=layout.clamp(index)
      const {x,y}=layout
      const {h}=samples[shown]
      line.hidden=h==null
      if (h!=null) {
        line.style.left=x(shown)+'px'
        line.style.setProperty('--marker-y',y(h)+'px')
      }
      for (const {button,i} of dots) button.setAttribute('aria-pressed',String(i===shown))
      slider.setAttribute('aria-valuenow',shown)
      previous.disabled=shown===layout.start
      next.disabled=shown===layout.end
      slider.setAttribute('aria-valuetext',read(shown,preview))
    }
    function draw() {
      const width=chart.clientWidth,height=chart.clientHeight
      layout=scale(data,range,width,height)
      const {start,end,first,last,left,span,bottom,low,high,x,y,lines}=layout
      slider.setAttribute('aria-valuemin',start)
      slider.setAttribute('aria-valuemax',end)
      if (!width || !height) return move(shown??locked)
      plot.replaceChildren()
      const gradient=svg('linearGradient',{id:'wash',x2:0,y2:1},svg('defs',{}))
      svg('stop',{offset:0,'stop-opacity':.34},gradient)
      svg('stop',{offset:1,'stop-opacity':.035},gradient)
      const ticks=height<145?2:4
      for (let n=0;n<=ticks;n++) {
        const h=low+(high-low)*n/ticks
        svg('path',{class:n?'grid':'base',d:'M'+left+' '+y(h)+'h'+span})
        svg('text',{x:left-7,y:y(h)+3,'text-anchor':'end'}).textContent=Number(h.toFixed(1))+(n===ticks?' m':'')
      }
      const tickStep=1000*Math.max(1,Math.ceil((last-first)/1000/Math.max(1,Math.floor(span/74))))
      const tick=(at,text,align='middle')=>{ svg('text',{x:at,y:bottom+17,'text-anchor':align}).textContent=text }
      tick(left,Number((first/1000).toFixed(2)))
      for (let s=Math.ceil(first/tickStep)*tickStep;s<last;s+=tickStep) {
        const dx=span*(s-first)/(last-first)
        if (dx>48 && span-dx>57) tick(left+dx,s/1000)
      }
      tick(width-2,(last/1000).toFixed(2)+' km','end')
      for (const run of lines) {
        const d='M'+run.map(i=>x(i)+','+y(samples[i].h)).join('L')
        svg('path',{d:d+'V'+bottom+'H'+x(run[0])+'Z',fill:'url(#wash)'})
        svg('path',{d,class:'curve',fill:'none'})
      }
      for (const {button,i} of dots) {
        button.hidden=i<start || i>end || samples[i].h==null
        if (button.hidden) continue
        const row=y(samples[i].h)
        button.style.left=x(i)+'px'
        button.style.top=row+'px'
        button.className=i===start?'first':i===end?'last':''
        svg('path',{class:'anchor',d:'M'+x(i)+' '+(row+4)+'V'+bottom})
      }
      move(shown??locked)
    }
    function extent(next) {
      range=next
      for (const b of ranges) b.setAttribute('aria-pressed',String(b.dataset.range===range))
      shown=locked
      draw()
    }
    function lock(i,reset=false) {
      locked=i
      if (!layout || reset || layout.clamp(i)!==i) extent('full')
      else move(i)
    }
    function position(event) {
      const button=event.target.closest('button[data-index]')
      return button?Number(button.dataset.index):layout.nearest(Math.floor(event.clientX)-chart.getBoundingClientRect().left)
    }
    const bind=(target,event,fn)=>target.addEventListener(event,fn,{signal})
    bind(previous,'click',()=>move(shown-1,true))
    bind(next,'click',()=>move(shown+1,true))
    for (const b of ranges) bind(b,'click',()=>extent(b.dataset.range))
    bind(chart,'pointermove',e=>{ if (e.pointerType!=='touch') move(position(e),true) })
    bind(chart,'pointerleave',()=>move(locked))
    bind(chart,'click',e=>select(position(e)))
    bind(slider,'keydown',e=>{
      const next={ArrowLeft:shown-1,ArrowRight:shown+1,ArrowUp:shown+1,ArrowDown:shown-1,
        Home:layout.start,End:layout.end,PageUp:shown+5,PageDown:shown-5}
      if (Object.hasOwn(next,e.key)) move(next[e.key],true)
      else if (e.key==='Enter' || e.key===' ') select(shown)
      else return
      e.preventDefault()
    })
    bind(slider,'blur',()=>move(locked))
    const observer=new ResizeObserver(()=>{
      cancelAnimationFrame(raf)
      raf=requestAnimationFrame(draw)
    })
    observer.observe(chart)
    signal.addEventListener('abort',()=>{ observer.disconnect(); cancelAnimationFrame(raf) },{once:true})
    return {lock,restore:()=>move(locked)}
  }
  if (typeof module!=='undefined') module.exports={scale}
  else window.PassProfile={create}
})()
