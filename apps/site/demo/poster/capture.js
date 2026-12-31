// A successful flight may still be showing the previous cut, a root mesh,
// pending uploads or a texture crossfade. Check the SDK presentation contract.
export function settled(status,texture) {
  const {scene,paused,imageryId,requestedImageryId}=status
  if (paused || !scene.settled || scene.error || !scene.coverage.available || !scene.coverage.current ||
      scene.waitingReasons.length || (scene.camera.mode!=='idle' && !scene.camera.paused) ||
      requestedImageryId && requestedImageryId!==imageryId) return false
  if (texture && (imageryId==='none' || scene.imagery.coherence?.coherent===false)) return false
  // A dataset at its maximum level can be final without meeting the target
  // precision. Failed image tiles must never appear on a textured poster.
  return scene.ready || scene.limitationReasons.length>0 && scene.limitationReasons.every(reason=>
    reason==='source-level' || (!texture && (reason==='image-failure' || reason==='imagery-source-data')))
}

function paintVector(ctx,el,style) {
  const m=el.getScreenCTM()
  if (!m) return
  ctx.transform(m.a,m.b,m.c,m.d,m.e,m.f)
  const coord=name=>parseFloat(el.getAttribute(name))||0
  if (el.localName==='text') {
    ctx.fillStyle=style.fill
    ctx.textAlign='center'
    ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
    ctx.fillText(el.textContent,coord('x'),coord('y'))
    return
  }
  const target=el.localName==='use'?el.correspondingElement || document.getElementById(el.href.baseVal.slice(1)):el
  const path=new Path2D(target?.getAttribute('d')||'')
  if (el.localName==='circle') path.arc(coord('cx'),coord('cy'),coord('r'),0,Math.PI*2)
  if (style.fill!=='none') {
    ctx.fillStyle=style.fill
    ctx.fill(path)
  }
  if (style.stroke!=='none') {
    ctx.strokeStyle=style.stroke
    ctx.lineWidth=parseFloat(style.strokeWidth)
    ctx.lineCap=style.strokeLinecap
    ctx.lineJoin=style.strokeLinejoin
    if (style.strokeDasharray!=='none') ctx.setLineDash(style.strokeDasharray.split(/[, ]+/).map(parseFloat))
    ctx.stroke(path)
  }
}

// Draw only projected content. Do not include toolbars, private file names,
// bottom panels, debugging information or off-map parts of the document.
function paintOverlay(ctx,layer) {
  if (!layer || !layer.getClientRects().length) return
  for (const el of layer.querySelectorAll('path,use,circle,text,.pin,.map-pin,.sight,#cursor:not(svg *)')) {
    const style=getComputedStyle(el)
    if (style.visibility!=='visible' || !el.getClientRects().length || !Number(style.opacity)) continue
    ctx.save()
    ctx.globalAlpha=Number(style.opacity)
    if (el instanceof SVGElement) paintVector(ctx,el,style)
    else {
      const box=el.getBoundingClientRect(),w=el.offsetWidth,h=el.offsetHeight
      const matrix=style.transform==='none'?new DOMMatrix():new DOMMatrix(style.transform)
      ctx.translate(box.left+box.width/2,box.top+box.height/2)
      ctx.transform(matrix.a,matrix.b,matrix.c,matrix.d,0,0)
      const selected=el.matches('[aria-pressed=true],.selected')
      const label=el.innerText.trim().replace(/\s+/g,' ')
      ctx.beginPath()
      if (label && ctx.roundRect) ctx.roundRect(-w/2,-h/2,w,h,Math.min(h/2,14))
      else if (label) ctx.rect(-w/2,-h/2,w,h)
      else ctx.arc(0,0,5,0,Math.PI*2)
      ctx.fillStyle=selected || !label?'#f6cb84':style.backgroundColor==='rgba(0, 0, 0, 0)'?'#102c2cde':style.backgroundColor
      ctx.fill()
      ctx.strokeStyle=selected?'#442c13':'#9be3cb9e'
      ctx.stroke()
      ctx.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
      ctx.fillStyle=selected?'#112d28':style.color
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.fillText(label,0,0,Math.max(1,w-8))
    }
    ctx.restore()
  }
}

// The lookout comparison is an independently calibrated, rotated photograph.
// Reproduce its opacity and feathered edges only for the current-view export.
function paintPhoto(ctx,photo) {
  if (!photo || photo.hidden || !photo.naturalWidth) return
  const box=photo.getBoundingClientRect(),style=getComputedStyle(photo)
  const width=photo.offsetWidth,height=photo.offsetHeight
  const m=new DOMMatrix(style.transform)
  ctx.save()
  ctx.translate(box.left+box.width/2,box.top+box.height/2)
  ctx.transform(m.a,m.b,m.c,m.d,0,0)
  ctx.translate(-width/2,-height/2)
  ctx.globalAlpha=Number(style.opacity)
  if (photo.dataset.fade==='true') {
    const temp=document.createElement('canvas')
    temp.width=photo.naturalWidth
    temp.height=photo.naturalHeight
    const blend=temp.getContext('2d')
    blend.drawImage(photo,0,0)
    const fade=blend.createLinearGradient(0,0,0,temp.height)
    for (const [at,color] of [[0,'transparent'],[.16,'#000'],[.85,'#000'],[1,'transparent']]) fade.addColorStop(at,color)
    blend.fillStyle=fade
    blend.globalCompositeOperation='destination-in'
    blend.fillRect(0,0,temp.width,temp.height)
    ctx.drawImage(temp,0,0,width,height)
    temp.width=temp.height=0
  } else ctx.drawImage(photo,0,0,width,height)
  ctx.restore()
}

