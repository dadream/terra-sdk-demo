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

  // Without scripting the links stay visible and the submenus use native details.
  const nav=document.querySelector('.site-nav')
  if (nav) {
    const toggle=nav.querySelector('.nav-toggle')
    const expanded=()=>toggle.getAttribute('aria-expanded')==='true'
    function close() {
      toggle.setAttribute('aria-expanded','false')
      for (const group of nav.querySelectorAll('details[open]')) group.open=false
    }
    toggle.hidden=false
    toggle.addEventListener('click',()=>{
      if (expanded()) close()
      else toggle.setAttribute('aria-expanded','true')
    })
    document.addEventListener('focusin',event=>{
      if (!nav.contains(event.target)) return close()
      for (const group of nav.querySelectorAll('details[open]'))
        if (!group.contains(event.target)) group.open=false
    })
    document.addEventListener('click',event=>{
      if (!nav.contains(event.target) || event.target.closest('a')) close()
    })
    nav.addEventListener('keydown',event=>{
      if (event.key!=='Escape') return
      const open=nav.querySelector('details[open]')
      if (open) {
        open.open=false
        open.querySelector('summary').focus()
      } else if (expanded()) {
        close()
        toggle.focus()
      }
    })
    window.addEventListener('pagehide',close)
  }

  const backToTop=document.querySelector('#back-to-top')
  if (backToTop) {
    function updateTopButton() {
      const hidden=scrollY<Math.min(320,innerHeight/2)
      if (backToTop.hidden!==hidden) backToTop.hidden=hidden
    }
    backToTop.onclick=()=>{
      // Keep the current filter or chapter URL. The page's scroll-behavior
      // handles smooth scrolling and the reduced-motion preference.
      document.querySelector('.site-header .brand').focus({preventScroll:true})
      window.scrollTo({top:0})
    }
    window.addEventListener('scroll',updateTopButton,{passive:true})
    window.addEventListener('resize',updateTopButton)
    window.addEventListener('pageshow',updateTopButton)
    updateTopButton()
  }

  const filters = all('.show-filters button')
  if (filters.length) {
    const layout=document.querySelector('#show-layout')
    const jump=document.querySelector('#show-filter-return')
    if (layout) {
      const grid=document.querySelector('.show-grid')
      layout.hidden=false
      function compact(enabled) {
        grid.classList.toggle('compact',enabled)
        layout.setAttribute('aria-pressed',String(enabled))
      }
      let preference
      try {preference=sessionStorage.getItem('terra.showcase.compact')} catch {}
      compact(preference==null?matchMedia('(max-width:680px)').matches:preference==='true')
      layout.onclick=()=>{
        const next=layout.getAttribute('aria-pressed')!=='true'
        compact(next)
        try {sessionStorage.setItem('terra.showcase.compact',String(next))} catch {}
      }
      const row=filters[0].parentElement
      backToTop?.before(jump)
      jump.onclick=()=>{
        row.querySelector('[aria-pressed=true]').focus({preventScroll:true})
        row.scrollIntoView({block:'start'})
      }
      if ('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{
        jump.hidden=entry.isIntersecting || entry.boundingClientRect.top>=0
      },{rootMargin:'-64px 0px 0px'}).observe(row)
    }
    function filterCases() {
      const key = location.hash.slice(1)
      const active = Array.from(filters).find(button=>button.dataset.filter===key) || filters[0]
      if (jump) jump.textContent=tr('筛选 · ','Filter · ')+active.textContent
      for (const button of filters) button.setAttribute('aria-pressed',String(button===active))
      let collections=0, cases=0
      for (const card of all('.show-card')) {
        card.hidden = active.dataset.filter!=='all' && !card.dataset.group.split(' ').includes(active.dataset.filter)
        if (!card.hidden) {
          if (card.dataset.group.split(' ').includes('collections')) collections++
          cases+=Number(card.dataset.count||1)
        }
      }
      const count=document.querySelector('#show-count')
      if (count) {
        count.textContent=tr((collections?collections+' 个主题合集 · ':'')+cases+' 个案例',
          (collections?collections+(collections===1?' collection · ':' collections · '):'')+cases+(cases===1?' case':' cases'))
      }
    }
    for (const button of filters) button.addEventListener('click',()=>{ location.hash=button.dataset.filter })
    window.addEventListener('hashchange',filterCases)
    window.addEventListener('terra-language-change',filterCases)
    filterCases()
  }

  // Save only the public catalogue position in this tab. The route, private
  // track, query string and camera are never included in a return link.
  function catalogueNavigation() {
    const path=location.pathname
    const ref=document.referrer && new URL(document.referrer)
    const from=ref && ref.origin===location.origin && ref.pathname
    const key='terra.showcase.return:'
    const back=document.querySelector('header a[href^="/showcase/"],main.showcase>a.accent')
    if (back && from==='/showcase/') {
      const saved=JSON.parse(sessionStorage.getItem(key+from))
      if (saved?.to===path) {
        back.href=from+saved.filter
        const label=back.querySelector('span')
        if (label) {
          label.dataset.en='Showcase'
          label.dataset.zh='应用案例'
          label.textContent=tr('应用案例','Showcase')
        }
      }
    }
    const entries=Array.from(all('a.show-card,.show-card a,.destination a'))
    if (!entries.length) return
    for (const [index,entry] of entries.entries()) {
      entry.addEventListener('click',event=>{
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        const filter=Array.from(filters).some(f=>'#'+f.dataset.filter===location.hash)?location.hash:''
        const mark={index,to:entry.pathname,filter,top:entry.getBoundingClientRect().top}
        try { sessionStorage.setItem(key+path,JSON.stringify(mark)) } catch {}
      })
    }
    const mark=JSON.parse(sessionStorage.getItem(key+path))
    if (!mark || mark.filter!==location.hash ||
        (from!==mark.to && performance.getEntriesByType('navigation')[0]?.type!=='back_forward')) return
    const target=entries[mark.index]
    if (target?.pathname!==mark.to) return
    window.addEventListener('pageshow',()=>{
      if (!target.offsetWidth) return
      const top=Math.max(72,Math.min(mark.top,innerHeight-80))
      window.scrollBy({top:target.getBoundingClientRect().top-top,behavior:'instant'})
      target.focus({preventScroll:true})
    },{once:true})
  }
  if (location.pathname?.startsWith('/showcase/')) {
    try { catalogueNavigation() } catch { /* Storage can be disabled in webviews. */ }
  }

  // These short guides do not have the indexed manual sidebar. Use a native
  // picker so the list of headings never pushes the article off a phone.
  const article=document.querySelector('main.page-main,main.guide')
  if (article && ['/license/','/docs/quickstart/','/docs/self-host/','/skills/'].includes(location.pathname)) {
    const headings=Array.from(article.querySelectorAll('h2,.skill-row h3'))
    const picker=document.createElement('select')
    picker.className='chapter-picker'
    function chapters() {
      const title=tr('跳转到章节','Jump to section')
      picker.setAttribute('aria-label',title)
      picker.replaceChildren(new Option(title,''),...headings.map((el,i)=>new Option(el.textContent.trim(),String(i))))
    }
    picker.onchange=()=>{
      if (!picker.value) return
      const heading=headings[Number(picker.value)]
      heading.tabIndex=-1
      heading.focus({preventScroll:true})
      heading.scrollIntoView({block:'start'})
      picker.value=''
    }
    if (headings.length>1) {
      chapters()
      article.querySelector('.intro,.page-hero').after(picker)
      window.addEventListener('terra-language-change',chapters)
    }
  }

  // Keep the cover independent of the GPU and gateway until explicitly opened.
  const start=document.querySelector('[data-start]')
  if (start) {
    start.hidden=false
    let frame
    function label() {
      start.textContent=frame?tr('关闭预览 ×','Close preview ×'):tr('▶  在此预览','▶  Preview here')
      start.setAttribute('aria-expanded',String(!!frame))
      if (frame) frame.title=tr('交互地球','Interactive globe')
    }
    function stop() {
      frame?.remove()
      frame=null
      label()
    }
    start.addEventListener('click',()=>{
      if (frame) return stop()
      frame=document.createElement('iframe')
      frame.src='/demo/globe/?embed=1'
      start.closest('figure').prepend(frame)
      label()
    })
    window.addEventListener('pagehide',stop)
    window.addEventListener('terra-language-change',label)
    label()
  }
  for (const pre of all('.prose pre')) {
    const group=document.createElement('div'), button=document.createElement('button')
    group.className='snippet'
    pre.replaceWith(group)
    button.textContent=tr('复制','Copy')
    button.dataset.copy=''
    group.append(pre,button)
  }
  for (const button of all('[data-copy-download]')) button.hidden=false
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-copy],[data-copy-link],[data-copy-download]')
    if (!button) return
    const asset=button.hasAttribute('data-copy-download')
    const url=asset || button.hasAttribute('data-copy-link')
    const code=asset?button.closest('.package').querySelector('a[download]'):
      url?document.querySelector('#open-combination'):button.closest('.snippet').querySelector('code')
    const label=()=>asset?tr('复制下载链接','Copy download link'):url?tr('复制公开链接','Copy public link'):tr('复制','Copy')
    try {
      await navigator.clipboard.writeText(url?code.href:code.textContent)
      button.textContent=tr('已复制','Copied')
    } catch {
      if (url) {
        window.prompt(label(),code.href)
        return
      }
      const range=document.createRange()
      range.selectNodeContents(code)
      const selection=getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      button.textContent=tr('请手动复制','Copy selection')
    }
    setTimeout(()=>{button.textContent=label()},2000)
  })

  async function catalog(box) {
    const pins=box.dataset, choices=await TerraDatasets.get(pins)
    const terrain=box.querySelector('#terrain-choice'),image=box.querySelector('#image-choice')
    for (const row of all('[data-layer]')) {
      const id=row.dataset.layer
      if (!id.startsWith('ps-') && !['wellington','queenstown'].includes(id)) row.hidden=!choices.terrain.includes(id)&&!choices.imagery.includes(id)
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
