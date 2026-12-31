'use strict'

// Use run_chromium_evidence.js with the local production fixture. Exercise
// real touch hit testing, including buttons after rotating an existing viewer.
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
const {assets}=require('../scripts/showcase')

function observe() {
  const state=window.mobileTest={errors:[],creates:0}
  addEventListener('error',e=>{if(e.message) state.errors.push(e.message)})
  addEventListener('unhandledrejection',e=>state.errors.push(String(e.reason)))
  Object.defineProperty(window,'TerraWebSdk',{configurable:true,set(sdk){
    Object.defineProperty(window,'TerraWebSdk',{value:sdk,configurable:true,writable:true})
    const Viewer=sdk.viewer.TerraViewer,create=Viewer.create.bind(Viewer)
    Viewer.create=async options=>{
      state.creates++
      return state.viewer=await create(options)
    }
  }})
  state.layout=()=>{
    const canvas=document.getElementById('globe')
    let direct=0,center=0,total=0
    for(let i=0;i<48;i++) for(let j=0;j<80;j++) {
      const x=(i+.5)/48,y=(j+.5)/80
      const hit=document.elementFromPoint(x*innerWidth,y*innerHeight)===canvas
      if(hit) direct++
      if(x>.2 && x<.8 && y>.2 && y<.8) {
        if(hit) center++
        total++
      }
    }
    const root=document.documentElement
    return {width:innerWidth,height:innerHeight,overflow:[root.scrollWidth-innerWidth,root.scrollHeight-innerHeight],
      direct:Math.round(direct*1000/(48*80))/10,center:Math.round(center*1000/total)/10,
      creates:state.creates,errors:state.errors}
  }
  state.target=selector=>{
    const button=document.querySelector(selector)
    if(!button || button.disabled) return null
    const {x,y,width,height}=button.getBoundingClientRect()
    const cx=x+width/2,cy=y+height/2
    const reachable=[[cx,cy],[x+5,cy],[x+width-5,cy],[cx,y+5],[cx,y+height-5]]
      .every(([a,b])=>button.contains(document.elementFromPoint(a,b)))
    const visible=!!button.innerText.trim() || [...button.querySelectorAll('svg,img')].some(e=>e.getBoundingClientRect().width>0)
      || (button.matches('[role=slider]') && !!button.parentNode.querySelector('#plot path'))
      || getComputedStyle(button).backgroundImage!=='none'
      || ['::before','::after'].some(p=>getComputedStyle(button,p).content!=='none')
    return {x:cx,y:cy,width,height,reachable,visible}
  }
}

