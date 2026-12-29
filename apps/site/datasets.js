'use strict'

// Only expose already supported public providers, pinned to the dataset
// revisions verified at site build time. Never accept a URL from the catalog.
const TerraDatasets = (() => {
  const terrain = {glo90:'GLO-90',srtm:'SRTM'}
  const imagery = {none:'无影像', 'blue-marble':'Blue Marble','tianditu-img-c':'天地图 img_c',
    'tianditu-img-w':'天地图 img_w','bing-aerial':'Bing Aerial','esri-world-imagery':'Esri World Imagery'}
  function select(pins, data) {
    if (data?.schema !== 'terra.public-catalog.v1' || !Array.isArray(data.terrain) || !Array.isArray(data.imagery))
      throw Error('Catalog unavailable')
    const ids = Object.keys(terrain).filter(id=>data.terrain.some(t=>t?.sourceId===id && t.mode==='globe' &&
      t.revision===pins[id] && /^globe-[a-f0-9]{16}$/.test(t.revision) && t.patchDim===(id==='srtm'?64:128) &&
      t.manifestPath==='/terra/v1/datasets/'+t.revision+'/manifest'))
    if (!ids.length) throw Error('No matching revisions')
    const sources = Object.keys(imagery).filter(id=>id==='none'||data.imagery.some(i=>i?.sourceId===id &&
      (id!=='blue-marble' || (i.revision===pins.blueMarble && /^img-[a-f0-9]{24}$/.test(i.revision)))))
    return {terrain:ids,imagery:sources,live:true}
  }
  async function get(pins) {
    try {
      const result = await fetch('/api/datasets/v1/catalog',{mode:'same-origin',credentials:'omit',
        redirect:'error',signal:AbortSignal.timeout(2200)})
      if (result.ok) return select(pins,await result.json())
    } catch { /* The static deployment is also independently usable. */ }
    return {terrain:Object.keys(terrain),imagery:Object.keys(imagery),live:false}
  }
  function example(pins,id,image) {
    if (!Object.hasOwn(terrain,id) || !Object.hasOwn(imagery,image) ||
        !/^globe-[a-f0-9]{16}$/.test(pins[id]) || !/^img-[0-9a-f]{24}$/.test(pins.blueMarble)) throw Error('Unknown public source')
    let script = "const sdk = window.TerraWebSdk\nconst serviceOrigin = location.origin\n"
    if (image==='none') script+='const imagery = false\n'
    else if (['bing-aerial','esri-world-imagery'].includes(image)) script+=`const response = await fetch('/terra/v1/imagery/aerial/${image}')
if (!response.ok) throw Error('Imagery unavailable')
const {kind,options} = await response.json()
const imagery = kind === 'metadata'
  ? await sdk.viewer.createBingMapsImagerySource(options)
  : sdk.viewer.createXyzImagerySource(options)
`
    else {
      script+=`const source = sdk.imagery.resolveImageryProfile('${image}', '', '${image}', serviceOrigin)
`
      if (image==='blue-marble') script+=`const root = '/terra/v1/imagery/blue-marble/'
const pin = url => url.replace(root, root + 'revisions/${pins.blueMarble}/')
const resolveTile = tile => pin(source.resolveTile(tile))
const imagery = {...source, texture:{...source.texture, url_template:pin(source.texture.url_template)},
  resolveTile, urlForTile:resolveTile}
`
      else script+='const imagery = source\n'
    }
    return script+`const canvas = document.querySelector('canvas')
const viewer = await sdk.viewer.TerraViewer.create({
  mode:'globe', canvas, serviceOrigin, imagery,
  manifestPath:'/terra/v1/datasets/${pins[id]}/manifest',
  workerUrl:'./terra_worker.js', wasmUrl:'./terra_sdk.wasm',
  attributionContainer:document.querySelector('#credits'),
  viewport:{width:canvas.clientWidth, height:canvas.clientHeight, devicePixelRatio}
})
const binding = sdk.viewer.bindInteraction(viewer,canvas)
async function unmount() { binding.destroy(); await viewer.destroy() }`
  }
  return {get,select,example,terrain,imagery}
})()
if (typeof module!=='undefined') module.exports=TerraDatasets
