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
      add:noop, replaceChildren:noop, querySelector:node, removeEventListener:noop,
      addEventListener(type, fn) { this[type] = fn },
      getBoundingClientRect:() => ({width:900, height:600})})
    return nodes.get(id)
  }
  const document = {body:{dataset:{mode:'globe', deployment:'production', beijing:preview}},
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
      return {promise:Promise.resolve({statusCode:200, data:{dataset_id, availability:{prefix_closed:true}}})}
    }},
    viewer:{bindInteraction:noop, TerraViewer:{create:async args => {
      options = args
      imagery = args.imagery
      camera.setView(args.initialView || orbit)
      return viewer
    }}}
  }
  const window = {document, location, history, addEventListener:noop, matchMedia:() => ({matches:false}),
    TerraWebSdk:sdk, TerraSiteI18n:{t:String}, TerraDemoImagery:noop,
    TerraLightweightScenarios:{faultControl:request => ({request})},
    TerraViewerStatus:{observe:noop, setText:write, preserveText:() => ({write, destroy:noop})}}
  app.runInNewContext({window, document, location, history, URL, URLSearchParams, AbortController, setTimeout,
    Option:class { dataset = {} }, ResizeObserver:class { observe() {} }})
  await tick()
  assert.ok(window.__terraProductDemo, node('error-message').textContent || 'Demo failed')
  const select = node('imagery-profile')
  return {node, camera, history, options, select, get imagery() { return imagery },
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
