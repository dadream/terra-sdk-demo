'use strict'

// Browser regression for all three route players. A real tab transition
// exercises both the SDK lifecycle and the page's visibilitychange handler.
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const watch=require('./showcase_requests')

function observe(watch) {
  if (!location.pathname.startsWith('/showcase/')) return
  const network=watch(null,9000),errors=[],events=[]
  document.addEventListener('visibilitychange',()=>events.push(document.visibilityState))
  window.addEventListener('error',event=>errors.push(event.message))
  window.addEventListener('unhandledrejection',event=>errors.push(String(event.reason)))
  window.routeState=()=>({
    path:location.pathname,events,errors,invalid:network.invalid,
    ready:network.manifest && network.imagery && !document.getElementById('play')?.disabled,
    mode:document.getElementById('play')?.dataset.state,
    progress:document.getElementById('road-progress')?.value
  })
}

module.exports=async({call,evaluate,deadline})=>{
  const home=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(home.hostname,'127.0.0.1')
  await call('Page.enable')
  const {targetInfo}=await call('Target.getTargetInfo',{})
  const {identifier}=await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')('+watch+')'})
  async function tap(id) {
    const point=await evaluate(`(()=>{
      const el=document.getElementById(${JSON.stringify(id)})
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2
      return !el.disabled && r.width>=44 && r.height>=44 && el.contains(document.elementFromPoint(x,y)) ? {x,y} : null
    })()`)
    assert.ok(point,'Unreachable '+id)
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
    await wait(50)
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  }
  try {
    await call('Emulation.setDeviceMetricsOverride',{width:360,height:640,mobile:true,deviceScaleFactor:2})
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
    for (const id of ['taishan','gpx','sichuan-drive']) {
      const path='/showcase/'+id+'/'
      async function until(label,check) {
        const end=Math.min(deadline-4000,Date.now()+50000)
        let state
        while (Date.now()<end) {
          await wait(120)
          state=await evaluate('window.routeState?.()')
          if (state?.path!==path) continue
          assert.ok(!state.invalid && !state.errors.length,JSON.stringify(state))
          if (check(state)) return state
        }
        throw Error(id+' '+label+' '+JSON.stringify(state))
      }
      await call('Page.navigate',{url:home.origin+path})
      await until('ready',s=>s.ready)
      await tap('play')
      const start=await until('playing',s=>s.mode==='playing' && s.progress>.005)
      await tap(id==='taishan'?'in':'plus')
      const manual=await until('zoom',s=>s.mode==='paused' && s.progress>=start.progress)
      await tap('play')
      const before=await until('after zoom',s=>s.mode==='playing' && s.progress>manual.progress)
      const {targetId}=await call('Target.createTarget',{url:'about:blank',background:false})
      try {
        await call('Target.activateTarget',{targetId})
        await until('background',s=>s.events.includes('hidden') && s.mode==='paused')
      } finally {
        await call('Target.activateTarget',{targetId:targetInfo.targetId})
        await call('Target.closeTarget',{targetId})
      }
      const paused=await until('foreground',s=>s.events.at(-1)==='visible' && s.mode==='paused')
      assert.ok(paused.progress>=before.progress)
      await wait(400)
      assert.equal((await evaluate('routeState()')).progress,paused.progress)
      await tap('play')
      const resumed=await until('resume',s=>s.mode==='playing' && s.progress>paused.progress)
      console.log(id,'manual',manual.progress,'hidden',paused.progress,'resumed',resumed.progress)
    }
  } finally {
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  }
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
