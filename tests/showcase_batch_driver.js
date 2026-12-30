'use strict'

// Run with scripts/run_chromium_evidence.js from a loopback /assets/release.json.
// The watcher is installed before page scripts and rejects unexpected sources.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const watch=require('./showcase_requests')

function observe(watch) {
  if (!location.pathname.startsWith('/showcase/')) return
  const network=watch(null,9000),errors=[]
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  let viewer
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>viewer=await create(options)
  }})
  window.batch={
    read() {
      const s=viewer?.getStatus(),scene=s?.scene
      return {errors,network,pathname:location.pathname,title:document.title,imagery:s?.imageryId,
        state:document.documentElement.dataset.scene,loading:document.querySelector('#status')?.innerText,
        overflow:document.documentElement.scrollWidth>innerWidth,
        // At eye level the maximum available imagery zoom can limit the
        // final resolution. Still require real terrain and aerial coverage.
        ready:!!(scene?.coverage.current && scene?.camera.mode==='idle' &&
          (scene.ready || (location.pathname==='/showcase/skyline/' && scene.status!=='failed')) &&
          network.manifest && network.descriptor && network.imagery)}
    },
    async close() {
      dispatchEvent(new Event('pagehide'))
      for(let n=0;n<100;n++) {
        await new Promise(resolve=>setTimeout(resolve,50))
        const d=viewer.diagnostics.snapshot().resources
        if (d.coreDrained && !d.physicalInFlight && !d.terrainPhysicalInFlight && !d.gpuBytes)
          return errors.length===0 && !network.invalid
      }
      return false
    }
  }
}

