'use strict'

// Inject before the page starts so initial requests are counted too.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')

function observe() {
  if (location.pathname!=='/showcase/skyline/') return
  const $=selector=>document.querySelector(selector)
  const errors=[],counts={terrain:0,imagery:0,imageryTiles:0}
  addEventListener('error',e=>errors.push(e.message))
  addEventListener('unhandledrejection',e=>errors.push(String(e.reason)))
  const fetch=window.fetch.bind(window)
  window.fetch=(resource,init)=>{
    const url=new URL(resource.url||resource,location.href)
    if (url.pathname.startsWith('/terra/v1/datasets/')) counts.terrain++
    if (url.pathname.startsWith('/terra/v1/imagery/')) {
      counts.imagery++
      if (url.pathname.endsWith('/batch')) counts.imageryTiles+=init.body.byteLength/12
      else if (!url.pathname.endsWith('/bing-aerial')) counts.imageryTiles++
    }
    return fetch(resource,init)
  }
  let viewer,initialFov,creates=0
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk){
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,writable:true,configurable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>{
      creates++
      initialFov=options.verticalFovRadians??Math.PI/6
      return viewer=await create(options)
    }
  }})
  function snapshot() {
    const canvas=$('#globe'),overlay=$('#overlay'),camera=viewer.camera
    const scene=viewer.getStatus().scene,stats=viewer.diagnostics.snapshot()
    const fov=camera.getVerticalFovRadians?.()??initialFov
    const markers=$('.sky-lines').querySelectorAll('circle:not(.sample)')
    const peaks=Array.from(document.querySelectorAll('#overlay button.map-pin'),(el,i)=>{
      const marker=markers[i],shown=marker.getAttribute('visibility')==='visible'
      const {left,top,width,height}=el.getBoundingClientRect()
      return {id:el.dataset.id,anchor:shown?[+marker.getAttribute('cx'),+marker.getAttribute('cy')]:null,
        label:el.hidden?null:[left,top,width,height]}
    })
    return {creates,native:typeof camera.setVerticalFovRadians==='function',
      sdk:document.body.dataset.sdkVersion,dataset:document.body.dataset.glo90,
      view:camera.getView(),verticalFovRadians:fov,
      horizontalDegrees:360/Math.PI*Math.atan(Math.tan(fov/2)*(camera.getVerticalFovRadians?
        canvas.width/canvas.height:canvas.clientWidth/canvas.clientHeight)),
      sceneCSS:[overlay.clientWidth,overlay.clientHeight],canvasCSS:[canvas.clientWidth,canvas.clientHeight],
      buffer:[canvas.width,canvas.height],visibleBufferHeight:Math.round(canvas.height*Math.min(1,overlay.clientHeight/canvas.clientHeight)),
      peaks,status:scene.status,ready:scene.ready,current:scene.coverage.current,mode:scene.camera.mode,
      gpuBytes:stats.resources.gpuBytes,physicalInFlight:stats.resources.physicalInFlight,
      sdkIntervals:stats.frameCoordinator.continuousInterval,requests:{...counts},errors}
  }
  // Keep each window the same length even if the scene remains in refinement.
  async function measure(lens,rotate) {
    const frames=[],before={...counts}
    viewer.diagnostics.reset()
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    let last=await frame()
    const start=last
    if (!rotate) $('[data-lens="'+lens+'"]').click()
    let yaw=0
    while (last-start<3000) {
      const elapsed=last-start
      if (rotate && elapsed<2000) {
        const next=3*Math.sin(elapsed*Math.PI/1000)
        viewer.camera.orbitBy({headingDegrees:next-yaw,tiltDegrees:0})
        yaw=next
      } else if (yaw) {
        viewer.camera.orbitBy({headingDegrees:-yaw,tiltDegrees:0})
        yaw=0
      }
      const now=await frame()
      if (!rotate || elapsed<2000) frames.push(now-last)
      last=now
    }
    const state=snapshot()
    const delta=Object.fromEntries(Object.entries(before).map(([k,v])=>[k,state.requests[k]-v]))
    const sorted=frames.slice().sort((a,b)=>a-b)
    const p=n=>sorted[Math.ceil(sorted.length*n)-1]
    return {lens,rotate,windowMs:last-start,requestsDelta:delta,
      raf:{count:frames.length,p50Ms:p(.5),p95Ms:p(.95),maxMs:p(1),over50Ms:frames.filter(t=>t>50).length},
      ...state}
  }
  async function burst() {
    const frames=[]
    for (let i=0;i<24;i++) {
      const lens=['wide','detail','group'][i%3]
      $('[data-lens="'+lens+'"]').click()
      await new Promise(requestAnimationFrame)
      const {horizontalDegrees,buffer,view,creates}=snapshot()
      frames.push({lens,horizontalDegrees,buffer,view,creates})
    }
    return frames
  }
  function coverage() {
    const {scene,terrainSelection,resources}=viewer.getStatus()
    return {status:scene.status,ready:scene.ready,current:scene.coverage.current,
      reasons:scene.limitationReasons,terrainSelection,threshold:resources.requestedLodThreshold,
      achievedError:resources.achievedLodError}
  }
  window.skylineBench={snapshot,measure,burst,coverage,available:()=>!!(viewer && $('#status')?.hidden),errors}
}

