'use strict'

const Transect = (() => {
  const RAD = Math.PI/180
  const RADIUS = 6371000
  const SPACING = 90

  // Sample the shorter great-circle arc, including both endpoints. The
  // horizontal step on the chart is distinct from the SDK's data spacing.
  function plan(a,b,count) {
    if (![a,b].every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
      Math.abs(p[0])<=180 && Math.abs(p[1])<=90)) return null
    function unit([x,y]) {
      return [Math.cos(y*RAD)*Math.cos(x*RAD), Math.cos(y*RAD)*Math.sin(x*RAD), Math.sin(y*RAD)]
    }
    const u = unit(a), v = unit(b)
    const angle = 2*Math.asin(Math.min(1,Math.hypot(...u.map((n,i)=>v[i]-n))/2))
    const length = angle*RADIUS
    if (!Number.isFinite(angle) || length<1 || Math.PI-angle<1e-7) return null
    // Offline sections can reserve an exact number of intervals for each arc.
    if (count===undefined) count = Math.min(128,Math.max(2,Math.ceil(length/SPACING)))
    else if (!Number.isInteger(count) || count<1 || count>500) return null
    const samples = []
    for (let i=0;i<=count;i++) {
      const t = i/count
      const [x,y,z] = u.map((n,j)=>n*Math.sin(angle*(1-t))+v[j]*Math.sin(angle*t))
      const coordinate = i===0 ? a : i===count ? b :
        [Math.atan2(y,x)/RAD, Math.atan2(z,Math.hypot(x,y))/RAD]
      samples.push({coordinate,s:length*t,h:null,spacing:null,limited:false})
    }
    return {length,step:length/count,samples}
  }

  function pick(hit) {
    if (hit?.source!=='rendered-surface' || hit.mode!=='globe') return null
    const [x,y] = hit.coordinate
    return Number.isFinite(x) && Number.isFinite(y) ? [x,y] : null
  }

  // Limit both outstanding work and total calls. A superseded batch must
  // never mutate the next profile, even if a pending request settles late.
  async function sample(viewer,profile,signal,progress) {
    let next = 0, completed = 0
    const points = profile.samples
    async function worker() {
      while (!signal.aborted && next<points.length) {
        const point = points[next++]
        let r
        try {
          r = await viewer.queryTerrain(point.coordinate,{
            signal,timeoutMs:8000,sampleSpacingMeters:SPACING
          })
        } catch {
          // A failed request leaves a gap. Other points may still be available.
        }
        if (signal.aborted) return
        if (r?.available && r.source==='cbdam-query' &&
            (r.status==='ready' || r.status==='limited') && Number.isFinite(r.heightMeters)) {
          point.h = r.heightMeters
          point.spacing = Number.isFinite(r.sampleSpacingMeters) ? r.sampleSpacingMeters : null
          point.limited = r.status==='limited'
        }
        progress(++completed)
      }
    }
    await Promise.all(Array.from({length:3},worker))
  }

  function summarize(points) {
    const runs = []
    let start = true, count = 0, min = null, max = null, limited = 0
    for (const p of points) {
      if (p.h==null) { start = true; continue }
      if (start) runs.push([])
      runs.at(-1).push(p)
      start = false
      count++
      if (p.limited) limited++
      if (!min || p.h<min.h) min = p
      if (!max || p.h>max.h) max = p
    }
    return {runs,count,min,max,limited}
  }

  return {plan,pick,sample,summarize}
})()

if (typeof module==='object') module.exports = Transect

