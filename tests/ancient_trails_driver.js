'use strict'

// Input driver for scripts/run_chromium_evidence.js on the loopback gateway.
// Observe the released viewer without replacing the map or its data.
const assert = require('node:assert/strict')
const watchShowcaseRequests = require('./showcase_requests')
const {setTimeout:delay} = require('node:timers/promises')

function observe(watch,outage) {
  if (location.pathname!=='/showcase/ancient-trails/') return
  const $ = id=>document.getElementById(id)
  const errors = []
  let viewer
  const network = watch(outage?'detail':null)
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    Viewer.create = async options => {
      if (options.mode!=='globe' || options.canvas!==$('globe') || options.serviceOrigin!==location.origin)
        errors.push('Expected the same-origin globe on #globe')
      return viewer=await create(options)
    }
  }})

  window.ancientTest = {
    palette() {
      const style = selector=>getComputedStyle(document.querySelector(selector))
      const backgrounds = selectors=>selectors.filter(s=>document.querySelector(s)).map(s=>style(s).backgroundColor)
      const selected = ['nav [aria-pressed=true]', '.actions [aria-expanded=true]']
      for (const s of ['#stops [aria-pressed=true]', '#focus-turn[aria-pressed=true]', '.map-pin[aria-pressed=true]'])
        if (document.querySelector(s)) selected.push(s)
      return {
        surfaces:backgrounds(['#panel','#profile','.camera-angle','.camera-scale','#info','#radius','#places','.map-pin:not([aria-pressed=true])']),
        active:backgrounds(selected),scheme:style('#places').colorScheme,
        track:style('#track').stroke,profile:style('#plot .elevation-line').stroke
      }
    },
    read() {
      const {requests,manifest,descriptor,imagery,blocked} = network
      if (network.invalid) throw Error('Unexpected showcase request or request limit')
      const status = viewer?.getStatus(), scene = status?.scene
      const options = [...($('places')?.options || [])].filter(o=>o.value && !o.disabled)
      const sections = document.querySelectorAll('[data-section][aria-pressed=true]')
      return {state:document.documentElement.dataset.scene,status:$('status')?.hidden ? '' : $('status')?.innerText,
        coverage:scene?.coverage.current,terrain:scene?.terrain.targetMet,
        reduced:!$('quality')?.hidden,limits:scene?.limitationReasons,
        ready:scene?.ready,mode:scene?.camera.mode,current:scene?.coverage.current && scene.terrain.targetMet,
        source:status?.imageryId,manifest,descriptor,imagery,blocked,requests,errors,
        stroke:$('track')?.getTotalLength(),section:sections.length===1 && sections[0].dataset.section,
        pins:document.querySelectorAll('button.map-pin[data-id]:not([hidden])').length,
        markers:document.querySelectorAll('.marker[data-id]').length,readout:$('readout')?.textContent,
        radius:$('radius')?.value,count:options.length,xue:options.find(o=>o.text.includes('下雪堂'))?.value,
        selected:$('places')?.value,name:$('place-name')?.textContent,expanded:!!$('places')?.offsetWidth,
        guide:!!$('story')?.offsetWidth,stops:$('stops')?.childElementCount,focus:$('focus-turn')?.getAttribute('aria-pressed'),
        sectionBand:!!document.querySelector('#plot .section-band'),
        chart:!!$('chart').offsetWidth,nearest:!!$('to-trail').offsetWidth,
        width:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth ||
          document.documentElement.scrollHeight>innerHeight}
    },
    choose(id,value) {
      const select = $(id)
      if (!(select instanceof HTMLSelectElement) || select.disabled) throw Error('Unavailable selector '+id)
      select.value = value
      if (select.value!==value) throw Error('Missing option '+value)
      select.dispatchEvent(new Event('change',{bubbles:true}))
    },
    chartPoint() {
      const chart = $('chart')
      chart.scrollIntoView({block:'nearest',behavior:'instant'})
      const r = chart.getBoundingClientRect()
      for (const ratio of [.35,.6,.75,.25]) {
        const x = r.left+r.width*ratio, y = r.top+r.height*.65
        const node = document.elementFromPoint(x,y)
        if (chart.contains(node) && !node.closest('button,.marker')) return {x,y}
      }
      throw Error('No visible chart surface')
    },
    async close() {
      // Wait for the page's own teardown, without calling viewer.destroy() for it.
      dispatchEvent(new Event('pagehide'))
      const end = performance.now()+4000
      while (viewer && performance.now()<end) {
        await new Promise(resolve=>setTimeout(resolve,50))
        const r = viewer.diagnostics.snapshot().resources
        if (r.coreDrained && !r.physicalInFlight && !r.terrainPhysicalInFlight && !r.gpuBytes)
          return !errors.length
      }
      return false
    }
  }
}

