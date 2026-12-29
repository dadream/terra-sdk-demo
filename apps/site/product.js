(function () {
  'use strict'
  const all = selector=>document.querySelectorAll(selector)
  const english = ()=>window.TerraSiteI18n.language==='en'
  const tr=(zh,en)=>english()?en:zh
  function language() {
    for (const node of all('[data-en]')) {
      if (!node.hasAttribute('data-zh')) node.dataset.zh=node.textContent
      node.textContent=tr(node.dataset.zh,node.dataset.en)
    }
  }
  language()
  window.addEventListener('terra-language-change',language)

  const filters = all('.show-filters button')
  if (filters.length) {
    function filterCases() {
      const key = location.hash.slice(1)
      const active = Array.from(filters).find(button=>button.dataset.filter===key) || filters[0]
      for (const button of filters) button.setAttribute('aria-pressed',String(button===active))
      for (const card of all('.show-card')) {
        card.hidden = active.dataset.filter!=='all' && card.dataset.group!==active.dataset.filter
      }
    }
    for (const button of filters) button.addEventListener('click',()=>{ location.hash=button.dataset.filter })
    window.addEventListener('hashchange',filterCases)
    filterCases()
  }

  // Keep the cover independent of the GPU and gateway until explicitly opened.
  const start=document.querySelector('[data-start]')
  if (start) {
    let frame
    function label() {
      start.textContent=frame?tr('关闭预览 ×','Close preview ×'):tr('▶  加载交互地球','▶  Load interactive globe')
    }
    function stop() {
      frame?.remove()
      frame=null
      label()
    }
    start.addEventListener('click',()=>{
      if (frame) return stop()
      frame=document.createElement('iframe')
      frame.title=tr('交互地球','Interactive globe')
      frame.src='/demo/globe/?embed=1'
      start.closest('figure').prepend(frame)
      label()
    })
    window.addEventListener('pagehide',stop)
    window.addEventListener('terra-language-change',label)
  }
  for (const pre of all('.prose pre')) {
    const group=document.createElement('div'), button=document.createElement('button')
    group.className='snippet'
    pre.replaceWith(group)
    button.textContent=tr('复制','Copy')
    button.dataset.copy=''
    group.append(pre,button)
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-copy],[data-copy-link]')
    if (!button) return
    const url=button.hasAttribute('data-copy-link')
    const code=url?document.querySelector('#open-combination'):button.closest('.snippet').querySelector('code')
    try {
      await navigator.clipboard.writeText(url?code.href:code.textContent)
      button.textContent=tr('已复制','Copied')
    } catch {
      if (url) {
        window.prompt(tr('复制公开链接','Copy public link'),code.href)
        return
      }
      const range=document.createRange()
      range.selectNodeContents(code)
      const selection=getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      button.textContent=tr('请手动复制','Copy selection')
    }
    setTimeout(()=>{button.textContent=url?tr('复制公开链接','Copy public link'):tr('复制','Copy')},2000)
  })

  async function catalog(box) {
    const pins=box.dataset, choices=await TerraDatasets.get(pins)
    const terrain=box.querySelector('#terrain-choice'),image=box.querySelector('#image-choice')
    for (const row of all('[data-layer]')) {
      const id=row.dataset.layer
      if (!id.startsWith('ps-')) row.hidden=!choices.terrain.includes(id)&&!choices.imagery.includes(id)
    }
    const sample=box.querySelector('[data-example]')
    sample.innerHTML='<div class="snippet"><pre tabindex="0"><code></code></pre><button type="button" data-copy></button></div>'
    function update() {
      const t=terrain.value, i=image.value
      const query=new URLSearchParams({terrain:t,imagery:i})
      box.querySelector('#open-combination').href='/demo/globe/?'+query
      sample.querySelector('code').textContent=TerraDatasets.example(pins,t,i)
    }
    function populate() {
      box.querySelector('[data-status]').textContent=choices.live?
        tr('公共数据目录','Public catalog'):tr('站点固定修订 · 实时目录不可用','Pinned revisions · live catalog unavailable')
      for (const [el,ids,names] of [[terrain,choices.terrain,TerraDatasets.terrain],[image,choices.imagery,TerraDatasets.imagery]]) {
        const last=el.value
        el.replaceChildren(...ids.map(id=>new Option(id==='none'?tr('无影像','Terrain only'):names[id],id)))
        if (ids.includes(last)) el.value=last
        else if (ids.includes('blue-marble')) el.value='blue-marble'
      }
      sample.querySelector('button').textContent=tr('复制','Copy')
      update()
    }
    populate()
    box.addEventListener('change',update)
    window.addEventListener('terra-language-change',populate)
  }
  const box=document.querySelector('[data-catalog]')
  if (box) catalog(box)
})()
