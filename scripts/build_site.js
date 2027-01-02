'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const root = path.resolve(__dirname, '..')
const output = path.resolve(process.env.TERRA_SITE_DIR || path.join(root, 'dist/site'))
const deployment = process.env.TERRA_DEMO_MODE || 'offline'
if (!['offline', 'production'].includes(deployment)) throw Error('Invalid TERRA_DEMO_MODE')
const production = deployment === 'production'
const messages = production ? require('../apps/production.json') : {}
const release = path.resolve(process.argv[2] || path.join(root, 'dist/release'))
const read = file => fs.readFileSync(path.join(root, file))
const input = file => fs.readFileSync(path.join(release, file))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
// Never merge a new release into a previous download directory. Stage first so
// a failed verification cannot leave old archives with a new checksum list.
if (fs.existsSync(output) && (fs.lstatSync(output).isSymbolicLink() ||
    (fs.readdirSync(output).length && !fs.existsSync(path.join(output,'assets/release.json')))))
  throw Error('Expected an empty or previously generated site directory')
fs.mkdirSync(path.dirname(output),{recursive:true})
const site = fs.mkdtempSync(output+'.staging-')
process.on('exit', () => {
  if (fs.existsSync(site)) fs.rmSync(site,{recursive:true,force:true})
})
const write = (name, data) => {
  const file = path.join(site, name)
  fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(file, data)
}

// Only consume a desktop SDK release. No SDK source tree is needed here.
const inventory = JSON.parse(input('release_manifest.json'))
const version = inventory.sdk_version
if (inventory.schema !== 'terra.sdk-release.v1' || !/^\d+\.\d+\.\d+$/.test(version) ||
    inventory.targets.join(',') !== 'web,npm,skills') throw Error('Invalid SDK release')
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
if (web.schema !== 'terra.web-release.v1' || web.version !== version || !/^[0-9a-f]{64}$/.test(inventory.web_release_id) ||
    web.abi !== inventory.web_abi || web.protocol !== inventory.web_worker_protocol)
  throw Error('Inconsistent runtime metadata')
info.runtime = {id: inventory.web_release_id, abi: web.abi,
  workerProtocol: web.protocol, wasmSha256: web.files['terra_sdk.wasm']}
// All terrain modes, including private previews, use the published Web runtime.
const beijing128 = process.env.TERRA_BEIJING_128_REVISION
const terrainDemo = process.env.TERRA_TERRAIN_DEMO === '1'
const glo90 = process.env.TERRA_GLO90_REVISION
const srtm = process.env.TERRA_SRTM_REVISION
const blueMarble = process.env.TERRA_BLUE_MARBLE_REVISION
const globe = Boolean(glo90 || srtm || blueMarble)
if (globe && (!production || !/^[0-9a-f]{16}$/.test(glo90) || !/^[0-9a-f]{16}$/.test(srtm) ||
    glo90 === srtm || !/^img-[0-9a-f]{24}$/.test(blueMarble))) throw Error('Invalid Globe revisions')
if (terrainDemo && !production) throw Error('Terrain demo needs production mode')
if (beijing128 && (!beijing || beijing === beijing128 || !/^[0-9a-f]{16}$/.test(beijing128)))
  throw Error('Expected distinct Beijing DEM revisions')
const files = Object.fromEntries(['terra_browser_bundle.js','terra_worker.js','terra_sdk.wasm']
  .map(file => [file,web.files[file]]))
