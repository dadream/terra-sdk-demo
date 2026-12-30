'use strict'

// Showcase pages share the published GLO-90 revision and Bing Aerial. The case
// controls only the camera and UI, independent of workbench preferences.
window.ShowcaseGlobe = (() => {
  const rev = new URL(document.currentScript.src).search
  const imageryId = 'bing-aerial'
  const discovery = '/terra/v1/imagery/aerial/'+imageryId

  // The gateway publishes either a fixed generation as XYZ or Bing provider
  // metadata with coverage credits. Both tile templates stay on this origin.
  async function imagery(viewer,signal) {
    const response = await fetch(discovery,{mode:'same-origin',redirect:'error',cache:'no-store',signal})
    if (!response.ok) throw Error('Bing Aerial HTTP '+response.status)
    const {kind,options} = await response.json()
    signal.throwIfAborted()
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

  async function create({canvas,initialView,credit,signal,onStart,onResize,
    maxDpr,verticalFovRadians,terrainPixelError,imageryPixelError,atmosphere}) {
    const sdk = window.TerraWebSdk
    const dataset = document.body.dataset.glo90
    if (!/^globe-[0-9a-f]{16}$/.test(dataset)) throw Error('Invalid GLO-90 revision')
    const startup = AbortSignal.any([signal,AbortSignal.timeout(20000)])
    const [response,source] = await Promise.all([
      fetch('/terra/v1/datasets/'+dataset+'/manifest',{mode:'same-origin',redirect:'error',signal:startup}),
      imagery(sdk.viewer,startup)
    ])
    if (!response.ok) throw Error('GLO-90 manifest HTTP '+response.status)
    const manifest = await response.json()
    startup.throwIfAborted()
    TerraGlobe.checkManifest({dataset,patchDim:128,name:'glo90'},manifest)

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
    const viewer = await sdk.viewer.TerraViewer.create(options)
    let input, observer
    function destroy() {
      observer?.disconnect()
      input?.destroy()
      viewer.destroy()
    }
    try {
      // The page may already have closed while Wasm and the worker loaded.
      signal.throwIfAborted()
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
      signal.addEventListener('abort',destroy,{once:true})
      return viewer
    } catch (error) {
      destroy()
      throw error
    }
  }

  return {create,viewport,imageryId}
})()
