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
  async function size(width,height){
    const mobile=width<1200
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
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
    await delay(55)
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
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
    const expected=before.tiltDegrees>60 ? 0 : before.tiltDegrees+15
    assert.ok(Math.abs(tilted.tiltDegrees-expected)<.01,'Tilt '+before.tiltDegrees+' → '+tilted.tiltDegrees)
    await tap(spin)
    await until('document.querySelector(".camera-angle [aria-pressed=true] span")?.innerText==="停止"')
    await delay(350)
    await tap(spin)
    await until('document.querySelector(".camera-angle [aria-pressed=false] span")?.innerText==="旋转"')
    const stopped=await view()
    const turn=(stopped.headingDegrees-tilted.headingDegrees+360)%360
    assert.ok(turn>0 && turn<60,'Expected clockwise motion, observed '+turn)
    await delay(200)
    assert.equal((await view()).headingDegrees,stopped.headingDegrees)
    await tap('#north')
    assert.ok(Math.abs((await view()).headingDegrees)<.01,'North up')
    await tap(reset)
    await until('mobileTest.viewer.getStatus().scene.coverage.current')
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
        await tap('#compare')
        assert.equal(await evaluate('document.getElementById("heading").textContent'),'131°')
        await tap('#mode')
        await until('document.getElementById("plus").offsetWidth>0')
        await delay(1200)
      }
      const plus='#plus,#in',minus='#minus,#out'
      const reset=['places','taishan'].includes(id)?'#home':'#reset'
      const spin=id==='gorge'?'#orbit':'#spin'
      for(const [w,h] of [[390,844],[360,640],[844,390],[320,568],[1360,860]]) {
        if(w!==390) await size(w,h)
        await check(id,'map')
        for(const selector of [plus,minus,reset,'#north','#tilt',spin]) await target(selector)
        const anchor=await target(reset)
        assert.ok(anchor.x>w-64 && anchor.y>h*.5,'Expected bottom right reset '+JSON.stringify(anchor))
        if(w===390 || w===844) {
          const initial=await range()
          await tap(plus)
          assert.ok(await range()<initial,'Zoom in')
          await tap(minus)
          const result=await range()
          assert.ok(Math.abs(result/initial-1)<.01,'Zoom pair '+initial+' → '+result)
          if (w===390) await orient(spin,reset)
        }
      }
      await size(360,640)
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