const sharedRuntime = {base:'/assets/',files}
if (beijing128) {
  info.beijing128Dataset = 'bj-glo90-' + beijing128
  info.beijing128Runtime = sharedRuntime
}
if (globe) {
  info.globeDatasets = {glo90:'globe-' + glo90, srtm:'globe-' + srtm, blueMarble}
  info.globe128Runtime = sharedRuntime
}
if (terrainDemo) info.terrainDemo = sharedRuntime
if (production && process.env.TERRA_NZ_PLANAR === '1') info.planarCities = ['wellington','queenstown']
const packages = require('./downloads').downloads(info,inventory,input,site)
write('downloads/index.json',JSON.stringify(packages,null,2)+'\n')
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
if (globe) revision.update(info.runtime.id).update(JSON.stringify(info.globeDatasets)).update(info.globe128Runtime.base)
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
for (const file of ['site.js', 'styles.css', 'product.css', 'product.js', 'manual.js', 'datasets.js', 'demo/app.js', 'demo/planar.js', 'demo/globe.js', 'demo/viewer_status.js', 'demo/styles.css', 'demo/imagery_stream.js',
  'demo/navigation_scenarios.js', 'demo/lightweight_scenarios.js', 'demo/oblique-reverse.json',
  'demo/poster.css', 'demo/poster.js', 'demo/poster/compose.js', 'demo/poster/capture.js', 'demo/poster/qr.js',
  'contact/contact.css', 'contact/contact.js']) {
  let bytes = read('apps/site/' + file)
  if (file === 'product.css') bytes = Buffer.concat([bytes,read('apps/site/manual.css')])
  if (production && file === 'site.js') {
    bytes = bytes.toString().replace(/^    '([^']+)': \[.*\](,?)$/gm, (line, key, comma) =>
      Object.hasOwn(messages, key) ? "    '" + key + "': " + JSON.stringify(messages[key]) + comma : line)
  }
  write(file, bytes)
  revision.update(bytes)
}
const handbooks = require('../apps/product/manuals')
const documents = {}
for (const doc of Object.keys(handbooks.manuals)) {
  const file = 'docs/public/' + doc + '.md'
  const content = member('skills', file)
  write(file,content)
  revision.update(content)
  documents[doc]=content.toString()
}

for (const name of ['terra-sdk-integrate','terra-sdk-layers','terra-sdk-interaction']) {
  const file = 'skills/' + name + '/SKILL.md'
  write(file,member('skills',file))
}
write('assets/relief.svg',require('../apps/product/relief')().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))
const showcase = require('./showcase')
const showcases = showcase.applications(info.globeDatasets?.glo90)
if (showcases.has('skyline'))
  require('../apps/site/showcase/skyline/model').load(JSON.parse(read('apps/site/showcase/skyline/gongga.json')))
if (showcases.has('taishan')) {
  require('../apps/site/showcase/taishan/trails').load(JSON.parse(read('apps/site/showcase/taishan/trails.json')))
  require('../apps/site/showcase/taishan/landmarks').load(JSON.parse(read('apps/site/showcase/taishan/landmarks.json')))
}
if (showcases.has('ancient-trails'))
  require('../apps/site/showcase/ancient-trails/model').load(JSON.parse(read('apps/site/showcase/ancient-trails/huihang.json')))
if (showcases.has('passes'))
  require('../apps/site/showcase/passes/model').load(JSON.parse(read('apps/site/showcase/passes/shanhaiguan.json')))
if (showcases.has('dem-study'))
  require('../apps/site/showcase/dem-study/model').load(JSON.parse(read('apps/site/showcase/dem-study/profiles.json')))
if (showcases.has('gpx'))
  require('../apps/site/showcase/gpx/model').prepare(JSON.parse(read('apps/site/showcase/gpx/sample.json')))
for (const id of ['cycling','sichuan-drive']) if (showcases.has(id))
  require('../apps/site/showcase/shared/road-model').load(JSON.parse(read('apps/site/showcase/'+id+'/route.json')),id)
for (const id of ['historic-cities','heritage-sites','attractions']) if (showcases.has(id))
  require('../apps/site/showcase/shared/hebei_model').load(JSON.parse(read('apps/site/showcase/'+id+'/atlas.json')),id)
