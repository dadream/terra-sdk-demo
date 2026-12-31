'use strict'

// Showcase pages share the published GLO-90 revision and Bing Aerial. The case
// controls only the camera and UI, independent of workbench preferences.
window.ShowcaseGlobe = (() => {
  const rev = new URL(document.currentScript.src).search
  const imageryId = 'bing-aerial'
  const discovery = '/terra/v1/imagery/aerial/'+imageryId

  // Some embedded browsers implement AbortController without the newer
  // AbortSignal factories. Preserve both navigation cancellation and timeout.
  function deadline(signal,ms) {
    if (AbortSignal.any && AbortSignal.timeout) return AbortSignal.any([signal,AbortSignal.timeout(ms)])
    if (signal.aborted) return signal
    const controller = new AbortController()
    const cancel = () => {
      clearTimeout(timer)
      controller.abort(signal.reason)
    }
    const timer = setTimeout(()=>{
      signal.removeEventListener('abort',cancel)
      controller.abort(new DOMException('Request timed out','TimeoutError'))
    },ms)
    signal.addEventListener('abort',cancel,{once:true})
    return controller.signal
  }

  async function stage(name,work) {
    const startup = window.ShowcaseStartup
    startup?.begin(name)
    try {
      const result = await work()
      startup?.end(name)
      return result
    } catch (error) {
      startup?.end(name,error)
      throw error
    }
  }

  function checkActive(signal) {
    if (signal.aborted) throw signal.reason || new DOMException('Cancelled','AbortError')
  }

  function loadData(url,signal,ms=15000) {
    return stage('data',async ()=>{
      const request = deadline(signal,ms)
      const response = await fetch(url,{mode:'same-origin',redirect:'error',signal:request})
      if (!response.ok) throw Error('Case data HTTP '+response.status)
      const data = await response.json()
      checkActive(request)
      return data
    })
  }

  // The gateway publishes either a fixed generation as XYZ or Bing provider
  // metadata with coverage credits. Both tile templates stay on this origin.
  async function imagery(viewer,signal) {
    const response = await fetch(discovery,{mode:'same-origin',redirect:'error',cache:'no-store',signal})
    if (!response.ok) throw Error('Bing Aerial HTTP '+response.status)
    const {kind,options} = await response.json()
    checkActive(signal)
    if (options?.id!==imageryId) throw Error('Unexpected showcase imagery')
    if (kind==='xyz' && options.projection==='EPSG:3857' && options.url===discovery+'/{z}/{x}/{y}')
      return viewer.createXyzImagerySource(options)
    if (kind==='metadata') {
      const sets = options.metadata?.resourceSets, images = sets?.[0]?.resources
      if (sets?.length===1 && images?.length===1 && images[0]?.imageUrl===discovery+'/{quadkey}')
        return viewer.createBingMapsImagerySource({id:imageryId,metadata:options.metadata,signal})
    }
    throw Error('Invalid Bing Aerial descriptor')
  }

  function viewport(canvas,maxDpr=2) {
    return {width:canvas.clientWidth, height:canvas.clientHeight,
      devicePixelRatio:Math.min(devicePixelRatio,maxDpr)}
  }

  // Keep the individual handlers responsible for pausing a tour, exiting a
  // preset, etc. Only report a limit when an entire tap left the range fixed.
  function watchZoom({ownerDocument:doc},viewer,signal) {
    if (!doc) return
    let notice,timeout
    doc.addEventListener('click',event=>{
      const button=event.target.closest?.('#plus,#minus,#in,#out')
      if (!button || button.disabled) return
      const before=viewer.camera.getView().rangeMeters
      if (!Number.isFinite(before)) return
      notice?.remove()
      requestAnimationFrame(()=>{
        if (signal.aborted || viewer.camera.getView().rangeMeters!==before) return
        if (!notice) {
          notice=doc.createElement('output')
          notice.id='zoom-limit'
        }
        const closer=button.matches('#plus,#in')
        notice.textContent=doc.documentElement.lang==='en'?
          (closer?'Maximum zoom reached':'Minimum zoom reached'):(closer?'已放大到上限':'已缩小到下限')
        doc.body.append(notice)
        clearTimeout(timeout)
        timeout=setTimeout(()=>notice.remove(),1600)
      })
    },{capture:true,signal})
    signal.addEventListener('abort',()=>{
      clearTimeout(timeout)
      notice?.remove()
    },{once:true})
  }

  async function create({canvas,initialView,credit,signal,onStart,onResize,adjustCamera,
    maxDpr,verticalFovRadians,terrainPixelError,imageryPixelError,atmosphere}) {
    const sdk = window.TerraWebSdk
    const dataset = document.body.dataset.glo90
    if (!/^globe-[0-9a-f]{16}$/.test(dataset)) throw Error('Invalid GLO-90 revision')
    const startup = deadline(signal,20000)
    const [manifest,source] = await Promise.all([
      stage('manifest',async ()=>{
        const response = await fetch('/terra/v1/datasets/'+dataset+'/manifest',
          {mode:'same-origin',redirect:'error',signal:startup})
        if (!response.ok) throw Error('GLO-90 manifest HTTP '+response.status)
        const data = await response.json()
        TerraGlobe.checkManifest({dataset,patchDim:128,name:'glo90'},data)
        return data
      }),
      stage('imagery',()=>imagery(sdk.viewer,startup))
    ])
    checkActive(startup)

    // On HTTP LAN hosts the SDK sees a loopback origin. Route every transport
    // back through the same browser origin, including batched imagery.
    const lan = location.protocol==='http:' && !['localhost','127.0.0.1','[::1]'].includes(location.hostname)
    const origin = lan ? 'http://127.0.0.1' : location.origin
    function local(value) {
      if (!lan) return value
      const url = new URL(value, location.href)
      return url.origin===origin ? url.pathname+url.search : value
    }
    canvas.createImage = () => {
      const image = new Image()
      image.decoding = 'async'
      if (lan) {
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
        Object.defineProperty(image,'src',{get:()=>src.get.call(image),set:v=>src.set.call(image,local(v))})
      }
      return image
    }
    let size = viewport(canvas,maxDpr)
    const options = {
      canvas, mode:'globe', manifest, serviceOrigin:origin, viewport:size, initialView,
      verticalFovRadians, terrainPixelError, imageryPixelError, atmosphere,
      wasmUrl:'/assets/terra_sdk.wasm'+rev, workerUrl:'/assets/terra_worker.js'+rev,
      imagery:source,
      request:o=>sdk.transport.browserRequest({...o,url:local(o.url)}),
      fetchTextures:(url,init)=>fetch(local(url),init),
      configureImageTransport:(transport,platform)=>TerraDemoImagery(transport,platform,origin,options),
      attributionContainer:credit, interaction:{inertiaEnabled:true}
    }
    // The worker fetches Wasm on its own deadline. The SDK disposes a
    // failed runtime before rejecting, so a single fresh attempt is safe.
    const start = ()=>sdk.viewer.TerraViewer.create(options)
    const viewer = await stage('sdk',start).catch(error=>{
      if (signal.aborted || error?.code!=='initialization_failed' || error.message!=='Request timed out') throw error
      return stage('retry',start)
    })
    let input, observer
    function destroy() {
      observer?.disconnect()
      input?.destroy()
      viewer.destroy()
    }
    try {
      // The page may already have closed while Wasm and the worker loaded.
      checkActive(signal)
      input = sdk.viewer.bindInteraction(viewer,canvas,{onStart})
      observer = new ResizeObserver(()=>{
        if (signal.aborted) return
        const now = viewport(canvas,maxDpr)
        if (!now.width || !now.height || (now.width===size.width && now.height===size.height &&
            now.devicePixelRatio===size.devicePixelRatio)) return
        size = now
        viewer.resize(size)
        onResize?.()
      })
      observer.observe(canvas)
      if (adjustCamera) ShowcaseCamera.attach(viewer,adjustCamera,signal)
      window.TerraPoster?.attach({viewer,canvas,signal,terrain:'GLO-90',adjustCamera})
      watchZoom(canvas,viewer,signal)
      window.ShowcaseStartup?.watch(viewer,signal)
      signal.addEventListener('abort',destroy,{once:true})
      return viewer
    } catch (error) {
      destroy()
      throw error
    }
  }

  // Opposite steps cancel without drifting away from the current target.
  const zoomOut = 1.4
  return {create,viewport,imageryId,loadData,zoomIn:1/zoomOut,zoomOut}
})()
