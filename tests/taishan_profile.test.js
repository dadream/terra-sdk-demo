'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {create} = require('../apps/site/showcase/taishan/route')
const {load} = require('../apps/site/showcase/ancient-trails/model')
const fixture = require('./fixtures/taishan.json')
const source = readFileSync(require.resolve('../apps/site/showcase/taishan/profile'),'utf8')

class Element {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.dataset = {}
    this.attributes = {}
    this.style = {setProperty(name,value){ this[name]=value }, removeProperty(name){ delete this[name] }}
  }
  append(child) { child.parent = this; this.children.push(child) }
  replaceChildren() { this.children = [] }
  setAttribute(k,v) { this.attributes[k] = String(v) }
  get offsetWidth() { return this.hidden ? 0 : this.textContent.length*12 }
  closest(tag) { return this.tag===tag ? this : this.parent?.closest(tag) }
  contains(child) { return child===this || !!child?.parent && this.contains(child.parent) }
  all(tag) {
    return [this,...this.children.flatMap(c=>c.all(tag))].filter(el=>el.tag===tag)
  }
}

function setup(data=fixture,trail=create(data)) {
  const frames = new Map(), chart = new Element('div'), plot = new Element('svg')
  const markers = new Element('div'), line = new Element('i')
  let observer, next=0
  Object.assign(chart,{
    clientWidth:1100,clientHeight:160,
    getBoundingClientRect:()=>({left:17.5}),
    querySelector:selector=>({svg:plot,'#plot':plot,'#markers':markers,'#line':line})[selector]
  })
  const createProfile = runInNewContext(source+'\ncreateTrailProfile',{
    document:{createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)},
    requestAnimationFrame(fn) { frames.set(++next,fn); return next },
    cancelAnimationFrame(id) { frames.delete(id) },
    ResizeObserver:class {
      constructor(fn) { this.resize=fn }
      observe(el) { assert.equal(el,chart); observer=this }
      disconnect() { observer=null }
    }
  })
  const hovered = [], selected = []
  const profile = createProfile({chart,data,trail,
    label:id=>data.stations.find(s=>s.id===id).name || id,
    select:item=>selected.push(item), preview:s=>hovered.push(s)})
  function resize(width) { chart.clientWidth=width; observer?.resize() }
  function paint() {
    const callbacks = [...frames.values()]
    frames.clear()
    for (const fn of callbacks) fn()
  }
  // Derive the horizontal scale from the actual endpoint buttons, including
  // after the chart changes its axis margins at a responsive breakpoint.
  function x(s) {
    const left = parseFloat(markers.children[0].style.left)
    return left+(parseFloat(markers.children.at(-1).style.left)-left)*s/trail.length
  }
  const band = ({startS,endS})=>plot.all('rect').some(({attributes:a})=>
    Math.abs(+a.x-x(startS))<.1 && Math.abs(+a.width-(x(endS)-x(startS)))<.1)
  return {chart,plot,markers,line,profile,trail,selected,hovered,frames,resize,paint,x,band}
}

test('trail hover and click agree on fractional pixels, clamp at endpoints and ignore touch hover',()=>{
  const {chart,plot,trail,hovered,selected,x} = setup()
  const event = {target:plot,pointerType:'mouse',clientX:375.85}
  chart.onpointermove(event)
  assert.equal(selected.length,0)
  chart.onclick({...event,clientX:375})
  assert.equal(selected[0].s,hovered[0])
  assert.ok(Math.abs(x(hovered[0])+chart.getBoundingClientRect().left-375)<.01)
  chart.onpointermove({...event,pointerType:'touch'})
  assert.equal(hovered.length,1)
  chart.onpointerleave()
  assert.equal(hovered.at(-1),undefined)
  for (const clientX of [-10,chart.clientWidth+100]) chart.onclick({...event,clientX})
  assert.deepEqual(selected.slice(1).map(p=>p.s),[0,trail.length])
})

test('station text targets the exact station and its click does not also select a plot position',()=>{
  const {chart,markers,hovered,selected} = setup()
  const station = fixture.stations[1]
  const button = markers.children.find(b=>b.dataset.id===station.id)
  assert.equal(button.tag,'button')
  assert.equal(button.attributes['aria-label'],station.id)
  const event = {target:button.children[0],pointerType:'mouse',clientX:0}
  chart.onpointermove(event)
  button.onclick(event)
  chart.onclick(event)
  assert.deepEqual(hovered,[station.s])
  assert.deepEqual(selected,[station])
})

test('resize keeps the cursor on the selected station, then teardown cancels reflow',()=>{
  const {chart,markers,profile,trail,line,resize,paint,frames,x,band} = setup()
  const section = fixture.sections[0]
  const station = markers.children.find(b=>b.dataset.id==='kaishan')
  assert.ok(band(section))
  profile.move(0)
  assert.equal(line.hidden,false)
  profile.move(section.startS,trail.at(section.startS).h)
  assert.equal(line.style['--elevation-y'],station.style.top)
  const top = station.style.top
  const before = x(section.startS)
  resize(700)
  chart.clientHeight=116
  resize(340)
  assert.equal(frames.size,1)
  paint()
  assert.ok(x(section.startS)<before)
  assert.equal(parseFloat(line.style.left),x(section.startS))
  assert.notEqual(station.style.top,top)
  assert.equal(line.style['--elevation-y'],station.style.top)
  assert.ok(band(section))
  for (const b of [markers.children[0],markers.children.at(-1)]) assert.ok(!b.children[0].hidden)
  profile.move()
  assert.equal(line.hidden,true)
  resize(660)
  profile.destroy()
  resize(750)
  assert.equal(frames.size,0)
  assert.equal(markers.children.length,0)
  for (const event of ['onpointermove','onpointerleave','onclick']) assert.equal(chart[event],null)
})

test('an unavailable elevation breaks the profile curve on both sides of the gap',()=>{
  const data = structuredClone(fixture)
  const missing = data.profile.samples.find(p=>p.s===2000)
  Object.assign(missing,{h:null,status:'unavailable',spacing:null})
  const {plot,x} = setup(data)
  // Read the horizontal runs of the polyline, ignoring ticks and area closures.
  const runs = plot.all('path').flatMap(p=>p.attributes.d.split('M').slice(1))
    .map(d=>[...('M'+d).matchAll(/[ML]([\d.]+)[ ,]/g)].map(m=>Number(m[1])))
    .filter(xs=>xs.length>1)
  const gap = x(missing.s)
  assert.ok(runs.some(xs=>xs.at(-1)<gap))
  assert.ok(runs.some(xs=>xs[0]>gap))
  assert.ok(!runs.some(xs=>xs[0]<=gap && xs.at(-1)>=gap))
})

test('Huihang starts without a band, can switch chapters and returns the original village on click',()=>{
  const trail = load(require('../apps/site/showcase/ancient-trails/huihang.json'))
  const {markers,selected,profile,band,line,x} = setup({...trail,sections:[]},trail)
  const climb = trail.sections.find(s=>s.id==='climb')
  const descent = trail.sections.find(s=>s.id==='descent')
  assert.ok(!band(climb))
  profile.move(trail.peak)
  profile.highlight(climb)
  assert.ok(band(climb))
  assert.equal(parseFloat(line.style.left),x(trail.peak))
  profile.highlight(descent)
  assert.ok(!band(climb) && band(descent))
  profile.highlight(null)
  assert.ok(!band(descent))
  const village = trail.stations.find(s=>s.name==='下雪堂')
  markers.children.find(b=>b.dataset.id===village.id).onclick()
  assert.equal(selected[0],village)
})
