'use strict'

;(()=>{
  const box=document.querySelector('.manual-search')
  if (!box) return
  const input=box.querySelector('input'),status=box.querySelector('[role=status]')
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
  input.addEventListener('input',filter)
  input.addEventListener('keydown',e=>{
    if (e.key==='Enter') items.find(a=>!a.hidden)?.click()
  })
  window.addEventListener('terra-language-change',filter)
  box.hidden=false
})()
