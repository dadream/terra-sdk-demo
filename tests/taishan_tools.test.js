'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {runInNewContext} = require('node:vm')
const tools = path.resolve(__dirname,'../apps/site/showcase/taishan/tools')
const exporter = require(path.join(tools,'export'))
const dataset = 'globe-1234567890abcdef'
const ids = ['hongmen','zhongtianmen','kaishan','nantianmen','tianjie','yuhuangding']

function batch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'terra-taishan-'))
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}))
  const file = (...args)=>path.join(root,...args)
  function write(name,s) { fs.writeFileSync(file(name),s) }
  function read(name) { return JSON.parse(fs.readFileSync(file(name))) }
  const rows = fs.readFileSync(path.resolve(__dirname,'../docs/taishan_checkpoints.csv'),'utf8').trim().split('\n')
  const csv = (matches={})=>rows.map(line=>{
    const row = line.split(','), i=ids.indexOf(row[0])
    if (i<0) return line
    row.splice(4,13,'private-id','','','EPSG:4326',117,36+i*.001,'','photo-'+i,'main',
      matches[row[0]]?.distance_m,'',matches[row[0]]?'verified':'pending','private-note')
    return row.join(',')
  }).join('\n')
  const points = [0,0,...Array.from({length:10},(_,i)=>i+1)].map(i=>
    '<trkpt lat="'+(36+i*.0005)+'" lon="117"><ele>7000</ele></trkpt>').join('')
  const gpx = '<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'+points+'</trkseg></trk></gpx>'
  write('input.gpx',gpx)
  write('checkpoints.csv',csv())
  function prepare(out,expected) {
    const result = spawnSync('python3',['-B',path.join(tools,'prepare.py'),file('input.gpx'),
      file('checkpoints.csv'),file(out),...(out==='inspect'?[]:['--dataset',dataset])],{encoding:'utf8'})
    if (expected) {
      assert.notEqual(result.status,0)
      assert.match(result.stderr,expected)
    } else assert.equal(result.status,0,result.stderr)
  }
  const build = release=>exporter.run(file('work'),release)
  prepare('inspect')
  const review = read('inspect/review.json')
  return {prepare,build,review,write,read,file,csv,gpx}
}

test('Taishan preparation records duplicates, requires review and rejects gaps and misaligned stations',t=>{
  const {prepare,review,write,csv,gpx} = batch(t)
  assert.deepEqual(review.duplicates,[1])
  assert.ok(review.matches.kaishan.alternate)
  prepare('pending',/verified core/)
  write('checkpoints.csv',csv(review.matches).replace('EPSG:4326','EPSG:4490'))
  prepare('crs',/coordinate system/)
  write('checkpoints.csv',csv(review.matches).replace(',117,',',118,'))
  prepare('far',/waypoint offset/)
  write('input.gpx',gpx.replace('<ele>','<time>2026-12-01T10:30:00</time><ele>'))
  prepare('time',/timestamp/)
  write('input.gpx',gpx.replace('</trkseg>','</trkseg><trkseg/>'))
  prepare('gap',/one continuous/)
})

test('Taishan line simplification keeps a reversal even on a straight path',t=>{
  const {prepare,write,read,csv,gpx} = batch(t)
  write('input.gpx',gpx.replace('<trkpt lat="36.001"', '<trkpt lat="36.00025" lon="117"/><trkpt lat="36.001"'))
  write('checkpoints.csv',csv(Object.fromEntries(ids.map((id,i)=>[id,{distance_m:i?(i+.5)*111.195:0}]))))
  prepare('work')
  const {vertices} = read('work/plan.json')
  assert.ok(vertices.some((p,i)=>i && p[1]<vertices[i-1][1]))
})

test('Taishan plan survives interruption, verifies terrain and requires approvals bound to both inputs', async t=>{
  const {prepare,build,review,write,read,file,csv} = batch(t)
  write('checkpoints.csv',csv(review.matches))
  prepare('work')
  const plan = read('work/plan.json')
  assert.deepEqual(plan.vertices.map(p=>p[2]),plan.stations.map(p=>p.s))
  assert.deepEqual(plan.samples.at(-1).coordinate,plan.vertices.at(-1).slice(0,2))
  const sample = require(path.join(tools,'sample'))
  const before = process.env.TAISHAN_BATCH
  t.after(()=>{ if (before===undefined) delete process.env.TAISHAN_BATCH; else process.env.TAISHAN_BATCH=before })
  process.env.TAISHAN_BATCH = file('work')
  let attempt = 0, destroyed = 0
  const document = {body:{dataset:{glo90:dataset}},documentElement:{dataset:{}}}
  const context = {location:new URL('http://127.0.0.1/demo/globe/?terrain=glo90&imagery=none'),
    document,AbortSignal,performance:{getEntriesByName:()=>[{}]},
    window:{__terraProductDemo:{destroy(){ destroyed++ },viewer:{queryTerrain(p,opts) {
      assert.equal(opts.timeoutMs,10000)
      if (++attempt===3) throw Error('cancelled')
      return {source:'cbdam-query',status:'limited',available:true,heightMeters:(p[1]-36)*10000,
        sampleSpacingMeters:94,reasons:['source-level']}
    }}}}}
  const driver = {deadline:Date.now()+60000,evaluate:code=>runInNewContext(code,context)}
  document.body.dataset.glo90='globe-0000000000000000'
  await assert.rejects(sample(driver),/matching local/)
  assert.equal(attempt,0)
  document.body.dataset.glo90=dataset
  await assert.rejects(sample(driver),/cancelled/)
  assert.equal(read('work/samples.json').results.length,2)
  assert.throws(()=>build(false),/Incomplete/)
  await sample(driver)
  assert.equal(destroyed,3)
  assert.equal(attempt,plan.samples.length+1)
  const report = build(false)
  assert.equal(report.issues.length,plan.samples.length)
  assert.ok(Math.abs(report.coarse.full.gain-50)<1e-6)
  assert.ok(!fs.existsSync(file('work/route.json')))
  const approval = {version:'v1',credits:'Test data',planSHA256:report.planSHA256,
    samplesSHA256:report.samplesSHA256,rights:false,profile:true,alignment:true}
  write('work/approval.json',JSON.stringify(approval))
  assert.throws(()=>build(true),/Missing release approvals/)
  write('work/approval.json',JSON.stringify({...approval,rights:true}))
  build(true)
  const route = read('work/route.json')
  assert.ok(route.verified)
  assert.equal(route.profile.samples[0].h,0)
  assert.doesNotMatch(JSON.stringify(route),/private-|photo-|7000\b/)
  const results = read('work/samples.json').results
  results[2].source = 'reference-sphere'
  results[1].heightMeters = 999
  const preview = exporter.build(plan,results)
  assert.equal(preview.route.profile.samples[2].h,null)
  assert.equal(preview.route.profile.samples[1].h,999)
  assert.equal(preview.report.fine.full.gain,null)
  assert.throws(()=>exporter.build(plan,results,approval),/Missing terrain/)
  write('work/plan.json',JSON.stringify(plan))
  await assert.rejects(sample(driver),/different plan/)
  assert.throws(()=>build(true),/Plan changed/)
})
