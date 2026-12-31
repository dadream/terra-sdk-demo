'use strict'

// Run from /assets/release.json with scripts/run_chromium_evidence.js.
// All uploads are generated fixtures inside the test page.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const watch=require('./showcase_requests')

function observe(watch) {
  if (location.pathname!=='/showcase/gpx/') return
  const network=watch(null,9000),errors=[]
  const $=id=>document.getElementById(id)
  const fetch=window.fetch
  window.fetch=(resource,options)=>{
    if (options?.body instanceof Blob || options?.body instanceof FormData ||
        String(resource?.url||resource).includes('private-tag')) throw Error('Unexpected GPX upload')
    return fetch(resource,options)
  }
  let viewer,queries=0,pending=0,peak=0,moving=0
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const V=sdk.viewer.TerraViewer,create=V.create.bind(V)
    V.create=async options=>{
      viewer=await create(options)
      const query=viewer.queryTerrain.bind(viewer),pick=viewer.pickGround.bind(viewer)
      viewer.queryTerrain=async (...args)=>{
        queries++
        peak=Math.max(peak,++pending)
        try { return await query(...args) }
        finally { pending-- }
      }
      viewer.pickGround=(...args)=>{
        if (viewer.getSceneState().camera.mode!=='idle') moving++
        return pick(...args)
      }
      return viewer
    }
  }})
  window.gpxTest={
    state() {
      const info=viewer?.getStatus(),s=info?.scene
      const rect=sel=>document.querySelector(sel)?.getBoundingClientRect()
      return {errors,network,queries,peak,moving,pending,source:info?.imageryId,
        scene:document.documentElement.dataset.scene,...document.body?.dataset,
        settled:s?.ready && s?.coverage.current && s.camera.mode==='idle',
        play:$('play')?.dataset.state,motion:s?.camera?.mode,progress:$('road-progress')?.value,
        notice:$('message')?.textContent,stats:$('progress')?.textContent,
        position:$('segment')?.value,segments:$('segment')?.length,
        slider:$('slider')?.getAttribute('aria-valuenow'),readout:$('elevation')?.textContent,
        drawn:!!$('track')?.getAttribute('d'),
        overflow:document.documentElement.scrollWidth>innerWidth,
        headingClear:rect('h1')?.bottom<rect('#privacy')?.top || rect('h1')?.right<rect('#privacy')?.left}
    },
    load(xml,drop) {
      const transfer=new DataTransfer()
      transfer.items.add(new File([xml],'private-tag.gpx',{type:'application/gpx+xml'}))
      if (drop) dispatchEvent(new DragEvent('drop',{dataTransfer:transfer}))
      else {
        $('file').files=transfer.files
        $('file').dispatchEvent(new Event('change'))
      }
    },
    async close() {
      dispatchEvent(new Event('pagehide'))
      for (let i=0;i<75;i++) {
        await new Promise(resolve=>setTimeout(resolve,50))
        const d=viewer.diagnostics.snapshot().resources
        if (d.coreDrained && !d.physicalInFlight && !d.terrainPhysicalInFlight && !d.gpuBytes)
          return !errors.length && !network.invalid && !pending && document.body.dataset.track==='empty'
      }
      return false
    }
  }
}

