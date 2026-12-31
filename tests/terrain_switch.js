'use strict'

// Run the real demo controller in a fresh realm for each simulated page load.
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {Script} = require('node:vm')
const {setImmediate: tick} = require('node:timers/promises')
const script = name => readFileSync(join(__dirname, '../apps/site/demo/' + name + '.js'), 'utf8')
const app = new Script(script('globe') + '\n;\n' + script('app'))
const {imagery:images, terrain:terrains, cameraURL, readCamera} = require('../apps/site/demo/globe')
const TerraGrid = require('../apps/site/demo/terrain/grid')
const TerraPreview = require('../apps/site/demo/terrain/preview')
const data = {glo90:'globe-9b03ea07f5f005f9', srtm:'globe-57549e79cf5a5cc4',
  blueMarble:'img-1234567890abcdef12345678', personal:'true'}
const id = 'a'.repeat(32)
const datasetId = 'job-' + '6'.repeat(32)
const mine = '?terrain=mine&job=' + id + '&part=0'
const ready = {datasetId, publicationId:datasetId.slice(4), revision:'globe-feedface12345678', tileIds:['N39E116','N31E121'], publicationStatus:'ready',
  manifestPath:'/terra/v1/datasets/' + datasetId + '/manifest'}
const job = {id, mode:'globe', status:'succeeded', artifactStatus:'ready', parts:[ready]}
const preview = 'bj-glo90-07af3004cabdf400'
const high = 'bj-glo90-f1d21af6e7a4e647'
const runtimeRoot = '/assets/'
const orbit = {schema:'terra.view-state.v2', mode:'globe', rangeMeters:17436.25,
  tiltDegrees:43, headingDegrees:117, target:{longitudeDegrees:115.93, latitudeDegrees:40.33, heightMeters:714.5}}
const noop = () => {}

