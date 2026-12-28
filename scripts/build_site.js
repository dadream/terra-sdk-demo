'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const root = path.resolve(__dirname, '..')
const site = path.resolve(process.env.TERRA_SITE_DIR || path.join(root, 'dist/site'))
const deployment = process.env.TERRA_DEMO_MODE || 'offline'
if (!['offline', 'production'].includes(deployment)) throw Error('Invalid TERRA_DEMO_MODE')
const production = deployment === 'production'
const messages = production ? require('../apps/production.json') : {}
const release = path.resolve(process.argv[2] || path.join(root, 'dist/release'))
const read = file => fs.readFileSync(path.join(root, file))
const input = file => fs.readFileSync(path.join(release, file))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const write = (name, data) => {
  const file = path.join(site, name)
  fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(file, data)
}

// Only consume a desktop SDK release. No SDK source tree is needed here.
const inventory = JSON.parse(input('release_manifest.json'))
const version = inventory.sdk_version
if (inventory.schema !== 'terra.sdk-release.v1' || !/^\d+\.\d+\.\d+$/.test(version) ||
    inventory.targets.join(',') !== 'web,npm,source') throw Error('Invalid SDK release')
const info = {schema: 'terra.product-site-release.v1', deployment, version, tag: 'v' + version, releaseUrl: '/downloads/'}
const beijing = process.env.TERRA_BEIJING_REVISION
if (beijing) {
  if (!production || !/^[0-9a-f]{16}$/.test(beijing)) throw Error('Expected a production Beijing DEM revision')
  info.beijingDataset = 'bj-glo90-' + beijing
}
const sums = []
const spdxFile = 'terra-sdk-' + version + '.spdx.json'
const spdx = JSON.parse(input(spdxFile))
for (const kind of inventory.targets) {
  const file = 'terra-sdk-' + version + '-' + kind + (kind === 'npm' ? '.tgz' : '.tar.gz')
  const digest = sha(input(file))
  const pkg = spdx.packages.find(item => item.packageFileName === file)
  if (inventory[kind + '_archive'] !== file || inventory[kind + '_sha256'] !== digest ||
      !pkg || !pkg.checksums.some(item => item.algorithm === 'SHA256' && item.checksumValue === digest))
    throw Error('Release checksum mismatch: ' + file)
  info[kind] = '/downloads/' + file
  info[kind + 'Sha256'] = digest
  sums.push(digest + '  ' + file)
}
if (input('SHA256SUMS').toString().trim() !== sums.join('\n')) throw Error('Incorrect SHA256SUMS')
const member = (kind, name) => execFileSync('tar', ['-xOzf',
  path.join(release, inventory[kind + '_archive']), name], {maxBuffer: 4 * 1024 * 1024})
const web = JSON.parse(member('web', 'manifest.json'))
if (web.schema !== 'terra.web-release.v1' || web.version !== version ||
    web.abi !== inventory.web_abi || web.protocol !== inventory.web_worker_protocol)
  throw Error('Inconsistent runtime metadata')
info.runtime = {id: inventory.web_release_id, abi: web.abi,
  workerProtocol: web.protocol, wasmSha256: web.files['terra_sdk.wasm']}
// A preview is a complete, independently hashed runtime. Keep the published
// SDK and all three downloadable archives pinned to the release above.
const beijing128 = process.env.TERRA_BEIJING_128_REVISION
const runtime = process.env.TERRA_BEIJING_RUNTIME
const terrainDemo = process.env.TERRA_TERRAIN_DEMO === '1'
const glo90 = process.env.TERRA_GLO90_REVISION
const srtm = process.env.TERRA_SRTM_REVISION
const blueMarble = process.env.TERRA_BLUE_MARBLE_REVISION
const globe = Boolean(glo90 || srtm || blueMarble)
if (globe && (!production || !runtime || !/^[0-9a-f]{16}$/.test(glo90) ||
    !/^[0-9a-f]{16}$/.test(srtm) || glo90 === srtm || !/^img-[0-9a-f]{24}$/.test(blueMarble)))
  throw Error('Globe needs distinct GLO90/SRTM revisions, a Blue Marble revision and a patch-128 runtime')