const templates = {}
function copyShowcase(file) {
  const bytes = read('apps/site/showcase/'+file)
  write('showcase/'+file,bytes)
  revision.update(bytes)
}
revision.update(read('apps/product/camera_controls.js'))
for (const file of showcase.shared) {
  if (showcases.size || file==='camera.css' || file==='camera.js') copyShowcase('shared/'+file)
}
for (const id of showcases) {
  for (const file of showcase.assets[id]) copyShowcase(id+'/'+file)
  const dir = 'showcase/'+id+'/'
  templates[dir] = read('apps/site/'+dir+'index.html').toString()
  revision.update(templates[dir])
}
if (showcases.has('passes')) {
  const guide = read('apps/product/shanhaiguan.svg')
  write('assets/shanhaiguan.svg',guide)
  revision.update(guide)
}
const cover = require('../apps/product/showcase_cover')
const {cases,collections} = require('../apps/product/showcase_data')
for (const item of [...cases,...collections.map(c=>({...c,id:'collection-'+c.id}))]) {
  const svg = cover(item)
  write('assets/showcase/'+item.id+'.svg',svg)
  revision.update(svg)
}
const suffix = revision.digest('hex').slice(0, 12)
const {pages,layout} = require('../apps/product/pages')
const context = {info,packages,suffix,terrainDemo,production,globe,showcases}
const product = pages(context)
for (const [doc,[dir,...title]] of Object.entries(handbooks.manuals)) {
  product[dir]=layout(context,dir,title,handbooks.page(doc,documents[doc],context))
}
for (const [dir,html] of Object.entries(templates))
  product[dir] = showcase.template(html,suffix,info)
for (const [page,html] of Object.entries(product)) write(page+'index.html',html)
for (const page of ['docs/quickstart/', 'license/', 'demo/globe/', 'demo/planar/']) {
  const template = page.startsWith('demo/') ? 'demo/' : page
  let html = read('apps/site/' + template + 'index.html').toString()
    .replaceAll('__TERRA_DEPLOYMENT__', deployment)
    .replaceAll('__TERRA_DEMO_MODE__', page.split('/')[1])
    .replaceAll('__TERRA_ASSET_REVISION__', suffix)
    .replaceAll('__TERRA_VERSION__', version)
    .replaceAll('__TERRA_RUNTIME__', 'WebAssembly ABI ' + web.abi + ' · Worker ' + web.protocol)
  if (!page.startsWith('demo/')) {
    const main = html.match(/<main[\s\S]*?<\/main>/)[0]
    html = layout(context,page,page === 'license/' ? ['许可和数据来源','License and data'] :
      ['快速接入','Quick start'],main)
  }
  if (page.startsWith('demo/')) {
    html = html.replace('<!-- camera:demo -->', require('../apps/product/camera_controls')(page.split('/')[1]))
  }
  if (page === 'demo/planar/' && info.planarCities) {
    html = html.replace('<script src="/demo/app.js', '<script src="/demo/planar.js?rev='+suffix+'"></script>\n  <script src="/demo/app.js')
  }
  if (page === 'demo/globe/') {
    html = html.replace('</head>', '  <link rel="stylesheet" href="/demo/poster.css?rev='+suffix+'">\n</head>')
      .replace('<script src="/demo/app.js', '<script src="/demo/poster.js?rev='+suffix+'"></script>\n  <script src="/demo/app.js')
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
  if (info.beijing128Dataset && page === 'demo/globe/')
    html = html.replace('<body ', '<body data-beijing128="' + info.beijing128Dataset +
      '" data-beijing-sdk="/assets/" ')
  if (production) {
    html = html.replace(/(data-i18n="([^"]+)"[^>]*>)[^<]*/g, (match, tag, key) =>
      Object.hasOwn(messages, key) ? tag + messages[key][0] : match)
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
fs.chmodSync(site,0o755)
const previous = output+'.previous-'+path.basename(site).slice(-6)
if (fs.existsSync(output)) fs.renameSync(output,previous)
try {
  fs.renameSync(site,output)
} catch (error) {
  if (fs.existsSync(previous)) fs.renameSync(previous,output)
  throw error
}
// Preserve the old tree outside the served root for rollback.
console.log('Terra SDK ' + version + ' (' + deployment + ') → ' + output)