module.exports=async ({call,evaluate,deadline})=>{
  const target=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  const out=process.env.GPX_SHOTS
  const click=id=>evaluate('document.getElementById('+JSON.stringify(id)+').click()')
  const load=(xml,drop)=>evaluate('gpxTest.load('+JSON.stringify(xml)+','+drop+')')
  const state=()=>evaluate('window.gpxTest?.state()')
  async function wait(label,check) {
    const end=Math.min(deadline-5000,Date.now()+80000)
    let s
    while (Date.now()<end) {
      await delay(150)
      try { s=await state() }
      catch(e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (!s) continue
      if (s.errors.length || s.scene==='failed' || s.network.invalid) break
      if (check(s)) return s
    }
    throw Error(label+' '+JSON.stringify(s))
  }
  async function shot(name) {
    if (!out) return
    const {width,height}=await evaluate('({width:innerWidth,height:innerHeight})')
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:80,
      clip:{x:0,y:0,width,height,scale:Math.min(1,800/Math.max(width,height))}})
    fs.writeFileSync(path.join(out,name+'.jpg'),Buffer.from(data,'base64'))
  }
  const gpx='<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>'+
    '<trkpt lat="30.14" lon="118.81"><ele>200</ele></trkpt>'+
    '<trkpt lat="30.14" lon="118.811"/>'+
    '<trkpt lat="30.14" lon="118.812"><ele>250</ele></trkpt></trkseg>'+
    '<trkseg><trkpt lat="30.14" lon="118.813"/><trkpt lat="30.14" lon="118.814"/></trkseg></trk></gpx>'
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')('+watch+')'})
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/gpx/?terrain=srtm&imagery=none&offline=1'})
      .catch(error=>{ if (!error.message.includes('timed out')) throw error })
    const first=await wait('Sample',s=>s.terrain==='ready' && s.settled && s.drawn)
    assert.equal(first.source,'bing-aerial')
    assert.ok(first.network.manifest && first.network.imagery && first.network.descriptor)
    assert.equal(first.queries,56)
    assert.equal(first.peak,3)
    assert.equal(first.segments,2)
    assert.ok(!first.overflow && first.headingClear)
    await shot('overview')
    await click('play')
    await wait('Playing',s=>s.play==='playing' && s.motion==='route-playing')
    await click('play')
    await wait('Paused',s=>s.play==='paused')
    await click('play')
    const moving=await wait('Progress',s=>s.play==='playing' && s.progress>.03)
    await click('plus')
    const manual=await wait('Manual pause',s=>s.play==='paused' && s.motion==='idle')
    assert.ok(manual.progress>=moving.progress)
    await click('play')
    const resume=await wait('Resume at interrupted distance',s=>s.play==='playing' && s.motion==='route-playing')
    assert.ok(resume.progress>=manual.progress)
    await click('reset')
    await click('next')
    const second=await wait('Second excerpt',s=>s.terrain==='ready' && s.position==='1')
    assert.equal(second.queries,88)
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:false,deviceScaleFactor:1})
    await delay(600)
    const mobile=await wait('Narrow layout',s=>s.drawn && s.settled)
    assert.ok(!mobile.overflow && mobile.headingClear)
    await shot('narrow')
    await load(gpx,true)
    await wait('Drop',s=>s.position==='0' && s.terrain==='ready' && s.queries===91)
    assert.ok(await evaluate('!document.querySelector("#chart").offsetHeight'))
    await click('toggle-profile')
    assert.ok(await evaluate('document.querySelector("#chart").offsetHeight>50'))
    await evaluate('document.querySelector("#slider").focus()')
    for (const key of ['Home','ArrowRight'])
      await call('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:key==='Home'?36:39})
    const gap=await wait('Missing elevation',s=>s.slider==='1')
    assert.match(gap.readout,/—/)
    await click('next')
    await wait('Heightless track',s=>s.position==='1' && s.terrain==='ready' && s.queries===93)
    await load('<gpx><trk><trkseg>',false)
    const rejected=await wait('Invalid GPX',s=>s.notice)
    assert.equal(rejected.queries,93)
    assert.equal(rejected.position,'1')
    await click('clear')
    const empty=await wait('Clear',s=>s.track==='empty')
    assert.ok(await evaluate('!document.querySelector("#profile").offsetHeight && !!document.querySelector("#try-sample").offsetHeight'))
    assert.equal(empty.segments,0)
    assert.equal(empty.drawn,false)
    assert.equal(empty.moving,0)
    assert.equal(empty.peak,3)
    assert.ok(await evaluate('!document.documentElement.outerHTML.includes("private-tag")'))
    await load(gpx,false)
    await wait('Select file',s=>s.track==='ready')
    assert.ok(await evaluate('gpxTest.close()'))
    console.log('GPX',first.stats,second.stats,'peak',empty.peak,'moving picks',empty.moving)
  } catch(e) {
    await shot('failure').catch(()=>{})
    throw e
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
