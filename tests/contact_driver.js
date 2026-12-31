'use strict'

// Exercise the real page locally. Inspect mailto URLs without opening a mail client.
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')

module.exports=async({call,evaluate})=>{
  const origin=new URL(process.argv[process.argv.indexOf('--url')+1])
  assert.equal(origin.hostname,'127.0.0.1')
  await call('Page.enable')
  async function visit(search,topic) {
    const url=new URL('/contact/'+search,origin).href
    await call('Page.navigate',{url})
    for(let n=0;n<60;n++){
      if(await evaluate(`location.href===${JSON.stringify(url)} &&
        document.querySelector('#services [aria-pressed=true]')?.dataset.topic===${JSON.stringify(topic)} &&
        document.querySelector('#reference img').naturalWidth>0`).catch(()=>false))return
      await wait(100)
    }
    assert.fail('Expected contact topic '+topic)
  }
  await visit('?case=skyline&track=private#private','education')
  assert.equal(await evaluate('document.querySelector("#reference").pathname'),'/showcase/skyline/')
  for (const lang of ['zh-CN','en']) {
    await evaluate(`TerraSiteI18n.setLanguage("${lang}")`)
    for (let i=0;i<4;i++) {
      const {href,draft,topic}=await evaluate(`(()=>{
        const button=document.querySelectorAll('#services button')[${i}]
        button.click()
        return {href:document.querySelector('.contact-actions a').href,
          draft:document.querySelector('#draft').value,topic:button.textContent}
      })()`)
      const url=new URL(href)
      assert.equal(url.protocol,'mailto:')
      assert.equal(url.pathname,'mebanche@qq.com')
      assert.ok(url.searchParams.get('subject').includes(topic))
      assert.equal(url.searchParams.get('body').replaceAll('\r\n','\n'),draft)
      assert.ok(draft.startsWith(lang==='en'?'Hello':'你好') && draft.includes(topic))
      assert.doesNotMatch(decodeURIComponent(href),/private/)
    }
    for (const width of [320,390,844,1161,1280]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,mobile:width<960,deviceScaleFactor:1})
      await wait(120)
      const layout=await evaluate(`(()=>{
        const menu=document.querySelector('.nav-toggle')
        if(menu.offsetWidth) menu.click()
        const nav=document.querySelector('#nav-links a[href="/contact/"]').getBoundingClientRect()
        const targets=[...document.querySelectorAll('.contact-page button,.contact-actions a,#contact-email')]
        const clips=targets.filter(b=>b.clientHeight<44||b.scrollWidth>b.clientWidth+2).map(b=>b.textContent)
        const ok=nav.width>0&&nav.left>=0&&nav.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth
        if(menu.offsetWidth) menu.click()
        return {ok,clips}
      })()`)
      assert.deepEqual(layout,{ok:true,clips:[]},lang+' / '+width+' px')
    }
  }
  await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,
    value:{writeText:async text=>{window.copied=text}}});document.getElementById('copy-email').click()`)
  assert.equal(await evaluate('window.copied'),'mebanche@qq.com')
  await evaluate('document.getElementById("copy").click()')
  assert.ok(await evaluate('window.copied===document.getElementById("draft").value'))
  await evaluate(`Object.defineProperty(navigator,'clipboard',{value:undefined})
    document.execCommand=()=>false
    document.getElementById('copy-email').click()`)
  assert.equal(await evaluate('getSelection().toString()'),'mebanche@qq.com')
  await visit('?topic=integration','integration')
  await visit('?case=private','exhibit')
  assert.equal(await evaluate('document.querySelector("#reference").pathname'),'/showcase/taishan/')
  console.log('Contact links, language, layout, email and clipboard passed')
  await evaluate('document.documentElement.dataset.terraStatus="passed"')
}
