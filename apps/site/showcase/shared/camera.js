'use strict'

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

  function placeDesktop(tools,box,obstacles) {
    const edge=box.right-20
    let bottom=box.bottom-12,top=box.top+60
    for (const el of obstacles) {
      const r=el.getBoundingClientRect()
      if (!r.height || r.right<edge-49 || r.left>edge || r.bottom<=box.top || r.top>=box.bottom) continue
      if (!el.closest('#rail') && (r.top>box.top+box.height*.36 || el.tagName==='FOOTER')) bottom=Math.min(bottom,r.top-7)
      else if (r.bottom<box.bottom-90) top=Math.max(top,r.bottom+6)
    }
    const room=bottom-top
    const fixed=tools.querySelector('#left:not([hidden])')
    tools.dataset.layout=room>=280 || fixed && room>=134?'column':room>=134?'pair':room>=98?'rows':'line'
    tools.style.bottom=Math.ceil(box.bottom-bottom)+'px'
    const poster=document.getElementById('make-poster')
    if (poster) {
      const above=room>=tools.offsetHeight+52 || tools.offsetWidth+70>box.width
      poster.style.bottom=Math.round(box.bottom-bottom+(above && tools.offsetHeight?tools.offsetHeight+7:0))+'px'
      poster.style.right=Math.round(box.right-edge+(above?0:tools.offsetWidth+7))+'px'
    }
  }

  function position(tools,signal,onLayout) {
    const stage=tools.parentElement
    const desktop=tools.hasAttribute('data-desktop')
    const obstacles=stage.querySelectorAll(desktop?
      'header button,#privacy,footer,#panel,#guide,#picker,#summary,#detail,.tabs,.views,#toggle-analysis,#tour,#rail':
      'header,header button,nav:not(#stations),footer,.route-actions,#workspace-toggle,#rail,#guide,#privacy,#picker,#summary,#panel,#detail,.tabs,.views,#toggle-analysis,#tour,#blend,.status-bar,.workspace-panel,.scenario-controls')
    let frame
    function place() {
      frame=0
      if (signal.aborted || tools.hidden && !desktop) return
      const box=stage.getBoundingClientRect()
      if (desktop) {
        onLayout(box.height)
        placeDesktop(tools,box,obstacles)
        return
      }
      const edge=box.right-parseFloat(getComputedStyle(tools).right)
      let bottom=box.bottom-10,top=box.top+10,deckTop=box.top
      for (const el of obstacles) {
        const r=el.getBoundingClientRect()
        if (!r.height || !r.width || r.left>=edge || r.bottom<=box.top || r.top>=box.bottom) continue
        // A vertical preset rail can clear the handle but intersect the
        // expanded panel. Constrain only the panel, keeping north fixed.
        if (el.matches('.views') && r.height>r.width && r.right>edge-214)
          deckTop=Math.max(deckTop,r.bottom+7)
        if (r.right>edge-150 && r.top<box.top+box.height*.32 && r.bottom<box.bottom-70 &&
            r.height<135 && !el.matches('#rail,#panel,#detail,.views,.workspace-panel'))
          top=Math.max(top,r.bottom+7)
        if (r.right>edge-56 && (r.top>box.top+box.height*.36 || el.matches('footer,.status-bar')))
          bottom=Math.min(bottom,r.top-7)
      }
      bottom=Math.max(box.top+56,bottom)
      const room=bottom-Math.max(top+52,deckTop)
      const layout=room>=280?'column':box.width>=500 && room<227?'wide':'side'
      tools.style.setProperty('--deck-lift',Math.max(0,Math.min(53,room-(layout==='wide'?115:227)))+'px')
      tools.dataset.layout=layout
      tools.style.bottom=Math.round(box.bottom-bottom)+'px'
      tools.style.setProperty('--scene-y',Math.round(top-(bottom-46))+'px')
      onLayout(box.height)
    }
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(place)}
    const observer=new ResizeObserver(schedule)
    observer.observe(stage)
    if (desktop) observer.observe(tools)
    for (const el of obstacles) observer.observe(el)
    const flags=new MutationObserver(schedule)
    for (const el of new Set([tools,stage,stage.closest('main'),...obstacles]))
      if (el) flags.observe(el,{attributes:true,attributeFilter:['class','hidden','aria-expanded','data-sheet','data-photo','data-locked']})
    signal.addEventListener('abort',()=>{
      observer.disconnect()
      flags.disconnect()
      cancelAnimationFrame(frame)
    },{once:true})
    place()
  }

  // Shared by pointer, pen, touch, keyboard and assistive clicks. Complete
  // taps on release, with no synthetic click after a hold or cancellation.
  function presses(buttons,apply,signal) {
    let active
    function stop() {
      if (!active) return
      const {button,id,timer,frame}=active
      active=null
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      button.classList.remove('holding','pressing')
      if (id!=null && button.hasPointerCapture(id)) button.releasePointerCapture(id)
    }
    function tick(time) {
      const p=active
      if (!p || document.hidden || p.button.disabled) return stop()
      const dt=Math.min(90,Math.max(0,time-p.last))/1000
      p.last=time
      // A frame that started before the timer fired can have zero elapsed
      // time. A no-op zoom would be indistinguishable from a zoom limit.
      if (dt>0 && !apply(p.button,dt)) return stop()
      if (p===active) p.frame=requestAnimationFrame(tick)
    }
    function begin(button,id,key) {
      if (active || button.disabled || document.hidden) return
      const p=active={button,id,key}
      if (id!=null) button.setPointerCapture(id)
      button.classList.add('pressing')
      p.timer=setTimeout(()=>{
        if (p!==active || button.disabled || document.hidden) return stop()
        button.classList.add('holding')
        if (!apply(button)) return stop()
        p.last=performance.now()
        p.frame=requestAnimationFrame(tick)
      },350)
    }
    function release(inside) {
      const {button,last}=active
      stop()
      if (inside && last===undefined && !button.disabled) apply(button)
    }
    function inside(button,e) {
      const r=button.getBoundingClientRect()
      return e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom
    }
    for (const button of buttons) {
      const on=(type,fn)=>button.addEventListener(type,fn,{signal})
      on('contextmenu',e=>e.preventDefault())
      on('pointerdown',e=>{if (e.isPrimary && e.button===0) begin(button,e.pointerId)})
      on('pointermove',e=>{if (active?.id===e.pointerId && !inside(button,e)) stop()})
      on('pointerup',e=>{if (active?.id===e.pointerId) release(inside(button,e))})
      for (const type of ['pointercancel','lostpointercapture'])
        on(type,e=>{if (active?.id===e.pointerId) stop()})
      on('keydown',e=>{
        if (e.key!==' ' && e.key!=='Enter') return
        e.preventDefault()
        if (!e.repeat) begin(button,null,e.key)
      })
      on('keyup',e=>{
        if (active?.button===button && active.key===e.key) {e.preventDefault();release(true)}
      })
      on('blur',()=>{if (active?.button===button && active.key) stop()})
      on('click',e=>{if (!e.detail && !e.pointerType && !active && !button.disabled) apply(button)})
    }
    document.addEventListener('pointerdown',stop,{signal,capture:true})
    for (const event of ['blur','pagehide','resize']) window.addEventListener(event,stop,{signal})
    signal.addEventListener('abort',stop,{once:true})
    return stop
  }

  // Positive camera heading turns the rendered map counterclockwise. Pan
  // deltas move the ground, so looking right requires a leftward drag.
  function step(camera,action,seconds) {
    const units=seconds===undefined?1:seconds*3
    switch(action) {
      case 'cw':case 'ccw':
        return camera.orbitBy({headingDegrees:(action==='cw'?-5:5)*units})
      case 'up':case 'down':
        return camera.orbitBy({tiltDegrees:(action==='up'?5:-5)*units})
      case 'in':case 'out':
        return camera.zoomBy(1.2**(action==='in'?-units:units))
      case 'north':return camera.northUp()
      default: {
        const [x,y]={left:[1,0],right:[-1,0],forward:[0,1],back:[0,-1]}[action]
        return camera.panBy({xPixels:x*32*units,yPixels:y*32*units})
      }
    }
  }

  // Near a geographic pole, longitude (and hence local north) is
  // indeterminate. Use a one-pixel entry and two-pixel exit threshold.
  function atPole(view,height,fov,latched) {
    const lat=view.target?.latitudeDegrees
    if (lat==null || Math.abs(lat)<89) return false
    const distance=(90-Math.abs(lat))*Math.PI/180*6371000
    return distance*height<=(latched?2:1)*2*view.rangeMeters*Math.tan(fov/2)
  }

  const compactQuery='(max-width: 900px), (max-height: 620px)'

  // A layout switch moves the existing controls, preserving case-specific
  // reset and poster handlers. Only the active layout has input listeners.
  function attach(viewer,adjust,signal) {
    const tools=document.getElementById('tools')
    if (!tools?.classList.contains('camera-tools') || signal.aborted) return
    const media=window.matchMedia(compactQuery)
    const nav=document.querySelector('.navigation-tools')
    let layout
    function change() {
      layout?.abort()
      layout=new AbortController()
      const compact=media.matches
      tools.querySelector('#camera-toggle').hidden=!compact
      tools.querySelector('.camera-scene').hidden=!compact
      tools.toggleAttribute('data-compact',compact)
      tools.toggleAttribute('data-desktop',!compact)
      if (nav) {
        tools.hidden=!compact
        nav.hidden=compact
        for (const row of document.querySelectorAll('.desktop-camera')) row.hidden=compact
      }
      if (compact) attachCompact(viewer,adjust,layout.signal)
      else attachDesktop(viewer,adjust,layout.signal,tools,nav)
    }
    media.addEventListener('change',change,{signal})
    signal.addEventListener('abort',()=>layout.abort(),{once:true})
    change()
  }

  function attachDesktop(viewer,adjust,signal,tools,nav) {
    const get=q=>tools.querySelector(q)
    const camera=viewer.camera
    const reset=get('[data-restore]'),poster=get('#make-poster')
    const plus=get('[data-action=in]'),minus=get('[data-action=out]')
    const north=get('#north'),tilt=get('#tilt'),spin=get('#spin,#orbit')
    const direction=get('.camera-direction'),scale=get('.camera-scale')
    const gorge=tools.dataset.camera==='gorge'
    const lang=(zh,en)=>document.documentElement.lang==='en'?en:zh
    const restore=[]
    function borrow(button) {
      const slot=document.createComment('compact control')
      button.before(slot)
      const label=button.getAttribute('aria-label'),title=button.title
      if (button!==poster) button.disabled=false
      restore.push(()=>{
        slot.replaceWith(button)
        button.setAttribute('aria-label',label)
        button.title=title
        button.removeAttribute('aria-pressed')
      })
      return button
    }
    function caption(button,label) {
      if (button.title===label) return
      button.title=label
      button.setAttribute('aria-label',label)
    }
    function bind(button,action) {
      button.addEventListener('click',()=>{
        if (button.disabled || tools.hasAttribute('data-locked') || (!nav && tools.hidden)) return
        adjust(action)
        sync()
      },{signal})
    }
    if (nav) {
      const zoom=nav.querySelector('.zoom-group')
      zoom.prepend(borrow(plus))
      zoom.append(borrow(minus))
      nav.prepend(borrow(reset))
      reset.classList.add('nav-button','globe-button')
      if (poster) {
        nav.prepend(borrow(poster))
        poster.classList.add('nav-button')
      }
    } else {
      direction.append(borrow(north),borrow(tilt),borrow(spin))
      scale.append(borrow(plus),borrow(minus),borrow(reset))
      scale.hidden=false
      if (poster) tools.after(borrow(poster))
      caption(reset,lang('恢复预设视角','Reset view'))
      bind(north,c=>c.northUp())
      bind(tilt,c=>c.setTilt(nextTilt(c.getView().tiltDegrees)))
      spin.addEventListener('click',()=>{
        if (tools.hidden || direction.hidden || tools.hasAttribute('data-locked')) return
        const motion=camera.getMotionState()
        if (motion?.mode!=='orbiting') adjust(orbit)
        else if (motion.paused) camera.resumeMotion()
        else if (gorge) camera.pauseMotion()
        else camera.stopMotion()
        sync()
      },{signal})
    }
    caption(plus,lang('放大','Zoom in'))
    caption(minus,lang('缩小','Zoom out'))
    bind(plus,c=>c.zoomBy(1/1.4))
    bind(minus,c=>c.zoomBy(1.4))

    let frame,height=1,polar=false
    const tiltLabel=tilt.querySelector('.desktop-face span')
    const spinLabel=spin.querySelector('.desktop-face span')
    function write(el,value) {if (el.textContent!==value) el.textContent=value}
    function sync() {
      if (signal.aborted) return
      const view=camera.getView(),fixed=!view.target
      if (plus.disabled!==fixed) plus.disabled=minus.disabled=fixed
      if (nav) {
        const compass=nav.querySelector('#north-up')
        polar=atPole(view,window.innerHeight,camera.getVerticalFovRadians(),polar)
        if (compass.disabled!==polar) compass.disabled=polar
        return
      }
      if (direction.hidden!==fixed) direction.hidden=fixed
      if (plus.hidden!==fixed) plus.hidden=minus.hidden=fixed
      if (tools.dataset.camera==='skyline') {
        if (get('#left').hidden===fixed) get('#left').hidden=get('#right').hidden=!fixed
        reset.disabled=tools.hasAttribute('data-locked')
      }
      if (fixed) return
      polar=atPole(view,height,camera.getVerticalFovRadians(),polar)
      north.disabled=polar
      if (!polar) north.firstElementChild.style.transform='rotate('+(-view.headingDegrees)+'deg)'
      write(north.lastElementChild,polar?lang('极点','Pole'):lang('正北','North'))
      caption(north,polar?lang('极点没有唯一北向','North is undefined at the pole'):lang('正北向上','North up'))
      const degrees=Math.round(view.tiltDegrees),next=Math.round(nextTilt(view.tiltDegrees))
      write(tiltLabel,degrees+'°')
      caption(tilt,lang('当前倾角 '+degrees+'°，切换到 '+next+'°','Tilt '+degrees+'°, change to '+next+'°'))
      const motion=camera.getMotionState()
      const active=motion?.mode==='orbiting' && !motion.paused
      if (spin.getAttribute('aria-pressed')!==String(active)) spin.setAttribute('aria-pressed',String(active))
      write(spinLabel,active?lang('停止','Stop'):lang('旋转','Spin'))
      caption(spin,active?lang('停止旋转','Stop rotation'):lang('顺时针旋转','Rotate clockwise'))
    }
    function stop() {
      if (!nav && camera.getMotionState()?.mode==='orbiting') camera.stopMotion()
    }
    function schedule() {if (!frame) frame=requestAnimationFrame(()=>{frame=0;sync()})}
    const events=['statechange','camerachange','cameramotion']
    for (const name of events) viewer.on(name,schedule)
    if (!nav) {
      document.addEventListener('visibilitychange',()=>{if (document.hidden) stop()},{signal})
      document.addEventListener('keydown',e=>{if(e.key==='Escape') stop()},{signal})
      document.addEventListener('click',e=>{if (!tools.contains(e.target)) stop()},{capture:true,signal})
      document.getElementById('globe').addEventListener('pointerdown',stop,{capture:true,signal})
      position(tools,signal,h=>{height=h;sync()})
    }
    signal.addEventListener('abort',()=>{
      cancelAnimationFrame(frame)
      for (const name of events) viewer.off(name,schedule)
      if (nav) {
        reset.classList.remove('nav-button','globe-button')
        poster?.classList.remove('nav-button')
      } else {
        stop()
        direction.hidden=scale.hidden=true
        plus.hidden=minus.hidden=false
        poster?.style.removeProperty('bottom')
        poster?.style.removeProperty('right')
      }
      for (const putBack of restore) putBack()
    },{once:true})
    sync()
  }

  function attachCompact(viewer,adjust,signal) {
    const tools=document.getElementById('tools')
    if (!tools?.classList.contains('camera-tools')) return
    const get=selector=>tools.querySelector(selector)
    const panel=get('#camera-angle'), toggle=get('#camera-toggle'), north=get('#north')
    const keys=[...panel.querySelectorAll('button')]
    const camera=viewer.camera
    const demo=['globe','planar'].includes(tools.dataset.camera)
    const readings=Object.fromEntries([...tools.querySelectorAll('[data-reading]')].map(el=>[el.dataset.reading,el]))
    const lang=(zh,en)=>document.documentElement.lang==='en'?en:zh
    const write=(el,value)=>{if (el.textContent!==value) el.textContent=value}
    function caption(button,value) {
      if (button.title===value) return
      button.title=value
      button.setAttribute('aria-label',value)
    }
    for (const button of keys) {
      if (!button.dataset.caption) button.dataset.caption=button.getAttribute('aria-label')
      const [zh,en]=button.dataset.caption.split(' / ')
      caption(button,lang(zh+'，按住连续调整',en+' · Hold to repeat'))
    }
    if (!demo) caption(get('[data-restore]'),lang('恢复预设视角','Reset view'))
    let frame,height=1,polar=false,heading,limitTimer,notice
    function sync() {
      if (signal.aborted || tools.hidden) return
      const view=camera.getView(), eye=!view.target
      const pitch=eye?view.pitchDegrees:view.tiltDegrees
      const locked=tools.hasAttribute('data-locked')
      const fixed=eye && (view.fixedPosition || tools.dataset.camera==='skyline')
      polar=atPole(view,height,camera.getVerticalFovRadians(),polar)
      if (!polar && heading!==view.headingDegrees) {
        heading=view.headingDegrees
        north.firstElementChild.style.transform='rotate('+(-heading)+'deg)'
      }
      north.disabled=locked || fixed || polar
      write(north.lastElementChild,polar?lang('极点','Pole'):lang('正北','North'))
      caption(north,polar?lang('极点没有唯一北向','North is undefined at the pole'):
        north.disabled?lang('当前朝向已锁定','Heading locked'):lang('正北向上','North up'))
      if (tools.dataset.camera==='skyline') get('[data-restore]').disabled=locked
      const deg=n=>Number(n.toFixed(1))+'°'
      write(readings.heading,polar?'—':deg((view.headingDegrees+360)%360))
      write(readings.pitch,deg(pitch))
      const range=view.rangeMeters
      write(readings.range,eye?'—':range>=1000?Number((range/1000).toFixed(range>=1e5?0:2))+' km':Math.round(range)+' m')
      for (const key of keys) {
        const a=key.dataset.action
        key.disabled=locked || (a==='up'?pitch>=89.5-1e-6:a==='down'?pitch<=(eye?-89.5:0)+1e-6:
          a==='cw'||a==='ccw'?fixed:eye)
      }
    }
    function schedule() {
      if (!frame) frame=requestAnimationFrame(()=>{frame=0;sync()})
    }
    function apply(button,seconds) {
      if (signal.aborted || tools.hidden || tools.hasAttribute('data-locked') || button.disabled ||
          button!==north && panel.hidden) return false
      const action=button.dataset.action || 'north'
      const zoom=action==='in'||action==='out'
      const before=zoom && camera.getView().rangeMeters
      if (seconds===undefined) {
        notice?.remove()
        // Only the first step needs to stop the previous flight or tour.
        adjust(c=>step(c,action))
      } else step(camera,action,seconds)
      if (zoom) requestAnimationFrame(()=>{
        if (signal.aborted || tools.hidden || camera.getView().rangeMeters!==before) return
        stop()
        if (!notice) {
          notice=document.createElement('output')
          notice.id='zoom-limit'
        }
        notice.textContent=action==='in'?lang('已放大到上限','Maximum zoom reached'):lang('已缩小到上限','Minimum zoom reached')
        document.body.append(notice)
        clearTimeout(limitTimer)
        limitTimer=setTimeout(()=>notice.remove(),1500)
      })
      schedule()
      return action!=='north'
    }
    const stop=presses([...keys,north],apply,signal)
    function show(open) {
      stop()
      panel.hidden=!open
      toggle.setAttribute('aria-expanded',String(open))
      write(toggle.lastElementChild,open?lang('收起','Hide'):lang('视角','View'))
      caption(toggle,open?lang('收起视角工具','Hide view controls'):lang('展开视角工具','Show view controls'))
    }
    function fold() {stop();if (!panel.hidden) show(false)}
    toggle.addEventListener('click',()=>{sync();show(panel.hidden)},{signal})
    document.addEventListener('visibilitychange',()=>{if (document.hidden) fold()},{signal})
    document.addEventListener('keydown',e=>{
      if (e.key!=='Escape' || panel.hidden) return
      e.stopPropagation()
      fold()
      toggle.focus({preventScroll:true})
    },{capture:true,signal})
    const outside=e=>{if (!tools.contains(e.target)) fold()}
    for (const type of ['pointerdown','focusin','click']) document.addEventListener(type,outside,{capture:true,signal})
    get('[data-restore]').addEventListener('click',fold,{signal})
    get('#make-poster')?.addEventListener('click',fold,{signal})
    const flags=new MutationObserver(()=>{fold();sync()})
    flags.observe(tools,{attributes:true,attributeFilter:['hidden','data-locked']})
    const events=['statechange','camerachange','cameramotion']
    for (const name of events) viewer.on(name,schedule)
    signal.addEventListener('abort',()=>{
      flags.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(limitTimer)
      notice?.remove()
      for (const name of events) viewer.off(name,schedule)
    },{once:true})
    signal.addEventListener('abort',fold,{once:true})
    position(tools,signal,h=>{height=h;sync()})
    show(false)
    sync()
  }
  return {attach,atPole,step,nextTilt,orbit,compactQuery}
})()

if (typeof module==='object') module.exports=ShowcaseCamera
