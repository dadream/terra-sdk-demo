'use strict'

// Injected into the page with the driver. Only Bing's same-origin descriptor,
// tiles and v2 batches may accompany the pinned terrain revision.
module.exports = function watchShowcaseRequests(outage,limit=4500) {
  const fetch = window.fetch.bind(window)
  const bing = '/terra/v1/imagery/aerial/bing-aerial'
  const state = {requests:0,manifest:false,descriptor:false,imagery:false,blocked:0,invalid:false,outage}
  function reject() {
    state.invalid = true
    throw Error('Unexpected showcase request or request limit')
  }
  window.fetch = async (resource,init)=>{
    const {origin,pathname,search} = new URL(resource.url || resource,location.href)
    if (origin!==location.origin) reject()
    if (!pathname.startsWith('/terra/')) return fetch(resource,init)
    const root = '/terra/v1/datasets/'+document.body.dataset.glo90+'/'
    const method = init?.method || resource.method || 'GET'
    let count=1, level
    if (pathname.startsWith(root)) {
      state.manifest ||= pathname===root+'manifest'
    } else {
      if (search || (pathname!==bing && !pathname.startsWith(bing+'/'))) reject()
      const tile = pathname.slice(bing.length+1)
      if (tile==='batch') {
        const body = init?.body
        if (method!=='POST' || new Headers(init?.headers).get('Content-Type')!=='application/vnd.terra.tiles-v2' ||
            !(body instanceof DataView) || !body.byteLength || body.byteLength%12 || body.byteLength>512*12) reject()
        count = body.byteLength/12
        // Keep root coverage even if the SDK groups roots with finer tiles.
        level = Infinity
        for (let i=0;i<body.byteLength;i+=12) {
          const z = body.getUint32(i,true)
          if (z<1 || z>28 || body.getUint32(i+4,true)>=2**z || body.getUint32(i+8,true)>=2**z) reject()
          level = Math.min(level,z)
        }
      } else {
        if (method!=='GET') reject()
        if (pathname===bing) state.descriptor = true
        else if (/^[0-3]{1,28}$/.test(tile)) level = tile.length
        else {
          if (!/^[1-9]\d?\/(0|[1-9]\d{0,8})\/(0|[1-9]\d{0,8})$/.test(tile)) reject()
          const [z,x,y] = tile.split('/').map(Number)
          if (z>28 || x>=2**z || y>=2**z) reject()
          level = z
        }
      }
    }
    state.requests += count
    if (state.requests>limit) reject()
    if (level!==undefined) {
      state.imagery = true
      if (state.outage==='all' || state.outage==='detail' && level>1) {
        state.blocked += count
        return new Response(null,{status:429})
      }
    }
    return fetch(resource,init)
  }
  return state
}
