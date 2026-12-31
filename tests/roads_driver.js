'use strict'

// Run with scripts/run_chromium_evidence.js from a loopback /assets/release.json.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const watch=require('./showcase_requests')

function instrument(watch) {
  if (!location.pathname.startsWith('/showcase/')) return
  const network=watch(null,15000),errors=[]
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  let viewer
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk){
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>viewer=await create(options)
  }})
  const $=id=>document.getElementById(id)
  window.roadsTest={
    read() {
      const state=viewer?.getStatus(),scene=state?.scene
      return {errors,requests:network.requests,invalid:network.invalid,id:document.body?.dataset.case,
        state:document.documentElement.dataset.scene,ready:network.manifest&&network.descriptor&&network.imagery&&
          state?.imageryId==='bing-aerial' && scene?.coverage.current && $('status').hidden,
        over:document.documentElement.scrollWidth>innerWidth,mode:scene?.camera.mode,
        playback:$('play')?.dataset.state,km:$('chart')?.getAttribute('aria-valuenow'),grade:$('grade')?.innerText,
        chapter:$('chapter')?.innerText,range:Math.round(state?.view.rangeMeters),
        visible:$('cursor') && !$('cursor').hidden,track:$('track')?.getTotalLength(),
        focus:$('highlight')?.getTotalLength(),line:$('line')?.style.left}
    },
    async close() {
      dispatchEvent(new Event('pagehide'))
      for(let i=0;i<90;i++){
        await new Promise(resolve=>setTimeout(resolve,50))
        const r=viewer.diagnostics.snapshot().resources
        if (r.coreDrained&&!r.physicalInFlight&&!r.terrainPhysicalInFlight&&!r.gpuBytes)
          return !errors.length && !network.invalid
      }
      return false
    }
  }
}

module.exports=async({call,evaluate,deadline})=>{
  const home=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(home.hostname,'127.0.0.1')
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument+')('+watch+')'})
  const dir=process.env.SHOWCASE_SHOTS
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
  const read=()=>evaluate('window.roadsTest?.read()')
  async function shot(name) {
    if (!dir) return
    const {width,height}=await evaluate('({width:innerWidth,height:innerHeight})')
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:80,
      clip:{x:0,y:0,width,height,scale:Math.min(1,800/Math.max(width,height))}})
    fs.writeFileSync(path.join(dir,name+'.jpg'),Buffer.from(data,'base64'))
  }
  for(const id of ['sichuan-drive','cycling']) {
    if (process.env.SHOWCASE_CASES && !process.env.SHOWCASE_CASES.split(',').includes(id)) continue
    async function wait(label,predicate) {
      const end=Math.min(deadline-5000,Date.now()+60000)
      let s
      while(Date.now()<end) {
        await delay(180)
        try {s=await read()} catch(e) {if(/execution context/i.test(e.message)) continue; throw e}
        if (s?.id!==id) continue
        if (s.errors.length || s.invalid || s.state==='failed') break
        if (predicate(s)) {
          console.log(id,label,JSON.stringify(s))
          assert.ok(!s.over)
          return s
        }
      }
      throw Error(label+' '+JSON.stringify(s))
    }
    const ready=s=>s.ready && s.mode==='idle' && s.track>20
    try {
      await size(1360,860)
      // A cold navigation can commit after the runner's 5s command timeout.
      // The wait below still requires the target case, terrain and imagery.
      try {
        await call('Page.navigate',{url:home.origin+'/showcase/'+id+'/?terrain=srtm&imagery=none&offline=1'})
      } catch (error) {
        if (!/timed out: Page.navigate/.test(error.message)) throw error
      }
      const overview=await wait('overview',ready)
      await delay(3000)
      await shot(id)
      if (id==='cycling') {
        assert.equal(overview.grade,'+13.0%')
        assert.equal(await evaluate('document.getElementById("chart").getAttribute("aria-valuemax")'),'20091')
        assert.ok(await evaluate('document.getElementById("sampling").textContent.includes("225")'))
        await click('#continuous')
        await wait('climb',s=>ready(s)&&s.grade==='+10.6%'&&s.range<overview.range&&s.focus>20)
        for(const [size,n] of [[1000,'+11.0%'],[2000,'+8.6%']]) {
          await click('[data-window="'+size+'"]')
          await wait('window '+size,s=>ready(s)&&s.grade===n&&s.focus>20)
        }
        await click('#height')
        await click('[data-rank="1"]')
        await wait('second climb',s=>ready(s)&&s.grade==='+7.0%')
        await shot(id+'-second')
      } else {
        await click('[data-leg="0"]')
        await wait('leg 1',s=>ready(s)&&s.focus>20&&s.range<overview.range)
        await click('[data-stop="zheduo"]')
        await wait('pass',s=>ready(s)&&s.chapter==='折多山口' && Number(s.km)>36000)
        await click('[data-leg="1"]')
        await wait('leg 2',s=>ready(s)&&Number(s.km)>77000)
        await click('#play')
        await wait('play',s=>s.playback==='playing'&&Number(s.km)>78700)
        await click('#play')
        const paused=await wait('pause',s=>s.playback==='paused')
        await delay(450)
        assert.equal((await read()).km,paused.km)
        await shot(id+'-playing')
        await click('#play')
        await wait('resume',s=>s.playback==='playing'&&Number(s.km)>Number(paused.km)+400)
        await click('#play')
      }
      const before=await read()
      await evaluate('(()=>{const c=document.getElementById("chart"); const r=c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent("click",{clientX:r.left+r.width*.39}))})()')
      await wait('chart',s=>ready(s)&&s.km!==before.km&&s.line!==before.line)
      await click('#source')
      assert.ok(await evaluate('document.getElementById("info").open'))
      await evaluate('document.getElementById("info").close()')
      const focused=await read()
      await click('#plus')
      await wait('zoom selected',s=>s.range<focused.range)
      await click('#reset')
      await wait('restore selected',s=>ready(s) && s.km===focused.km && Math.abs(s.range-focused.range)<1)
      await click('#overview')
      await size(390,844)
      await delay(900)
      await wait('portrait',ready)
      await shot(id+'-portrait')
      const check=async expr=>assert.ok(await evaluate(expr),expr)
      await check('!document.querySelector("#panel").offsetHeight && !document.querySelector("#chart").offsetHeight')
      await click('#guide')
      await check('!!document.querySelector("#panel").offsetHeight')
      await click('#toggle-profile')
      await check('!document.querySelector("#panel").offsetHeight && document.querySelector("#chart").offsetHeight>50')
      await size(844,390)
      await delay(520)
      await check('document.querySelector("#chart").getBoundingClientRect().right<=document.querySelector("#scene").getBoundingClientRect().left')
      await click('#guide')
      await check('!document.querySelector("#chart").offsetHeight && !!document.querySelector("#panel").offsetHeight')
      await click('#close')
      await click('#camera-toggle')
      await check('document.documentElement.scrollHeight<=innerHeight && [...document.querySelectorAll("#plus,#minus,#reset")].every(button=>{const r=button.getBoundingClientRect();return r.width>=44 && r.height>=44 && button.contains(document.elementFromPoint(r.left+22,r.top+22))})')
      if (id==='cycling') {
        await click('#next-climb')
        await check('document.querySelector("#ranks").children[1].getAttribute("aria-pressed")==="true"')
        await click('#previous-climb')
        await check('document.querySelector("#steepest").getAttribute("aria-pressed")==="true"')
      }
      assert.ok(await evaluate('roadsTest.close()'))
    } catch(e) {
      await shot(id+'-failed').catch(()=>{})
      throw e
    }
  }
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
