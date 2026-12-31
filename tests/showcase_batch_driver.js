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
  // Case pages catch render failures and replace the canvas with a retry
  // message. Keep the error for the test report even after viewer teardown.
  let viewer,initialFov,lastError
  const logError=console.error.bind(console)
  console.error=(...args)=>{
    const error=args.find(value=>value instanceof Error)
    if (error) lastError=(error.stack || error.message).slice(0,700)
    logError(...args)
  }
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>{
      initialFov=options.verticalFovRadians
      return viewer=await create(options)
    }
  }})
  window.batch={
    budgets() {
      const {profile,budget,resources}=viewer.getStatus()
      const {storage}=viewer.diagnostics.snapshot().navigation
      const MiB=1048576
      return {profile,total:budget.maximumResourceBytes/MiB,textures:resources.limits.textures/MiB,
        records:storage.maximumRecordBytes/MiB,heights:storage.maximumHeightBytes/MiB}
    },
    framing() {
      const {camera}=viewer
      const {headingDegrees,pitchDegrees,position}=camera.getView()
      return {headingDegrees,pitchDegrees,position,fov:camera.getVerticalFovRadians?.(),
        height:document.querySelector('#globe').clientHeight,
        ridge:document.querySelector('#overlay .ridge').getAttribute('d')}
    },
    lens(expected) {
      const {camera}=viewer,canvas=document.querySelector('#globe'),overlay=document.querySelector('#overlay')
      const native=typeof camera.setVerticalFovRadians==='function'
      const fov=native?camera.getVerticalFovRadians():initialFov
      if (native && (canvas.clientWidth!==overlay.clientWidth || canvas.clientHeight!==overlay.clientHeight)) return false
      if (expected===undefined) return !camera.getView().fixedPosition && Math.abs(fov-initialFov)<1e-7
      if (native && !camera.getView().fixedPosition) return false
      const aspect=native?canvas.width/canvas.height:canvas.clientWidth/canvas.clientHeight
      return Math.abs(360/Math.PI*Math.atan(Math.tan(fov/2)*aspect)-expected)<(native ? .001 : .1)
    },
    read() {
      const s=viewer?.getStatus(),scene=s?.scene
      return {errors,lastError,network,pathname:location.pathname,title:document.title,imagery:s?.imageryId,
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
    const {width,height,y,dpr}=await evaluate('({width:innerWidth,height:innerHeight,y:scrollY,dpr:devicePixelRatio})')
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:82,
      clip:{x:0,y,width,height,scale:Math.min(1,800/(dpr*Math.max(width,height)))}})
    fs.writeFileSync(path.join(dir,name+'.jpg'),Buffer.from(data,'base64'))
  }
  const size=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
  const click=selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
  const check=async expr=>assert.ok(await evaluate(expr),expr)
  const desktopBudgets={profile:'desktop',total:552,textures:224,records:48,heights:80}
  const photoOn='document.querySelector("#compare").getAttribute("aria-pressed")==="true" && '+
    'document.querySelector("#photo").naturalWidth===1657 && document.querySelector("#photo").offsetWidth>0'
  const photoOff='document.querySelector("#compare").getAttribute("aria-pressed")==="false" && '+
    '!document.querySelector("#photo").offsetWidth && !document.querySelector("#mix").offsetWidth'
  async function checkBlend() {
    const layout=await evaluate(`(() => {
      const button=document.querySelector('#compare').getBoundingClientRect()
      const blend=document.querySelector('.compare-control #blend').getBoundingClientRect()
      const slider=document.querySelector('#mix')
      const track=slider.getBoundingClientRect()
      const center=button.left+button.width/2
      const elements=document.querySelectorAll('header .brand,#stations,#ridge,#mode,#source,#overlay .map-pin:not([hidden])')
      const overlaps=Array.from(elements).filter(el=>{
        const box=el.getBoundingClientRect()
        return box.right>blend.left && box.left<blend.right && box.bottom>blend.top && box.top<blend.bottom
      }).map(el=>el.id||el.dataset.id||el.className)
      return {
        anchored:blend.top>=button.bottom && center>=blend.left && center<=blend.right,
        fits:blend.left>=0 && blend.right<=innerWidth && blend.bottom<=innerHeight,
        reachable:document.elementFromPoint(track.left+track.width/2,track.top+track.height/2)===slider,
        overlaps
      }
    })()`)
    assert.deepEqual(layout,{anchored:true,fits:true,reachable:true,overlaps:[]})
  }
  async function defaultSkyline(ready,name) {
    await ready(photoOn+' && document.querySelector("#mix").offsetWidth>0 && '+
      'document.querySelectorAll("#overlay button.map-pin:not([hidden])").length===6')
    await check('document.querySelector("#mix").value==="75" && document.querySelector("#photo").style.opacity==="0.75"')
    await check('document.querySelector("#analysis").hidden && document.querySelector("#scene").clientHeight===innerHeight')
    await check('document.querySelector("#toggle-analysis").getAttribute("aria-expanded")==="false"')
    await checkBlend()
    await shot(name)
    const before=await evaluate('batch.framing()')
    await click('#compare')
    await ready(photoOff+' && batch.lens(20.26)')
    assert.deepEqual(await evaluate('batch.framing()'),before)
    await click('#compare')
    await ready(photoOn)
    assert.deepEqual(await evaluate('batch.framing()'),before)
  }
  const summitSpan=()=>evaluate(`(() => {
    const peaks=Array.from(document.querySelectorAll('.sky-lines circle:not(.sample)[visibility=visible]'),p=>p.cx.baseVal.value)
    return peaks.length===6?Math.max(...peaks)-Math.min(...peaks):0
  })()`)
  async function compareSkyline(ready,name,lens) {
    const heading=await evaluate('document.querySelector("#heading").textContent')
    const height=await evaluate('document.querySelector("#scene").clientHeight')
    await check(photoOff)
    await click('#compare')
    await ready(photoOn+' && document.querySelector("#mix").offsetWidth>0')
    await check('document.querySelector("#lenses").hidden && document.querySelector("#tools").hasAttribute("data-locked")')
    await check('document.querySelectorAll("#overlay button.map-pin:not([hidden])").length===6 && '+
      'document.querySelector("#overlay .ridge").getAttribute("d").length>100')
    await checkBlend()
    await click('#terrain-only')
    await check('document.querySelector("#photo").style.opacity==="0"')
    await click('#photo-only')
    await check('document.querySelector("#photo").style.opacity==="1"')
    await evaluate(`(() => {
      const slider=document.querySelector('#mix')
      slider.value=65
      for (const type of ['input','change']) slider.dispatchEvent(new Event(type,{bubbles:true}))
    })()`)
    await check('document.querySelector("#photo").style.opacity==="0.65"')
    await shot(name)
    await click('#toggle-analysis')
    await ready('document.querySelector("#analysis").hidden && document.querySelector("#scene").clientHeight===innerHeight')
    await check('document.querySelector("#toggle-analysis").getAttribute("aria-expanded")==="false"')
    await check('new URL(location.href).searchParams.get("mix")==="65"')
    await check(photoOn+' && document.querySelector("#photo").style.opacity==="0.65"')
    await shot(name+'-full')
    await click('#toggle-analysis')
    await ready('!document.querySelector("#analysis").hidden && document.querySelector("#scene").clientHeight==='+height)
    await check('document.querySelector("#toggle-analysis").getAttribute("aria-expanded")==="true"')
    await check('document.querySelector("#profile-plot .curve")?.getTotalLength()>0')
    await click('#compare')
    await ready(photoOff+' && batch.lens('+lens+') && document.querySelector("#heading").textContent==='+JSON.stringify(heading))
    await check('!document.querySelector("#lenses").hidden && !document.querySelector("#tools").hidden')
  }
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
      if (id!=='skyline') await shot(id)
      if(id==='skyline') {
        assert.deepEqual(await evaluate('batch.budgets()'),desktopBudgets)
        await defaultSkyline(ready,id)
        await click('#compare')
        await ready(photoOff+' && batch.lens(20.26)')
        await check('document.querySelector("#analysis").hidden')
        await click('#toggle-analysis')
        await ready('!document.querySelector("#analysis").hidden && document.querySelector("#profile-plot .curve")?.getTotalLength()>0')
        await check('new URL(location.href).searchParams.get("photo")==="0" && new URL(location.href).searchParams.get("panel")==="1"')
        const visible='document.querySelectorAll("#overlay button.map-pin:not([hidden])").length'
        const ridge='document.querySelector("#overlay .ridge").getAttribute("d")'
        const heading='document.querySelector("#heading").textContent'
        await ready(visible+'===6 && '+heading+'==="131°" && '+ridge+'.length>100')
        await check('batch.lens(20.26)')
        await check('document.querySelector("#overlay [data-id=gongga] span").textContent==="7508.9 m"')
        const groupSpan=await summitSpan()
        await shot(id+'-peaks')
        await click('#right')
        await ready(heading+'!=="131°"')
        await click('#ridge')
        await ready(ridge+'===""')
        await check(heading+'!=="131°"')
        await click('#ridge')
        await click('#reset')
        await ready(heading+'==="131°" && '+ridge+'.length>100')
        await click('[data-lens=wide]')
        await ready(heading+'==="132°" && '+visible+'===6')
        await check('batch.lens(44)')
        const wideSpan=await summitSpan()
        assert.ok(wideSpan>0 && groupSpan>wideSpan*1.9,'Expected the peaks to fill substantially more of the group view')
        console.log('Gaoersi six-peak span in CSS px', {panorama:wideSpan,peaks:groupSpan})
        await shot(id+'-panorama')
        await click('#overlay [data-id=jiazi]')
        await ready(heading+'==="123°"')
        await check('batch.lens(44)')
        await click('[data-lens=detail]')
        await ready(visible+'<6 && '+visible+'>0')
        await check('batch.lens(12)')
        await compareSkyline(ready,'skyline-photo',12)
        await click('#compare')
        await ready(photoOn)
        await click('#mode')
        await ready('document.querySelector("#bearing").hidden && '+ridge+'===""')
        await check(photoOff+' && document.querySelector("#compare").disabled')
        await check('batch.lens()')
        await evaluate('document.querySelector("#profile-plot").focus()')
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36})
        await check('document.querySelector("#profile-plot").getAttribute("aria-valuenow")==="0"')
        await click('#critical')
        await check('Number(document.querySelector("#profile-plot").getAttribute("aria-valuenow"))>0')
        await shot(id+'-overview')
        for (const height of [45,30,90,60]) {
          await click('[data-eye="'+height+'"]')
          await check('new URL(location.href).searchParams.get("eye")==="'+height+'"')
        }
        await click('#stations [data-station=yaha]')
        await check('document.querySelector("#peaks button[aria-pressed=true]").dataset.peak==="gongga"')
        await click('#mode')
        await ready(heading+'==="116°" && '+visible+'===3')
        await check(photoOff+' && document.querySelector("#compare").disabled')
        await check('batch.lens(55)')
        await shot(id+'-yaha')
        await click('[data-lens=wide]')
        await ready('batch.lens(82) && '+visible+'===3')
        await shot(id+'-yaha-panorama')
        await click('#stations [data-station=gaoersi]')
        await ready(heading+'==="131°" && '+visible+'===6')
        await check('batch.lens(20.26)')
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
      if (id==='skyline') {
        await check('document.querySelector("#info #reading").innerText.trim().length>0')
        await check(`Array.from(document.querySelectorAll('#reading a[href]')).filter(a=>
          a.offsetWidth && a.innerText.trim() && /^https?:$/.test(a.protocol) && a.origin!==location.origin).length>=2`)
        await shot(id+'-reading')
      }
      await click('#info .case-guide summary')
      await check('!!document.querySelector("#info details[open] .snippet [data-copy]")')
      await check('!!document.querySelector("#info [data-copy-scene]")')
      await check('document.querySelector("#info").scrollWidth<=document.querySelector("#info").clientWidth')
      await evaluate('document.querySelector("#info").close()')
      await click('#reset')
      await size(390,844)
      await wait(800)
      const s=await ready()
      if (id==='skyline') await check('batch.lens(20.26)')
      await shot(id+'-narrow')
      if (id==='skyline') {
        await compareSkyline(ready,'skyline-photo-narrow',20.26)
        await click('#compare')
        await ready(photoOn)
        await click('#stations [data-station=yaha]')
        await ready(photoOff+' && batch.lens(55)')
        await check('document.querySelector("#compare").disabled')
        assert.ok(await evaluate('batch.close()'),'skyline resources after station change')
        // Exercise the first load in an embedded-browser-like environment.
        // Remove only the recent convenience APIs, keeping native fetch/abort.
        await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true})
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
        const legacy=await call('Page.addScriptToEvaluateOnNewDocument',{source:`
          Promise.withResolvers=AbortSignal.timeout=AbortSignal.any=AbortSignal.prototype.throwIfAborted=undefined
        `})
        await navigate(home.origin+route+'?debug=1')
        await ready('document.querySelector("#case-debug pre")?.textContent.includes("current=true")')
        await call('Page.removeScriptToEvaluateOnNewDocument',legacy)
        await check('!Promise.withResolvers && !AbortSignal.any && devicePixelRatio===3')
        await check('matchMedia("(pointer: coarse)").matches')
        assert.deepEqual(await evaluate('batch.budgets()'),desktopBudgets)
        await check('document.querySelector("#case-debug pre").textContent.includes("552 MiB")')
        await shot('skyline-startup')
        await click('#case-debug summary')
        await defaultSkyline(ready,'skyline-default-narrow')
        assert.ok(await evaluate('batch.close()'),'skyline resources after narrow default')
        await navigate(home.origin+route)
        await ready(photoOn)
        assert.deepEqual(await evaluate('batch.budgets()'),desktopBudgets)
        assert.ok(await evaluate('batch.close()'),'default desktop budgets on a touch screen')
        await navigate(home.origin+route+'?debug=1&profile=mobile')
        await ready('document.querySelector("#case-debug pre")?.textContent.includes("current=true")')
        await check('matchMedia("(pointer: coarse)").matches && batch.lens(20.26)')
        assert.deepEqual(await evaluate('batch.budgets()'),desktopBudgets)
        await check('document.querySelectorAll("#case-debug button").length===1')
        await check('document.querySelector("#case-debug pre").textContent.includes("552 MiB")')
        assert.ok(await evaluate('batch.close()'),'legacy links use the same Web defaults')
        await call('Emulation.setTouchEmulationEnabled',{enabled:false})
        await size(1440,900)
        await navigate(home.origin+route+'?station=gaoersi&photo=1&mix=75&panel=0&eye=45')
        await ready(photoOn+' && document.querySelector("#analysis").hidden')
        await check('document.querySelector("#photo").style.opacity==="0.75"')
        await check('document.querySelector("[data-eye][aria-pressed=true]").dataset.eye==="60"')
        await shot('skyline-photo-shared')
        await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
        await ready(photoOff+' && batch.lens(20.26)')
        await check('document.querySelector("[data-eye][aria-pressed=true]").dataset.eye==="45"')
        await check('document.querySelector("#analysis").hidden')
        await click('#toggle-analysis')
        await ready('!document.querySelector("#analysis").hidden && document.querySelector("#profile-plot .curve")?.getTotalLength()>0')
      }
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