function readFrame(canvas,texture,labels,layer,photo) {
  const box=canvas.getBoundingClientRect()
  const stage=canvas.parentElement.getBoundingClientRect()
  const left=Math.max(box.left,stage.left),top=Math.max(box.top,stage.top)
  const width=Math.min(box.right,stage.right)-left,height=Math.min(box.bottom,stage.bottom)-top
  const scale=Math.min(canvas.width/box.width,canvas.height/box.height,2400/Math.max(width,height))
  const image=document.createElement('canvas')
  image.width=Math.round(width*scale)
  image.height=Math.round(height*scale)
  const ctx=image.getContext('2d',{alpha:false})
  ctx.scale(image.width/width,image.height/height)
  ctx.translate(-left,-top)
  ctx.drawImage(canvas,box.left,box.top,box.width,box.height)
  // A browser may discard an unpreserved WebGL buffer. Never export a blank
  // surface covered by otherwise valid annotations.
  const sample=document.createElement('canvas')
  sample.width=sample.height=24
  const check=sample.getContext('2d')
  check.drawImage(image,0,0,24,24)
  const pixels=new Uint32Array(check.getImageData(0,0,24,24).data.buffer)
  if (!pixels.some(p=>p!==pixels[0])) {
    image.width=image.height=0
    return null
  }
  if (texture) paintPhoto(ctx,photo)
  if (labels) paintOverlay(ctx,layer)
  return image
}

export function capture({viewer,canvas,signal,texture,labels,onWait}) {
  const layer=document.querySelector('#overlay,#pins')
  const photo=document.getElementById('photo')
  const mode=viewer.getState().renderer.mode==='height'?'height':'texture'
  const target=texture || viewer.getStatus().imageryId==='none'?'texture':'height'
  return new Promise((resolve,reject)=>{
    let frame,previous,since,changed=false,failures=0,last=-Infinity
    const timer=setTimeout(()=>finish(Error('timeout')),60000)
    const abort=()=>finish(new DOMException('Cancelled','AbortError'))
    const reset=()=>{previous=null}
    function restore() {
      if (changed) {
        changed=false
        viewer.debug.setRendering({mode})
      }
    }
    function finish(error,result) {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      signal.removeEventListener('abort',abort)
      document.removeEventListener('visibilitychange',reset)
      try { restore() } catch (e) { error=e }
      if (error) reject(error)
      else resolve(result)
    }
    function signature(status) {
      if (document.hidden || !canvas.width || !canvas.height || canvas.getAttribute('aria-busy')==='true' ||
          texture && photo?.closest('[data-photo=true]') && (photo.hidden || !photo.complete || !photo.naturalWidth)) return null
      return JSON.stringify([status.view,status.viewport,status.scene.revisions,status.imageryId,status.requestedImageryId,
        canvas.width,canvas.height,canvas.getBoundingClientRect(),texture && photo?.style.cssText,
        labels && layer?.innerHTML])
    }
    function wait(now) {
      try {
        // Repeated status and overlay reads must not compete with rendering
        // a dense route or a large set of labels on a phone.
        if (now-last<80) {
          frame=requestAnimationFrame(wait)
          return
        }
        last=now
        const status=viewer.getStatus()
        if (status.scene.error) throw Error('scene')
        if (texture && status.scene.settled && status.scene.limitationReasons.some(
          reason=>reason==='image-failure' || reason==='imagery-source-data')) throw Error('imagery')
        const current=settled(status,texture)?signature(status):null
        onWait?.(status.scene.waitingReasons)
        if (!current || previous!==current) {
          previous=current
          since=now
        } else if (now-since>=400) {
          // Request the same terrain cut with the chosen shader. The SDK
          // schedules its render before our rAF, so drawImage runs in that
          // submission frame, before WebGL releases the drawing buffer.
          const count=viewer.diagnostics.snapshot().frameCoordinator.submit.count
          changed=target!==mode
          viewer.debug.setRendering({mode:target})
          frame=requestAnimationFrame(()=>read(count))
          return
        }
        frame=requestAnimationFrame(wait)
      } catch (error) { finish(error) }
    }
    function read(count) {
      try {
        const status=viewer.getStatus()
        const {scene}=status
        // Only work attributable to the new presentation itself is allowed.
        if (viewer.diagnostics.snapshot().frameCoordinator.submit.count>count &&
            scene.waitingReasons.every(r=>r==='gpu-completion' || r==='frame-work') &&
            !scene.error && scene.coverage.current && scene.coverage.available && !status.paused &&
            (scene.camera.mode==='idle' || scene.camera.paused) && previous===signature(status)) {
          const image=readFrame(canvas,texture,labels,layer,photo)
          if (image) return finish(null,{image,view:status.view,credit:texture?status.imageryAttribution:''})
          if (++failures>=3) throw Error('blank')
        }
        restore()
        previous=null
        frame=requestAnimationFrame(wait)
      } catch (error) { finish(error) }
    }
    if (signal.aborted) return abort()
    signal.addEventListener('abort',abort,{once:true})
    document.addEventListener('visibilitychange',reset)
    frame=requestAnimationFrame(wait)
  })
}
