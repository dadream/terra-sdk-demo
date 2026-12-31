'use strict'

// scripts/run_chromium_evidence.js --input-driver tests/passes_driver.js
// Start on /assets/release.json so the probes attach before the SDK loads.
const assert = require('node:assert/strict')
const {setTimeout:delay} = require('node:timers/promises')
const watchShowcaseRequests = require('./showcase_requests')
const model = require('../apps/site/showcase/passes/model')
const {points,samples} = model.load(require('../apps/site/showcase/passes/shanhaiguan.json'))

function observe(watch,outage) {
  if (location.pathname!=='/showcase/passes/') return
  const network = watch(outage?'detail':null)
  const errors = []
  const $ = id=>document.getElementById(id)
  const visible = id=>!!$(id)?.offsetWidth
  const ids = selector=>Array.from(document.querySelectorAll(selector),el=>el.dataset.id)
  const pressed = key=>document.querySelector('button[data-'+key+'][aria-pressed=true]')?.dataset[key]
  let viewer,frame,picks=0
  const probes = {total:0,moving:0,max:0}
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    Viewer.create = async options=>{
      if (options.mode!=='globe' || options.canvas!==$('globe') || options.serviceOrigin!==location.origin)
        throw Error('Expected the same-origin SDK globe')
      viewer = await create(options)
      const pick = viewer.pickGround
      viewer.pickGround = function() {
        // All animation callbacks within the same frame share this timestamp.
        const now=document.timeline.currentTime
        if (now!==frame) { frame=now; picks=0 }
        probes.total++
        if (viewer.getSceneState().camera.mode!=='idle') probes.moving++
        probes.max=Math.max(probes.max,++picks)
        return pick.apply(this,arguments)
      }
      return viewer
    }
  }})

  window.passTest = {
    read() {
      const status=viewer?.getStatus(), scene=status?.scene, view=viewer?.camera.getView()
      const missing=scene?.limitationReasons?.some(r=>r==='image-failure' || r==='imagery-source-data')
      const state=document.documentElement.dataset.scene
      const imageryOK=network.outage ? missing && visible('retry') && network.blocked>0 :
        state==='ready' && scene?.ready && !missing && !visible('quality')
      return {state,errors,network,probes,source:status?.imageryId,mode:scene?.camera.mode,
        limits:scene?.limitationReasons,status:visible('status')?$('status').innerText:'',
        settled:!!(imageryOK && scene?.coverage.current && scene.terrain.targetMet && scene.camera.mode==='idle'),
        heading:view && (Math.round(view.headingDegrees)+360)%360,range:view && Math.round(view.rangeMeters),
        scene:pressed('scene'),side:pressed('side'),china:$('china')?.getAttribute('aria-pressed')==='true',
        pins:ids('.map-pin[data-id]:not([hidden])'),markers:ids('#markers button[data-id]'),
        guide:visible('story'),places:visible('places'),directory:ids('#directory button[data-id]'),
        name:$('place-name')?.textContent,address:$('address')?.textContent,coords:$('coords')?.textContent,
        detail:visible('detail'),dialog:!!$('info')?.open,
        extent:pressed('range'),readout:$('readout')?.textContent,slider:$('slider')?.getAttribute('aria-valuenow'),
        legend:visible('legend'),line:!!$('observation')?.getAttribute('d'),profile:visible('profile'),
        width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}
    },
    restoreImagery() { network.outage=null },
    placeLayout() {
      const within=(parent,child)=>{
        const a=document.querySelector(parent).getBoundingClientRect()
        const b=document.querySelector(child).getBoundingClientRect()
        return b.height>0 && b.top>=a.top-1 && b.bottom<=a.bottom+1
      }
      return within('#panel','#panel-title') && within('#panel','#close') &&
        (visible('places') ? within('#directory','#directory [aria-pressed=true]') :
          within('#panel','#detail') && within('#detail','#address')) &&
        $('panel').getBoundingClientRect().top>$('sides').getBoundingClientRect().bottom
    },
    blockedPins() {
      const panels=[...document.querySelectorAll('#panel,#sides,#tools,#profile,.tabs')].filter(el=>el.offsetWidth)
      const boxes=panels.map(el=>el.getBoundingClientRect()),blocked=[]
      for (const pin of document.querySelectorAll('.map-pin:not([hidden])')) {
        const r=pin.getBoundingClientRect()
        if (boxes.some(b=>b.left<r.right && b.right>r.left && b.top<r.bottom && b.bottom>r.top))
          blocked.push(pin.textContent)
        boxes.push(r)
      }
      return blocked
    },
    click(selector) {
      const el=document.querySelector(selector)
      if (!el?.offsetWidth || el.disabled) throw Error('Unavailable control '+selector)
      el.click()
    },
    chartPoint() {
      const r=$('chart').getBoundingClientRect()
      for (const ratio of [.65,.22,.72,.34]) {
        const x=r.left+ratio*r.width,y=r.top+r.height*.63
        const el=document.elementFromPoint(x,y)
        if ($('chart').contains(el) && !el.closest('button')) return {x,y}
      }
      throw Error('No visible profile surface')
    },
    async close() {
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

module.exports = async ({call,evaluate,deadline})=>{
  const target=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  const outage=process.env.PASSES_IMAGE_OUTAGE==='1'
  const snapshots=process.env.PASSES_SCREENSHOTS
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{
    source:'('+observe.toString()+')('+watchShowcaseRequests.toString()+','+outage+')'})
  const click = selector=>evaluate('passTest.click('+JSON.stringify(selector)+')')
  const mouse = (type,point)=>call('Input.dispatchMouseEvent',{type,...point,
    button:type==='mouseMoved'?'none':'left',buttons:type==='mousePressed'?1:0,clickCount:type==='mouseMoved'?0:1})
  async function shot(name) {
    if (!snapshots) return
    const {width,height}=await evaluate('({width:innerWidth,height:innerHeight})')
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:78,
      clip:{x:0,y:0,width,height,scale:Math.min(1,800/Math.max(width,height))}})
    require('node:fs').writeFileSync(require('node:path').join(snapshots,name+'.jpg'),Buffer.from(data,'base64'))
  }
  async function wait(label,check) {
    const end=Math.min(deadline-6000,Date.now()+(label==='overview'?90000:45000))
    let s
    while (Date.now()<end) {
      await delay(100)
      try { s=await evaluate('window.passTest?.read()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (!s) continue
      if (s.errors.length || s.state==='failed' || s.network.invalid) break
      if (check(s)) return s
    }
    throw Error('Waiting for '+label+' '+JSON.stringify(s))
  }
  const anchors=points.filter(p=>p.sample!=null)
  const [mountain,town,sea]=anchors
  const anchorIDs=anchors.map(p=>p.id)
  const hasElevation = (s,p)=>s.slider===String(p.sample) && s.readout.includes(String(Math.round(samples[p.sample].h)))
  const selectScene = scene=>click('nav [data-scene="'+scene+'"]')
  const selectId = (list,p)=>click('#'+list+' button[data-id="'+p.id+'"]')
  const checkPins = async ()=>assert.deepEqual(await evaluate('passTest.blockedPins()'),[],'Overlapping pin or panel')
  async function side(name,heading,p) {
    await click('[data-side="'+name+'"]')
    const s=await wait(name,s=>s.settled && s.side===name && s.pins.includes(p.id))
    assert.equal(s.heading,heading)
    await checkPins()
    await shot(name)
    return s
  }
  async function directory() {
    await click('#toggle-places')
    const s=await wait('places',s=>s.places && !s.guide)
    assert.deepEqual(s.directory.toSorted(),points.map(p=>p.id).sort())
    return s
  }
  let complete=false
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/passes/?terrain=srtm&imagery=none&offline=1'})
    const first=await wait('overview',s=>s.settled && s.pins.length===3 && s.readout)
    assert.equal(first.source,'bing-aerial')
    assert.ok(first.network.manifest && first.network.descriptor && first.network.imagery)
    assert.equal(first.scene,'all')
    assert.deepEqual(first.pins.toSorted(),anchorIDs.toSorted())
    assert.deepEqual(first.markers.toSorted(),anchorIDs.toSorted())
    assert.ok(!first.guide && !first.places && !first.overflow && first.profile)
    assert.ok(!first.line && !first.legend)
    await checkPins()
    await shot(outage?'outage':'overview')
    let last=first
    if (outage) {
      await directory()
      await selectId('directory',town)
      last=await wait('offline detail',s=>s.settled && s.detail && s.address.includes(town.address) && s.profile)
      await shot('outage-detail')
      const before=last.network
      await evaluate('passTest.restoreImagery()')
      await click('#retry')
      last=await wait('imagery recovery',s=>s.settled && s.network.requests>before.requests && s.detail)
      assert.equal(last.network.blocked,before.blocked)
      assert.equal(last.name,town.name)
      await shot('recovered')
    } else {
      await click('#toggle-guide')
      await wait('open guide',s=>s.guide && !s.places)
      await click('#close')
      await wait('collapse',s=>!s.guide && !s.places)
      await click('#toggle-guide')
      await wait('guide',s=>s.guide && s.settled)
      await selectScene('mountain')
      const hill=await wait('mountain',s=>s.settled && s.scene==='mountain' && s.pins.includes(mountain.id))
      assert.ok(hill.range<first.range && hasElevation(hill,mountain))
      await shot('mountain')
      await selectId('markers',town)
      const gate=await wait('pass',s=>s.settled && s.scene==='town' && s.pins.includes(town.id))
      assert.ok(hasElevation(gate,town))
      const east=await side('east',238,town)
      const west=await side('west',58,town)
      const bell=points.find(p=>p.label==='钟鼓楼')
      for (const view of [east,west]) assert.ok(view.pins.includes(bell.id))
      assert.ok(Math.abs(east.range-west.range)<=1)
      await selectScene('sea')
      await wait('coast',s=>s.settled && s.scene==='sea' && s.pins.includes(sea.id))
      const land=await side('land',325,sea)
      const coast=await side('sea',145,sea)
      assert.ok(Math.abs(land.range-coast.range)<=1)
      assert.ok(hasElevation(coast,sea))
      await directory()
      const tower=points.find(p=>p.label==='澄海楼')
      await selectId('directory',tower)
      const detail=await wait('tower',s=>s.settled && s.detail && s.pins.includes(tower.id) && s.name.includes(tower.label))
      assert.ok(detail.address.includes(tower.address))
      for (const n of tower.center) assert.ok(detail.coords.includes(String(n)))
      assert.equal(detail.slider,coast.slider,'A nearby POI must not move the profile marker')
      await checkPins()
      await shot('tower')
      await selectScene('all')
      const all=await wait('return',s=>s.settled && s.scene==='all' && s.pins.length===3)
      assert.equal(all.readout,coast.readout)
      for (const extent of ['plain','slope','full']) {
        await click('[data-range='+extent+']')
        await wait(extent,s=>s.extent===extent)
        const visible=await evaluate('Array.from(document.querySelectorAll("#markers button:not([hidden])"), b=>b.dataset.id)')
        assert.deepEqual(visible,extent==='plain'?anchorIDs.slice(1):extent==='slope'?anchorIDs.slice(0,2):anchorIDs)
        if (extent==='plain') await shot('lowland')
      }

      const point=await evaluate('passTest.chartPoint()')
      const away={x:1,y:1}
      await mouse('mouseMoved',away)
      const before=await wait('profile',s=>s.settled && s.extent==='full' && !s.legend)
      await evaluate('document.getElementById("slider").focus()')
      for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Home',code:'Home'})
      await wait('keyboard preview',s=>s.legend && s.line && hasElevation(s,mountain) && s.range===before.range)
      await evaluate('document.getElementById("slider").blur()')
      await wait('blur',s=>s.readout===before.readout && !s.legend && !s.line)
      await mouse('mouseMoved',point)
      const hover=await wait('preview',s=>s.readout!==before.readout && s.legend && s.line)
      assert.equal(hover.mode,'idle')
      assert.equal(hover.range,before.range)
      assert.notEqual(hover.slider,before.slider)
      await shot('preview')
      await mouse('mouseMoved',away)
      await wait('leave chart',s=>s.readout===before.readout && !s.legend && !s.line)
      await mouse('mouseMoved',point)
      await mouse('mousePressed',point)
      await mouse('mouseReleased',point)
      await mouse('mouseMoved',away)
      await wait('locate sample',s=>s.settled && s.readout===hover.readout && s.range<before.range)
      await shot('sample')
      await selectScene('mountain')
      await wait('motion',s=>s.mode==='flying')
      await selectScene('town')
      await selectScene('sea')
      await wait('rapid switch',s=>s.settled && s.scene==='sea' && s.pins.includes(sea.id))
      await click('#china')
      const locator=await wait('China',s=>s.settled && s.china && s.range>1000000 && s.pins.length===1)
      await shot('china')
      await click('#plus')
      await wait('manual zoom',s=>s.settled && s.range<locator.range && s.china)
      await click('#reset')
      await wait('reset preset',s=>s.settled && s.china && Math.abs(s.range-locator.range)<1 && s.pins.length===1)
      await selectScene('all')
      await wait('overview',s=>s.settled && s.scene==='all' && !s.china && s.pins.length===3)
      await click('#source')
      await wait('sources',s=>s.dialog)
      await shot('sources')
      await click('#info form button')
      await wait('close sources',s=>!s.dialog)

      await call('Emulation.setDeviceMetricsOverride',{width:390,height:820,deviceScaleFactor:1,mobile:false})
      const narrow=await wait('narrow',s=>s.width===390 && !s.places && !s.guide && s.settled && s.pins.length===3)
      assert.ok(!narrow.overflow && !narrow.profile)
      await checkPins()
      await shot('narrow')
      await click('#toggle-guide')
      await wait('narrow guide',s=>s.guide && !s.places && !s.overflow && !s.profile)
      await checkPins()
      await shot('narrow-guide')
      await directory()
      last=await wait('narrow places',s=>s.settled && !s.overflow && s.places && !s.guide && !s.profile)
      await checkPins()
      await shot('narrow-places')
      await selectId('directory',tower)
      await wait('narrow auto collapse',s=>s.settled && !s.places && !s.detail && s.pins.includes(tower.id))
      await directory()
      assert.ok(await evaluate('passTest.placeLayout()'),'The selected place should be in view after reopening')
      await click('#toggle-detail')
      await wait('narrow detail',s=>s.settled && s.detail && !s.places && s.name===tower.name && !s.overflow)
      assert.ok(await evaluate('passTest.placeLayout()'),'Clipped name or address on mobile')
      await shot('narrow-detail')
      await click('#locate')
      last=await wait('narrow locate',s=>s.settled && !s.places && s.pins.includes(tower.id))
      await checkPins()
      await shot('narrow-coast')
      await click('#toggle-profile')
      const compact=await wait('narrow profile',s=>s.settled && s.profile && !s.guide && !s.places && !s.detail)
      await click('#prev-sample')
      const step=await wait('inspect previous point',s=>Number(s.slider)===Number(compact.slider)-1)
      assert.equal(step.range,compact.range)
      await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true})
      await wait('landscape profile',s=>s.width===844 && !s.overflow && s.profile && s.slider===step.slider)
      await click('#close-profile')
      last=await wait('landscape restore',s=>s.settled && !s.profile && s.slider===compact.slider && s.name===tower.name)
      await checkPins()
      assert.ok(last.probes.total>0,'No ground checks observed')
    }
    assert.equal(last.probes.moving,0,'Readback during camera motion')
    assert.ok(last.probes.max<=1,'More than one readback in the same frame')
    console.log(JSON.stringify({outage,pins:first.pins.length,requests:last.network.requests,
      blocked:last.network.blocked,probes:last.probes}))
    complete=true
  } catch (e) {
    await shot('failure').catch(()=>{})
    throw e
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
    const drained=await evaluate('window.passTest?.close()')
    if (complete) assert.ok(drained,'Viewer did not drain cleanly on pagehide')
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