// The map and chart both use indices into the same evenly spaced samples.
// No interpolation across unavailable heights, even for cursor readouts.
function createTransectPlot({chart,select,describe,distance,signal}) {
  const plot = chart.querySelector('svg'), guide = chart.querySelector('#guide'), dot = chart.querySelector('#dot')
  const prev = document.getElementById('prev'), next = document.getElementById('next')
  let profile, stats, x, y, left, span, hover, selected, locked = 0
  function svg(tag,attrs,parent=plot) {
    const node = document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [name,value] of Object.entries(attrs)) node.setAttribute(name,value)
    parent.append(node)
    return node
  }
  function cursor() {
    if (!profile) return
    const point = profile.samples[hover ?? locked]
    prev.disabled=!stats.count || locked===0
    next.disabled=!stats.count || locked===profile.samples.length-1
    chart.setAttribute('aria-valuenow',locked)
    chart.setAttribute('aria-valuetext',describe(profile.samples[locked]))
    select(point,describe(point))
    guide.hidden = !x || !stats.count
    dot.hidden = guide.hidden || point.h==null
    if (!guide.hidden) guide.style.left = x(point)+'px'
    if (!dot.hidden) {
      dot.style.left = guide.style.left
      dot.style.top = y(point.h)+'px'
    }
  }
  function paint() {
    plot.replaceChildren()
    const width = chart.clientWidth, bottom = chart.clientHeight-23
    x = null
    if (!profile || !stats.count || width<100 || bottom<25) return cursor()
    left = width<600?40:54
    span = width-left-34
    const low = Math.floor(stats.min.h), high = Math.ceil(stats.max.h)
    const range = Math.max(2,high-low)
    const center = (high+low)/2
    x = p=>left+span*p.s/profile.length
    y = h=>10+(bottom-15)*(.5-(h-center)/range)
    const fill = svg('linearGradient',{id:'earth',x1:0,y1:0,x2:0,y2:1},svg('defs',{}))
    for (const [offset,opacity] of [[0,.44],[1,.024]])
      svg('stop',{offset,'stop-color':'#80f4cd','stop-opacity':opacity},fill)
    const rows = bottom>=115 && range>=4 ? 4 : 2
    for (let i=0;i<=rows;i++) {
      const h = center+range*(i/rows-.5)
      svg('path',{d:'M'+left+' '+y(h)+'h'+span,stroke:'#daf8ed32','stroke-dasharray':'3 4'})
      svg('text',{x:left-9,y:y(h)+4,'text-anchor':'end'}).textContent = Math.round(h)
    }
    const cols = Math.max(1,Math.min(8,Math.floor(span/98)))
    for (let i=0;i<=cols;i++) {
      const col = left+i*span/cols
      svg('path',{d:'M'+col+' 7V'+bottom,stroke:'#daf8ed1e'})
      svg('text',{x:col+(i===cols?28:0),y:bottom+17,'text-anchor':i===cols?'end':'middle'})
        .textContent = i===0?'A · 0':distance(profile.length*i/cols)+(i===cols?' · B':'')
    }
    for (const run of stats.runs) {
      if (run.length===1) {
        svg('circle',{cx:x(run[0]),cy:y(run[0].h),r:3,fill:'#8df6d4'})
      } else {
        const d = 'M'+run.map(p=>x(p)+','+y(p.h)).join('L')
        svg('path',{d:d+'V'+bottom+'H'+x(run[0])+'Z',fill:'url(#earth)'})
        svg('path',{d,fill:'none',stroke:'#8df6d4','stroke-width':2.4,'stroke-linejoin':'round'})
      }
    }
    for (const [p,color] of [[profile.samples[0],'#8df6d4'],[profile.samples.at(-1),'#ffce84']]) {
      if (p.h!=null) svg('circle',{cx:x(p),cy:y(p.h),r:4,fill:color,stroke:'#081c20','stroke-width':2})
    }
    cursor()
  }
  function index(e) {
    const u = (e.clientX-chart.getBoundingClientRect().left-left)/span
    return Math.round(Math.max(0,Math.min(1,u))*(profile.samples.length-1))
  }
  chart.addEventListener('pointermove',e=>{
    if (!x || e.pointerType==='touch') return
    hover = index(e)
    cursor()
  },{signal})
  chart.addEventListener('pointerleave',()=>{hover=null;cursor()},{signal})
  chart.addEventListener('click',e=>{
    if (!x) return
    choose(index(e))
  },{signal})
  function choose(i) {
    if (!profile) return
    hover=null
    selected=true
    locked=Math.max(0,Math.min(profile.samples.length-1,i))
    cursor()
  }
  prev.addEventListener('click',()=>choose(locked-1),{signal})
  next.addEventListener('click',()=>choose(locked+1),{signal})
  chart.addEventListener('keydown',e=>{
    if (!x) return
    const last = profile.samples.length-1
    const next = {ArrowLeft:locked-1,ArrowRight:locked+1,ArrowUp:locked+1,ArrowDown:locked-1,Home:0,End:last}[e.key]
    if (!Number.isFinite(next)) return
    e.preventDefault()
    choose(next)
  },{signal})
  const observer = new ResizeObserver(paint)
  observer.observe(chart)
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  return (data,summary)=>{
    if (data!==profile) {
      selected=false
      hover=null
    }
    profile = data
    stats = summary
    // Subsequent chunks refine heights. Keep a manually chosen station.
    if (!selected) locked = stats.min ? data.samples.indexOf(stats.min) : 0
    chart.setAttribute('aria-valuemax',data.samples.length-1)
    paint()
  }
}
