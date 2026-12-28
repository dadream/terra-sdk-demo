'use strict'

// Run the real demo controller in a fresh realm for each simulated page load.
const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {Script} = require('node:vm')
const {setImmediate: tick} = require('node:timers/promises')
const app = new Script(readFileSync(join(__dirname, '../apps/site/demo/app.js'), 'utf8'))
const preview = 'bj-glo90-07af3004cabdf400'
const high = 'bj-glo90-f1d21af6e7a4e647'
const previewRoot = '/assets/preview-123456789abcdef0/'
const orbit = {schema:'terra.view-state.v2', mode:'globe', rangeMeters:17436.25,
  tiltDegrees:43, headingDegrees:117, target:{longitudeDegrees:115.93, latitudeDegrees:40.33, heightMeters:714.5}}
const noop = () => {}

async function open(query = '', state = {other:42}) {
  const location = new URL('https://demo.invalid/demo/globe/' + query)
  let reload = false, options, view, imagery
  location.reload = () => { reload = true }
  const history = {state, replaceState(next, _, url) {
    this.state = structuredClone(next)
    if (url != null) location.href = new URL(url, location).href
  }}
  const nodes = new Map()
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, {dataset:{}, hidden:true, value:'1', setAttribute:noop,
      items:[], add(option) { this.items.push(option) }, replaceChildren:noop, querySelector:node, removeEventListener:noop,
      addEventListener(type, fn) { this[type] = fn },
      getBoundingClientRect:() => ({width:900, height:600})})
    return nodes.get(id)
  }
  const document = {body:{dataset:{mode:'globe', deployment:'production', beijing:preview,
      beijing128:high, beijingSdk:previewRoot}},
    currentScript:{src:'/demo/app.js?rev=abc'},
    createElement:() => ({}), head:{appendChild(script) {
      assert.equal(script.src, (location.searchParams.get('terrain') === 'beijing128'
        ? previewRoot : '/assets/') + 'terra_browser_bundle.js?rev=abc')
      window.TerraWebSdk = sdk
      script.onload()
    }},
    documentElement:{dataset:{}}, getElementById:node, addEventListener:noop,
    querySelector:key => key.startsWith('meta') ? null : node(key)}
  const write = (element, value) => { element.textContent = value }
  const camera = {getView:() => view, setView:value => { view = structuredClone(value) }, stopWalking:noop}
  const viewer = {camera, imagery:{setSource:source => { imagery = source }},
    queryTerrain:async () => ({available:true, heightMeters:801}), destroy:noop}
  const sdk = {
    common:{redactSensitiveText:String}, imagery:{resolveImageryProfile:id => ({id})},
    transport:{browserRequest({url}) {
      const [,dataset_id] = /^\/terra\/v1\/datasets\/([^/]+)\/manifest$/.exec(new URL(url).pathname)
      return {promise:Promise.resolve({statusCode:200, data:{dataset_id, patch_dim:dataset_id === high ? 128 : 64, availability:{prefix_closed:true}}})}
    }},
    viewer:{bindInteraction:noop, TerraViewer:{create:async args => {
      options = args
      imagery = args.imagery
      camera.setView(args.initialView || orbit)
      return viewer
    }}}
  }
  const window = {document, location, history, addEventListener:noop, matchMedia:() => ({matches:false}),
    TerraSiteI18n:{t:String}, TerraDemoImagery:noop,
    TerraLightweightScenarios:{faultControl:request => ({request})},
    TerraViewerStatus:{observe:noop, setText:write, preserveText:() => ({write, destroy:noop})}}
  app.runInNewContext({window, document, location, history, URL, URLSearchParams, AbortController, setTimeout,
    Option:class { dataset = {}; constructor(text, value) { this.value = value } }, ResizeObserver:class { observe() {} }})
  await tick()
  assert.ok(window.__terraProductDemo, node('error-message').textContent || 'Demo failed')
  const select = node('imagery-profile')
  return {node, camera, history, location, options, select, get imagery() { return imagery },
    async change(value) {
      select.value = value
      await select.change()
      if (!reload) return this
      return open(location.search, history.state)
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
  assert.equal(page.options.workerUrl, previewRoot + 'terra_worker.js?rev=abc')
  assert.equal(page.options.wasmUrl, previewRoot + 'terra_sdk.wasm')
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
  assert.equal(page.options.workerUrl, previewRoot + 'terra_worker.js?rev=abc')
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
