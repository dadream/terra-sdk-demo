'use strict'

// Only load the QR encoder and the canvas composition code on first use.
window.TerraPoster=(()=>{
  const rev=new URL(document.currentScript.src).search
  const load=name=>import('/demo/poster/'+name+'.js'+rev)
  const english=()=>document.documentElement.lang.startsWith('en')
  const tr=(zh,en)=>english()?en:zh

  function attach({viewer,canvas,signal,terrain,globeURL,adjustCamera}) {
    const button=document.getElementById('make-poster')
    if (!button || signal.aborted) return
    function label() {
      button.lastElementChild.textContent=tr('海报','Poster')
      button.title=tr('制作海报','Make a poster')
      button.setAttribute('aria-label',button.title)
    }
    label()
    window.addEventListener('terra-language-change',label,{signal})
    button.hidden=false
    signal.addEventListener('abort',()=>{button.hidden=true},{once:true})
    button.addEventListener('click',()=>{
      if (document.getElementById('poster-editor')) return
      // Pause tours via their own controls so Resume retains the distance.
      document.querySelector('#play[data-state=playing]:enabled')?.click()
      const motion=viewer.camera.getMotionState()
      viewer.interaction.cancel()
      if (motion && motion.mode!=='idle' && !motion.paused) {
        if (adjustCamera) adjustCamera(camera=>camera.stopMotion())
        else viewer.camera.stopMotion()
      }
      open({viewer,canvas,signal,terrain,globeURL})
    },{signal})
  }

  function open({viewer,canvas,signal,terrain,globeURL}) {
    // Every device uses the same inline JPEG. Only the save gesture differs.
    const pressSave=matchMedia('(pointer: coarse)').matches
    const id=globeURL?null:location.pathname.match(/^\/showcase\/([a-z-]+)\//)?.[1]
    const route=document.getElementById('current-route')?.textContent
    const title=!id?tr('三维地球','3D Earth'):id==='gorge'?tr('虎跳峡','Tiger Leaping Gorge'):
      id==='taishan' && route?tr('泰山','Mount Tai')+' · '+route:document.title.split('|')[0].trim()
    const status=viewer.getStatus()
    const available=(status.requestedImageryId ?? status.imageryId)!=='none'
    const hasLabels=!!document.querySelector('#overlay,#pins')
    const dialog=document.createElement('dialog')
    dialog.id='poster-editor'
    dialog.setAttribute('aria-labelledby','poster-heading')
    dialog.innerHTML=`
      <div class="poster-head">
        <h2 id="poster-heading">${tr('制作海报','Make a poster')}</h2>
        <button type="button" id="poster-close" aria-label="${tr('关闭','Close')}" autofocus>×</button>
      </div>
      <div class="poster-stage">
        <img id="poster-preview" alt="${tr('海报预览，点按放大','Poster preview, tap to enlarge')}" hidden tabindex="0">
        <div class="poster-wait" role="status" aria-live="polite">
          <span></span><button type="button" id="poster-retry" hidden>${tr('重新取图','Try again')}</button>
        </div>
      </div>
      <div class="poster-options">
        <div class="poster-mode" role="group" aria-label="${tr('画面','Map image')}">
          <button type="button" data-mode="texture">${tr('当前纹理','Current imagery')}</button>
          <button type="button" data-mode="terrain">${tr('纯地形','Terrain only')}</button>
        </div>
        <small id="poster-no-image" hidden>${tr('当前地图未开启影像。可返回地图选择卫星图。','Choose imagery on the globe to include it here.')}</small>
        <div class="poster-title">
          <label for="poster-title">${tr('标题','Title')}</label>
          <input id="poster-title" maxlength="40" autocomplete="off">
          <label ${hasLabels?'':'hidden'}><input type="checkbox" id="poster-labels" checked>${tr('标注','Labels')}</label>
        </div>
        <div id="poster-styles" role="group" aria-label="${tr('选择模板','Choose template')}"></div>
        <div class="poster-meta"><strong></strong><span></span></div>
        <div class="poster-foot">
          ${pressSave?`
            <small>${tr('长按图片，选择保存到相册','Press and hold the image, then choose Save.')}</small>
            <button type="button" id="poster-save" disabled>${tr('放大保存','View to save')}</button>`:`
            <small>${tr('浏览器本地生成 · 点图放大','Made locally · Click to enlarge')}</small>
            <a id="poster-save" download aria-disabled="true">${tr('保存图片','Save image')}</a>`}
        </div>
      </div>`
    document.body.append(dialog)
    const find=selector=>dialog.querySelector(selector)
    const preview=find('#poster-preview'),save=find('#poster-save'),input=find('#poster-title')
    const styles=find('#poster-styles'),waiting=find('.poster-wait'),retry=find('#poster-retry')
    const size=find('.poster-meta span')
    const labels=find('#poster-labels')
    const textureButton=find('[data-mode=texture]'),terrainButton=find('[data-mode=terrain]')
    input.value=title
    input.placeholder=title
    textureButton.disabled=!available
    find('#poster-no-image').hidden=available
    let job,snapshot,style=canvas.height>canvas.width*1.4?3:0,texture=available,version=0,editTimer,closed=false
    let compose,designs,capture,matrix,reader
    const show=(message,error=false)=>{
      waiting.hidden=!message
      waiting.firstElementChild.textContent=message
      retry.hidden=!error
      waiting.classList.toggle('failed',error)
    }
    function disable() {
      clearTimeout(editTimer)
      version++
      reader?.abort()
      reader=null
      if (pressSave) save.disabled=true
      else {
        save.removeAttribute('href')
        save.setAttribute('aria-disabled','true')
      }
      if (designs) size.textContent=designs[style][3]+' × '+designs[style][4]
    }
    function discard() {
      disable()
      job?.abort()
      if (snapshot) snapshot.image.width=snapshot.image.height=0
      snapshot=null
      preview.hidden=true
      preview.removeAttribute('src')
    }
    function close() {
      if (closed) return
      closed=true
      signal.removeEventListener('abort',close)
      discard()
      dialog.close()
      dialog.remove()
    }
    signal.addEventListener('abort',close,{once:true})
    const heading=find('#poster-heading'),exit=find('#poster-close')
    function zoom() {
      if (pressSave && save.disabled) return
      const enlarged=dialog.classList.toggle('enlarged')
      find('.poster-stage').scrollTop=0
      if (!pressSave) return
      heading.textContent=enlarged?tr('长按图片保存到手机','Hold the image to save'):tr('制作海报','Make a poster')
      exit.classList.toggle('back',enlarged)
      exit.textContent=enlarged?tr('返回编辑','Back'):'×'
      exit.setAttribute('aria-label',enlarged?tr('返回编辑','Back to editor'):tr('关闭','Close'))
      if (enlarged) preview.focus({preventScroll:true})
    }
    if (pressSave) save.onclick=zoom
    const back=()=>pressSave && dialog.classList.contains('enlarged')?zoom():close()
    exit.onclick=back
    dialog.addEventListener('close',close)
    dialog.addEventListener('cancel',e=>{e.preventDefault();back()})
    dialog.addEventListener('keydown',e=>e.stopPropagation())
    preview.onclick=zoom
    preview.onkeydown=e=>{if(e.key==='Enter' || e.key===' '){e.preventDefault();zoom()}}
    dialog.showModal()

    async function render() {
      disable()
      if (!snapshot) return
      const current=version
      try {
        const result=compose({...snapshot,terrain,title:input.value.trim() || title,style,english:english(),id})
        let blob
        try {
          blob=await new Promise(resolve=>result.toBlob(resolve,'image/jpeg',.96))
        } finally {
          result.width=result.height=0
        }
        if (current!==version) return
        if (!blob?.size) return fail()
        // Encode once, then expose those same bytes to native image menus.
        // A temporary object URL can render but fail to save in a WebView.
        const file=reader=new FileReader()
        const src=await new Promise((resolve,reject)=>{
          file.onload=()=>resolve(file.result)
          file.onerror=file.onabort=reject
          file.readAsDataURL(blob)
        })
        if (current!==version) return
        reader=null
        preview.src=src
        await preview.decode()
        if (current!==version) return
        if (pressSave) save.disabled=false
        else {
          save.href=src
          save.download='Terra-'+(id||'globe')+'-'+(texture?'view':'terrain')+'-'+(style+1)+'.jpg'
          save.removeAttribute('aria-disabled')
        }
        preview.hidden=false
        size.textContent+=' · '+Math.ceil(blob.size/1024)+' KB'
        show('')
      } catch {
        if (current===version) fail()
      }
    }
    function choose(index) {
      style=index
      for (const el of styles.children) el.setAttribute('aria-pressed',String(+el.value===style))
      const [zh,en]=designs[index]
      find('.poster-meta strong').textContent=tr(zh,en)
      render()
    }
    function fail(error) {
      if (closed) return
      discard()
      if (error?.message==='imagery') {
        show(tr('部分影像未加载。请重试，或选择纯地形。','Some imagery is missing. Retry or choose terrain only.'),true)
        return
      }
      const timeout=error?.message==='timeout'
      show(timeout?tr('地图还没稳定。请检查网络后重试，或选择纯地形。','Map still loading. Check your connection or try terrain only.'):
        tr('取图失败，请等地图显示完整后重试。','Could not capture the map. Let it finish loading and try again.'),true)
    }
    async function take() {
      discard()
      textureButton.setAttribute('aria-pressed',String(texture))
      terrainButton.setAttribute('aria-pressed',String(!texture))
      show(tr('正在等待地图稳定…','Waiting for the map to settle…'))
      if (!capture) return
      const controller=job=new AbortController()
      try {
        const onWait=reasons=>{
          const message=reasons.some(r=>r.startsWith('terrain') || r==='coverage')?
            tr('正在细化地形…','Refining terrain…'):reasons.some(r=>r.startsWith('imagery'))?
              tr('正在加载影像…','Loading imagery…'):tr('正在等待地图稳定…','Waiting for the map to settle…')
          if (waiting.firstElementChild.textContent!==message) show(message)
        }
        const shot=await capture({viewer,canvas,signal:controller.signal,texture,labels:hasLabels && labels.checked,onWait})
        if (controller.signal.aborted) return
        // Use only a canonical public case path. Never copy location.search,
        // GPX data, transient state or URL fragments from a showcase.
        const link=id?new URL('/showcase/'+id+'/',location.origin).href:
          globeURL?.(shot.view,texture) || new URL('/demo/globe/',location.origin).href
        snapshot={...shot,qr:matrix(link)}
        render()
      } catch (error) {
        if (!controller.signal.aborted) fail(error)
      }
    }
    retry.onclick=()=>{
      if (capture) {
        viewer.retryFailed()
        take()
      } else init()
    }
    textureButton.onclick=()=>{if(!texture){texture=true;take()}}
    terrainButton.onclick=()=>{if(texture){texture=false;take()}}
    labels.onchange=take
    input.oninput=()=>{
      disable()
      editTimer=setTimeout(render,180)
    }
    async function init() {
      show(tr('正在准备海报…','Preparing poster…'))
      try {
        const modules=await Promise.all([load('compose'),load('capture'),load('qr')])
        if (closed) return
        ;({compose,designs}=modules[0])
        capture=modules[1].capture
        matrix=modules[2].matrix
        for (const [i,[zh,en,ratio,w,h]] of designs.entries()) {
          const button=document.createElement('button')
          button.type='button'
          button.value=String(i)
          button.title=tr(zh,en)
          button.setAttribute('aria-label',button.title+' '+ratio)
          button.innerHTML='<svg viewBox="0 0 32 26" aria-hidden="true"><rect rx="2" x="'+(16-11*w/Math.max(w,h))+
            '" y="'+(13-11*h/Math.max(w,h))+'" width="'+22*w/Math.max(w,h)+'" height="'+22*h/Math.max(w,h)+'"/></svg>'+ratio
          button.onclick=()=>choose(i)
          styles.append(button)
        }
        choose(style)
        take()
      } catch (error) { fail(error) }
    }
    init()
  }
  return {attach}
})()
