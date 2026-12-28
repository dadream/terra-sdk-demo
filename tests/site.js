'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const {Script} = require('node:vm')
const site = path.resolve(process.env.TERRA_SITE_DIR || path.join(__dirname, '../dist/site'))
const file = name => path.join(site, name)
const read = name => fs.readFileSync(file(name), 'utf8')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const info = JSON.parse(read('assets/release.json'))
const manifest = JSON.parse(read('downloads/release_manifest.json'))
const downloads = read('downloads/index.html')
const runtime = info.runtime
assert.equal(manifest.sdk_version, info.version)
assert.equal(manifest.web_release_id, runtime.id)
assert.equal(manifest.web_worker_protocol, runtime.workerProtocol)
assert.equal(manifest.web_abi, runtime.abi)
assert.deepEqual(manifest.targets, ['web', 'npm', 'source'])
for (const kind of manifest.targets) {
  const name = manifest[kind + '_archive']
  assert.equal(info[kind], '/downloads/' + name)
  assert.ok(downloads.includes('href="' + name + '"'))
  const digest = sha(fs.readFileSync(file(info[kind])))
  assert.equal(manifest[kind + '_sha256'], digest)
  assert.ok(downloads.includes('data-checksum="' + kind + '">' + digest))
}
for (const name of ['terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm', 'LICENSE', 'example.html']) {
  const bytes = fs.readFileSync(file('assets/' + name))
  assert.deepEqual(bytes, execFileSync('tar', ['-xOzf', file(info.web), name]))
  if (name.endsWith('.js')) new Script(bytes.toString(), {filename: name})
  if (name.endsWith('.wasm')) {
    assert.equal(sha(bytes), runtime.wasmSha256)
    assert.ok(WebAssembly.validate(bytes))
  }
}
const catalog = read('site.js')

const terrain = process.env.TERRA_TERRAIN_DEMO === '1'
const pages = ['', 'downloads/', 'license/', 'services/', 'docs/quickstart/', 'demo/globe/', 'demo/planar/']
assert.equal(Boolean(info.terrainDemo),terrain)
assert.equal(read('index.html').includes('href="/demo/terrain/"'),terrain)
if (terrain) {
  pages.push('demo/terrain/')
  const {base,files} = info.terrainDemo
  const html = read('demo/terrain/index.html')
  assert.match(base,/^\/assets\/preview-[0-9a-f]{16}\/$/)
  assert.ok(html.includes('data-runtime="'+base+'"'))
  assert.ok(html.includes('src="'+base+'terra_browser_bundle.js"'))
  for (const name of ['terra_browser_bundle.js','terra_worker.js','terra_sdk.wasm']) {
    const bytes = fs.readFileSync(file(base+name))
    assert.equal(sha(bytes),files[name])
    if (name.endsWith('.wasm')) assert.ok(WebAssembly.validate(bytes))
    else new Script(bytes.toString())
  }
  assert.equal([...read('index.html').matchAll(/href="\/demo\/terrain\/"/g)].length,2)
}
for (const page of pages) {
  const html = read(page + 'index.html')
  assert.ok(!html.includes('__TERRA_'))
  for (const [, key] of html.matchAll(/data-i18n(?:-(?:title|aria-label|content))?="([^"]+)"/g))
    assert.ok(catalog.includes("'" + key + "': ["), 'Missing translation: ' + key)
  for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(href, 'https://example.invalid/' + page)
    assert.equal(url.origin, 'https://example.invalid')
    const target = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
    assert.ok(fs.statSync(file(target)).isFile(), target)
    if (url.hash) assert.ok(read(target).includes('id="' + url.hash.slice(1) + '"'))
    if (target.endsWith('.js')) new Script(read(target), {filename: target})
  }
}
const production = info.deployment === 'production'
if (production) {
  for (const [key, pair] of Object.entries(require('../apps/production.json')))
    assert.ok(catalog.includes("'" + key + "': " + JSON.stringify(pair)), 'Incorrect production text: ' + key)
  assert.ok(read('index.html').includes('data-i18n="home.hero.planar" href="/demo/planar/"'))
}
const preview = process.env.TERRA_BEIJING_REVISION
const globePage = read('demo/globe/index.html')
assert.equal(info.beijingDataset, preview ? 'bj-glo90-' + preview : undefined)
assert.equal(globePage.includes('data-beijing='), Boolean(preview))
if (preview) assert.ok(globePage.includes('data-beijing="' + info.beijingDataset + '"'))
const high = process.env.TERRA_BEIJING_128_REVISION
assert.equal(info.beijing128Dataset, high ? 'bj-glo90-' + high : undefined)
assert.equal(globePage.includes('data-beijing128='), Boolean(high))
assert.equal(globePage.includes('src="/assets/terra_browser_bundle.js'), !high)
assert.ok(!read('demo/planar/index.html').includes('data-beijing'))
if (high) {
  const {base, files} = info.beijing128Runtime
  const self = {}
  new Script(read(base + 'terra_browser_bundle.js')).runInNewContext({self, URL})
  const source = self.TerraWebSdk.imagery.resolveImageryProfile('tianditu-img-c', '',
    'tianditu-img-c', 'http://127.0.0.1')
  assert.equal(source.texture.crs, 'EPSG:4490')
  assert.equal(source.resolveTile({level:0, matrix:1, column:0, row:0}),
    'http://127.0.0.1/terra/v1/imagery/tianditu/img-c/0/0/0.jpg')
  assert.ok(catalog.includes("'demo.beijing.option128C':"))
  assert.match(base, /^\/assets\/preview-[0-9a-f]{16}\/$/)
  assert.ok(globePage.includes('data-beijing128="' + info.beijing128Dataset + '"'))
  assert.ok(globePage.includes('data-beijing-sdk="' + base + '"'))
  for (const name of ['terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm']) {
    const bytes = fs.readFileSync(file(base + name))
    assert.equal(sha(bytes), files[name])
    if (name.endsWith('.js')) new Script(bytes.toString())
    else assert.ok(WebAssembly.validate(bytes))
  }
}
assert.equal(info.deployment, process.env.TERRA_DEMO_MODE || 'offline')
assert.ok(read('demo/globe/index.html').includes('data-deployment="' + info.deployment + '"'))
assert.equal(read('services/index.html').includes('href="/demo/globe/?terrain=1"'), !production)
assert.equal(read('index.html').includes('体验球面地形'), production)
assert.equal(catalog.includes('Explore the offline grid'), !production)
assert.equal(read('docs/quickstart/index.html').includes("resolveImageryProfile('blue-marble'"), production)
console.log('Static site and SDK downloads verified', info.tag)
