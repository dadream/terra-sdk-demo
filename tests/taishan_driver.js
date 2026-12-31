'use strict'

// For scripts/run_chromium_evidence.js on the authorized loopback gateway.
// Instrument the browser context only. The page runs the released SDK.
const assert = require('node:assert/strict')
const watchShowcaseRequests = require('./showcase_requests')
const {setTimeout:delay} = require('node:timers/promises')

function observe(watch,outage) {
  if (location.pathname!=='/showcase/taishan/') return
  const $ = id => document.getElementById(id)
  const errors = []
  let viewer, picks=0, pauses=0
  const network = watch(outage?'all':null)
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    Viewer.create = async options => {
      viewer = await create(options)
      const pick = viewer.pickGround.bind(viewer)
      viewer.pickGround = point=>{picks++; return pick(point)}
      viewer.on('cameramotion',motion=>{
        if (motion.mode!=='route-playing') return
        if (motion.paused) pauses++
        if (motion.reason==='started') {
          const {coverage,revisions} = viewer.getStatus().scene
          if (!coverage.current || !coverage.available || !(revisions.presented>=0))
            errors.push('Playback started without terrain at the starting camera')
        }
      })
      return viewer
    }
  }})
  window.trailTest = {
    recover(){ network.outage=null },
    project(point) { return viewer.project(point) },
    read() {
      const {requests,manifest,descriptor,imagery,blocked} = network
      if (network.invalid) throw Error('Unexpected showcase request or request limit')
      const status = viewer?.getStatus(), view = viewer?.camera.getView()
      const snapshot = viewer?.diagnostics.snapshot()
      return {page:location.pathname,ready:status?.scene.ready,source:status?.imageryId,manifest,descriptor,imagery,
        blocked,picks,pauses,notice:!$('notice').hidden,canvas:!$('globe').hidden,
        level:snapshot?.imagery?.maximumBoundLevel, fallback:snapshot?.resources.projectionFallbacks,
        presented:status?.scene.revisions.presented,progress:status?.scene.camera.progress,
        current:status?.scene.coverage.current && status.scene.terrain.targetMet,
        stroke:$('track').getTotalLength(),tilt:view?.tiltDegrees,mode:status?.scene.camera.mode,motion:$('play')?.dataset.state,heading:view?.headingDegrees,
        route:document.documentElement.dataset.route,distance:$('distance')?.textContent,
        pins:[...document.querySelectorAll('.pin')].filter(b=>b.checkVisibility({visibilityProperty:true})).map(b=>b.dataset.id),
        sights:[...document.querySelectorAll('#pins .sight')].filter(b=>b.checkVisibility({visibilityProperty:true})).map(b=>b.textContent),
        detail:$('detail').querySelector('h2')?.textContent,
        story:$('tour').hidden ? null : $('tour').querySelector('.story-copy')?.textContent,
        cursor:!$('cursor').hidden,readout:$('readout').textContent,
        failed:document.documentElement.dataset.scene==='failed',status:$('status')?.hidden ? '' : $('status')?.innerText,errors,requests}
    },
    async close() {
      dispatchEvent(new Event('pagehide'))
      if (!viewer) return false
      await viewer.destroy()
      const r=viewer.diagnostics.snapshot().resources
      return r.coreDrained && !r.physicalInFlight && !r.terrainPhysicalInFlight && !r.gpuBytes
    }
  }
}