module.exports=async ({call,evaluate,deadline})=>{
  const home=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(home.hostname,'127.0.0.1')
  const dir=process.env.SHOWCASE_SHOTS
  // GPX import and road playback have dedicated drivers with their own fixtures.
  const cases=(process.env.SHOWCASE_CASES||'dem-study,historic-cities,heritage-sites,attractions').split(',')
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')('+watch+')'})
  async function shot(name) {
    if (!dir) return
    const {width,height,y}=await evaluate('({width:innerWidth,height:innerHeight,y:scrollY})')
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:82,
      clip:{x:0,y,width,height,scale:Math.min(1,800/Math.max(width,height))}})
    fs.writeFileSync(path.join(dir,name+'.jpg'),Buffer.from(data,'base64'))
  }
  const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const check=async expr=>assert.ok(await evaluate(expr),expr)
  async function navigate(url) {
    try { await call('Page.navigate',{url}) }
    catch(error) {
      // Navigation may commit after the command deadline on slow disks.
      if (!/command timed out: Page.navigate/.test(error.message)) throw error
    }
  }
  async function directory() {
    for (const name of ['','passes','cities','hiking']) {
      const route='/showcase/'+(name?'collections/'+name+'/':'')
      await size(1360,860)
      await navigate(home.origin+route)
      for(let n=0;n<100;n++) {
        await wait(100)
        if (await evaluate('location.pathname==='+JSON.stringify(route)+' && document.readyState==="complete"')) break
      }
      assert.equal(await evaluate('location.pathname'),route)
      await check('!!document.querySelector(".showcase") && !batch.read().overflow')
      await evaluate('Promise.all(Array.from(document.querySelectorAll(".show-art img"),img=>{img.loading="eager";return img.decode()}))')
      await shot('directory-'+(name||'main'))
      if (!name) {
        await click('[data-filter=history]')
        await wait(200)
        await check('document.querySelectorAll(".show-card:not([hidden])").length===2')
        await check('document.querySelector("#show-count").textContent.match(/\\d+/g).join(",")==="2,3"')
        await click('[data-filter=all]')
        await wait(200)
        await check('document.querySelectorAll(".show-card:not([hidden])").length===13')
        await check('document.querySelector("#show-count").textContent.match(/\\d+/g).join(",")==="3,14"')
        await check('document.querySelectorAll(".collection-jumps a").length===4')
        await evaluate('scrollBy(0,innerHeight*.74)')
        await wait(500)
        await shot('directory-apps')
        await evaluate('scrollTo(0,0)')
      } else {
        const count={passes:3,cities:5,hiking:8}[name]
        await check('document.querySelectorAll(".stops a").length==='+count)
      }
      await size(390,844)
      await wait(500)
      await shot('directory-'+(name||'main')+'-narrow')
      const status=await evaluate('batch.read()')
      assert.ok(!status.overflow && !status.errors.length && !status.network.requests,JSON.stringify(status))
    }
  }
  const shortcuts={
    passes:['passes','scene=sea','[data-scene=sea]','[data-scene=town]','town'],
    city:['historic-cities','place=longxing','#stops [data-id=longxing]','#stops [data-id=rongguo]','rongguo'],
    taishan:['taishan','route=dongyudao','#routes [data-route=dongyudao]','#routes [data-route=hongmen]','hongmen'],
    huihang:['ancient-trails','section=turn','[data-section=turn]','[data-section=climb]','climb']
  }
  for (const id of cases) {
    if (id==='directory') { await directory(); continue }
    const [slug,query,button,change,value]=shortcuts[id]||[id,'terrain=srtm&imagery=none&offline=1']
    const route='/showcase/'+slug+'/'
    async function ready(expr='true') {
      const end=Math.min(deadline-5000,Date.now()+65000)
      let s
      while(Date.now()<end) {
        await wait(160)
        try {s=await evaluate('window.batch?.read()')} catch(e) {
          if (/execution context/i.test(e.message)) continue
          throw e
        }
        if(s?.pathname!==route) continue
        if(s.errors.length || s.network.invalid || s.state==='failed') break
        if(s.ready && await evaluate(expr)) {
          assert.ok(!s.overflow,id+' width')
          assert.equal(s.imagery,'bing-aerial')
          return s
        }
      }
      throw Error(id+' '+expr+' '+JSON.stringify(s))
    }
    try {
      await size(1360,860)
      await navigate(home.origin+route+'?'+query)
      if (button) {
        await ready('document.querySelector('+JSON.stringify(button)+')?.getAttribute("aria-pressed")==="true"')
        await shot(id+'-shortcut')
        await click(change)
        await check('new URL(location.href).searchParams.get("'+query.split('=')[0]+'")==="'+value+'"')
        await check('document.querySelector('+JSON.stringify(change)+').getAttribute("aria-pressed")==="true"')
        assert.ok(await evaluate('batch.close()'),id+' resources after pagehide')
        console.log(id,query,'passed')
        continue
      }
      await ready('!document.querySelector("#status")?.offsetWidth')
      await wait(380)
      await shot(id)
      if(id==='skyline') {
        await ready('document.querySelectorAll("#overlay button.map-pin:not([hidden])").length===3')
        await check('document.querySelector("#heading").textContent==="329°"')
        await click('#right')
        await ready('document.querySelector("#heading").textContent!=="329°"')
        await click('#reset')
        await ready('document.querySelector("#heading").textContent==="329°"')
        await click('[data-eye="60"]')
        await check('document.querySelectorAll("#peaks [data-blocked=true]").length===1')
        await click('#overlay [data-id=zhangren]')
        await ready('document.querySelector("#result").dataset.blocked==="true"')
        await click('#mode')
        await ready('document.querySelector("#bearing").hidden')
        await evaluate('document.querySelector("#profile-plot").focus()')
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36})
        await check('document.querySelector("#profile-plot").getAttribute("aria-valuenow")==="0"')
        await click('#critical')
        await check('document.querySelector("#gap").dataset.negative==="true"')
        await shot(id+'-overview')
        await click('[data-eye="45"]')
        await check('document.querySelectorAll("#peaks [data-blocked=true]").length===2')
        await click('[data-eye="30"]')
        await check('document.querySelectorAll("#peaks [data-blocked=true]").length===3')
        await click('#stations [data-station=wangmu]')
        await check('document.querySelectorAll("#peaks [data-blocked=true]").length===3')
        await click('#mode')
        await click('#stations [data-station=zhanlu]')
        await click('#peaks [data-peak=yuhuang]')
        await click('[data-eye="90"]')
        await ready('!document.querySelector("#bearing").hidden')
      } else if(id==='dem-study') {
        await check('document.querySelectorAll("[data-curve]").length===2 && document.querySelector("#mean").innerText==="5.60 m"')
        await click('[data-view=delta]')
        await check('document.querySelectorAll("[data-sample]").length===69')
        await click('[data-range=coast]')
        await ready('document.querySelectorAll("[data-sample]").length===40')
        await evaluate('document.querySelector("#slider").focus()')
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36})
        await check('document.querySelector("#slider").getAttribute("aria-valuenow")==="29"')
        await shot(id+'-coast')
        await click('[data-range=hill]')
        await ready('document.querySelectorAll("[data-sample]").length===11')
        await click('#extreme')
        await ready('document.querySelector("#delta").textContent==="+42.94 m"')
        await click('[data-view=both]')
      } else {
        const filters={'historic-cities':[['district',2]],'heritage-sites':[['tomb',2],['building',7]],
          attractions:[['4A',3],['5A',14]]}
        for(const [key,count] of filters[id]) {
          await click('[data-filter="'+key+'"]')
          await check('document.querySelectorAll("#directory [data-entry]").length==='+count)
        }
        const entry={'historic-cities':'longxing','heritage-sites':'xuanhua',attractions:'tangshan'}[id]
        await click('#directory [data-entry="'+entry+'"]')
        await ready('!!document.querySelector("#stops [data-id]")')
        if(id!=='historic-cities') await check('document.querySelectorAll("#stops [data-id]").length>=2')
        await click('#stops [data-id]:last-child')
      }
      await ready()
      await click('#source')
      await check('document.querySelector("#info").open')
      await click('#info .case-guide summary')
      await check('!!document.querySelector("#info details[open] .snippet [data-copy]")')
      await check('!!document.querySelector("#info [data-copy-scene]")')
      await check('document.querySelector("#info").scrollWidth<=document.querySelector("#info").clientWidth')
      await evaluate('document.querySelector("#info").close()')
      await click('#reset')
      await size(390,844)
      await wait(800)
      const s=await ready()
      await shot(id+'-narrow')
      console.log(id,s.state,s.network.requests,s.errors)
      assert.ok(await evaluate('batch.close()'),id+' resources after pagehide')
    } catch(e) {
      await shot(id+'-failed').catch(()=>{})
      throw e
    }
  }
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
