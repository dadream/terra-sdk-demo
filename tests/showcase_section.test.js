'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const {section} = require('../tools/showcase/section')
const Transect = require('../apps/site/showcase/transect/profile')

const dataset = 'globe-1234567890abcdef'
const ids = ['0536A8D06ADA4000','F4791B0A7AFCD59A','01D9265FFCB95660']
const coordinates = [[119.73133,40.0449],[119.75411,40.00967],[119.79384,39.9675]]
const points = ids.map((hotPointID,i)=>({hotPointID,center:coordinates[i]})).reverse()

test('Shanhaiguan observation arcs keep all three anchors once in the requested order',()=>{
  const plan = section({points},dataset,ids)
  assert.deepEqual(plan.segments.map(p=>p.count),[29,39])
  assert.equal(plan.samples.length,69)
  assert.deepEqual(plan.anchors.map(p=>p.index),[0,29,68])
  assert.deepEqual(plan.anchors.map(p=>plan.samples[p.index].coordinate),coordinates)
  assert.ok(Math.abs(plan.samples[29].s-4371.289049425031)<1e-6)
  assert.ok(Math.abs(plan.length-10154.392085340161)<1e-6)
  assert.equal(plan.samples.at(-1).s,plan.length)
  for (const [i,p] of plan.samples.entries()) {
    if (i) assert.ok(Math.abs(p.s-plan.samples[i-1].s-plan.segments[i<=29?0:1].step)<1e-6)
  }
  assert.equal(section({points},dataset,ids,20000).samples.length,3)
})

test('invalid anchors, steps and oversized plans are rejected before sampling',()=>{
  assert.throws(()=>section({points},dataset,[ids[0],'wrong']),/Missing anchor/)
  assert.throws(()=>section({points:[...points,points[0]]},dataset,ids),/Ambiguous/)
  assert.throws(()=>section({points},dataset,[ids[0],ids[0]]),/Invalid endpoints/)
  assert.throws(()=>section({points},dataset,ids,0),/positive step/)
  assert.throws(()=>section({points},dataset,ids,15),/501 samples/)
  assert.equal(Transect.plan([0,91],[0,0]),null)
  assert.equal(Transect.plan([0,0],[1,0],2.5),null)
})

test('section CLI accepts a custom step and only creates new files',t=>{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'terra-section-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const input = path.join(dir,'indexed.json'), output = path.join(dir,'plan.json')
  const raw = JSON.stringify({points})
  fs.writeFileSync(input,raw)
  const run = file=>spawnSync(process.execPath,[require.resolve('../tools/showcase/section'),
    input,file,dataset,...ids,'--step','1000'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
  const result = run(output)
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(JSON.parse(fs.readFileSync(output)).segments.map(p=>p.count),[4,6])
  assert.notEqual(run(input).status,0)
  assert.equal(fs.readFileSync(input,'utf8'),raw)
})
