'use strict'

// Browser acceptance against the WebGL site fixture. Use real pointer hit
// testing, observe the SDK and write only local test outputs for QR decoding.
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const fs=require('node:fs')
const {assets}=require('../scripts/showcase')

function observe(){
  const state=window.posterTest={errors:[],draws:[],objectURLs:0}
  // Compare previews to the original encoded bytes without fetching a URL.
  const encode=HTMLCanvasElement.prototype.toBlob,createURL=URL.createObjectURL
  HTMLCanvasElement.prototype.toBlob=function(callback,type,quality){
    return encode.call(this,blob=>{
      if(type==='image/jpeg') state.encoded=blob
      callback(blob)
    },type,quality)
  }
  URL.createObjectURL=blob=>{
    if (blob.type==='image/jpeg') state.objectURLs++
    return createURL(blob)
  }
  addEventListener('error',e=>{if (e.message) state.errors.push(e.message)})
  addEventListener('unhandledrejection',e=>state.errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk){
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>{
      const viewer=state.viewer=await create(options)
      const draw=viewer.debug.setRendering
      viewer.debug.setRendering=options=>{
        const scene=viewer.getSceneState()
        state.draws.push({mode:options.mode,ready:scene.ready,current:scene.coverage.current,settled:scene.settled})
        return draw(options)
      }
      return viewer
    }
  }})
  state.box=selector=>{
    const el=document.querySelector(selector)
    if(!el) return null
    const {x,y,width,height}=el.getBoundingClientRect()
    const cx=x+width/2,cy=y+height/2,hit=document.elementFromPoint(cx,cy)
    return {x:cx,y:cy,width,height,enabled:!!hit && el.contains(hit) && !el.disabled,hit:hit?.id || hit?.tagName}
  }
  state.details=()=>{
    const {scene,view,imageryId}=state.viewer.getStatus()
    const {status,settled,waitingReasons,limitationReasons}=scene
    return {status,settled,waitingReasons,limitationReasons,view,imageryId,errors:state.errors,draws:state.draws.slice(-6),
      editor:document.querySelector('#poster-editor .poster-wait')?.innerText}
  }
  state.jpeg=async()=>{
    const img=document.querySelector('#poster-preview')
    await img.decode()
    const blob=state.encoded
    const reader=new FileReader()
    const url=await new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)})
    if (img.src!==url || !img.src.startsWith('data:image/jpeg;base64,') || state.objectURLs)
      throw Error('Expected the exact JPEG bytes as an inline image')
    const save=document.getElementById('poster-save')
    if (save.tagName==='A' && (save.href!==img.src || !save.download.endsWith('.jpg')))
      throw Error('Download must use the preview JPEG')
    if (!document.querySelector('.poster-meta span').textContent.endsWith(Math.ceil(blob.size/1024)+' KB'))
      throw Error('Poster file size does not match the encoded bytes')
    return {data:url.split(',')[1],size:[img.naturalWidth,img.naturalHeight]}
  }
}

