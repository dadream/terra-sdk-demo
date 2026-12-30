'use strict'

// The plot keeps its full horizontal extent while zooming the globe.
// Interactive labels are real buttons, separate from the SVG hit surface.
function createTrailProfile({chart,data,trail,label,select,preview,drawOverlay}) {
  const plot = chart.querySelector('svg'), markers = chart.querySelector('#markers')
  const line = chart.querySelector('#line')
  let section = data.sections[0]
  const samples = data.profile.samples
  const heights = samples.map(p=>p.h).filter(Number.isFinite)
  const low = heights.length ? Math.floor(Math.min(...heights)/100)*100 : 0
  const high = Math.max(low+100,heights.length ? Math.ceil(Math.max(...heights)/100)*100 : 100)
  let left,span,cursor,cursorHeight,y
  const x = s=>left + span*s/trail.length
  function svg(name,attributes,parent=plot) {
    const el = document.createElementNS('http://www.w3.org/2000/svg',name)
    for (const [key,value] of Object.entries(attributes)) el.setAttribute(key,value)
    parent.append(el)
    return el
  }
  const dots = data.stations.map(station=>{
    const button = document.createElement('button')
    button.className = 'marker'
    button.dataset.id = station.id
    button.title = label(station.id)
    button.setAttribute('aria-label',button.title)
    const text = document.createElement('span')
    text.textContent = button.title
    button.append(text)
    button.onclick = ()=>select(station)
    markers.append(button)
    return {button,text,station}
  })
  function move(s,h) {
    cursor = s
    cursorHeight = h
    line.hidden = s==null
    if (!line.hidden) {
      line.style.left = x(s)+'px'
      if (y && Number.isFinite(h)) line.style.setProperty('--elevation-y',y(h)+'px')
    }
  }
  function draw() {
    const width = chart.clientWidth, bottom = chart.clientHeight-23
    if (bottom<=22 || width<100) return
    left = width<600?35:48
    span = width-left-34
    y = h=>bottom-(h-low)*(bottom-22)/(high-low)
    plot.replaceChildren()
    const fill = svg('linearGradient',{id:'slope',x1:0,y1:0,x2:0,y2:1},svg('defs',{}))
    for (const [offset,opacity] of [[0,.36],[1,.02]])
      svg('stop',{offset,'stop-color':'#83f3ca','stop-opacity':opacity},fill)
    const count = bottom<110?2:4
    for (let i=0;i<=count;i++) {
      const h = low+(high-low)*i/count, row = y(h)
      svg('path',{class:i?'grid-line':'baseline',d:'M'+left+' '+row+'h'+span,stroke:'#b7ebdd32','stroke-dasharray':i?'3 5':'none'})
      svg('text',{x:left-8,y:row+4,'text-anchor':'end'}).textContent = Math.round(h)
    }
    const step = Math.max(1,Math.ceil(trail.length/1000/Math.max(1,Math.floor(span/90))))*1000
    for (let s=0;s<trail.length-step*.55;s+=step)
      svg('text',{x:x(s),y:bottom+18,'text-anchor':'middle'}).textContent = s/1000
    svg('text',{x:width-2,y:bottom+18,'text-anchor':'end'}).textContent = (trail.length/1000).toFixed(2)+' km'
    if (section) {
      const a = x(section.startS), b = x(section.endS)
      svg('rect',{class:'section-band',x:a,width:b-a,y:10,height:bottom-10,fill:'#ffb85821'})
      for (const col of [a,b])
        svg('path',{class:'section-edge',d:'M'+col+' 10V'+bottom,stroke:'#ffbf7280','stroke-dasharray':'3 3'})
    }
    let run = []
    function flush() {
      if (!run.length) return
      const d = 'M'+run.map(p=>x(p.s)+','+y(p.h)).join('L')
      svg('path',{d:d+'V'+bottom+'H'+x(run[0].s)+'Z',fill:'url(#slope)'})
      svg('path',{class:'elevation-line',d,fill:'none',stroke:'#83f3ca','stroke-width':2.5,'stroke-linejoin':'round'})
      run = []
    }
    for (const sample of samples) {
      if (sample.h==null) flush()
      else run.push(sample)
    }
    flush()
    // Prioritise endpoints, then keep only names that fit on this screen.
    const used = [], positions = dots.map(({station})=>{
      const h = trail.at(station.s).h
      return {x:x(station.s),y:h==null?bottom:y(h)}
    })
    for (const {button,text,station} of [dots[0],dots.at(-1),...dots.slice(1,-1)]) {
      const sx = x(station.s), h = trail.at(station.s).h
      button.style.left = sx+'px'
      button.style.top = (h==null ? bottom : y(h))+'px'
      text.hidden = false
      const w = text.offsetWidth
      const start = Math.min(width-w,Math.max(left,sx-w/2))
      text.style.left = (12+start-sx)+'px'
      const neighbours = positions.filter(p=>p.x>start-7 && p.x<start+w+7)
      const top = Math.min(...neighbours.map(p=>p.y))
      text.style.bottom = (24+(h==null?bottom:y(h))-top)+'px'
      text.hidden = used.some(([a,b])=>start+w+6>a && start<b+6)
      if (!text.hidden) used.push([start,start+w])
    }
    drawOverlay?.({x,y,left,span,svg})
    move(cursor,cursorHeight)
  }
  function position(event) {
    const rect = chart.getBoundingClientRect()
    // Pointer moves can carry fractional pixels while clicks report integers.
    return Math.min(1,Math.max(0,(Math.floor(event.clientX)-rect.left-left)/span))*trail.length
  }
  chart.onpointermove = e=>{
    if (e.pointerType!=='touch') preview(dots.find(d=>d.button.contains(e.target))?.station.s ?? position(e))
  }
  chart.onpointerleave = ()=>preview()
  chart.onclick = e=>{
    if (!e.target.closest('button')) select({s:position(e)})
  }
  // Redraw after grid reflow. Moving the labels from inside the observer can
  // change scrollbars during a desktop-to-mobile transition.
  let resize
  const observer = new ResizeObserver(()=>{
    cancelAnimationFrame(resize)
    resize=requestAnimationFrame(draw)
  })
  observer.observe(chart)

  draw()
  return {move,redraw:draw,highlight(part){ section=part; draw() },destroy(){
    observer.disconnect()
    cancelAnimationFrame(resize)
    chart.onpointermove = chart.onpointerleave = chart.onclick = null
    markers.replaceChildren()
  }}
}