if (terrainDemo && (!production || !runtime))
  throw Error('Terrain demo needs production mode and a staged patch-128 runtime')
if (beijing128 && (!beijing || !runtime || beijing === beijing128 || !/^[0-9a-f]{16}$/.test(beijing128)))
  throw Error('Expected distinct Beijing DEM revisions and a staged Web runtime')
if (runtime && !beijing128 && !terrainDemo && !globe)
  throw Error('Unreferenced preview runtime')
if (runtime) {
  const preview = JSON.parse(fs.readFileSync(path.join(runtime, 'manifest.json')))
  if (preview.schema !== web.schema || preview.abi !== web.abi || preview.protocol !== web.protocol)
    throw Error('Incompatible preview runtime')
  const files = {}
  const base = '/assets/preview-' + sha(JSON.stringify(preview)).slice(0, 16) + '/'
  for (const name of ['terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm']) {
    const bytes = fs.readFileSync(path.join(runtime, name))
    files[name] = sha(bytes)
    if (files[name] !== preview.files[name]) throw Error('Preview checksum mismatch: ' + name)
    write(base + name, bytes)
  }
  if (beijing128) {
    info.beijing128Dataset = 'bj-glo90-' + beijing128
    info.beijing128Runtime = {base, files}
  }
  if (globe) {
    info.globeDatasets = {glo90:'globe-' + glo90, srtm:'globe-' + srtm, blueMarble}
    info.globe128Runtime = {base, files}
  }
  if (terrainDemo) info.terrainDemo = {base, files}
}
write('assets/release.json', JSON.stringify(info, null, 2) + '\n')
for (const file of ['release_manifest.json', 'SHA256SUMS', spdxFile,
  ...inventory.targets.map(kind => inventory[kind + '_archive'])])
  write('downloads/' + file, input(file))
const revision = createHash('sha256').update(deployment)
for (const file of ['terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm', 'example.html', 'LICENSE']) {
  const bytes = member('web', file)
  if (sha(bytes) !== web.files[file]) throw Error('Web member checksum mismatch: ' + file)
  write('assets/' + file, bytes)
  revision.update(bytes)
}
if (globe) revision.update(JSON.stringify(info.globeDatasets)).update(info.globe128Runtime.base)
const terrainFiles = ['grid.js', 'preview.js', 'jobs.js', 'app.js', 'terrain.css']
if (terrainDemo) {
  revision.update(info.terrainDemo.base)
  for (const name of terrainFiles) {
    const file = 'demo/terrain/' + name
    const bytes = read('apps/site/' + file)
    write(file, bytes)
    revision.update(bytes)
  }
}
for (const file of ['site.js', 'styles.css', 'demo/app.js', 'demo/globe.js', 'demo/viewer_status.js', 'demo/styles.css', 'demo/imagery_stream.js',
  'demo/navigation_scenarios.js', 'demo/lightweight_scenarios.js', 'demo/oblique-reverse.json']) {
  let bytes = read('apps/site/' + file)
  if (production && file === 'site.js') {
    bytes = bytes.toString().replace(/^    '([^']+)': \[.*\](,?)$/gm, (line, key, comma) =>
      Object.hasOwn(messages, key) ? "    '" + key + "': " + JSON.stringify(messages[key]) + comma : line)
  }
  write(file, bytes)
  revision.update(bytes)
}
for (const doc of ['QUICKSTART', 'API_REFERENCE', 'ARCHITECTURE', 'DATA_AND_IMAGERY', 'RELEASE_NOTES']) {
  const file = 'docs/public/' + doc + '.md'
  write(file, member('source', file))
}

