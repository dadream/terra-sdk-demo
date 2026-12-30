'use strict'

// scripts/run_chromium_evidence.js --input-driver tests/ancient_trails_perf_driver.js
// Both builds use the same desktop viewport and a single overview-to-climb flight.
const assert = require('node:assert/strict')
const {setTimeout:delay} = require('node:timers/promises')
const watchShowcaseRequests = require('./showcase_requests')

function observe(watch,outage) {
  if (location.pathname!=='/showcase/ancient-trails/') return
  const network = watch(outage?'detail':null)
  const errors = [], frames = []
  let viewer,raf,counts,started,arrived,stable,done=false
  const $ = id=>document.getElementById(id)
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    Viewer.create = async options=>{
      if (options.mode!=='globe' || options.canvas!==$('globe') || options.serviceOrigin!==location.origin)
        throw Error('Expected the same-origin SDK globe')
      viewer = await create(options)
      for (const method of ['pickGround','project','sampleRenderedSurface']) {
        const original = viewer[method]
        viewer[method] = function() {
          if (counts) {
            // Read the camera once at the first overlay call in this interval.
            // The camera may already be idle by the next rAF callback.
            counts.mode ??= viewer.getSceneState().camera.mode
            counts[method]++
          }
          return original.apply(this,arguments)
        }
      }
      return viewer
    }
  }})

  function read() {
    const status = viewer?.getStatus(), scene = status?.scene
    const missing = scene?.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')
    const state = document.documentElement.dataset.scene
    const imageryOK = outage ? missing && !$('quality')?.hidden && network.blocked>0 :
      state==='ready' && scene?.ready && !missing
    return {state,errors,network,source:status?.imageryId,mode:scene?.camera.mode,limits:scene?.limitationReasons,
      section:document.querySelector('button[data-section][aria-pressed=true]')?.dataset.section,
      usable:!!(imageryOK && scene?.coverage.current && scene.terrain.targetMet && scene.camera.mode==='idle'),
      range:viewer?.camera.getView().rangeMeters,track:!!$('track')?.getAttribute('d'),
      pins:document.querySelectorAll('button.map-pin[data-id]:not([hidden])').length,done}
  }

  function start() {
    let previous,previousMode
    function sample(time) {
      const scene = viewer.getSceneState()
      if (counts) {
        const mode = counts.mode ?? previousMode
        frames.push({...counts,mode,ms:time-previous})
        if (mode==='idle' && arrived==null) arrived=time
        if (arrived!=null && mode==='idle' && scene.camera.mode==='idle' &&
            scene.coverage.current && scene.terrain.targetMet) stable ??= time
        else stable=undefined
        // Include the whole refinement period, even before the terrain settles.
        if (stable!=null && time-stable>=1500 && read().usable) {
          counts=undefined
          done=true
          return
        }
      } else {
        started=time
        $('globe').focus()
        document.querySelector('button[data-section=climb]').click()
      }
      previous=time
      previousMode=viewer.getSceneState().camera.mode
      counts={pickGround:0,project:0,sampleRenderedSurface:0}
      raf=requestAnimationFrame(sample)
    }
    raf=requestAnimationFrame(sample)
  }
  window.trailPerf = {read,start,result:()=>({frames,flightMs:arrived-started,settledAtMs:stable-started}),
    async close() {
      cancelAnimationFrame(raf)
      dispatchEvent(new Event('pagehide'))
      const end=performance.now()+4000
      while (viewer && performance.now()<end) {
        await new Promise(resolve=>setTimeout(resolve,50))
        const r=viewer.diagnostics.snapshot().resources
        if (r.coreDrained && !r.physicalInFlight && !r.terrainPhysicalInFlight && !r.gpuBytes)
          return !errors.length && !network.invalid
      }
      return false
    }
  }
}

function summarize(rows) {
  const round = n=>Math.round(n*100)/100
  function stats(field) {
    const sorted=rows.map(r=>r[field]).sort((a,b)=>a-b)
    const total=sorted.reduce((a,b)=>a+b,0)
    const mid=sorted.length>>1
    return {total:round(total),mean:round(total/sorted.length),
      median:round((sorted[mid]+sorted[(sorted.length-1)>>1])/2),
      p95:round(sorted[Math.ceil(.95*sorted.length)-1]),max:round(sorted.at(-1))}
  }
  return {frames:rows.length,rafMs:stats('ms'),pickGround:stats('pickGround'),project:stats('project'),
    sampleRenderedSurface:stats('sampleRenderedSurface')}
}

module.exports = async ({call,evaluate,deadline}) => {
  const target=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  const outage=process.env.HUIHANG_IMAGE_OUTAGE==='1'
  const enforce=process.env.HUIHANG_PERF_ASSERT==='1'
  await call('Page.enable')
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false})
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{
    source:'('+observe.toString()+')('+watchShowcaseRequests.toString()+','+outage+')'})
  async function wait(section) {
    let s
    while (Date.now()<deadline-5000) {
      await delay(250)
      try { s=await evaluate('window.trailPerf?.read()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (!s) continue
      if (s.state==='failed' || s.errors.length || s.network.invalid) throw Error(JSON.stringify(s))
      if (s.section===section && s.usable && s.track && s.pins && (section==='all' || s.done)) return s
    }
    throw Error('Waiting for '+section+' '+JSON.stringify(s))
  }
  let complete=false
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/ancient-trails/'})
    const overview=await wait('all')
    assert.equal(overview.source,'bing-aerial')
    assert.ok(overview.network.manifest && overview.network.descriptor && overview.network.imagery)
    await evaluate('trailPerf.start()')
    const climb=await wait('climb')
    const {frames,flightMs,settledAtMs}=await evaluate('trailPerf.result()')
    const flying=frames.filter(f=>f.mode==='flying'), idle=frames.filter(f=>f.mode==='idle')
    assert.ok(flying.length>=(enforce?3:1) && idle.length>=5,'Insufficient flying or idle samples')
    // rAF timestamps mark the start of a frame. The wait for the first idle
    // callback includes work from the last flying frame, which can take
    // almost the whole flight in the unoptimised version.
    const intervals=frames.slice(0,frames.indexOf(idle[0])+1)
    const motion=summarize(flying), rest=summarize(idle)
    const flightGaps=summarize(intervals).rafMs
    const result={scenario:'overview-climb',width:1280,height:900,imagery:outage?'detail-outage':'normal',
      enforce,overview,climb,flightMs,flightGaps,settledAtMs,motion,rest}
    console.log(JSON.stringify(result))
    assert.ok(overview.range!==climb.range && flightMs>=500 && rest.rafMs.total>=1500,
      'Expected a real flight followed by a sustained idle window')
    assert.ok(rest.project.total>0,'Missing overlay projection samples')
    if (enforce) {
      assert.equal(motion.pickGround.max,0,'Ground readback during flight')
      assert.ok(rest.pickGround.max<=1,'Multiple ground readbacks in one idle frame')
    }
    complete=true
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
    const drained=await evaluate('window.trailPerf?.close()')
    if (complete) assert.ok(drained,'Viewer did not drain cleanly on pagehide')
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