async function open(query = '', state = {other:42}, config = {}) {
  const events = {}, requests = [], urls = []
  let channel, destroyed = false
  const {dual, failure, correct = true, current = job} = config
  const location = new URL((config.origin || 'https://demo.invalid') + '/demo/globe/' + query)
  let reload = false, options, view, imagery
  location.reload = () => { reload = true }
  const history = {state, replaceState(next, _, url) {
    this.state = structuredClone(next)
    if (url != null) location.href = new URL(url, location).href
  }}
  const nodes = new Map()
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {dataset:{}, hidden:true, value:'1', setAttribute:noop,
      items:[], add(option) { this.items.push(option) }, append(...options) { this.items.push(...options) },
      replaceChildren(...options) { this.items = options }, querySelector:node, removeEventListener:noop,
      addEventListener(type, fn) { this[type] = fn },
      getBoundingClientRect:() => ({width:900, height:600})})
    return nodes.get(id)
  }
  const document = {body:{dataset:{mode:'globe', deployment:'production', beijing:preview,
      beijing128:high, beijingSdk:runtimeRoot, ...(dual && {...data, globeSdk:runtimeRoot})}},
    currentScript:{src:'/demo/app.js?rev=abc'},
    createElement:() => node(Symbol()), head:{appendChild() { assert.fail('second runtime requested') }},
    documentElement:{dataset:{}}, getElementById:node, addEventListener:noop,
    querySelectorAll:selector => selector === '[data-i18n]' ? [...nodes.values()].filter(item=>item.dataset.i18n) : [],
    querySelector:key => key.startsWith('meta') ? {content:'bing-aerial,esri-world-imagery'} : node(key)}
  const write = (element, value) => { element.textContent = value }
  const camera = {getView:() => view, setView:value => { view = structuredClone(value) }, stopWalking:noop}
  const viewer = {camera, debug:{setRendering:noop}, imagery:{setSource:source => { imagery = source }},
    queryTerrain:async () => ({available:true, heightMeters:801}), destroy() { destroyed = true }}
  const sdk = {
    common:{redactSensitiveText:String}, imagery:{resolveImageryProfile:id => ({id,
      texture:{url_template:'/terra/v1/imagery/blue-marble/{z}/{x}/{y}.jpg'},
      resolveTile:() => '/terra/v1/imagery/blue-marble/0/1/0.jpg'})},
    transport:{browserRequest({url,cacheMode,responseType}) {
      urls.push({url,cacheMode})
      if (responseType) return {promise:Promise.resolve({statusCode:404,header:{'content-type':config.type}})}
      const [,dataset_id] = /^\/terra\/v1\/datasets\/([^/]+)\/manifest$/.exec(new URL(url,location).pathname)
      if ([datasetId,data.glo90,data.srtm].includes(dataset_id)) {
        const base = '/terra/v1/datasets/' + dataset_id + '/'
        return {abort:noop,promise:Promise.resolve({statusCode:200,data:{
          dataset_id:dataset_id === datasetId ? datasetId : 'globe',
          patch_dim:dataset_id === data.srtm ? 64 : 128,
          content_revision:correct ? (dataset_id === datasetId ? ready.revision : dataset_id) : data.srtm,
          bootstrap:{url:base+'bootstrap.bin'}, availability:{url:base+'availability.bin'},
          endpoints:{root:base+'roots/{i}/{j}/{k}', detail:base+'patches/{i}/{j}/{k}'}
        }})}
      }
      return {promise:Promise.resolve({statusCode:200, data:{dataset_id, patch_dim:dataset_id === high ? 128 : 64, availability:{prefix_closed:true}}})}
    }},
    viewer:{bindInteraction:noop, createXyzImagerySource:opts => opts, TerraViewer:{create:async args => {
      options = args
      imagery = args.imagery
      camera.setView(args.initialView || orbit)
      return viewer
    }}}
  }
  async function fetch(path,opts) {
    requests.push({path,opts})
    if (path === '/api/terrain/v1/shares/session')
      return {ok:!config.status, status:config.status, json:async () => config.grant}
    if (path.startsWith('/terra/v1/imagery/blue-marble/')) return {ok:true}
    if (path.startsWith('/terra/v1/imagery/aerial/')) {
      const source = path.split('/').at(-1)
      return {ok:source !== config.offline, status:503, json:async () => ({kind:'xyz',options:{id:source}})}
    }
    if (path.startsWith('/api/terrain/v1/jobs/')) {
      const next = config.jobs ? config.jobs.shift() : current
      return {ok:!config.status,status:config.status, json:async () => ({job:next})}
    }
    throw Error('Unexpected request ' + path)
  }
  class BroadcastChannel {
    constructor(name) {
      assert.equal(name,'terra-terrain-session')
      channel = this
    }
    close() { this.closed = true }
  }
  const window = {document, location, history, TerraWebSdk:sdk, isSecureContext:!config.insecure, BroadcastChannel,
    addEventListener(type,fn) {
      const previous = events[type]
      events[type] = event => { previous?.(event); fn(event) }
    },
    dispatchEvent(event) { events[event.type]?.(event) },
    matchMedia:() => config.screen || {matches:false,addEventListener:noop},
    TerraSiteI18n:{t:String}, TerraDemoImagery:config.imageryStream || noop,
    TerraLightweightScenarios:{faultControl:request => ({request})},
    TerraViewerStatus:{observe:noop, setText:write, preserveText:() => ({write, destroy:noop, release:noop, setPaused:noop})}}
  if (config.localize) new Script(script('../site')).runInNewContext({window,document,CustomEvent})
  app.runInNewContext({window, document, location, history, URL, URLSearchParams, AbortController,
    AbortSignal, TerraGrid, TerraPreview, BroadcastChannel, fetch, setTimeout, clearTimeout,
    Option:class { dataset = {}; constructor(text, value) { this.value = value } }, ResizeObserver:class { observe() {} disconnect() {} }})
  await tick()
  if (config.cancel) channel.onmessage()
  if (failure) {
    assert.equal(window.__terraProductDemo,undefined)
    assert.match(node('error-message').textContent || '', failure)
    assert.equal(node('error-banner').hidden,false)
    return {urls,requests,channel,node}
  }
  assert.ok(window.__terraProductDemo, node('error-message').textContent || 'Demo failed')
  const select = node('imagery-profile')
  const radios = node('layer-options').items.flatMap(group => group.items.slice(1).map(row => row.items[0]))
  return {node, camera, history, location, options, select, radios, requests, urls, channel, window, events,
    get destroyed() { return destroyed },
    async choose(value) {
      const input = radios.find(item => item.value === value)
      assert.equal(input?.disabled,false)
      await input.change()
      if (!reload) return this
      return open(location.search,history.state,config)
    },
    get imagery() { return imagery },
    async change(value) {
      select.value = value
      await select.change()
      if (!reload) return this
      return open(location.search, history.state,config)
    }}
}

