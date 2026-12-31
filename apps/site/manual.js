'use strict'

;(()=>{
  const box=document.querySelector('.manual-search')
  if (!box) return
  const input=box.querySelector('input'),status=box.querySelector('[role=status]')
  const toggle=box.querySelector('#manual-toggle'),side=box.closest('aside')
  const toc=side.querySelector('.manual-toc')
  const compact=matchMedia('(max-width:800px),(max-height:560px)')
  function expand(open) {
    if (!compact.matches) return
    toggle.setAttribute('aria-expanded',String(open))
    side.classList.toggle('open',open)
    if (open) {
      if (side.getBoundingClientRect().top>75) side.scrollIntoView({block:'start',behavior:'instant'})
      fit()
    }
  }
  function fit() {
    if (!side.classList.contains('open')) return
    const viewport=window.visualViewport
    const bottom=viewport?viewport.height+viewport.offsetTop:innerHeight
    toc.style.maxHeight=Math.max(80,bottom-side.getBoundingClientRect().bottom-16)+'px'
  }
  window.visualViewport?.addEventListener('resize',fit)
  window.visualViewport?.addEventListener('scroll',fit)
  compact.addEventListener('change',()=>{
    side.classList.remove('open')
    toggle.setAttribute('aria-expanded','false')
    toc.style.maxHeight=''
  })
  toggle.onclick=()=>expand(!side.classList.contains('open'))
  input.addEventListener('focus',()=>expand(true))
  input.addEventListener('click',()=>expand(true))
  side.addEventListener('keydown',event=>{
    if (event.key==='Escape' && side.classList.contains('open')) {
      expand(false)
      toggle.focus()
    }
  })
  document.addEventListener('click',event=>{
    if (!side.contains(event.target)) expand(false)
  })
  toc.addEventListener('click',event=>{
    if (!event.target.closest('a') || !compact.matches) return
    input.blur()
    expand(false)
  })
  const items=[...document.querySelectorAll('.manual-toc a')]
  // Index entire sections so a method in a table or example is discoverable.
  const chapters=items.map(a=>{
    const heading=document.getElementById(decodeURIComponent(a.hash.slice(1)))
    let node=heading,content=''
    do {
      content+=' '+node.textContent
      node=node.nextElementSibling
    } while(node && !node.matches('h2,h3,.resource-bar'))
    return {a,content:content.toLowerCase()}
  })
  function filter() {
    const text=input.value.trim().toLowerCase()
    let count=0
    for (const {a,content} of chapters) {
      a.hidden=!content.includes(text)
      if (!a.hidden) count++
    }
    status.textContent=text?(document.documentElement.lang==='en'?count+' matching sections':'匹配 '+count+' 个章节'):''
  }
  input.addEventListener('input',()=>{
    filter()
    toc.scrollTop=0
    expand(true)
  })
  input.addEventListener('keydown',e=>{
    if (e.key==='Enter') items.find(a=>!a.hidden)?.click()
  })
  window.addEventListener('terra-language-change',filter)
  side.classList.add('searchable')
  box.hidden=false
})()