const suffix = revision.digest('hex').slice(0, 12)
for (const page of ['', 'services/', 'docs/quickstart/', 'license/', 'downloads/', 'demo/globe/', 'demo/planar/']) {
  const template = page.startsWith('demo/') ? 'demo/' : page
  let html = read('apps/site/' + template + 'index.html').toString()
    .replaceAll('__TERRA_DEPLOYMENT__', deployment)
    .replaceAll('__TERRA_DEMO_MODE__', page.split('/')[1])
    .replaceAll('__TERRA_ASSET_REVISION__', suffix)
    .replaceAll('__TERRA_VERSION__', version)
    .replaceAll('__TERRA_RUNTIME__', 'WebAssembly ABI ' + web.abi + ' · Worker ' + web.protocol)
    .replace(/__TERRA_(WEB|NPM|SOURCE)_SHA256__/g, (_, kind) => info[kind.toLowerCase() + 'Sha256'])
  if (terrainDemo && !page.startsWith('demo/')) {
    const link = 'data-i18n="nav.terrain" href="/demo/terrain/">地形生产</a>'
    html = html.replace('<a class="nav-command"', '<a ' + link + '<a class="nav-command"')
    if (!page) html = html.replace(/(data-i18n="home.hero.planar"[^<]*<\/a>)/,
      '$1<a class="secondary-command" ' + link)
  }
  if (info.beijingDataset && page === 'demo/globe/') {
    html = html.replace('<body ', '<body data-beijing="' + info.beijingDataset + '" ')
  }
  if (globe && page === 'demo/globe/') {
    const {base} = info.globe128Runtime
    html = html.replace('<body ', '<body data-globe-sdk="' + base + '" data-glo90="globe-' + glo90 +
      '" data-srtm="globe-' + srtm + '" data-blue-marble="' + blueMarble + '" data-personal="' + terrainDemo + '" ')
    if (terrainDemo) {
      const shared = ['grid', 'preview'].map(name =>
        '<script src="/demo/terrain/' + name + '.js?rev=' + suffix + '"></script>').join('\n  ')
      html = html.replace('<script src="/demo/globe.js', shared + '\n  <script src="/demo/globe.js')
    }
  }
  if ((info.beijing128Dataset || globe) && page === 'demo/globe/') {
    // The controller loads exactly one SDK for the selected terrain.
    const script = '<script src="/assets/terra_browser_bundle.js?rev=' + suffix + '"></script>'
    if (!html.includes(script)) throw Error('Missing Globe SDK script')
    html = html.replace(script, '')
    if (info.beijing128Dataset) html = html.replace('<body ', '<body data-beijing128="' +
      info.beijing128Dataset + '" data-beijing-sdk="' + info.beijing128Runtime.base + '" ')
  }
  if (globe && page === 'services/') {
    html = html.replace('/terra/v1/datasets/globe/manifest',
      '/terra/v1/datasets/' + info.globeDatasets.glo90 + '/manifest')
      .replace('/terra/v1/datasets/globe/patches/{level}/{x}/{y}',
        '/terra/v1/datasets/' + info.globeDatasets.srtm + '/manifest')
      .replace('/terra/v1/imagery/blue-marble/{z}', '/terra/v1/imagery/blue-marble/revisions/' + blueMarble + '/{z}')
  }
  if (production) {
    html = html.replace(/(data-i18n="([^"]+)"[^>]*>)[^<]*/g, (match, tag, key) =>
      Object.hasOwn(messages, key) ? tag + messages[key][0] : match)
      .replace('data-i18n="home.hero.planar" href="/services/"', 'data-i18n="home.hero.planar" href="/demo/planar/"')
      .replace('href="/demo/globe/?terrain=1"', 'href="/demo/globe/"')
      .replace('  imagery: false,', "  imagery: sdk.imagery.resolveImageryProfile('blue-marble', '', 'blue-marble', serviceOrigin),")
  }
  if (html.includes('__TERRA_')) throw Error('Unresolved marker in ' + page)
  write(page + 'index.html', html)
}
if (terrainDemo) {
  const html = read('apps/site/demo/terrain/index.html').toString()
    .replaceAll('__TERRA_ASSET_REVISION__', suffix)
    .replaceAll('__TERRA_PREVIEW_BASE__', info.terrainDemo.base)
    .replace('<body ', '<body data-globe-demo="' + globe + '" ')
  write('demo/terrain/index.html', html)
}
write('demo/index.html', '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/demo/globe/"><title>Terra Demo</title>\n')
console.log('Terra SDK ' + version + ' (' + deployment + ') → ' + site)
