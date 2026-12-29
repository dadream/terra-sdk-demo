'use strict'

// Input driver for scripts/run_chromium_evidence.js. Only this browser context
// sees the deterministic recommendations and the reference to the public API.
const assert = require('node:assert/strict')
const {places} = require('../apps/site/showcase/places/hebei.json')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function instrument(draws) {
  if (location.pathname !== '/showcase/places/') return
  const $ = id => document.getElementById(id)
  let viewer, flight, frame, requests=0, blocked=false, errors=0
  const fetch = window.fetch.bind(window)
  window.fetch = (resource,options) => {
    const url = new URL(resource.url || resource,location.href)
    if (url.pathname.startsWith('/terra/'))
      requests += url.pathname.endsWith('/batch') ? options?.body?.byteLength/12 : 1
    if (url.origin!==location.origin || !Number.isSafeInteger(requests) || requests>5000) {
      blocked = true
      return Promise.reject(Error('Places test request bound'))
    }
    return fetch(resource,options)
  }
  addEventListener('error',()=>errors++)
  addEventListener('unhandledrejection',()=>errors++)
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk, configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    const random = Math.random
    Math.random = ()=>draws[0]
    Viewer.create = async options => {
      Math.random = random
      viewer = await create(options)
      function second(state) {
        if (state.reason!=='flying_complete') return
        viewer.off('cameramotion',second)
        Math.random = ()=>draws[1]
        setTimeout(()=>{Math.random=random},0)
      }
      viewer.on('cameramotion',second)
      return viewer
    }
  }})

  function sample() {
    const scene = viewer.getSceneState()
    if (scene.camera.mode==='flying') {
      const level = viewer.diagnostics.snapshot().imagery.maximumBoundLevel
      const now = performance.now()
      flight.frames++
      if (scene.revisions.presented===-1) flight.rootFrames++
      if (!scene.coverage.available) flight.uncovered++
      if (!Number.isInteger(level)) flight.unknown++
      else if (!level) flight.levelZero++
      if (flight.last) flight.gaps.push(now-flight.last)
      flight.last = now
      flight.path = viewer.camera.getMotionState().path
    } else if (flight.frames) {
      flight.arrivalMs = Math.round(performance.now()-flight.start)
      return
    }
    frame = requestAnimationFrame(sample)
  }

  window.placesTest = {
    start(pose) {
      flight = {start:performance.now(),requests,frames:0,levelZero:0,unknown:0,uncovered:0,rootFrames:0,gaps:[],
        fallbacks:viewer.diagnostics.snapshot().resources.projectionFallbacks}
      if (pose) {
        $('close').click()
        const trip = flight
        const handle = viewer.camera.flyTo(pose,{nearDistanceMeters:20000,durationMs:1900})
        trip.flightId = handle.flightId
        handle.then(result=>{
          trip.status = result.status
          if (result.flightId!==trip.flightId || result.status!=='arrived') errors++
          return handle.whenSettled({timeoutMs:20000})
        }).then(result=>{
          if (result.flightId!==trip.flightId || result.status!=='settled') errors++
          trip.settled = true
        })
      } else $('random').click()
      frame = requestAnimationFrame(sample)
    },
    poll() {
      const status = viewer?.getStatus()
      return {failed:blocked || errors>0 || document.documentElement.dataset.scene==='failed',
        requests,errors,blocked,ready:status?.scene.ready,imagery:status?.imageryId,
        flying:status?.scene.camera.mode==='flying',done:!!flight?.arrivalMs && (!flight.flightId || flight.settled),
        card:$('detail')?.hidden ? null : $('name')?.textContent,disabled:$('random')?.disabled}
    },
    result() {
      const {start,last,gaps,...stats} = flight
      const d = viewer.diagnostics.snapshot()
      const pose = viewer.camera.getView()
      const {longitudeDegrees, latitudeDegrees} = pose.target
      const ground = viewer.sampleRenderedSurface([longitudeDegrees,latitudeDegrees])
      gaps.sort((a,b)=>a-b)
      return {...stats,requests:requests-flight.requests,fallbacks:d.resources.projectionFallbacks-flight.fallbacks,
        p95FrameMs:Math.round(gaps[Math.floor(.95*gaps.length)]),readyMs:Math.round(performance.now()-start),
        pose,renderedHeight:ground.heightMeters,arrived:viewer.getSceneState().camera.arrived}
    },
    async close() {
      cancelAnimationFrame(frame)
      dispatchEvent(new Event('pagehide'))
      if (!viewer) return
      await viewer.destroy()
      const r = viewer.diagnostics.snapshot().resources
      return r.coreDrained && !r.physicalInFlight && !r.terrainPhysicalInFlight && !r.gpuBytes
    }
  }
}

