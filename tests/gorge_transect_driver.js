'use strict'

// For scripts/run_chromium_evidence.js on the authorized loopback gateway.
// Instrument the browser context only. Both pages run the released SDK.
const assert = require('node:assert/strict')
const watchShowcaseRequests = require('./showcase_requests')
const {setTimeout:delay} = require('node:timers/promises')

function observe(watch) {
  if (!['/showcase/gorge/','/showcase/transect/'].includes(location.pathname)) return
  const $ = id => document.getElementById(id)
  const errors = []
  let viewer
  const network = watch(null)
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer = sdk.viewer.TerraViewer, create = Viewer.create.bind(Viewer)
    Viewer.create = async options => (viewer=await create(options))
  }})
  window.gorgeTest = {
    read() {
      const {requests,manifest,descriptor,imagery} = network
      if (network.invalid) throw Error('Unexpected showcase request or request limit')
      const status = viewer?.getStatus(), view = viewer?.camera.getView()
      return {page:location.pathname,ready:status?.scene.ready,source:status?.imageryId,manifest,descriptor,imagery,
        tilt:view?.tiltDegrees,mode:status?.scene.camera.mode,paused:viewer?.camera.getMotionState()?.paused,
        profile:$('profile')?.dataset.state,progress:$('progress')?.textContent,
        distance:$('distance')?.textContent,relief:$('relief')?.textContent,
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
  // Leave room for browser chrome on a short desktop. Presets must stay
  // reachable next to the desktop navigation controls.
  await call('Emulation.setDeviceMetricsOverride',{width:1360,height:717,mobile:false,deviceScaleFactor:1})
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe.toString()+')('+watchShowcaseRequests.toString()+')'})
  async function wait(id,until,timeout=40000) {
    const end = Math.min(deadline-4000,Date.now()+timeout)
    let state
    while (Date.now()<end) {
      await delay(100)
      try { state = await evaluate('window.gorgeTest?.read()') }
      catch (e) { if (/execution context/i.test(e.message)) continue; throw e }
      if (state?.page!=='/showcase/'+id+'/') continue
      if (state.failed || state.errors.length) throw Error(JSON.stringify(state))
      if (await until(state)) return state
    }
    throw Error('Waiting for '+id+' '+JSON.stringify(state))
  }
  const click = selector => evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const mouse = (type,x,y,down) => call('Input.dispatchMouseEvent',{type,x,y,buttons:down?1:0,
    button:'left',clickCount:type==='mouseMoved'?0:1})
  async function position(id,x=.5,y=.5) {
    return evaluate('(()=>{ const r=document.getElementById("'+id+'").getBoundingClientRect();'+
      'return [r.x+r.width*'+x+',r.y+r.height*'+y+'] })()')
  }
  async function press(point) {
    await mouse('mousePressed',...point,true)
    await mouse('mouseReleased',...point,false)
  }
  try {
    for (const id of ['gorge','transect']) {
      await call('Page.navigate',{url:target.origin+'/showcase/'+id+'/?terrain=srtm&imagery=none&offline=1'})
      // A cold Bing layer may still be refining while the transect samples
      // terrain. Require full readiness for both before exercising controls.
      const initial = await wait(id,s=>s.ready && (id==='gorge' || s.profile==='ready'),90000)
      assert.equal(initial.source,'bing-aerial')
      assert.ok(initial.manifest && initial.descriptor && initial.imagery)
      console.log(JSON.stringify(initial))
      if (id==='gorge') {
        assert.equal(await evaluate('document.querySelector("#camera-toggle").offsetWidth'),0)
        assert.ok(await evaluate(`(() => {
          const buttons = [...document.querySelectorAll('.strip button')]
          const boxes = buttons.map(el=>el.getBoundingClientRect())
          return boxes.length===3 && document.querySelector('#tools #orbit').offsetWidth>=44 && boxes.every((b,i)=>b.left>innerWidth/2 && b.right<=innerWidth &&
            (!i || b.top>=boxes[i-1].bottom) && buttons[i].contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))
        })()`),'Expected three reachable presets and an orbit control on the right')
        await click('[data-view=valley]')
        await wait(id,s=>s.ready && s.mode!=='flying' && s.tilt>55)
        await click('#orbit')
        await wait(id,s=>s.mode==='orbiting' && !s.paused)
        await click('#orbit')
        await wait(id,s=>s.paused)
        await click('#orbit')
        await wait(id,s=>s.mode==='orbiting' && !s.paused)
        await click('[data-view=ridge]')
        await wait(id,s=>s.ready && s.mode==='idle' && s.tilt>40 && s.tilt<55)
        await click('#home')
        await wait(id,s=>s.ready && s.tilt===0)
      } else {
        assert.ok(await evaluate('document.getElementById("section-line").getTotalLength()>100'))
        const before = await position('cursor')
        await mouse('mouseMoved',...await position('chart',.3),false)
        await wait(id,async ()=>Math.abs((await position('cursor'))[0]-before[0])>10)
        await click('#draw')
        await press(await position('globe',.38,.45))
        await press(await position('globe',.62,.55))
        const line = await wait(id,s=>s.profile==='ready' && s.distance!==initial.distance)
        const [x,y] = await position('a')
        await mouse('mousePressed',x,y,true)
        await mouse('mouseMoved',x+50,y+45,true)
        await mouse('mouseReleased',x+50,y+45,false)
        const custom=await wait(id,s=>s.profile==='ready' && s.distance!==line.distance)
        await click('#in')
        await click('#reset')
        await wait(id,s=>s.ready && s.profile==='ready' && s.distance===custom.distance && s.relief===custom.relief)
        await click('#home')
        await wait(id,s=>s.profile==='ready' && s.distance===initial.distance && s.relief===initial.relief)
      }
      await click('#help')
      assert.ok(await evaluate('document.getElementById("info").open'))
      const final = await evaluate('gorgeTest.read()')
      assert.deepEqual(final.errors,[])
      console.log(JSON.stringify(final))
      assert.ok(await evaluate('gorgeTest.close()'),'Viewer did not drain')
    }
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