test('a direct Beijing link forces terrain only and opens the ridge', async () => {
  const page = await open('?terrain=beijing&imagery=blue-marble')
  assert.equal(page.options.manifest.dataset_id, preview)
  assert.equal(page.select.value, 'beijing-dem')
  assert.equal(page.imagery, false)
  assert.equal(page.options.configureImageTransport, undefined)
  assert.equal(page.camera.getView().target.longitudeDegrees, 115.8)
  assert.equal(page.camera.getView().target.latitudeDegrees, 40.1)
})

test('terrain switches transfer the live camera exactly once, imagery-only changes stay in place', async () => {
  const global = await open()
  assert.equal(global.imagery.id, 'blue-marble')
  const local = await global.change('beijing-dem')
  assert.equal(local.options.manifest.dataset_id, preview)
  assert.equal(local.imagery, false)
  assert.deepEqual(structuredClone(local.options.initialView), orbit)
  assert.deepEqual(local.history.state, {other:42})
  const moved = {...orbit, rangeMeters:9234, headingDegrees:265, tiltDegrees:63}
  local.camera.setView(moved)
  const back = await local.change('none')
  assert.equal(back.options.manifest.dataset_id, 'globe')
  assert.equal(back.imagery, false)
  assert.deepEqual(structuredClone(back.options.initialView), moved)
  assert.deepEqual(back.history.state, {other:42})
  assert.equal(await back.change('tianditu-img-c'), back)
  assert.equal(back.imagery.id, 'tianditu-img-c')
  assert.deepEqual(back.camera.getView(), moved)
})

test('walk mode retains eye position and the orbit to restore on exit', async () => {
  const global = await open()
  global.node('walk-enter').click()
  await tick()
  const eye = global.camera.getView()
  assert.equal(eye.schema, 'terra.eye-view.v1')
  const local = await global.change('beijing-dem')
  assert.deepEqual(structuredClone(local.options.initialView), eye)
  local.node('walk-exit').click()
  assert.deepEqual(local.camera.getView(), orbit)
})

test('Beijing 128 selects a matched SDK and retains the view across 64 and global switches', async () => {
  const page = await open('?terrain=beijing128&imagery=blue-marble')
  assert.equal(page.options.manifest.dataset_id, high)
  assert.equal(page.select.value, 'beijing128-dem')
  assert.equal(page.options.workerUrl, runtimeRoot + 'terra_worker.js?rev=abc')
  assert.equal(page.options.wasmUrl, runtimeRoot + 'terra_sdk.wasm')
  assert.equal(page.imagery, false)
  assert.equal(page.camera.getView().target.longitudeDegrees, 115.8)
  page.camera.setView(orbit)
  const normal = await page.change('beijing-dem')
  assert.equal(normal.options.manifest.dataset_id, preview)
  assert.equal(normal.options.workerUrl, '/assets/terra_worker.js?rev=abc')
  assert.deepEqual(structuredClone(normal.options.initialView), orbit)
  const again = await normal.change('beijing128-dem')
  assert.equal(again.options.manifest.dataset_id, high)
  assert.deepEqual(structuredClone(again.options.initialView), orbit)
  const globe = await again.change('none')
  assert.equal(globe.options.manifest.dataset_id, 'globe')
  assert.deepEqual(structuredClone(globe.options.initialView), orbit)
})

