'use strict'

// Keep browser parameters (e.g. language), but share only selections validated
// by the current case. Camera motion, pointer previews and local files stay local.
window.ShowcaseScene=(()=>{
  const initial=new URL(location.href).searchParams
  const clean=new URL(location.pathname,location.origin)
  let share=clean.href
  function update(values) {
    const url=new URL(location.href)
    clean.search=''
    for (const [key,value] of Object.entries(values)) {
      if (value==null || value==='') url.searchParams.delete(key)
      else {
        clean.searchParams.set(key,value)
        url.searchParams.set(key,value)
      }
    }
    share=clean.href
    if (url.href!==location.href) {
      try { history.replaceState(history.state,'',url.href) }
      catch { /* Embedded browsers can disallow URL changes. */ }
    }
  }
  const button=document.querySelector('[data-copy-scene]')
  if (button) {
    let timer
    button.onclick=async()=>{
      const en=document.documentElement.lang.startsWith('en')
      const href=share
      try {
        await navigator.clipboard.writeText(href)
        clearTimeout(timer)
        button.textContent=en?'Link copied':'链接已复制'
        timer=setTimeout(()=>{ button.textContent=en?'Copy scene link':'复制场景链接' },1800)
      } catch {
        window.prompt(en?'Copy scene link':'复制场景链接',href)
      }
    }
  }
  return {initial,update}
})()
