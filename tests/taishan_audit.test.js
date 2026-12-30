'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const script = require.resolve('../apps/site/showcase/taishan/tools/audit_landmarks')
const {audit,assess} = require(script)

// Synthetic service results around the public route. No API or raw batch required.
function batch() {
  const points = ['关帝庙','中天门','十八盘','南天门','天街','玉皇顶'].map((name,i)=>({
    name,hotPointID:String(i),countyCode:'156370902',typeCode:'180400',typeName:'风景名胜',
    lonlat:i===1 ? '117.10847,36.238699' : '117.0983465,36.2555248'
  }))
  const compare = points.map(({name})=>({name,keyWord:'山东省泰安市泰山风景名胜区'+name,
    status:'0',lon:'117.1',lat:'36.25',level:'兴趣点',score:90}))
  const short = points.map(({name,lonlat})=>({name,keyWord:'山东省泰安市'+name,status:'0',
    lon:lonlat.split(',')[0],lat:lonlat.split(',')[1],level:'兴趣点',score:100}))
  return {category:[{status:1000,points}],compare,short}
}

test('audit retains the fixed six trail markers and compares each service independently',()=>{
  const input = batch()
  input.short[3].lon = '117.103'
  input.short.reverse()
  const original = structuredClone(input)
  const {rows,translation,summary} = audit(input)
  assert.deepEqual(input,original)
  assert.deepEqual(rows.map(p=>p.name),['关帝庙','中天门','十八盘','南天门','天街','玉皇顶'])
  const midway = rows[1].category[0]
  assert.deepEqual(rows[1].reference,[117.10837,36.238799])
  assert.deepEqual(midway.coordinate,[117.10847,36.238699])
  assert.ok(Math.abs(midway.eastM-8.99)<0.02 && Math.abs(midway.northM+11.10)<0.02)
  assert.ok(Math.abs(midway.distanceM-14.28)<0.02)
  assert.equal(rows[3].category[0].distanceM,0)
  assert.ok(rows[3].short.distanceM>400)
  assert.equal(rows[3].compare.coincident.length,5)
  assert.equal(summary.compare.count,6)
  assert.deepEqual(translation.groups,['zhongtianmen','nantianmen'])
  for (const i of [0,2,4,5]) assert.ok(rows[i].exclusion && !rows[i].categoryEligible)
  assert.equal(translation.recommendation,'retain-original')
  assert.equal(translation.proposedShiftM,null)
  assert.ok(translation.failures.includes('insufficient-independent-groups'))
  assert.ok(translation.failures.includes('limited-spatial-coverage'))
})

test('deduplicate IDs, exclude ambiguous or misclassified features and preserve geocoder misses',()=>{
  const input = batch(), points = input.category[0].points
  points.push({...points[1]},{...points[1],hotPointID:'other',countyCode:'156370911'})
  assert.equal(audit(input).rows[1].category.length,1)
  points.push({...points[1],hotPointID:'another',lonlat:'117.10837,36.238799'})
  points[3].typeCode = '260203'
  input.short[0] = {name:'关帝庙',status:'1'}
  const {rows,translation,summary} = audit(input)
  assert.equal(rows[1].category.length,2)
  assert.deepEqual(translation.groups,[])
  assert.equal(translation.medianOffsetM,null)
  assert.equal(summary.short.count,5)
  assert.equal(rows[0].short.distanceM,undefined)
  points.push({...points[3],lonlat:'117,36'})
  assert.throws(()=>audit(input),/Conflicting/)
  points.pop()
  points[0].lonlat = ',36'
  assert.throws(()=>audit(input),/coordinate/)
})

test('only a coherent held-out improvement across distributed controls warrants review, never automatic shifting',()=>{
  const extent = [117,36.2,117.15,36.3]
  const controls = [[117,36.2],[117,36.3],[117.15,36.3],[117.15,36.2]]
    .map((reference,group)=>({reference,group,eastM:40,northM:-30}))
  const proposed = assess(controls,extent)
  assert.equal(proposed.recommendation,'review-translation')
  assert.equal(proposed.applied,false)
  assert.deepEqual(proposed.proposedShiftM,{east:-40,north:30})
  assert.equal(proposed.before.medianM,50)
  assert.equal(proposed.after.maxM,0)
  assert.throws(()=>assess([...controls,controls[0]],extent),/group/)
  const local = controls.map(p=>({...p,reference:[117.1,36.23]}))
  assert.ok(assess(local,extent).failures.includes('limited-spatial-coverage'))
  const small = controls.map(p=>({...p,eastM:1,northM:-2}))
  assert.ok(assess(small,extent).failures.includes('no-material-bias'))
  controls[2].eastM = -40
  assert.ok(assess(controls,extent).failures.includes('inconsistent-held-out-errors'))
})

test('CLI resolves route assets outside the working directory and cannot overwrite a batch file',t=>{
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'taishan-audit-'))
  t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}))
  const input = batch()
  for (const [name,rows] of Object.entries(input))
    fs.writeFileSync(path.join(cwd,name+'.json'),JSON.stringify(rows))
  const run = name=>spawnSync(process.execPath,[script,'.',name],{cwd,encoding:'utf8'})
  const result = run('report.json')
  assert.equal(result.status,0,result.stderr)
  const read = name=>JSON.parse(fs.readFileSync(path.join(cwd,name),'utf8'))
  assert.deepEqual(read('report.json'),audit(input))
  assert.notEqual(run('category.json').status,0)
  assert.deepEqual(read('category.json'),input.category)
})