test('Beijing 128 has its own Tianditu C link, separate from the global layer', async () => {
  const page = await open('?terrain=beijing128&imagery=tianditu-img-c')
  assert.equal(page.options.manifest.dataset_id, high)
  assert.equal(page.select.value, 'beijing128-img-c')
  assert.ok(page.select.items.some(item => item.value === page.select.value &&
    item.dataset.i18n === 'demo.beijing.option128C'))
  assert.equal(page.options.workerUrl, runtimeRoot + 'terra_worker.js?rev=abc')
  assert.equal(page.imagery.id, 'tianditu-img-c')
  assert.equal(page.camera.getView().target.longitudeDegrees, 115.8)
  assert.equal(page.camera.getView().target.latitudeDegrees, 40.1)
  const globe = await page.change('tianditu-img-c')
  assert.equal(globe.options.manifest.dataset_id, 'globe')
  assert.equal(globe.imagery.id, 'tianditu-img-c')
  assert.deepEqual(globe.camera.getView(), page.camera.getView())
})

test('switching just the 128 texture retains the viewer, view and history', async () => {
  const globe = await open('?transport=get')
  globe.camera.setView(orbit)
  const page = await globe.change('beijing128-img-c')
  assert.equal(page.options.manifest.dataset_id, high)
  assert.equal(page.options.configureImageTransport, undefined)
  assert.equal(page.location.searchParams.get('terrain'), 'beijing128')
  assert.equal(page.location.searchParams.get('imagery'), 'tianditu-img-c')
  assert.deepEqual(page.camera.getView(), orbit)
  assert.equal(await page.change('beijing128-dem'), page)
  assert.equal(page.imagery, false)
  assert.equal(page.location.searchParams.has('imagery'), false)
  assert.equal(page.location.searchParams.get('terrain'), 'beijing128')
  assert.equal(await page.change('beijing128-img-c'), page)
  assert.equal(page.imagery.id, 'tianditu-img-c')
  assert.equal(page.location.searchParams.get('imagery'), 'tianditu-img-c')
  assert.deepEqual(page.history.state, {other:42})
  assert.deepEqual(page.camera.getView(), orbit)
  const small = await page.change('beijing-dem')
  assert.equal(small.imagery, false)
  assert.equal(small.options.manifest.dataset_id, preview)
  assert.deepEqual(small.camera.getView(), orbit)
})

test('Globe registers two public terrains and six imagery settings, including no imagery', async () => {
  assert.deepEqual(terrains.map(([key]) => key),['glo90','srtm'])
  assert.deepEqual(images.map(([key]) => key),['none','blue-marble','tianditu-img-c','tianditu-img-w','bing-aerial','esri-world-imagery'])
  const home = await open('',undefined,{dual:true})
  assert.equal(home.options.manifest.content_revision,data.glo90)
  assert.equal(home.imagery.id,'blue-marble')
  assert.equal(home.options.workerUrl,runtimeRoot+'terra_worker.js?rev=abc')
  assert.equal(home.imagery.resolveTile(),'/terra/v1/imagery/blue-marble/revisions/'+data.blueMarble+'/0/1/0.jpg')
  assert.equal(home.node('.imagery-control').hidden,true)
  assert.equal(home.node('debug-toggle').hidden,true)
  assert.equal(home.node('developer-toggle').hidden,false)
  const diagnostics = await open('?debug=1',undefined,{dual:true})
  assert.equal(diagnostics.node('debug-toggle').hidden,false)
  assert.equal(diagnostics.node('developer-toggle').hidden,true)
  assert.equal(home.radios.length,8)
  const legacy = await open('?terrain=1',undefined,{dual:true})
  assert.equal(legacy.imagery,false)
  assert.equal(legacy.options.manifest.content_revision,data.srtm)
  const local = await open('?terrain=beijing128&imagery=tianditu-img-c',undefined,{dual:true})
  assert.equal(local.options.manifest.dataset_id,high)
  assert.equal(local.imagery.id,'tianditu-img-c')
  const offline = await open('?offline=1',undefined,{dual:true})
  assert.equal(offline.options.terrain,false)
  assert.equal(offline.imagery.id,'grid')
  assert.deepEqual(offline.urls,[])
})

