'use strict'

// Run with scripts/run_chromium_evidence.js against a local WebGL fixture.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')

function observe() {
  const $=selector=>document.querySelector(selector)
  const errors=[]
  let viewer
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk) {
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>viewer=await create(options)
  }})
  function annotations() {
    const pins=Array.from(document.querySelectorAll('#overlay .map-pin:not([hidden])'),el=>{
      const {left,top,width,height}=el.getBoundingClientRect()
      return [el.dataset.id,left,top,width,height,el.style.transform]
    })
    const paths=Array.from(document.querySelectorAll('.sky-lines path,.sky-lines circle'),el=>
      ['d','visibility','cx','cy'].map(name=>el.getAttribute(name)))
    return {pins,paths,heading:$('#heading').textContent}
  }
  // Read a reduced sample of the lower map once per action. Compare the
  // actual terrain pixels, so a black or empty transition cannot pass.
  function sample(el) {
    const canvas=document.createElement('canvas')
    canvas.width=96
    canvas.height=32
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(el,0,el.height/2,el.width,el.height/2,0,0,96,32)
    return ctx.getImageData(0,0,96,32).data
  }
  async function change(selectors) {
    const before=JSON.stringify(annotations()),source=sample($('#globe'))
    const started=performance.now()
    let held,frames=0,uncovered=0,hiddenBaseFrames=0,moved=0,maxDifference=0
    const step=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    do {
      if (selectors.length && frames%3===0) $(selectors.shift()).click()
      const still=$('.previous-terrain')
      const {scene,terrainSelection}=viewer.getStatus()
      if (!still && !selectors.length && scene.coverage.current) break
      if (!still || !still.offsetWidth || (held && still!==held)) uncovered++
      if (terrainSelection.presentedViewRevision===-1 && still) hiddenBaseFrames++
      if (still && !held) {
        held=still
        const buffer=sample(still)
        for (let i=0;i<source.length;i++) maxDifference=Math.max(maxDifference,Math.abs(source[i]-buffer[i]))
        if (Math.max(...buffer.filter((_,i)=>i%4!==3))<20) throw Error('Black terrain buffer')
      }
      if (JSON.stringify(annotations())!==before) moved++
      frames++
      await step()
    } while (performance.now()-started<6000)
    const {scene}=viewer.getStatus()
    return {frames,ms:Math.round(performance.now()-started),uncovered,moved,hiddenBaseFrames,maxDifference,
      ready:scene.coverage.current && !$('.previous-terrain'),changed:JSON.stringify(annotations())!==before,errors}
  }
  window.lookout={annotations,change,available:()=>!!(viewer?.getStatus().renderer.quality.geometryTargetComplete &&
    $('#status')?.hidden && !$('#compare')?.disabled && !$('#photo')?.hidden)}
}

module.exports=async ({call,evaluate,deadline})=>{
  const base=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(base.hostname,'127.0.0.1')
  const dir=process.env.SHOWCASE_SHOTS,summary=[]
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
  for (const [width,height,dpr] of [[1360,860,1],[390,844,2]]) {
    const mobile=dpr>1
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile})
    await call('Emulation.setTouchEmulationEnabled',{enabled:mobile})
    await call('Page.navigate',{url:base.origin+'/showcase/skyline/?photo=1&panel=0'})
    const end=Math.min(deadline-5000,Date.now()+60000)
    do {
      await wait(150)
      if (await evaluate('window.lookout?.available() && innerWidth==='+width)) break
      assert.ok(Date.now()<end,'Lookout did not start')
    } while (true)
    const before=await evaluate('lookout.annotations()')
    assert.equal(before.pins.length,6)
    for (let i=0;i<5;i++) {
      await evaluate('document.querySelector("#compare").click()')
      await wait(100)
      assert.deepEqual(await evaluate('lookout.annotations()'),before)
      assert.equal(await evaluate('document.querySelector("#photo").hidden'),i%2===0)
    }
    const [first,second]=width===390?['#tilt','#tilt-down']:['#right','#left']
    for (const action of [first,second,'[data-lens=wide]','[data-lens=group]','[data-lens=detail]','rapid']) {
      const selectors=action==='rapid'?[second,first,'[data-lens=wide]','[data-lens=group]']:[action]
      if (width===390) await evaluate('if (document.getElementById("camera-angle").hidden) document.getElementById("camera-toggle").click()')
      await evaluate('window.measuring=lookout.change('+JSON.stringify(selectors)+'); true')
      if (dir && action===first) {
        await wait(80)
        const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:78,
          clip:{x:0,y:0,width,height,scale:Math.min(1,780/(dpr*Math.max(width,height)))}})
        fs.writeFileSync(path.join(dir,'lookout-turn-'+width+'.jpg'),Buffer.from(data,'base64'))
      }
      const phase=await evaluate('window.measuring')
      console.log(width,action,phase.ms+' ms',phase.frames,'frames,',phase.hiddenBaseFrames,'base frames covered')
      summary.push({width,height,dpr,action,...phase})
      if (dir) fs.writeFileSync(path.join(dir,'lookout.json'),JSON.stringify(summary,null,2))
      assert.deepEqual(phase.errors,[])
      assert.ok(phase.ready && phase.changed && phase.frames>0,JSON.stringify(phase))
      assert.equal(phase.moved+phase.uncovered,0)
      assert.ok(phase.maxDifference<=2,'Last displayed terrain pixels changed')
    }
  }
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
