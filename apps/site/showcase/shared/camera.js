'use strict'

// All globe pages share these camera actions. Each map supplies its own
// adjustment callback to cancel flights, pause tours and release auto-fit.
const ShowcaseCamera=(()=>{
  function nextTilt(degrees) {
    const next=Math.round(degrees*1000)/1000+15
    return next>75 ? 0 : next
  }
  function orbit(camera) {
    const {target,rangeMeters,tiltDegrees}=camera.getView()
    camera.startOrbit([target.longitudeDegrees,target.latitudeDegrees,target.heightMeters??0],{
      rangeMeters,tiltDegrees,speedDegreesPerSecond:5,direction:'clockwise'
    })
  }

  // The same map may be shown beside a chart or above a sheet. Measure only
  // when its UI changes. Camera motion must not trigger layout reads.
  function position(tools,signal) {
    const stage=tools.parentElement
    const poster=document.getElementById('make-poster')
    const obstacles=stage.querySelectorAll('footer,#panel,#guide,#picker,#summary,#detail,.tabs,.views,#toggle-analysis,#tour,#rail')
    let frame
    function place() {
      frame=0
      if (signal.aborted) return
      const box=stage.getBoundingClientRect()
      const edge=box.right-(box.width>900?20:10)
      let bottom=box.bottom-12,top=box.top+60
      for(const el of obstacles) {
        const r=el.getBoundingClientRect()
        if (!r.height || r.right<edge-49 || r.left>edge || r.bottom<=box.top || r.top>=box.bottom) continue
        if (!el.closest('#rail') && (r.top>box.top+box.height*.36 || el.tagName==='FOOTER')) bottom=Math.min(bottom,r.top-7)
        else if (r.bottom<box.bottom-90) top=Math.max(top,r.bottom+6)
      }
      const room=bottom-top
      const fixed=tools.querySelector('#left:not([hidden])')
      const layout=room>=280 || fixed && room>=134?'column':room>=134?'pair':room>=98?'rows':'line'
      const offset=Math.ceil(box.bottom-bottom)+'px'
      if (tools.dataset.layout!==layout) tools.dataset.layout=layout
      if (tools.style.bottom!==offset) tools.style.bottom=offset
      // Keep exporting separate from navigation. In photo comparison the
      // camera controls disappear but the view can still be saved.
      if (poster) {
        const above=room>=tools.offsetHeight+52 || tools.offsetWidth+70>box.width
        poster.style.bottom=Math.round(box.bottom-bottom+(above && !tools.hidden?tools.offsetHeight+7:0))+'px'
        poster.style.right=Math.round(box.right-edge+(above || tools.hidden?0:tools.offsetWidth+7))+'px'
      }
    }
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(place)}
    const observer=new ResizeObserver(schedule)
    observer.observe(stage)
    for (const el of obstacles) observer.observe(el)
    const flags=new MutationObserver(schedule)
    const config={attributes:true,attributeFilter:['hidden','class','data-sheet','aria-expanded']}
    for(const el of new Set([tools,stage,stage.closest('main'),tools.querySelector('#left'),...obstacles]))
      if (el) flags.observe(el,config)
    signal.addEventListener('abort',()=>{
      observer.disconnect()
      flags.disconnect()
      cancelAnimationFrame(frame)
    },{once:true})
    schedule()
  }
  function attach(viewer,adjust,signal) {
    const tools=document.getElementById('tools')
    if (!tools?.classList.contains('camera-tools')) return
    const get=q=>tools.querySelector(q)
    const angle=get('.camera-angle'),north=get('#north'),tilt=get('#tilt'),spin=get('#spin,#orbit')
    const camera=viewer.camera
    const english=document.documentElement.lang==='en'
    const caption=(button,zh,en)=>{
      const label=english?en:zh
      button.setAttribute('aria-label',label)
      button.title=label
    }
    const spinning=()=>{
      const state=camera.getMotionState()
      return state?.mode==='orbiting' && !state.paused
    }
    let heading,tiltAngle,active
    function sync() {
      if (signal.aborted) return
      const view=camera.getView()
      // A photograph or an eye view has no orbit target or range.
      const fixed=!view.target
      if (angle.hidden!==fixed) angle.hidden=fixed
      if (fixed) return
      const degrees=Math.round(view.tiltDegrees)
      if (degrees!==tiltAngle) {
        tiltAngle=degrees
        tilt.lastElementChild.textContent=degrees+'°'
        const next=Math.round(nextTilt(view.tiltDegrees))
        caption(tilt,'当前倾角 '+degrees+'°，切换到 '+next+'°','Tilt '+degrees+'°, change to '+next+'°')
      }
      if (heading!==view.headingDegrees) {
        heading=view.headingDegrees
        north.firstElementChild.style.transform='rotate('+(-heading)+'deg)'
      }
      const running=spinning()
      if (running!==active) {
        active=running
        spin.setAttribute('aria-pressed',String(active))
        spin.lastElementChild.textContent=english?(active?'Stop':'Spin'):(active?'停止':'旋转')
        if (active) caption(spin,'停止旋转','Stop rotation')
        else caption(spin,'顺时针旋转','Rotate clockwise')
      }
    }
    function bind(button,fn) {
      button.addEventListener('click',()=>{
        if (tools.hidden || !camera.getView().target) return
        adjust(fn)
        sync()
      },{signal})
    }
    caption(north,'正北向上','North up')
    caption(get('#home,#reset'),'恢复预设视角','Reset view')
    bind(north,c=>c.northUp())
    bind(tilt,c=>c.setTilt(nextTilt(c.getView().tiltDegrees)))
    // The gorge has its own orbit pause/resume and the lookout uses lenses.
    if (spin.id==='spin') {
      spin.addEventListener('click',()=>{
        if (tools.hidden || angle.hidden) return
        if (spinning()) camera.stopMotion()
        else adjust(orbit)
        sync()
      },{signal})
    }
    if (!['gorge','skyline'].includes(tools.dataset.camera)) {
      bind(get('#plus,#in'),c=>c.zoomBy(ShowcaseGlobe.zoomIn))
      bind(get('#minus,#out'),c=>c.zoomBy(ShowcaseGlobe.zoomOut))
    }
    function stop() {
      if (spin.id==='spin' && spinning()) camera.stopMotion()
    }
    document.addEventListener('visibilitychange',()=>{if (document.hidden) stop()},{signal})
    document.addEventListener('keydown',e=>{if(e.key==='Escape') stop()},{signal})
    document.addEventListener('click',e=>{if (!tools.contains(e.target)) stop()},{capture:true,signal})
    document.getElementById('globe').addEventListener('pointerdown',stop,{capture:true,signal})
    // Direct setView calls, including leaving the fixed lookout, can emit
    // only statechange. Coalesce the SDK's status and motion notifications.
    let frame
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(()=>{frame=0;sync()})}
    const events=['statechange','camerachange','cameramotion']
    for(const name of events) viewer.on(name,schedule)
    signal.addEventListener('abort',()=>{
      cancelAnimationFrame(frame)
      for(const name of events) viewer.off(name,schedule)
    },{once:true})
    position(tools,signal)
    sync()
  }
  return {attach,nextTilt,orbit}
})()

if (typeof module==='object') module.exports=ShowcaseCamera
