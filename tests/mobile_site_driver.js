'use strict'

// Drive the local production site with touch events. Use only public catalogue
// and map actions. Never submit a production request or access personal jobs.
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
module.exports=async ({call,evaluate,deadline})=>{
  const origin=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(origin.hostname,'127.0.0.1')
  await call('Page.enable')
  async function size(width,height,mobile=true){
    await call('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1})
    await call('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:mobile?2:1})
    await delay(260)
  }
  async function until(condition) {
    const limit=Math.min(deadline,Date.now()+20000)
    do {
      if(await evaluate('!!('+condition+')').catch(()=>false)) return
      await delay(120)
    } while(Date.now()<limit)
    assert.fail(condition)
  }
  async function page(path) {
    await call('Page.navigate',{url:new URL(path,origin).href})
    await until('location.pathname==='+JSON.stringify(path)+' && document.readyState==="complete"')
    await delay(250)
  }
  async function tap(selector,scroll=false) {
    const node='document.querySelector('+JSON.stringify(selector)+')'
    if(scroll) {
      await evaluate(node+'.scrollIntoView({block:"center",behavior:"instant"})')
      await delay(160)
    }
    const pt=await evaluate('(()=>{const e='+node+';if(!e || e.disabled)return null;'+
      'const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;'+
      'return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()')
    assert.ok(pt,'Unreachable '+selector)
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]})
    await delay(55)
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await delay(430)
  }
  const topButton='document.querySelector("#back-to-top")'
  const atTop='scrollY===0 && '+topButton+'.hidden && document.activeElement.matches(".site-header .brand")'
  async function scrollDown(){
    await evaluate('scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"})')
    await until(topButton+'.offsetWidth>=44 && '+topButton+'.offsetHeight>=44')
  }
  await size(360,640)
  await page('/')
  assert.ok(await evaluate(topButton+'.hidden'))
  await scrollDown()
  await tap('.nav-toggle')
  assert.equal(await evaluate('getComputedStyle('+topButton+').visibility'),'hidden')
  await tap('.nav-toggle')
  await tap('#back-to-top')
  await until(atTop)
  await size(1280,800,false)
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await evaluate('TerraSiteI18n.setLanguage("en")')
  await scrollDown()
  assert.equal(await evaluate(topButton+'.textContent.trim()'),'Back to top')
  assert.equal(await evaluate('getComputedStyle(document.documentElement).scrollBehavior'),'auto')
  await evaluate(topButton+'.focus()')
  for(const type of ['keyDown','keyUp'])
    await call('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32})
  await until(atTop)
  await call('Emulation.setEmulatedMedia',{features:[]})
  await evaluate('TerraSiteI18n.setLanguage("zh-CN")')
  assert.equal(await evaluate(topButton+'.textContent.trim()'),'回到顶部')
  console.log('Home touch, navigation, keyboard, language and reduced motion passed')

  await size(360,640)
  await page('/showcase/')
  await tap('[data-filter=terrain]')
  await until('document.querySelectorAll(".show-card:not([hidden])").length===2')
  await tap('#show-layout')
  const card='a[href="/showcase/dem-study/"]'
  await tap(card,true)
  await until('location.pathname==="/showcase/dem-study/" && document.readyState==="complete"')
  await tap('header a[href^="/showcase/"]')
  await until('location.pathname==="/showcase/" && location.hash==="#terrain" && document.activeElement.pathname==="/showcase/dem-study/"')
  await until('!document.querySelector("#show-filter-return").hidden')
  await tap('#show-filter-return')
  await until('document.querySelector(".show-filters").getBoundingClientRect().top>55')
  await scrollDown()
  await tap('#back-to-top')
  await until(atTop)
  assert.ok(await evaluate('location.hash==="#terrain" && document.querySelector("[data-filter=terrain]").getAttribute("aria-pressed")==="true"'))
  console.log('Gallery layout, filter, focus and return passed')

  await page('/docs/api/')
  await evaluate('scrollTo({top:3500,behavior:"instant"})')
  await delay(220)
  await tap('.manual-search input')
  await call('Input.insertText',{text:'flyTo'})
  await until('document.querySelector(".manual-toc a:not([hidden])")?.offsetWidth')
  assert.equal(await evaluate('getComputedStyle('+topButton+').visibility'),'hidden')
  await tap('.manual-toc a:not([hidden])')
  await until('location.hash && !document.querySelector(".manual-toc").offsetWidth')
  await delay(700)
  const top=await evaluate('document.getElementById(decodeURIComponent(location.hash.slice(1))).getBoundingClientRect().top')
  assert.ok(top>=110 && top<640,'heading top '+top)
  const chapter=await evaluate('location.hash')
  await size(844,390)
  await scrollDown()
  await tap('#back-to-top')
  await until(atTop)
  assert.equal(await evaluate('location.hash'),chapter)
  assert.equal(await evaluate('document.querySelector(".manual-search input").value'),'flyTo')
  await size(360,640)
  console.log('Manual search and anchor passed',top)

  await page('/downloads/')
  await evaluate('window.prompt=(_,url)=>window.copied=url;Object.defineProperty(navigator,"clipboard",{value:undefined})')
  await tap('#web [data-copy-download]',true)
  assert.ok(await evaluate('window.copied===document.querySelector("#web a[download]").href'))
  console.log('Download link fallback passed')

  await page('/demo/terrain/')
  assert.ok(await evaluate('!'+topButton))
  await until('!document.querySelector("#beijing").disabled')
  await tap('#zoom-in')
  await tap('#zoom-out')
  await tap('#beijing')
  await until('document.querySelector("#count").textContent.trim().startsWith("4")')
  await tap('a[href="#tile-settings"]')
  await delay(450)
  await tap('#tile-settings a.map-jump')
  await delay(440)
  assert.ok(await evaluate('document.querySelector("#count").textContent.trim().startsWith("4")'))
  console.log('Tile selection persisted')

  for(const id of ['globe','planar']) {
    await page('/demo/'+id+'/')
    assert.ok(await evaluate('!'+topButton))
    await until('window.__terraProductDemo?.viewer.getStatus().scene.coverage.current')
    const active=()=>evaluate('["workspace-content","environment-panel","debug-panel"].filter(id=>!document.getElementById(id).hidden)')
    assert.deepEqual(await active(),[])
    await tap('#workspace-toggle')
    assert.deepEqual(await active(),['workspace-content'])
    await evaluate('document.querySelector(".workspace-panel").scrollTop=1000')
    if(id==='globe') {
      await tap('#environment-toggle')
      assert.deepEqual(await active(),['environment-panel'])
      await evaluate('document.querySelector("#environment-panel").scrollTop=1000')
      await tap('#environment-close')
      await tap('#developer-toggle')
    } else await tap('#debug-toggle')
    assert.deepEqual(await active(),['debug-panel'])
    await tap('#workspace-toggle')
    assert.deepEqual(await active(),['workspace-content'])
    await size(844,390)
    await tap('#workspace-toggle')
    await tap('#zoom-in')
    await tap('#zoom-out')
    await size(360,640)
    await tap('#reset-view')
    console.log(id,'panels and zoom passed')
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