test('public camera links retain the orbit and public layers without inheriting private or diagnostic parameters',async () => {
  const origin = 'https://demo.invalid'
  const home = await open('?terrain=srtm&imagery=none&job='+id+'&debug=1',undefined,{dual:true})
  let opened = false
  home.node('camera-dialog').showModal = () => { opened = true }
  home.node('camera-link').select = noop
  home.node('share-camera').click()
  assert.equal(opened,true)
  const link = new URL(home.node('camera-link').value)
  assert.equal(link.search,'?terrain=srtm&imagery=none')
  assert.deepEqual(readCamera(link.hash,'globe'),orbit)
  const reopened = await open(link.search+link.hash,undefined,{dual:true})
  assert.deepEqual(reopened.camera.getView(),orbit)
  const privatePage = await open(mine+link.hash,undefined,{dual:true})
  assert.equal(privatePage.node('share-camera').hidden,true)
  assert.notDeepEqual(privatePage.camera.getView(),orbit)
  assert.equal(cameraURL(origin,orbit,{terrain:'shared',imagery:'none'}),null)
  assert.equal(cameraURL(origin,orbit,{terrain:'mine',imagery:'none'}),null)
  assert.equal(cameraURL(origin,orbit,{terrain:'srtm',imagery:'unlisted'}),null)
  assert.equal(new URL(cameraURL(origin,orbit,{offline:true})).search,'?offline=1')
  const planar = {...orbit,mode:'planar',target:{x:513.02,y:384.33,heightMeters:120}}
  const planeLink = new URL(cameraURL(origin,planar,{}))
  assert.equal(planeLink.pathname,'/demo/planar/')
  assert.equal(planeLink.search,'')
  assert.deepEqual(readCamera(planeLink.hash,'planar'),planar)
})

test('malformed and out-of-bounds camera fragments leave the default view intact',async () => {
  for (const value of ['1,2,3,4,5', '190,30,1,100,0,0', '1,90,NaN,1,1,1', '1,2,3,Infinity,5,6',
    '116,39,0,-1,0,0', '116,39,0,1000,0,91', '1,2,3,4,5,6&job='+id])
    assert.equal(readCamera('#camera='+value,'globe'),null)
  const home = await open('#camera=100,100,0,1,0,0',undefined,{dual:true})
  assert.equal(home.options.initialView,undefined)
  assert.equal(home.options.initialTarget.longitudeDegrees,116.4074)
})

test('all 12 public combinations and 6 personal ones bind the right runtime, radio state and manifest', async () => {
  for (const [terrain] of [...terrains,['mine']]) for (const [image] of images) {
    const personal = terrain === 'mine'
    const prefix = personal ? mine : '?terrain=' + terrain
    const page = await open(prefix+'&imagery='+image,undefined,{dual:true})
    const base = terrain === 'srtm' ? '/assets/' : runtimeRoot
    assert.equal(page.options.workerUrl,base+'terra_worker.js?rev=abc')
    assert.equal(page.options.wasmUrl,base+'terra_sdk.wasm')
    assert.equal(page.urls[0].url,'https://demo.invalid/terra/v1/datasets/'+(personal ? datasetId : data[terrain])+'/manifest')
    assert.equal(page.urls[0].cacheMode, personal ? 'no-store' : 'default')
    assert.equal(page.options.cacheMode,'default')
    assert.equal(page.options.configureImageTransport,noop)
    assert.deepEqual(page.radios.filter(el => el.checked).map(el => el.value),[terrain,image])
    assert.equal(page.radios.length,personal ? 9 : 8)
    if (image === 'none') {
      assert.equal(page.imagery,false)
      assert.ok(page.requests.every(({path}) => path.startsWith('/api/terrain/')))
    } else assert.equal(page.imagery.id,image)
    page.window.__terraProductDemo.destroy()
    assert.ok(page.destroyed)
    if (personal) assert.ok(page.channel.closed)
  }
})