module.exports=async({call,evaluate,deadline})=>{
  const base=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(base.hostname,'127.0.0.1')
  const cases=process.env.SHOWCASE_CASES?.split(',')||['globe',...Object.keys(assets)]
  const width=Number(process.env.POSTER_WIDTH||390),height=Number(process.env.POSTER_HEIGHT||844)
  const output=process.env.SHOWCASE_SHOTS
  const detailed=process.env.POSTER_ALL==='1'
  const actions=process.env.POSTER_ACTIONS==='1'
  const wechat=process.env.POSTER_WECHAT==='1'
  const mobile=width<1100
  await call('Page.enable')
  if (wechat) await call('Emulation.setUserAgentOverride',{
    userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/122.0 Mobile Safari/537.36 MicroMessenger/8.0'
  })
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
  await call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:mobile?2:1})
  await call('Emulation.setTouchEmulationEnabled',{enabled:mobile})
  async function until(test,ms=30000) {
    const limit=Math.min(deadline,Date.now()+ms)
    do {
      if(await evaluate(test).catch(()=>false)) return
      await wait(150)
    } while(Date.now()<limit)
    assert.fail('Timed out waiting for '+test)
  }
  async function tap(selector) {
    const box=await evaluate('posterTest.box('+JSON.stringify(selector)+')')
    assert.ok(box?.enabled && box.width>=44 && box.height>=44,selector+' '+JSON.stringify(box))
    const {x,y}=box
    if (mobile) {
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    } else {
      for(const type of ['mousePressed','mouseReleased']) await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1})
    }
    await wait(90)
  }
  async function screen(file) {
    if(!output) return
    const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:79})
    fs.writeFileSync(output+'/'+file+'.jpg',Buffer.from(data,'base64'))
  }
  const sizes=[[1440,1800],[1920,1080],[1440,1440],[1080,1920],[1440,1920]]
  for(const id of cases) {
    const path=id==='globe'?'/demo/globe/':id==='none'?'/demo/globe/?imagery=none':'/showcase/'+id+'/?test=omit'
    const start=Date.now()
    try {
      await call('Page.navigate',{url:base.origin+path})
      await wait(650)
      await until('window.posterTest?.viewer && document.querySelector("#make-poster").offsetWidth>=44')
      await wait(200)
      const route=['taishan','gpx','sichuan-drive'].includes(id)
      if(actions) {
        await until('posterTest.viewer.getSceneState().ready',60000)
        // Model the temporary old-frame overlay and cancel twice before
        // rendering. No partial map, encoded blob or stale callback may escape.
        await evaluate('document.querySelector("#globe,#terra-canvas").setAttribute("aria-busy","true")')
        await tap('#make-poster')
        await until('document.querySelector("#poster-styles button")')
        await wait(660)
        assert.equal(await evaluate('!!document.querySelector("#poster-save[href]")'),false)
        await tap('[data-mode=terrain]')
        await tap('[data-mode=texture]')
        await tap('#poster-close')
        assert.equal(await evaluate('posterTest.objectURLs'),0)
        assert.deepEqual(await evaluate('posterTest.draws'),[])
        await evaluate('document.querySelector("#globe,#terra-canvas").removeAttribute("aria-busy")')
        if(route || id==='gorge') {
          const compact=await evaluate('!!document.getElementById("camera-toggle").offsetWidth')
          if(id==='gorge' && compact) await tap('#camera-toggle')
          await tap(route?'#play':'#orbit')
          if(route || !compact) await until('posterTest.viewer.getSceneState().camera.mode!=="idle"')
          else await until('posterTest.viewer.getSceneState().camera.mode==="idle"')
          await wait(920)
        }
      }
      await tap('#make-poster')
      await until('document.querySelector("#poster-editor[open]")',2000)
      const save=mobile?'button#poster-save:enabled:not([href]):not([download])':'a#poster-save[download][href^="data:image/jpeg;base64,"]'
      const done='document.querySelector('+JSON.stringify(save)+') && document.querySelector("#poster-preview:not([hidden])")?.complete'
      await until(done+' || !!document.querySelector("#poster-retry:not([hidden])")',67000)
      assert.ok(await evaluate('!!('+done+')'),'snapshot failed')
      const initial=await evaluate('posterTest.details()')
      if(actions && route) assert.equal(await evaluate('document.querySelector("#play").dataset.state'),'paused')
      if(actions && id==='gorge') assert.equal(await evaluate('posterTest.viewer.getSceneState().camera.mode'),'idle')
      if(actions) {
        await evaluate('document.querySelector("#poster-title").value="海报 / Terra";document.querySelector("#poster-title").dispatchEvent(new Event("input"))')
        await until(done)
        if(await evaluate('!!document.querySelector("#overlay,#pins")')) {
          await evaluate('document.getElementById("poster-labels").click()')
          await until(done)
        }
      }
      await screen(id+'-editor')
      for(const mode of id==='none'?['terrain']:['texture','terrain']) {
        if(mode==='terrain' && id!=='none') await tap('[data-mode=terrain]')
        for(let i=0;i<(detailed?5:1);i++){
          if(!await evaluate('document.querySelector("#poster-styles [aria-pressed=true]").value==="'+i+'"'))
            await tap('#poster-styles button[value="'+i+'"]')
          await until(done,10000)
          const {data,size}=await evaluate('posterTest.jpeg()')
          assert.deepEqual(size,sizes[i])
          if (mobile && i===(detailed?4:0)) {
            await evaluate('document.querySelector("#poster-save").scrollIntoView({block:"nearest"})')
            await tap('#poster-save')
            await until('document.querySelector("#poster-editor.enlarged #poster-preview")',1500)
            assert.ok(await evaluate('document.querySelector("#poster-close").classList.contains("back")'))
            assert.ok(await evaluate('document.querySelector("#poster-preview").src.startsWith("data:image/jpeg;base64,")'))
            await screen(id+'-'+mode+'-hold')
            await tap('#poster-close')
            assert.ok(await evaluate('!!document.querySelector("#poster-editor[open]:not(.enlarged)")'))
            assert.ok((await evaluate('posterTest.jpeg()')).data===data)
          }
          if (output) fs.writeFileSync(output+'/'+id+'-'+mode+'-'+i+'.jpg',Buffer.from(data,'base64'))
        }
      }
      await tap('#poster-close')
      await until('!document.querySelector("#poster-editor")',1500)
      const after=await evaluate('posterTest.details()')
      assert.deepEqual(after.view,initial.view)
      assert.equal(after.imageryId,initial.imageryId)
      assert.deepEqual(after.errors,[])
      assert.equal(await evaluate('posterTest.objectURLs'),0)
      assert.ok(after.draws.every(d=>d.current))
      if(id!=='none') assert.ok(after.draws.some(d=>d.mode==='height' && d.settled))
      assert.equal(await evaluate('posterTest.viewer.getState().renderer.mode'),id==='none'?'terrain':'texture')
      if(actions && route) {
        await tap('#play')
        await until('document.querySelector("#play").dataset.state==="playing"',2500)
      }
      console.log('PASS',id,Date.now()-start+'ms',initial.status,JSON.stringify(after.draws))
    } catch(error) {
      await screen(id+'-error')
      console.log('FAIL',id,error.message,JSON.stringify(await evaluate('posterTest.details()').catch(()=>null)))
      if(!process.env.POSTER_CONTINUE) throw error
      process.exitCode=1
    }
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
