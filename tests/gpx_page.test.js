'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const model=require('../apps/site/showcase/gpx/model')
const sample=require('../apps/site/showcase/gpx/sample.json')
const reference=require('../apps/site/showcase/ancient-trails/huihang.json')

test('sample contains only coordinates and elevations from two independent Huihang excerpts',()=>{
  const expected=[[283,474],[490,625]].map(([a,b])=>reference.points.slice(a,b).map(p=>p.slice(0,3)))
  assert.deepEqual(sample,expected)
  const {total,segments}=model.prepare(sample)
  const [a,b]=segments
  assert.equal(total,a.length+b.length)
  assert.equal(b.points[0].s,0)
  assert.ok(total>7500 && total<7700)
  assert.equal(model.sampling(a).samples.length,56)
})

test('invalid geographic coordinates fail, repeated positions collapse and no GPX heights are invented',()=>{
  for (const p of [[null,1],[181,0],[0,-91],[0,Infinity]]) {
    assert.throws(()=>model.prepare([[[0,1],p]]),/position/)
  }
  assert.throws(()=>model.prepare([[],[[1,1],[1,1]],[[2,3,4]]]),/empty/)
  const data=model.prepare([[[2,2]],[[0,0,4],[0,0,1],[1,1],[2,2,null],[0,0,0]],[[3,3],[3,5]]])
  assert.equal(data.skipped,1)
  const [first,second]=data.segments
  assert.deepEqual(first.points.map(p=>p.h),[4,null,null,0])
  assert.equal(first.missing,2)
  assert.equal(second.low,null)
  assert.equal(second.high,null)
  assert.equal(first.low,0)
  assert.equal(first.high,4)
  assert.equal(second.points[0].s,0)
  assert.ok(Math.abs(model.meters([179.99,0],[-179.99,0])-2223.9)<1)
})

test('sample measurements refer to original coordinates, even at missing heights',()=>{
  const [part]=model.prepare([[[100,35,1],[100,35.0005,null],[100,35.001,50]]]).segments
  const {samples}=model.sampling(part)
  assert.equal(samples.length,3)
  assert.equal(samples[1].record,null)
  for (const [i,p] of samples.entries()) assert.equal(p.coordinate,part.points[i].coordinate)
  samples[1].h=23
  assert.equal(part.points[1].h,null)
  assert.equal(model.sampling(part).samples[1].h,null)
})

test('local routes are framed for landscape and portrait, global tracks retain the SDK fit',()=>{
  const [part]=model.prepare(sample).segments
  const fallback={schema:'terra.view-state.v2',mode:'globe',target:{heightMeters:800}}
  const wide=model.frame(part,fallback,1280,548)
  const narrow=model.frame(part,fallback,390,576)
  assert.equal(wide.schema,fallback.schema)
  assert.ok(narrow.rangeMeters>wide.rangeMeters && narrow.headingDegrees>wide.headingDegrees)
  assert.deepEqual(narrow.target,wide.target)
  const [crossing]=model.prepare([[[179.9,0],[-179.9,0]]]).segments
  assert.equal(model.frame(crossing,fallback,1000,650),fallback)
})

test('long tracks have bounded sampling and projection independent of the full chart',()=>{
  const rows=Array.from({length:50000},(_,i)=>[118+i/100000,31+Math.sin(i*.006)/1000,30])
  const [part]=model.prepare([rows]).segments
  assert.equal(part.points.length,50000)
  const {samples}=model.sampling(part)
  assert.equal(samples.length,129)
  const display=model.simplify(part.points)
  assert.equal(display.length,1024)
  for (const points of [display,samples]) {
    assert.equal(points[0].s,0)
    assert.equal(points.at(-1).s,part.length)
    assert.ok(points.every((p,i)=>!i || p.s>points[i-1].s))
  }
  const playback=model.playback(display)
  assert.equal(playback(0),0)
  assert.equal(playback(1),part.length)
  assert.ok(playback(.25)<playback(.75))
  assert.ok(Math.abs(playback(.5)-part.length/2)<30)
  assert.throws(()=>model.prepare([rows,[[1,1]]]),/points/)
})

test('resuming GPX playback preserves the interrupted distance across sparse vertices and longitude wrap',()=>{
  const [part]=model.prepare([[[179.95,2,30],[-179.95,2,50],[-179.9,2]]]).segments
  const [a,b,c]=part.points
  const start=b.s/4
  const tail=model.remaining(part.points,start)
  assert.deepEqual(tail.slice(1),[b,c])
  assert.ok(Math.abs(tail[0].coordinate[0]-179.975)<1e-8)
  assert.equal(tail[0].h,35)
  assert.equal(model.playback(tail)(0),start)
  assert.equal(model.playback(tail)(1),part.length)
  assert.deepEqual(model.remaining(part.points,b.s),[b,c])
  assert.equal(model.remaining(part.points,(b.s+c.s)/2)[0].h,null)
  assert.equal(model.remaining(part.points,a.s),part.points)
})

test('unsupported XML is refused before parsing and unrelated extensions cannot masquerade as GPX points',()=>{
  const invalid={parseFromString(){ throw Error('unexpected') }}
  for (const text of ['<!DOCTYPE gpx>','<?xml-stylesheet?>','<!ENTITY hidden>'])
    assert.throws(()=>model.parse(text,invalid),/xml/)
  const ns='http://www.topografix.com/GPX/1/1'
  const elem=(localName,children=[],attrs={},namespaceURI=ns)=>({
    localName,children,namespaceURI,getAttribute:key=>attrs[key]??null
  })
  const trkpt=(lon,lat,h)=>elem('trkpt',h==null?[]:[{...elem('ele'),textContent:h}],{lon,lat})
  const rows=[trkpt('100','30','-5.25'),elem('trkpt',[],{},'other'),trkpt('100.01','30','')]
  const root=elem('gpx',[elem('wpt'),elem('extensions',[elem('trk')]),elem('trk',[elem('trkseg',rows)])])
  const parser={parseFromString:()=>({documentElement:root,querySelector:()=>null})}
  const {segments}=model.parse('',parser)
  assert.equal(segments.length,1)
  assert.deepEqual(segments[0].points.map(p=>p.h),[-5.25,null])
  rows.push(trkpt('','30','0'))
  assert.throws(()=>model.parse('',parser),/position/)
  root.namespaceURI='urn:other'
  assert.throws(()=>model.parse('',parser),/xml/)
})