test('terrain changes recreate the viewer with the exact orbit and eye, imagery changes only setSource', async () => {
  const home = await open('',undefined,{dual:true})
  const updated = await home.choose('tianditu-img-w')
  assert.equal(home,updated)
  assert.equal(home.location.searchParams.get('imagery'),'tianditu-img-w')
  home.node('walk-enter').click()
  await tick()
  const eye = home.camera.getView()
  const page = await home.choose('srtm')
  assert.equal(home.destroyed,true)
  assert.equal(page.imagery.id,'tianditu-img-w')
  assert.equal(page.options.manifest.content_revision,data.srtm)
  assert.deepEqual(page.camera.getView(),eye)
  assert.deepEqual(page.history.state,{other:42})
  page.node('walk-exit').click()
  assert.deepEqual(page.camera.getView(),orbit)
  assert.equal(await page.choose('none'),page)
  assert.equal(page.imagery,false)
  assert.equal(page.options.manifest.content_revision,data.srtm)
  const global = await page.choose('glo90')
  assert.deepEqual(global.camera.getView(),orbit)
  assert.equal(global.imagery,false)
})

test('sleeping previews wake once, focus sparse tiles and drop all personal parameters on return to a public terrain',async () => {
  const sleeping = {...job,parts:[{...ready,publicationStatus:'sleeping'}]}
  const page = await open(mine+'&token=bad&manifest=http://other.invalid',undefined,{dual:true,jobs:[sleeping,job]})
  assert.equal(page.requests.length,2)
  const {path,opts} = page.requests[1]
  assert.equal(path,'/api/terrain/v1/jobs/'+id+'/publications')
  assert.equal(opts.method,'POST')
  assert.equal(opts.cache,'no-store')
  assert.equal(opts.credentials,'same-origin')
  assert.equal(opts.headers['X-Terra-Request'],'1')
  assert.deepEqual(JSON.parse(opts.body),{part:0,expectedPublicationId:ready.publicationId})
  assert.equal(page.imagery,false)
  assert.equal(page.camera.getView().target.longitudeDegrees,116.5)
  page.node('layer-tiles').items[1].click()
  assert.equal(page.camera.getView().target.longitudeDegrees,121.5)
  await page.choose('blue-marble')
  assert.equal(page.location.search,mine+'&imagery=blue-marble')
  const globe = await page.choose('srtm')
  assert.equal(globe.location.search,'?terrain=srtm&imagery=blue-marble')
  assert.equal(page.channel.closed,true)
  assert.equal(page.window.__terraProductDemo,undefined)
  assert.equal(globe.camera.getView().target.longitudeDegrees,121.5)
  assert.deepEqual(globe.requests,[])
})

test('private previews fail closed on expired, foreign, revoked, malformed and insecure links',async () => {
  const conditions = [
    {current:{...job,mode:'planar'},failure:/球面/},
    {current:{...job,artifactStatus:'expired'},failure:/过期/},
    {current:{...job,parts:[]},failure:/分区/},
    {current:{...job,parts:[{...ready,publicationStatus:'revoked'}]},failure:/撤销/},
    {current:{...job,parts:[{...ready,publicationStatus:'failed'}]},failure:/失败/},
    {current:{...job,parts:[{...ready,manifestPath:'/terra/v1/datasets/globe/manifest'}]},failure:/服务地址/},
    {status:401,failure:/登录/},{status:404,failure:/无权/},{insecure:true,failure:/安全/}
  ]
  for (const setup of conditions) {
    const page = await open(mine,undefined,{dual:true,...setup})
    assert.deepEqual(page.urls,[])
    assert.ok(page.requests.length <= 1)
    if (page.channel) assert.ok(page.channel.closed)
  }
  for (const query of ['?terrain=mine',mine.replace(id,'other'),mine.replace('part=0','part=-1')]) {
    const page = await open(query,undefined,{dual:true,failure:/无效/})
    assert.deepEqual(page.requests,[])
  }
})

