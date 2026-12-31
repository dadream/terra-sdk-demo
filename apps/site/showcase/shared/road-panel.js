'use strict'

// One profile per route. A vertical bar of controls is never required to
// fit beneath it. The scene keeps its Viewer and observes the new rectangle.
const RoadPanel = (() => {
  function create({pause,close,change,signal}) {
    const main=document.querySelector('main.road-view')
    const compact=matchMedia('(max-width:800px),(max-height:600px)')
    const toggle=document.getElementById('toggle-profile')
    const progress=document.getElementById('road-progress')
    const english=TerraSiteI18n.language==='en'
    const focused=main.classList.contains('road-stops') && matchMedia('(max-height:440px) and (max-width:559px)')
    let open
    function focusMode() {
      if (focused) document.getElementById('scene').inert=open && focused.matches
    }
    function display(next) {
      if (open===next) return
      open=next
      main.classList.toggle('profile-open',open)
      toggle.setAttribute('aria-expanded',String(open))
      toggle.textContent=open?(english?'Hide':'收起'):(english?'Profile':'剖面')
      toggle.setAttribute('aria-label',open?(english?'Collapse profile':'收起剖面'):(english?'Show profile':'展开剖面'))
      focusMode()
      change?.(open)
    }
    toggle.addEventListener('click',()=>{
      if (!open) {
        pause?.()
        if (compact.matches) close?.()
      }
      display(!open)
    },{signal})
    main.addEventListener('keydown',event=>{
      if (event.key==='Escape' && open && main.querySelector('#profile').contains(event.target)) {
        event.stopPropagation()
        display(false)
        toggle.focus()
      }
    },{signal})
    compact.addEventListener('change',()=>{
      if (compact.matches) close?.()
      display(!compact.matches)
    },{signal})
    if (focused) focused.addEventListener('change',focusMode,{signal})
    display(!compact.matches)
    return {
      compact,get open(){return open},
      collapse(){if (compact.matches) display(false)},
      progress(s,length) {
        if (progress && length>0) {
          const value=Math.min(1,Math.max(0,s/length))
          if (progress.value!==value) progress.value=value
        }
      }
    }
  }
  return {create}
})()