module.exports = async ({call,evaluate,deadline}) => {
  const target = new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  const stops = ['156130709','156130123'].map(gb=>places.find(p=>p.gb===gb))
  const draws = stops.map((p,i)=>{
    const candidates = places.filter(item=>!stops.slice(0,i).includes(item))
    return (candidates.indexOf(p)+.5)/candidates.length
  })
  async function wait(until) {
    const end = Math.min(Date.now()+30000,deadline-5000)
    let s
    while (Date.now()<end) {
      await sleep(100)
      try { s = await evaluate('window.placesTest?.poll()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (s?.failed) throw Error('Places error '+JSON.stringify(s))
      if (s && until(s)) return s
    }
    throw Error('Places timeout '+JSON.stringify(s))
  }
  await call('Page.enable')
  const script = await call('Page.addScriptToEvaluateOnNewDocument',{source:
    '('+instrument.toString()+')('+JSON.stringify(draws)+')'})
  let complete = false
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/places/?terrain=srtm&imagery=none&offline=1'})
    const initial = await wait(s=>s.ready && !s.disabled)
    assert.equal(initial.imagery,'tianditu-img-c')
    const poses = []
    // Use the UI first. Replay the same destinations with the public API to
    // revisit resident tiles at the original 1.9 s regression speed.
    for (const warm of [false,true]) for (const [i,p] of stops.entries()) {
      await evaluate('placesTest.start('+JSON.stringify(warm ? poses[i] : null)+')')
      const s = await wait(s=>s.done && s.ready && !s.disabled)
      const r = await evaluate('placesTest.result()')
      console.log(JSON.stringify({place:p.name,warm,...r}))
      assert.equal(s.imagery,'tianditu-img-c')
      if (!warm) assert.equal(s.card,p.name)
      else {
        assert.ok(Number.isSafeInteger(r.flightId) && r.settled)
        assert.equal(r.status,'arrived')
      }
      assert.ok(r.arrived && r.frames>1 && r.unknown===0 && r.uncovered===0)
      assert.equal(r.levelZero,0,'Only level-zero imagery bound during flight')
      assert.equal(r.path,warm || i===1 ? 'staged' : 'direct')
      assert.ok(Math.abs(r.pose.target.longitudeDegrees-p.center[0])<1e-5)
      assert.ok(Math.abs(r.pose.target.latitudeDegrees-p.center[1])<1e-5)
      if (!warm) poses.push(r.pose)
    }
    await evaluate("document.getElementById('random').click()")
    await wait(s=>s.flying && s.disabled)
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'})
    await wait(s=>!s.flying && !s.disabled && !s.card)
    await evaluate("document.getElementById('home').click()")
    const home = await wait(s=>s.ready && !s.disabled)
    assert.equal(home.card,null)
    console.log(JSON.stringify({interrupted:true,requests:home.requests}))
    complete = true
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier})
    const drained = await evaluate('window.placesTest?.close()')
    if (complete) assert.ok(drained,'Viewer did not drain')
  }
  await evaluate("document.documentElement.dataset.terraStatus='passed'")
}