test('read-only Globe sharing never fetches jobs, preserves the camera, and strips the shared view on exit',async () => {
  const grant = {mode:'globe',part:ready,expiresAt:new Date(Date.now()+60000).toISOString()}
  const query = '?terrain=shared&view='+ready.publicationId
  const page = await open(query+'&job='+id+'&part=0',undefined,{dual:true,grant})
  assert.equal(page.urls[0].cacheMode,'no-store')
  assert.equal(page.channel,undefined)
  assert.equal(page.node('layer-tasks').hidden,true)
  assert.deepEqual(page.requests.map(r=>r.path),['/api/terrain/v1/shares/session'])
  assert.equal(page.options.manifest.content_revision,ready.revision)
  await page.choose('blue-marble')
  assert.equal(page.location.search,query+'&imagery=blue-marble')
  page.camera.setView(orbit)
  const globe = await page.choose('srtm')
  assert.equal(globe.location.search,'?terrain=srtm&imagery=blue-marble')
  assert.deepEqual(globe.camera.getView(),orbit)
  assert.equal(page.destroyed,true)
  for (const invalid of [
    {grant:{...grant,mode:'planar'}}, {grant:{...grant,expiresAt:'2001-02-03'}},
    {grant:{...grant,part:{...ready,publicationId:id}}}, {status:404}
  ]) {
    const denied = await open(query,undefined,{dual:true,...invalid,failure:/分享/})
    assert.deepEqual(denied.urls,[])
  }
  await open(query,undefined,{dual:true,grant,correct:false,failure:/manifest mismatch/})
  await open(mine,undefined,{dual:true,correct:false,failure:/manifest mismatch/})
})

test('logout cancels private previews even during wake-up, legitimate sparse terrain misses remain valid', async () => {
  const current = {...job,parts:[{...ready,publicationStatus:'starting'}]}
  const starting = await open(mine,undefined,{dual:true,current,failure:/登录状态/,cancel:true})
  assert.equal(starting.channel.closed,true)
  assert.equal(starting.requests[0].opts.signal.aborted,true)
  const page = await open(mine,undefined,{dual:true,type:'application/problem+json'})
  await page.options.request({url:'/patch',responseType:'arraybuffer'}).promise
  assert.equal(page.destroyed,false)
  page.channel.onmessage()
  assert.equal(page.destroyed,true)
  assert.equal(page.channel.closed,true)
  assert.equal(page.node('terra-canvas').hidden,true)
  assert.equal(page.node('layer-tiles').items.length,0)
  const other = await open(mine,undefined,{dual:true,type:'application/json; charset=utf-8'})
  await other.options.request({url:'/patch',responseType:'arraybuffer'}).promise
  assert.equal(other.destroyed,true)
})

test('wrong public manifest is rejected, unavailable aerial metadata preserves active imagery and radio state', async () => {
  await open('',undefined,{dual:true,correct:false,failure:/manifest mismatch/})
  const page = await open('?terrain=srtm&imagery=none',undefined,{dual:true,offline:'bing-aerial'})
  await page.choose('bing-aerial')
  assert.equal(page.imagery,false)
  assert.deepEqual(page.radios.filter(item => item.checked).map(item => item.value),['srtm','none'])
  assert.equal(page.location.search,'?terrain=srtm&imagery=none')
  assert.match(page.node('error-message').textContent,/503/)
  await page.choose('esri-world-imagery')
  assert.equal(page.imagery.id,'esri-world-imagery')
})

test('public HTTP rewrites the SDK loopback location for terrain, single tiles and batches',async () => {
  const origin = 'http://demo.invalid'
  const imageryStream = (_transport,platform,service,options) => {
    assert.equal(service,'http://127.0.0.1')
    assert.equal(options.serviceOrigin,service)
    const root = service + '/terra/v1/imagery/blue-marble/revisions/' + data.blueMarble + '/'
    return Promise.all([platform.fetch(root+'0/0/0.jpg',{}),platform.fetch(root+'batch',{method:'POST'})])
  }
  const home = await open('',undefined,{dual:true,origin,imageryStream})
  assert.equal(home.urls[0].url,'/terra/v1/datasets/'+data.glo90+'/manifest')
  await home.options.configureImageTransport({}, {fetch:home.options.fetchTextures}, origin, home.options)
  const root = '/terra/v1/imagery/blue-marble/revisions/' + data.blueMarble + '/'
  assert.deepEqual(home.requests.map(row => row.path),[root+'0/0/0.jpg',root+'batch'])
})

