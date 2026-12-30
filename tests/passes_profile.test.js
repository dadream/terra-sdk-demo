'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {scale}=require('../apps/site/showcase/passes/profile')
const {load}=require('../apps/site/showcase/passes/model')
const raw=require('../apps/site/showcase/passes/shanhaiguan.json')

test('the section uses true horizontal distances for all three views and the sample nearest each pointer',()=>{
  const data=load(raw)
  for (const width of [302,370,1210]) {
    for (const [range,start,end] of [['full',0,68],['slope',0,29],['plain',29,68]]) {
      const view=scale(data,range,width,118)
      const {first,last,x,nearest,left,span,clamp}=view
      assert.deepEqual([view.start,view.end],[start,end])
      assert.equal(clamp(-1),start)
      assert.equal(clamp(100),end)
      assert.equal(nearest(0),start)
      assert.equal(nearest(width),end)
      assert.equal(first,data.samples[start].s)
      assert.equal(last,data.samples[end].s)
      for (let i=start;i<=end;i++) {
        assert.ok(Math.abs((x(i)-left)/span-(data.samples[i].s-first)/(last-first))<1e-12)
        assert.equal(nearest(x(i)),i)
        if (i>start) {
          const mid=(x(i-1)+x(i))/2
          assert.equal(nearest(mid-.001),i-1)
          assert.equal(nearest(mid+.001),i)
        }
      }
    }
  }
})

test('the lowland scale resolves the coastline without clipping the pass, and the joint is shared',()=>{
  const data=load(raw)
  const full=scale(data,'full',1000,150)
  const plain=scale(data,'plain',1000,150)
  const slope=scale(data,'slope',1000,150)
  assert.equal(plain.start,slope.end)
  assert.equal(plain.first,slope.last)
  assert.equal(plain.first,data.samples[29].s)
  assert.ok(plain.high<full.high/10)
  assert.ok(plain.y(5)-plain.y(10)>10*(full.y(5)-full.y(10)))
  for (const view of [full,plain,slope]) {
    for (const i of view.lines.flat())
      assert.ok(view.y(data.samples[i].h)>=25 && view.y(data.samples[i].h)<=view.bottom)
  }
})

test('missing heights leave gaps without moving samples or extending the terrain to zero',()=>{
  const data=load(raw)
  const before=scale(data,'full',800,170)
  for (const i of [0,13,14,29,68]) data.samples[i].h=null
  const after=scale(data,'full',800,170)
  assert.deepEqual(after.lines.map(line=>[line[0],line.at(-1)]),[[1,12],[15,28],[30,67]])
  for (const [i] of data.samples.entries()) assert.equal(before.x(i),after.x(i))
  for (const p of data.samples) p.h=null
  const empty=scale(data,'plain',390,100)
  assert.deepEqual(empty.lines,[])
  assert.ok(Number.isFinite(empty.y(0)))
})
