'use strict'

// The two section tools share a compact readout and a detailed plot.
// Orientation changes within the same layout preserve the explicit choice.
;(()=>{
  const main=document.querySelector('.section-map')
  const toggle=document.getElementById('expand')
  const compact=matchMedia('(max-width:900px),(max-height:620px)')
  const range=document.querySelector('header nav')
  function set(open) {
    main.classList.toggle('analysing',open)
    toggle.setAttribute('aria-expanded',String(open))
  }
  function layout() {
    if (range) {
      if (compact.matches) document.getElementById('chart').before(range)
      else document.querySelector('.actions').before(range)
    }
    set(!compact.matches)
  }
  toggle.onclick=()=>set(!main.classList.contains('analysing'))
  main.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || !main.classList.contains('analysing') || !event.target.closest('#profile')) return
    if (main.querySelector('#draw[aria-pressed=true]')) return
    set(false)
    toggle.focus()
  })
  compact.addEventListener('change',layout)
  layout()
})()