test('localized source labels and the active summary follow Chinese and English site settings',async () => {
  const home = await open('',undefined,{dual:true,localize:true})
  const labels = () => home.node('layer-options').items.map(field => field.items.slice(1).map(row => row.items[1].textContent))
  assert.deepEqual(labels()[0],['全球 GLO-90','全国 SRTM'])
  assert.deepEqual(labels()[1],['无','Blue Marble','天地图 · 经纬度','天地图 · 墨卡托','Bing Aerial','Esri World Imagery'])
  const summary = home.node('.workspace-heading-copy small')
  assert.equal(summary.textContent,'全球 GLO-90 · Blue Marble')
  home.window.TerraSiteI18n.setLanguage('en')
  assert.deepEqual(labels()[0],['Global GLO-90','China SRTM'])
  assert.deepEqual(labels()[1],['None','Blue Marble','Tianditu · 4490','Tianditu · 3857','Bing Aerial','Esri World Imagery'])
  assert.equal(summary.textContent,'Global GLO-90 · Blue Marble')
  await home.choose('tianditu-img-c')
  assert.equal(summary.textContent,'Global GLO-90 · Tianditu · 4490')
  home.window.TerraSiteI18n.setLanguage('zh-CN')
  assert.equal(summary.textContent,'全球 GLO-90 · 天地图 · 经纬度')
  const reset=home.node('reset-view')
  assert.equal(reset.querySelector('.desktop-face').textContent,'重置视角')
  assert.equal(reset.title,'重置视角')
})

test('loopback private jobs and public HTTP source changes stay on the current host',async () => {
  const origin = 'http://localhost:18769'
  const preview = await open(mine,undefined,{dual:true,origin})
  assert.equal(preview.requests[0].path,'/api/terrain/v1/jobs/'+id)
  assert.equal(preview.urls[0].url,origin+ready.manifestPath)
  await preview.choose('esri-world-imagery')
  assert.equal(preview.requests[1].path,'/terra/v1/imagery/aerial/esri-world-imagery')
  assert.equal(preview.location.origin,origin)
  const publicPage = await preview.choose('glo90')
  assert.equal(publicPage.location.search,'?terrain=glo90&imagery=esri-world-imagery')
  assert.equal(publicPage.location.origin,origin)
  const home = await open('',undefined,{dual:true,origin:'http://demo.invalid'})
  await home.choose('bing-aerial')
  const china = await home.choose('srtm')
  assert.equal(china.location.origin,'http://demo.invalid')
  assert.equal(china.location.search,'?terrain=srtm&imagery=bing-aerial')
  assert.equal(china.urls[0].url,'/terra/v1/datasets/'+data.srtm+'/manifest')
  assert.equal(china.requests[0].path,'/terra/v1/imagery/aerial/bing-aerial')
  assert.deepEqual(china.camera.getView(),home.camera.getView())
})

test('touch workspace, environment and diagnostics share the same space and preserve settings',async()=>{
  const screen={matches:true,addEventListener(type,fn){this[type]=fn}}
  const {node,radios}=await open('',undefined,{dual:true,screen})
  const active=()=>['workspace-content','environment-panel','debug-panel'].filter(key=>!node(key).hidden)
  const selected=radios.filter(item=>item.checked).map(item=>item.value)
  assert.deepEqual(active(),[])
  node('workspace-toggle').click()
  assert.deepEqual(active(),['workspace-content'])
  node('environment-toggle').click()
  assert.deepEqual(active(),['environment-panel'])
  node('developer-toggle').click()
  assert.deepEqual(active(),['debug-panel'])
  node('workspace-toggle').click()
  assert.deepEqual(active(),['workspace-content'])
  assert.deepEqual(radios.filter(item=>item.checked).map(item=>item.value),selected)
  screen.matches=false
  screen.change()
  node('environment-toggle').click()
  assert.deepEqual(active(),['workspace-content','environment-panel'])
  screen.matches=true
  screen.change()
  assert.deepEqual(active(),['environment-panel'])
})
