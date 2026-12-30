'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {runInNewContext} = require('node:vm')
const sample = require('../tools/showcase/sample')
const dataset = 'globe-1234567890abcdef'
const plan = {dataset,samples:[{coordinate:[119.73,40.04]},{coordinate:[119.75,40]}]}
const measured = {source:'cbdam-query',available:true,status:'limited',heightMeters:0,
  reasons:['source-level'],sampleSpacingMeters:152.87,requestedSampleSpacingMeters:90}
const missing = {source:'cbdam-query',available:false,status:'unavailable',heightMeters:null,
  reasons:['no-data'],sampleSpacingMeters:null,requestedSampleSpacingMeters:90}

function batch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'terra-showcase-sample-'))
  const previous = process.env.SHOWCASE_BATCH
  process.env.SHOWCASE_BATCH = root
  t.after(()=>{
    if (previous===undefined) delete process.env.SHOWCASE_BATCH
    else process.env.SHOWCASE_BATCH = previous
    fs.rmSync(root,{recursive:true,force:true})
  })
  const write = (name,value)=>fs.writeFileSync(path.join(root,name+'.json'),JSON.stringify(value))
  const output = path.join(root,'samples.json')
  write('plan',plan)
  const calls = []
  const context = {
    document:{body:{dataset:{glo90:dataset}},documentElement:{dataset:{}}},
    location:new URL('http://127.0.0.1:18766/demo/globe/?terrain=glo90&imagery=none'),
    performance:{getEntriesByName:url=>url==='http://127.0.0.1:18766/terra/v1/datasets/'+dataset+'/manifest'?[{}]:[]},
    window:{__terraProductDemo:{
      viewer:{queryTerrain(xy,options) {
        assert.equal(options.sampleSpacingMeters,90)
        assert.equal(options.timeoutMs,10000)
        calls.push([...xy])
        return context.next
      }},
      destroy(){context.destroyed++}
    }},
    AbortSignal,destroyed:0,next:measured
  }
  const run = ()=>sample({deadline:Date.now()+60000,evaluate:code=>runInNewContext(code,context)})
  return {run,write,context,calls,output,read:()=>JSON.parse(fs.readFileSync(output))}
}

test('the shared driver validates the entire batch before a browser sees coordinates',async t=>{
  const {run,write,context,output} = batch(t)
  for (const invalid of [null,{dataset,samples:[]},{dataset,samples:Array(502).fill(plan.samples[0])},
    {...plan,dataset:[dataset]},{...plan,dataset:'other'}]) {
    write('plan',invalid)
    await assert.rejects(run(),/sampling plan/)
  }
  for (const coordinate of [null,[0],[0,0,1],[181,0],[0,-91],['1',2]]) {
    write('plan',{dataset,samples:[plan.samples[0],{coordinate}]})
    await assert.rejects(run(),/Invalid coordinate at sample 1/)
  }
  assert.equal(context.destroyed,0)
  assert.equal(fs.existsSync(output),false)
  delete process.env.SHOWCASE_BATCH
  await assert.rejects(run(),/SHOWCASE_BATCH/)
})

test('the driver requires the local workbench, matching dataset and actual manifest',async t=>{
  const {run,context,calls} = batch(t)
  context.location.hostname = 'example.org'
  await assert.rejects(run(),/matching local/)
  context.location.hostname = '127.0.0.1'
  context.document.body.dataset.glo90 = 'globe-0000000000000000'
  await assert.rejects(run(),/matching local/)
  context.document.body.dataset.glo90 = dataset
  context.performance.getEntriesByName = ()=>[]
  await assert.rejects(run(),/matching local/)
  assert.deepEqual(calls,[])
  assert.equal(context.destroyed,3)
})

test('SRTM needs an explicit terrain selection and its own matching workbench manifest',async t=>{
  const {run,context,write,calls}=batch(t)
  write('plan',{...plan,terrain:'other'})
  await assert.rejects(run(),/sampling plan/)
  write('plan',{...plan,terrain:'srtm'})
  await assert.rejects(run(),/matching local/)
  context.location.search='?terrain=srtm&imagery=none'
  await assert.rejects(run(),/matching local/)
  assert.deepEqual(calls,[])
  context.document.body.dataset.srtm=dataset
  await run()
  assert.deepEqual(calls,plan.samples.map(s=>s.coordinate))
})

test('a transient failure retries only that point, preserving valid zeros and explicit gaps',async t=>{
  const {run,context,calls,read} = batch(t)
  const viewer = context.window.__terraProductDemo.viewer
  const query = viewer.queryTerrain
  viewer.queryTerrain = (...args)=>{
    const result = query(...args)
    return calls.length===2 ? {...missing,reasons:['request-failed']} : result
  }
  await assert.rejects(run(),/request failed/)
  assert.deepEqual(read().results,[measured])
  context.next = {...measured,heightMeters:null}
  await assert.rejects(run(),/Invalid terrain result/)
  assert.deepEqual(read().results,[measured])
  context.next = missing
  await run()
  await run()
  const [a,b] = plan.samples.map(p=>p.coordinate)
  assert.deepEqual(calls,[a,b,b,b])
  assert.deepEqual(read().results,[measured,missing])
  assert.equal(context.destroyed,4)
  assert.equal(context.document.documentElement.dataset.terraStatus,'passed')
})

test('a one-point plan works and malformed checkpoints cannot be passed off as complete',async t=>{
  const {run,context,calls,write,read} = batch(t)
  write('plan',{dataset,samples:[plan.samples[0]]})
  await run()
  const saved = read()
  assert.deepEqual(saved.results,[measured])
  for (const results of [null,{},[measured,measured],[null],[{...measured,sampleSpacingMeters:0}],
    [{...measured,requestedSampleSpacingMeters:100}],[{...missing,reasons:['request-failed']}]]) {
    write('samples',{...saved,results})
    await assert.rejects(run(),/Cannot resume|Invalid terrain result|request failed/)
    assert.deepEqual(read().results,results)
  }
  write('samples',saved)
  write('plan',plan)
  await assert.rejects(run(),/different plan/)
  assert.equal(context.destroyed,1)
  assert.equal(calls.length,1)
})