module.exports=async({call,evaluate,deadline})=>{
  const home=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(home.hostname,'127.0.0.1')
  const dir=process.env.SKYLINE_FOV_OUTPUT
  assert.ok(dir,'Set SKYLINE_FOV_OUTPUT to a new output directory')
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'summary.json')
  const result={viewport:[1360,860],phases:[]}
  fs.writeFileSync(file,JSON.stringify(result),{flag:'wx'})
  const save=()=>fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n')
  await call('Page.enable')
  await call('Emulation.setDeviceMetricsOverride',{width:1360,height:860,deviceScaleFactor:1,mobile:false})
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
  await call('Page.navigate',{url:home.origin+'/showcase/skyline/?station=gaoersi&peak=gongga&eye=60&photo=0&panel=1'})
  const start=Date.now()
  while (true) {
    await wait(200)
    if (await evaluate('window.skylineBench?.available()')) break
    if (Date.now()-start>48000 || Date.now()>deadline-30000 ||
        await evaluate("document.documentElement.dataset.scene==='failed'"))
      throw Error('Skyline failed to initialize: '+JSON.stringify(await evaluate('window.skylineBench?.errors')))
  }
  result.startupMs=Date.now()-start
  await wait(2500)
  result.initial=await evaluate('skylineBench.snapshot()')
  save()
  for (const lens of ['wide','group','detail']) {
    for (const rotate of [false,true]) {
      const phase=await evaluate('skylineBench.measure("'+lens+'",'+rotate+')')
      result.phases.push(phase)
      save()
      console.log(lens,rotate?'rotate':'switch',phase.status,phase.buffer,phase.raf.p95Ms,phase.requestsDelta)
      assert.equal(phase.peaks.length,6)
      assert.equal(phase.errors.length,0,JSON.stringify(phase.errors))
      assert.notEqual(phase.status,'failed')
    }
    for (const [suffix,scale] of [['',1],['-small',.58]]) {
      const {data}=await call('Page.captureScreenshot',{format:'jpeg',quality:scale===1?92:82,
        clip:{x:0,y:0,width:1360,height:860,scale}})
      fs.writeFileSync(path.join(dir,lens+suffix+'.jpg'),Buffer.from(data,'base64'))
    }
  }
  if (process.env.SKYLINE_FOV_STRESS==='1') {
    const angles={wide:44,group:20.26,detail:12}
    result.burst=await evaluate('skylineBench.burst()')
    for (const p of result.burst) {
      assert.equal(p.creates,1)
      assert.deepEqual(p.view.position,result.initial.view.position)
      assert.ok(Math.abs(angles[p.lens]-p.horizontalDegrees)<(result.initial.native ? .01 : .04))
      if (result.initial.native) assert.deepEqual(p.buffer,result.initial.buffer)
    }
    const after=Date.now()
    result.recovery=[]
    do {
      await wait(500)
      const sample=await evaluate('skylineBench.coverage()')
      result.recovery.push({...sample,elapsedMs:Date.now()-after})
      save()
      assert.notEqual(sample.status,'failed')
      if (sample.ready) break
    } while (Date.now()-after<30000)
    const last=result.recovery.at(-1)
    console.log('burst',last.status,last.current,last.elapsedMs,last.reasons)
    assert(last.current,'Latest selection never presented')
    result.highDpr=[]
    for (const [width,height] of [[390,844],[1360,860]]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:false})
      await wait(1000)
      const p=await evaluate('skylineBench.snapshot()')
      result.highDpr.push(p)
      save()
      assert.deepEqual(p.errors,[])
      assert.equal(p.creates,1)
      assert.deepEqual(p.view.position,result.initial.view.position)
      assert.ok(Math.abs(angles.group-p.horizontalDegrees)<.04)
      if (p.native) {
        assert.deepEqual(p.canvasCSS,p.sceneCSS)
        const ratio=p.sceneCSS[0]*p.sceneCSS[1]>700000?1.25:1.5
        assert.deepEqual(p.buffer,p.sceneCSS.map(px=>Math.round(px*ratio)))
      }
    }
  }
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  await evaluate("document.documentElement.dataset.terraStatus='passed'")
}