module.exports = async ({call,evaluate,deadline}) => {
  const target = new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  await call('Page.enable')
  const outage=process.env.HUIHANG_IMAGE_OUTAGE==='1'
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe.toString()+')('+watchShowcaseRequests.toString()+','+outage+')'})
  async function wait(label,until) {
    const end = Math.min(deadline-5000,Date.now()+(label==='overview'?90000:60000))
    let state
    while (Date.now()<end) {
      await delay(100)
      try { state = await evaluate('window.ancientTest?.read()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (!state) continue
      if (state.state==='failed' || state.errors.length) throw Error(label+' '+JSON.stringify(state))
      const usable=outage ? state.coverage && state.reduced &&
        state.limits.some(r=>r==='image-failure' || r==='imagery-source-data') :
        state.state==='ready' && state.ready
      if (usable && until(state)) return state
    }
    await shot('timeout')
    throw Error('Waiting for '+label+' '+JSON.stringify(state))
  }
  const settled = s=>s.mode==='idle' && s.current && s.stroke>0
  async function checkPalette() {
    const {surfaces,active,scheme,track,profile} = await evaluate('ancientTest.palette()')
    assert.equal(scheme,'dark')
    for (const color of surfaces) {
      const [r,g,b] = color.match(/\d+/g).map(Number)
      assert.ok(g>r && Math.max(r,g,b)<110,'Expected a dark green panel, got '+color)
    }
    assert.equal(new Set(active).size,1,'Inconsistent selection colors')
    const [r,g,b] = active[0].match(/\d+/g).map(Number)
    assert.ok(r>g && g>b && g>=150,'Expected a warm selection color')
    assert.equal(track,profile,'Map and elevation traces must match')
  }
  const click = selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const choose = (id,value)=>evaluate('ancientTest.choose('+JSON.stringify(id)+','+JSON.stringify(value)+')')
  const mouse = (type,point)=>call('Input.dispatchMouseEvent',{type,...point,buttons:type==='mousePressed'?1:0,
    button:type==='mouseMoved'?'none':'left',clickCount:type==='mouseMoved'?0:1})
  async function shot(name) {
    if (!process.env.HUIHANG_SCREENSHOTS) return
    const {width,height} = await evaluate('({width:innerWidth,height:innerHeight})')
    const {data} = await call('Page.captureScreenshot',{format:'jpeg',quality:79,
      clip:{x:0,y:0,width,height,scale:Math.min(1,800/Math.max(width,height))}})
    require('node:fs').writeFileSync(require('node:path').join(process.env.HUIHANG_SCREENSHOTS,name+'.jpg'),
      Buffer.from(data,'base64'))
  }
  let complete = false
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/ancient-trails/?terrain=srtm&imagery=none&offline=1'})
    const initial = await wait('overview',s=>settled(s) && s.pins && s.markers && s.readout && s.count)
    assert.equal(initial.source,'bing-aerial')
    assert.ok(initial.manifest && initial.descriptor && initial.imagery)
    if (outage) assert.ok(initial.blocked>0)
    assert.equal(initial.section,'all')
    assert.equal(initial.radius,'2')
    console.log(JSON.stringify(initial))
    assert.ok(initial.guide && initial.stops===8 && !initial.expanded && !initial.overflow)
    await shot('overview')
    await checkPalette()
    await click('#close')
    await wait('collapsed',s=>!s.guide && !s.expanded)
    await click('#toggle-guide')
    await wait('guide',s=>s.guide)
    await click('#focus-turn')
    await wait('bend',s=>s.section==='turn' && s.sectionBand && s.focus==='true' && settled(s))
    await shot('bend')
    await checkPalette()
    await click('#focus-turn')
    await wait('back to overview',s=>s.section==='all' && !s.sectionBand && s.focus==='false' && settled(s))
    for (const section of ['climb','descent','all']) {
      await click('[data-section='+section+']')
      await wait(section,s=>s.section===section && settled(s))
      if (section!=='all') await shot(section)
    }

    const point = await evaluate('ancientTest.chartPoint()')
    const away = {x:1,y:1}
    await mouse('mouseMoved',away)
    const before = await wait('profile',s=>s.readout)
    await mouse('mouseMoved',point)
    const preview = await wait('preview',s=>s.readout && s.readout!==before.readout)
    console.log(JSON.stringify({point,preview:preview.readout}))
    await mouse('mouseMoved',away)
    await wait('preview cleared',s=>s.readout===before.readout)
    await mouse('mouseMoved',point)
    await mouse('mousePressed',point)
    await mouse('mouseReleased',point)
    await mouse('mouseMoved',away)
    await wait('profile selection',s=>settled(s) && s.readout===preview.readout)
    await shot('profile')

    await click('#toggle-places')
    await wait('places',s=>s.expanded && !s.guide)
    const counts = []
    let expanded
    for (const radius of ['0','1','2','3']) {
      await choose('radius',radius)
      expanded = await wait('radius '+radius,s=>s.radius===radius && s.count>0)
      counts.push(expanded.count)
    }
    assert.deepEqual(counts,[21,36,63,87])
    assert.ok(counts[0]<counts[3] && counts[2]===initial.count)
    assert.ok(expanded.xue,'Missing 下雪堂')
    await click('#back-guide')
    await wait('back to guide',s=>s.guide && !s.expanded)
    await click('#stops button[data-id="'+expanded.xue+'"]')
    await wait('landmark',s=>s.selected===expanded.xue && s.expanded && !s.guide && settled(s))
    await click('#nearest')
    await wait('nearest',s=>s.readout.includes('9.09 km') && settled(s))
    await choose('places',expanded.xue)
    await wait('下雪堂',s=>s.selected===expanded.xue && s.name?.includes('下雪堂') && settled(s))
    await shot('place')
    await choose('radius','2')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:820,deviceScaleFactor:1,mobile:false})
    const narrow = await wait('narrow',s=>s.width===390 && settled(s) && !s.expanded)
    assert.ok(!narrow.overflow && !narrow.chart && narrow.nearest,'Expected a compact trail summary')
    await shot('narrow')
    await click('#toggle-guide')
    await wait('narrow guide',s=>s.guide && !s.overflow)
    await shot('narrow-guide')
    await click('#toggle-places')
    const final = await wait('narrow places',s=>s.expanded && s.count===initial.count && settled(s))
    assert.ok(!final.overflow && !final.chart,'Places must replace the profile on a narrow screen')
    await shot('narrow-places')
    await checkPalette()
    await click('#toggle-profile')
    const profile=await wait('compact profile',s=>s.chart && !s.expanded && !s.guide && settled(s))
    assert.equal(profile.selected,expanded.xue)
    await call('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:false})
    const landscape=await wait('side profile',s=>s.width===844 && s.chart && settled(s))
    assert.ok(landscape.nearest && !landscape.overflow)
    assert.equal(landscape.readout,final.readout)
    assert.ok(await evaluate('document.getElementById("profile").getBoundingClientRect().right<=document.getElementById("scene").getBoundingClientRect().left'))
    await click('#toggle-guide')
    await wait('side guide',s=>s.guide && !s.chart && !s.expanded && settled(s))
    await click('#stops button[data-id="'+expanded.xue+'"]')
    const chosen=await wait('return to trail',s=>s.nearest && !s.guide && !s.expanded && !s.chart && settled(s))
    assert.equal(chosen.selected,expanded.xue)
    await click('#to-trail')
    await wait('nearest chainage',s=>s.nearest && s.readout===final.readout && !s.overflow && settled(s))
    console.log(JSON.stringify({counts,final}))
    complete = true
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
    const drained = await evaluate('window.ancientTest?.close()')
    if (complete) assert.ok(drained,'Viewer did not drain cleanly on pagehide')
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
