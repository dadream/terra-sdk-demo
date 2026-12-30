'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {load}=require('../apps/site/showcase/ancient-trails/model')
const snapshot=require('../apps/site/showcase/ancient-trails/huihang.json')

test('Huihang uses the full modern GPX and one distance axis for all four chapters',()=>{
  const t=load(snapshot)
  assert.equal(t.points.length,674)
  assert.equal(t.length,15568.05)
  assert.equal(t.peak,11000.49)
  assert.equal(t.at(t.peak).h,1087.08)
  const parts=t.sections.slice(1)
  assert.deepEqual(parts.map(p=>p.id),['valley','turn','climb','descent'])
  assert.equal(parts[0].startS,0)
  assert.equal(parts.at(-1).endS,t.length)
  for (let i=1;i<parts.length;i++) assert.equal(parts[i-1].endS,parts[i].startS)
  assert.equal(Math.round(parts[2].rise),434)
  assert.equal(Math.round(parts[3].rise),-423)
  for (const [lon,lat,h,s] of t.points) {
    assert.deepEqual(t.at(s).coordinate,[lon,lat])
    assert.equal(t.at(s).h,h)
  }
  const a=t.points[0],b=t.points[1]
  assert.equal(t.at(b[3]/2).h,(a[2]+b[2])/2)
  assert.equal(t.at(-1).s,0)
  assert.equal(t.at(t.length+1).s,t.length)
  assert.throws(()=>t.at(NaN))
})

test('expanded GPX rectangles retain distinct reference points and reviewed village affiliations',()=>{
  const t=load(snapshot)
  assert.deepEqual([0,1,2,3].map(k=>t.within(k).length),[21,36,63,87])
  const two=t.within(2)
  assert.equal(two.filter(p=>p.county==='绩溪县').length,49)
  assert.equal(two.filter(p=>p.county==='临安区').length,14)
  assert.equal(two.filter(p=>p.offset<=100).length,11)
  const place=name=>t.places.find(p=>p.name===name)
  assert.deepEqual(t.places.filter(p=>p.name==='永来村').map(p=>p.county),['绩溪县'])
  assert.equal(place('浙基田').kind,'自然村')
  assert.equal(place('浙基田').offset,109)
  assert.equal(place('浙川村').kind,'行政村')
  assert.equal(place('方家湾村').town,'荆州乡')
  assert.equal(place('方家湾村').box,3)
  assert.equal(place('下雪堂').s,9090.68)
  assert.equal(place('上雪堂').s,9991.46)
  assert.ok(!t.stations.some(p=>p.name==='浙基田'))
  assert.ok(t.stations.every((p,i)=>i===0 || p.s>t.stations[i-1].s))
  for (const p of t.places) {
    const x=t.at(p.s).coordinate
    assert.ok(Math.abs(Math.hypot((p.lon-x[0])*96360,(p.lat-x[1])*110850)-p.offset)<4)
  }
})

test('the site build rejects inconsistent heights, gaps, missing landmarks and duplicate references',()=>{
  for (const change of [
    d=>{d.points[5][2]=null}, d=>{d.points[24][3]+=500}, d=>d.points.splice(3,12),
    d=>{d.places[0].offset+=1000}, d=>{d.places[1].id=d.places[0].id},
    d=>{d.places[2].box=4}, d=>{d.places=d.places.filter(p=>p.name!=='下雪堂')},
    d=>{d.places[1].s=Infinity},d=>{d.attribution=''}
  ]) {
    const d=structuredClone(snapshot)
    change(d)
    assert.throws(()=>load(d),/Invalid Huihang/)
  }
})
