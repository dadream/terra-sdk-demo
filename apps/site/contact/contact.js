'use strict'

;(()=>{
  const root=document.querySelector('.contact-page')
  const find=selector=>root.querySelector(selector)
  const email=find('#contact-email')
  const draft=find('#draft')
  const example=find('#reference')
  const examples=JSON.parse(root.dataset.examples)
  const buttons=Array.from(root.querySelectorAll('#services button'))
  const params=new URLSearchParams(location.search)
  // Only a catalogue entry can become part of an email. Discard incidental
  // query values, fragments, private track names and camera coordinates.
  const source=examples.find(item=>item.id===params.get('case'))
  const tr=(zh,en)=>document.documentElement.lang.startsWith('en')?en:zh
  let selected=buttons.find(el=>el.dataset.topic===(source?.topic || params.get('topic'))) || buttons[0]

  function update() {
    for (const el of buttons) el.setAttribute('aria-pressed',String(el===selected))
    const {topic,lead,prompt,example:id}=selected.dataset
    const related=source?.topic===topic?source:examples.find(item=>item.id===id)
    const title=tr(...related.title)
    find('#offer').textContent=tr(...JSON.parse(lead))
    example.href='/showcase/'+related.id+'/'
    example.querySelector('img').src=related.cover
    example.querySelector('span').textContent=tr('参考案例 · ','Explore · ')+title+'\u00a0↗'
    const name=selected.textContent.trim()
    const hint=tr(...JSON.parse(prompt))
    const lines=[
      tr('你好，我想和你聊聊 Terra 的'+name+'项目。','Hello, I’m interested in a Terra project for '+name+'.'),
      tr('参考案例　','Reference — ')+title,
      tr('主要需求　[','Project [')+hint+']',
      tr('展示对象　[给谁看]','Audience [who will use it]'),
      tr('使用环境　[设备与网络]','Environment [devices and network]'),
      tr('预计时间　[演示或交付日期]','Timing [demo or delivery date]'),
      tr('方便约 20 分钟沟通吗？','Could we schedule a 20-minute call?')
    ]
    draft.value=lines.join('\n')
    const subject='Terra · '+name+' · '+title
    find('.contact-actions a').href=email.href+'?subject='+encodeURIComponent(subject)+
      '&body='+encodeURIComponent(lines.join('\r\n'))
    find('#result').textContent=find('#email-status').textContent=''
  }

  async function copy(node,status) {
    const address=node===email
    const value=address?email.textContent:draft.value
    try {
      await navigator.clipboard.writeText(value)
      status.textContent=address?tr('邮箱已复制','Email copied'):tr('提纲已复制','Outline copied')
    } catch {
      // On HTTP and in embedded browsers the clipboard API can be absent.
      if (address) {
        const range=document.createRange()
        range.selectNodeContents(email)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      } else {
        draft.focus()
        draft.select()
      }
      let copied=false
      try { copied=document.execCommand('copy') } catch {}
      status.textContent=copied?tr('已复制','Copied'):tr('已选中，请用系统菜单复制','Selected. Use your device’s Copy command.')
    }
  }
  for (const button of buttons) button.onclick=()=>{selected=button;update()}
  find('#copy-email').onclick=()=>copy(email,find('#email-status'))
  find('#copy').onclick=()=>copy(draft,find('#result'))
  window.addEventListener('terra-language-change',update)
  update()
  for (const node of root.querySelectorAll('[hidden]')) node.hidden=false
})()