module.exports=async ({call,evaluate,deadline})=>{
  const base=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(base.hostname,'127.0.0.1')
  const cases=process.env.SHOWCASE_CASES?process.env.SHOWCASE_CASES.split(','):Object.keys(assets)
  const back='header a[href^="/showcase/"]'
  await call('Page.enable')
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'})
  let touch
  async function size(width,height){
    const mobile=width<1200
    touch=mobile
    await call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:mobile?2:1,
      screenOrientation:width>height?{type:'landscapePrimary',angle:90}:{type:'portraitPrimary',angle:0}})
    await call('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1})
    await delay(250)
  }
  async function until(expression){
    const limit=Math.min(deadline,Date.now()+25000)
    do {
      if(await evaluate(expression).catch(()=>false)) return
      await delay(150)
    } while(Date.now()<limit)
    assert.fail('Timed out waiting for '+expression)
  }
  async function target(selector) {
    const box=await evaluate('mobileTest.target('+JSON.stringify(selector)+')')
    assert.ok(box?.reachable && box.visible && box.width>=44 && box.height>=44,selector+' '+JSON.stringify(box))
    return {x:box.x,y:box.y}
  }
  async function tap(selector){
    const point=await target(selector)
    if (touch) {
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
      await delay(55)
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    } else {
      for (const type of ['mousePressed','mouseReleased'])
        await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
    }
    await delay(270)
  }
  async function check(id,mode) {
    const layout=await evaluate('mobileTest.layout()')
    console.log(JSON.stringify({id,mode,...layout}))
    assert.deepEqual(layout.overflow,[0,0])
    assert.equal(layout.creates,1)
    assert.deepEqual(layout.errors,[])
    await target(back)
  }
  async function orient(spin,reset) {
    const view=()=>evaluate('mobileTest.viewer.camera.getView()')
    const before=await view()
    await tap('#tilt')
    const tilted=await view()
    assert.ok(Math.abs(tilted.tiltDegrees-Math.min(89.5,before.tiltDegrees+5))<.01,
      'Tilt '+before.tiltDegrees+' → '+tilted.tiltDegrees)
    await tap(spin)
    const turned=await view()
    assert.ok(Math.abs((tilted.headingDegrees-turned.headingDegrees+360)%360-5)<.01,'Clockwise step')
    await tap('#spin-back')
    assert.ok(Math.abs((await view()).headingDegrees-tilted.headingDegrees)<.01)
    const point=await target('#spin-back')
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
    await delay(800)
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await delay(230)
    const stopped=await view()
    const turn=(stopped.headingDegrees-tilted.headingDegrees+360)%360
    assert.ok(turn>5 && turn<25,'Hold '+turn)
    await delay(220)
    assert.equal((await view()).headingDegrees,stopped.headingDegrees)
    await tap('#north')
    const north=await view()
    assert.ok(Math.abs(north.headingDegrees)<.01,'North up')
    assert.ok(Math.abs(north.rangeMeters/stopped.rangeMeters-1)<1e-6)
    assert.ok(Math.abs(north.tiltDegrees-stopped.tiltDegrees)<.01)
    await tap(reset)
    await until('mobileTest.viewer.getStatus().scene.coverage.current && mobileTest.viewer.camera.getMotionState()?.mode!=="flying"')
    await delay(300)
    const restored=await view()
    assert.ok(Math.abs(restored.tiltDegrees-before.tiltDegrees)<.01,'Reset tilt '+before.tiltDegrees+' → '+restored.tiltDegrees)
    assert.ok(Math.abs(restored.headingDegrees-before.headingDegrees)<.01,'Reset heading')
  }
  async function profile(id) {
    await tap('#expand')
    const slider=id==='transect'?'#chart':'#slider'
    await until('document.querySelector("#plot path")')
    await tap(slider)
    const read=()=>evaluate('Number(document.querySelector("[role=slider]").getAttribute("aria-valuenow"))')
    const point=await read()
    await tap('#next')
    assert.equal(await read(),point+1)
    await size(844,390)
    assert.equal(await read(),point+1)
    await tap('#expand')
    await size(360,640)
    await tap('#expand')
    assert.equal(await read(),point+1)
    await tap('#expand')
    assert.equal(await evaluate('mobileTest.creates'),1)
  }
  const failures=[]
  for(const id of cases) {
    try {
      assert.ok(Object.hasOwn(assets,id))
      const path='/showcase/'+id+'/'
      await size(390,844)
      await call('Page.navigate',{url:new URL(path,base).href})
      await until('location.pathname==='+JSON.stringify(path)+' && document.readyState==="complete" && !!window.mobileTest')
      if(id==='gpx') await until('document.body.dataset.track==="ready"')
      await until('mobileTest.viewer?.getStatus().scene.coverage.current && !document.getElementById("status").offsetWidth')
      await delay(420)
      const range=()=>evaluate('mobileTest.viewer.camera.getView().rangeMeters')
      if(id==='skyline') {
        await check(id,'aligned')
        await until('document.getElementById("compare").getAttribute("aria-pressed")==="true"')
        await tap('#camera-toggle')
        assert.equal(await evaluate('document.querySelectorAll("#camera-angle button:enabled").length'),0)
        await tap('#compare')
        assert.equal(await evaluate('document.getElementById("heading").textContent'),'131°')
        await tap('#camera-toggle')
        assert.equal(await evaluate('document.querySelectorAll("#camera-angle button:enabled").length'),2)
        const eye=await evaluate('mobileTest.viewer.camera.getView()')
        await tap('#tilt')
        const pitched=await evaluate('mobileTest.viewer.camera.getView()')
        assert.ok(Math.abs(eye.headingDegrees-pitched.headingDegrees)<1e-8)
        assert.deepEqual(eye.position,pitched.position)
        assert.ok(Math.abs(pitched.pitchDegrees-eye.pitchDegrees-5)<.01)
        await tap('#mode')
        await until('document.getElementById("camera-toggle").offsetWidth>0')
        await delay(1200)
      }
      const plus='#plus,#in',minus='#minus,#out'
      const reset=['places','taishan'].includes(id)?'#home':'#reset'
      const spin=id==='gorge'?'#orbit':'#spin'
      for(const [w,h] of [[390,844],[360,640],[844,390],[320,568],[1360,860]]) {
        if(w!==390) await size(w,h)
        await check(id,'map')
        if(w===1360) {
          assert.equal(await evaluate('document.querySelector("#camera-toggle").offsetWidth'),0)
          for (const selector of [plus,minus,reset,'#north','#tilt',spin,'#make-poster']) await target(selector)
          const before=await range()
          await tap(plus)
          assert.ok(Math.abs((await range())/before-1/1.4)<.01,'Desktop zoom factor')
          await tap(minus)
          assert.ok(Math.abs((await range())/before-1)<.01,'Desktop zoom pair')
          continue
        }
        const anchor=await target('#camera-toggle')
        assert.ok(anchor.x>w-64 && anchor.y>h*.5,'Expected lower right handle '+JSON.stringify(anchor))
        await target('#make-poster')
        const compass=await target('#north')
        assert.ok(compass.x>w-64 && compass.y<h/2,'North should be on the top right')
        assert.equal(await evaluate('!!document.querySelector("#plus,#in").offsetWidth'),false)
        const initialPose=await evaluate('mobileTest.viewer.camera.getView()')
        await tap('#camera-toggle')
        assert.deepEqual(await target('#camera-toggle'),anchor)
        assert.deepEqual(await evaluate('mobileTest.viewer.camera.getView()'),initialPose)
        assert.deepEqual(await target('#north'),compass)
        for(const selector of [plus,minus,reset,'#tilt',spin,'#spin-back','#make-poster','#camera-west','#camera-east','#camera-back','#camera-forward']) await target(selector)
        assert.equal(await evaluate('document.querySelectorAll("#camera-angle button").length'),10)
        if(w===390 || w===844) {
          const initial=await range()
          await tap(plus)
          assert.ok(await range()<initial,'Zoom in')
          await tap(minus)
          const result=await range()
          assert.ok(Math.abs(result/initial-1)<.01,'Zoom pair '+initial+' → '+result)
          if (w===390) await orient(spin,reset)
        }
        if (await evaluate('!document.querySelector("#camera-angle").hidden')) await tap('#camera-toggle')
        assert.equal(await evaluate('document.querySelector("#camera-toggle").getAttribute("aria-expanded")'),'false')
      }
      await size(360,640)
      await target('#camera-toggle')
      assert.equal(await evaluate('document.querySelector("#camera-angle").hidden'),true)
      await tap('#camera-toggle')
      const before=await range()
      await tap(plus)
      assert.ok(Math.abs((await range())/before-1/1.2)<.01,'Compact zoom after resizing')
      await tap(minus)
      await tap('#camera-toggle')
      if (id==='dem-study' || id==='transect') await profile(id)
      const help=['gorge','taishan','transect','ancient-trails'].includes(id)?'#help':'#source'
      await tap(help)
      await until('document.getElementById("info").open')
      await evaluate('document.getElementById("info").scrollTop=100000')
      await tap('#info>form button')
      assert.equal(await evaluate('document.getElementById("info").open'),false)
      console.log(id,'passed')
    } catch(error) {
      failures.push(id+' '+error.message)
      console.error(id,error.message)
    }
  }
  await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  assert.deepEqual(failures,[])
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