module.exports = async ({call,evaluate,deadline}) => {
  const target = new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(target.hostname,'127.0.0.1')
  await call('Page.enable')
  const outage = process.env.TAISHAN_OUTAGE==='1'
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe.toString()+')('+watchShowcaseRequests.toString()+','+outage+')'})
  async function wait(until,timeout=40000) {
    const end = Math.min(deadline-4000,Date.now()+timeout)
    let state
    while (Date.now()<end) {
      await delay(100)
      try { state = await evaluate('window.trailTest?.read()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (state?.page!=='/showcase/taishan/') continue
      if (state.failed || state.errors.length) throw Error(JSON.stringify(state))
      if (await until(state)) return state
    }
    throw Error('Waiting for trail '+JSON.stringify(state))
  }
  const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const mouse = (type,x,y,down) => call('Input.dispatchMouseEvent',{type,x,y,buttons:down?1:0,
    button:'left',clickCount:type==='mouseMoved'?0:1})
  async function position(selector,x=.5,y=.5) {
    return evaluate('(()=>{ const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();'+
      'return [r.x+r.width*'+x+',r.y+r.height*'+y+'] })()')
  }
  async function press(point) {
    await mouse('mousePressed',...point,true)
    await mouse('mouseReleased',...point,false)
  }
  async function verifyRedGate() {
    const state = await wait(s=>s.route==='hongmen' && s.mode==='idle' && s.current &&
      s.pins.includes('hongmen') && s.pins.includes('yuhuangding'))
    assert.ok(state.tilt>80 && state.tilt<90 && state.heading<0 && state.heading>-25)
    const summit = require('../apps/site/showcase/taishan/trails.json').routes[0].points.at(-1)
    assert.ok(await evaluate(`(()=>{
      const pin=document.querySelector('.pin[data-id=yuhuangding]')
      const r=pin.getBoundingClientRect(), canvas=document.getElementById('globe').getBoundingClientRect()
      const x=r.left+r.width/2, y=r.top+r.height/2
      const endpoint=trailTest.project(${JSON.stringify(summit)})
      return endpoint.visible && pin.contains(document.elementFromPoint(x,y)) &&
        Math.abs(x-canvas.left-endpoint.x)<1 && endpoint.y+canvas.top-y>=23
    })()`),'Summit label should be tappable above the actual GPX endpoint')
  }
  async function verifySights(count) {
    const result = await evaluate(`(()=>{
      const marks = [...document.querySelectorAll('#plot [data-sight]')]
      const groups = [...document.querySelectorAll('#clusters > div')]
      const total = groups.reduce((sum,g)=>sum+1+Number(g.querySelector('[aria-haspopup]')?.textContent||0),0)
      const stations = document.querySelectorAll('#markers button')
      const start = parseFloat(stations[0].style.left), end = parseFloat(stations[stations.length-1].style.left)
      const line = document.querySelector('.elevation-line'), points = line.getAttribute('d').slice(1).split('L').map(p=>p.split(',').map(Number))
      const aligned = marks.every(mark=>{
        const {x,y,width,height} = mark.getBoundingClientRect()
        const plot = document.getElementById('plot').getBoundingClientRect()
        const s = x+width/2-plot.left, h = y+height/2-plot.top
        const i = Math.max(1,points.findIndex(p=>p[0]>=Math.min(end,s)))
        const [a,u] = points[i-1], [b,v] = points[i]
        return s>=start-.01 && s<=end+.01 && Math.abs(h-u-(v-u)*(s-a)/(b-a))<.1
      })
      return [Number(document.getElementById('along').textContent),total,new Set(marks.map(m=>m.dataset.sight)).size,aligned]
    })()`)
    assert.deepEqual(result,[count,count,count,true])
  }
  async function shot(name) {
    if (!process.env.TAISHAN_SCREENSHOTS) return
    const {data} = await call('Page.captureScreenshot',{format:'jpeg',quality:78})
    require('node:fs').writeFileSync(require('node:path').join(process.env.TAISHAN_SCREENSHOTS,name+'.jpg'),
      Buffer.from(data,'base64'))
  }
  // A whole-route overview can hide the stale surface until the very end.
  // Begin with a settled close-up so that the camera has to leave that mesh.
  async function ascent(route) {
    await click('#routes [data-route='+route+']')
    await click('#stops [data-id='+route+']')
    const start = await wait(s=>s.route===route && s.mode==='idle' && s.current && s.ready && s.detail)
    await click('#play')
    const seen = new Set()
    let minLevel=Infinity, samples=0, picks, half=false
    const finish = await wait(async s=>{
      if (s.mode==='route-playing') {
        picks ??= s.picks
        samples++
        minLevel = Math.min(minLevel,s.level)
        seen.add(s.presented)
        assert.equal(s.picks,picks,'Unexpected ground readback during ascent')
        assert.equal(s.fallback,start.fallback,'Reverted to the root terrain')
        assert.ok(s.presented>=0 && s.level>=10 && s.canvas,JSON.stringify(s))
        if (!half && s.progress>.48) { half=true; await shot(route+'-ascent') }
      }
      return s.motion==='done' && s.mode==='idle' && s.current
    },140000)
    assert.ok(half && samples>30 && seen.size>=4,'No terrain updates during playback')
    console.log({route,samples,minLevel,terrainUpdates:seen.size,pauses:finish.pauses-start.pauses})
    assert.equal(finish.pauses,start.pauses,'Unexpected automatic pause during continuous playback')
  }
  try {
    await call('Page.navigate',{url:target.origin+'/showcase/taishan/?terrain=srtm&imagery=none&offline=1'})
    if (outage) {
      const interrupted = await wait(s=>s.blocked>0 && s.notice)
      assert.ok(interrupted.canvas)
      await evaluate('trailTest.recover()')
    }
    const initial = await wait(s=>s.ready && s.route==='hongmen' && s.stroke>250)
    assert.equal(initial.source,'bing-aerial')
    assert.ok(initial.manifest && initial.descriptor && initial.imagery)
    assert.ok(initial.level>=10 && !initial.notice && initial.pins.includes('zhongtianmen'))
    await verifyRedGate()
    assert.ok(await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('#routes button')]
      const boxes = buttons.map(el=>el.getBoundingClientRect())
      return boxes.length===4 && boxes.every((b,i)=>b.left>innerWidth/2 && b.right<=innerWidth &&
        (!i || b.top>=boxes[i-1].bottom) && buttons[i].contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))
    })()`),'Expected four reachable controls in a vertical column on the right')
    console.log(initial)
    await shot('start')
    await press(await position('#close'))
    assert.ok(await evaluate('!document.querySelector("#panel").offsetHeight && !!document.querySelector("#toggle").offsetHeight'))
    await press(await position('#toggle'))
    assert.ok(await evaluate('!!document.querySelector("#panel").offsetHeight'))
    await wait(s=>s.sights.length>0)
    await verifySights(54)
    if (process.env.TAISHAN_FULL_PLAYBACK) {
      await ascent(process.env.TAISHAN_FULL_PLAYBACK)
      await click('#routes [data-route=hongmen]')
      await click('#home')
      await wait(s=>s.ready && s.route==='hongmen' && s.pins.includes('zhongtianmen'))
    }
    await press(await position('#along'))
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),54)
    await click('#all-sights')
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),80)
    await click('#atlas form button')
    await press(await position('#directory'))
    assert.ok(await evaluate('document.querySelector("#atlas").open'))
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),80)
    await shot('atlas')
    await click('#show-sights')
    await wait(s=>s.sights.length===0)
    await click('#show-sights')
    await wait(s=>s.sights.length>0)
    await click('#atlas form button')
    await mouse('mouseMoved',...await position('#chart',.35),false)
    await wait(s=>s.readout!==initial.readout)
    await press(await position('.pin[data-id=zhongtianmen]'))
    await wait(s=>s.readout.includes('3.85 km'))
    assert.equal(await evaluate('document.querySelector("#markers [aria-pressed=true]").dataset.id'),'zhongtianmen')
    await click('#bends')
    const section = await wait(s=>s.mode==='idle' && s.tilt>44 && s.current)
    console.log(section)
    await delay(1000)
    await shot('bends')
    await click('#look')
    await wait(s=>s.mode==='idle' && s.current && Math.abs(s.heading-section.heading)>90)
    await delay(1000)
    await shot('back')
    await click('#play')
    const playing = await wait(s=>s.mode==='route-playing' && s.motion==='playing' && s.story)
    assert.ok(playing.story?.length>10)
    assert.ok(await evaluate('document.querySelector("#clusters [aria-pressed=true]")?.textContent===document.querySelector("#tour h2")?.textContent'))
    await shot('story')
    await delay(600)
    const moving = await evaluate('trailTest.read()')
    assert.ok(moving.level>=10 && moving.canvas)
    assert.equal(moving.picks,playing.picks,'No synchronous GPU readbacks during playback')
    await click('#play')
    const paused = await wait(s=>s.motion==='paused')
    await delay(250)
    assert.equal((await evaluate('trailTest.read()')).readout,paused.readout)
    assert.equal((await evaluate('trailTest.read()')).story,paused.story)
    await click('#play')
    await wait(s=>s.motion==='playing')
    await click('#stops [data-id=zhongtianmen]')
    await click('#markers [data-id=hongmen]')
    await wait(s=>s.motion==='play' && s.mode==='idle' && s.current)
    assert.ok(await evaluate('document.getElementById("tour").hidden'))
    assert.equal(await evaluate('document.querySelector("#stops [aria-pressed=true]").dataset.id'),'hongmen')
    await click('#home')
    await wait(s=>s.current && s.mode==='idle' && s.readout===initial.readout)
    for (const [route,distance,count] of [['dongyudao','8.33',32],['tianwaicun','7.97',19],['taohuayu','13.00',7]]) {
      await click('#routes [data-route='+route+']')
      const state = await wait(s=>s.route===route && s.current && s.distance.startsWith(distance) && s.level>=10)
      console.log(state)
      await verifySights(count)
      await shot(route)
    }
    await press(await position('#clusters [data-sight]'))
    await wait(s=>s.detail==='元君庙' && s.readout.includes('最近点'))
    await click('#bends')
    await wait(s=>s.mode==='idle' && s.tilt>44 && s.current)
    await click('#home')
    await click('#source')
    assert.ok(await evaluate('document.getElementById("info").open'))
    await evaluate('document.getElementById("info").close()')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:820,deviceScaleFactor:1,mobile:false})
    await press(await position('#switch-route'))
    await press(await position('#routes [data-route=hongmen]'))
    await verifyRedGate()
    await press(await position('#camera-toggle'))
    const tilt=await evaluate('parseFloat(document.querySelector("[data-reading=pitch]").textContent)')
    await press(await position('#tilt-down'))
    await wait(s=>s.current && Math.abs(s.tilt-(tilt-5))<.1)
    await press(await position('#home'))
    await verifyRedGate()
    await press(await position('.pin[data-id=yuhuangding]'))
    await wait(s=>s.current && s.mode==='idle' && s.detail==='玉皇顶' && s.readout.includes('7.11 km'))
    await press(await position('#camera-toggle'))
    await press(await position('#home'))
    await verifyRedGate()
    assert.ok(await evaluate('!document.querySelector("#chart").offsetHeight'))
    await press(await position('#toggle-profile'))
    await wait(()=>evaluate('!!document.querySelector("#clusters [aria-haspopup]") && document.querySelector("#chart").offsetHeight>50'))
    await verifySights(54)
    await shot('narrow')
    const size = await evaluate('Number(document.querySelector("#clusters [aria-haspopup]").textContent)+1')
    await press(await position('#clusters [aria-haspopup]'))
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),size)
    await press(await position('#sights button'))
    await wait(s=>s.detail==='关帝庙')
    assert.equal(await evaluate('document.querySelector("#clusters [aria-pressed=true]").textContent'),'关帝庙')
    await press(await position('#close'))
    await press(await position('#toggle'))
    await press(await position('#directory'))
    await evaluate('document.getElementById("zone").value="hongmen";document.getElementById("zone").dispatchEvent(new Event("change"))')
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),25)
    await evaluate('document.getElementById("find").value="经石峪";document.getElementById("find").dispatchEvent(new Event("input"))')
    assert.equal(await evaluate('document.querySelectorAll("#sights button").length'),1)
    await press(await position('#sights button'))
    await wait(s=>s.mode==='idle' && s.current && s.detail==='经石峪' && s.readout.includes('最近点') && s.sights.includes('经石峪'))
    assert.ok(await evaluate('document.querySelector("#detail .story-copy").textContent.includes("金刚经")'))
    await shot('narrow-landmark')
    await evaluate('document.querySelector("#detail .steps button:last-child").scrollIntoView({block:"end"})')
    await press(await position('#detail .steps button:last-child'))
    await wait(s=>s.mode==='idle' && s.current && s.detail==='沿线位置' && !s.readout.includes('最近点'))
    await press(await position('#toggle-profile'))
    await press(await position('#bends'))
    await wait(s=>s.mode==='idle' && s.current && s.tilt>44)
    await shot('narrow-detail')
    await press(await position('#close'))
    assert.ok(await evaluate('!document.getElementById("panel").offsetWidth'))
    await press(await position('#toggle'))
    assert.ok(await evaluate('document.getElementById("stops").offsetWidth'))
    assert.ok(await evaluate('trailTest.close()'),'Viewer did not drain')
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
