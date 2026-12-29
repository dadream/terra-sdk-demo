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
assert.deepEqual(manifest.targets, ['web', 'npm', 'skills'])
for (const kind of manifest.targets) {
  const name = manifest[kind + '_archive']
  assert.equal(info[kind], '/downloads/' + name)
  assert.ok(downloads.includes('href="/downloads/' + name + '"'))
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
const pages = ['', 'docs/', 'docs/self-host/', 'skills/', 'products/', 'products/sdk/', 'products/builder/', 'products/server/', 'downloads/', 'license/', 'services/', 'docs/quickstart/', 'demo/globe/', 'demo/planar/']
const {cases,groups} = require('../apps/product/showcase_data')
const gallery = read('showcase/index.html')
assert.ok(read('index.html').includes('href="/showcase/"'))
assert.equal(new Set(cases.map(c=>c.id)).size,cases.length)
assert.equal((gallery.match(/class="show-card"/g)||[]).length,cases.length)
assert.deepEqual(new Set(cases.map(c=>c.group)),new Set(Object.keys(groups)))
assert.doesNotMatch(gallery, /<iframe|<canvas|terra_browser_bundle|\/terra\/v1\//)
pages.push('showcase/')
for (const {id,group,title} of cases) {
  const dir = 'showcase/'+id+'/'
  pages.push(dir)
  assert.ok(gallery.includes('data-group="'+group+'" href="/'+dir+'"'))
  assert.ok(gallery.includes('data-filter="'+group+'"'))
  const detail = read(dir+'index.html')
  assert.ok(title.every(value=>detail.includes(value)))
  if (id==='places') {
    for (const entry of ['tools','xzqh2020-03.xlsx','tianditu_places.py','fetch_tianditu_province.js'])
      assert.ok(!fs.existsSync(file(dir+entry)), 'Unexpected data tool in site: '+entry)
  }
  if (id==='places' && info.globeDatasets) {
    assert.ok(detail.includes('data-glo90="'+info.globeDatasets.glo90+'"'))
    assert.match(detail,/<canvas id="globe"/)
    assert.match(detail,/href="\/showcase\/"/)
    assert.match(detail,/img_c · EPSG:4490/)
    assert.match(detail,/terra_browser_bundle/)
    assert.match(detail,/id="snapshot"/)
    assert.doesNotMatch(detail+read(dir+'places.js'),/id="coords"|° [EN]/)
    assert.doesNotMatch(detail,/<select|<input|<iframe|data-filter=/)
    assert.ok(gallery.includes('进入地图'))
    assert.deepEqual(JSON.parse(read(dir+'hebei.json')),require('../apps/site/showcase/places/hebei.json'))
    continue
  }
  assert.ok(detail.includes('src="/assets/showcase/'+id+'.svg"'))
  assert.ok(detail.includes('href="/showcase/"'))
  assert.match(detail,/GLO-90 .*img_c · EPSG:4490/)
  assert.doesNotMatch(detail, /<iframe|<canvas|terra_browser_bundle|data-filter=|class="show-card"/)
}
assert.equal(Boolean(info.terrainDemo),terrain)
assert.equal(read('index.html').includes('href="/demo/terrain/"'),terrain)
if (terrain) {
  pages.push('demo/terrain/')
  const {base,files} = info.terrainDemo
  const html = read('demo/terrain/index.html')
  assert.equal(base,'/assets/')
  assert.ok(html.includes('data-runtime="'+base+'"'))
  assert.ok(html.includes('src="'+base+'terra_browser_bundle.js"'))
  for (const name of ['terra_browser_bundle.js','terra_worker.js','terra_sdk.wasm']) {
    const bytes = fs.readFileSync(file(base+name))
    assert.equal(sha(bytes),files[name])
    if (name.endsWith('.wasm')) assert.ok(WebAssembly.validate(bytes))
    else new Script(bytes.toString())
  }
  assert.ok(read('index.html').includes('href="/demo/terrain/#jobs"'))
}
for (const page of pages) {
  const html = read(page + 'index.html')
  assert.ok(!html.includes('__TERRA_'))
  for (const [, key] of html.matchAll(/data-i18n(?:-(?:title|aria-label|content))?="([^"]+)"/g))
    assert.ok(catalog.includes("'" + key + "': ["), 'Missing translation: ' + key)
  for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (href.startsWith('https://github.com/dadream/')) {
      assert.match(href,/^https:\/\/github\.com\/dadream\/terra-(?:sdk-public|builder)(?:\/|$)/)
      continue
    }
    if (page==='showcase/places/' && href==='http://lbs.tianditu.gov.cn/server/administrative2.html') continue
    const url = new URL(href.replaceAll('&amp;', '&'), 'https://example.invalid/' + page)
    assert.equal(url.origin, 'https://example.invalid')
    const target = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
    assert.ok(fs.statSync(file(target)).isFile(), target)
    if (url.hash && !(target === '/demo/terrain/index.html' && url.hash==='#jobs'))
      assert.ok(read(target).includes('id="' + url.hash.slice(1) + '"'),href)
    if (target.endsWith('.js')) new Script(read(target), {filename: target})
  }
}
const production = info.deployment === 'production'
if (production) {
  for (const [key, pair] of Object.entries(require('../apps/production.json')))
    assert.ok(catalog.includes("'" + key + "': " + JSON.stringify(pair)), 'Incorrect production text: ' + key)
  assert.ok(read('index.html').includes('href="/demo/planar/"'))
}
const preview = process.env.TERRA_BEIJING_REVISION
const globePage = read('demo/globe/index.html')
assert.equal(info.beijingDataset, preview ? 'bj-glo90-' + preview : undefined)
assert.equal(globePage.includes('data-beijing='), Boolean(preview))
if (preview) assert.ok(globePage.includes('data-beijing="' + info.beijingDataset + '"'))
const high = process.env.TERRA_BEIJING_128_REVISION
assert.equal(info.beijing128Dataset, high ? 'bj-glo90-' + high : undefined)
assert.equal(globePage.includes('data-beijing128='), Boolean(high))
const dual = Boolean(process.env.TERRA_GLO90_REVISION)
assert.equal(globePage.includes('src="/assets/terra_browser_bundle.js'), true)
assert.equal(Boolean(info.globeDatasets), dual)
assert.equal(globePage.includes('src="/demo/terrain/grid.js'), dual && terrain)
if (terrain) assert.ok(read('demo/terrain/index.html').includes('data-globe-demo="'+dual+'"'))
if (dual) {
  const {base,files} = info.globe128Runtime
  const expected = {glo90:'globe-'+process.env.TERRA_GLO90_REVISION, srtm:'globe-'+process.env.TERRA_SRTM_REVISION,
    blueMarble:process.env.TERRA_BLUE_MARBLE_REVISION}
  assert.deepEqual(info.globeDatasets,expected)
  for (const [name,value] of Object.entries({'globe-sdk':base,personal:terrain,glo90:expected.glo90,
    srtm:expected.srtm,'blue-marble':expected.blueMarble})) assert.ok(globePage.includes('data-'+name+'="'+value+'"'))
  assert.ok(read('services/index.html').includes('/blue-marble/revisions/'+expected.blueMarble+'/'))
  for (const name of ['terra_browser_bundle.js','terra_worker.js','terra_sdk.wasm'])
    assert.equal(sha(fs.readFileSync(file(base+name))),files[name])
  const {versionedBlue, imagery} = require('../apps/site/demo/globe')
  assert.equal(base,'/assets/')
  for (const prefix of new Set([base,'/assets/'])) {
    const self = {}
    new Script(read(prefix+'terra_browser_bundle.js')).runInNewContext({self,URL})
    const source = self.TerraWebSdk.imagery.resolveImageryProfile('blue-marble','','blue-marble','http://127.0.0.1')
    const pinned = versionedBlue(source,expected.blueMarble)
    const tile = {level:0,matrix:0,column:1,row:0}
    assert.equal(pinned.texture.crs,'EPSG:4326')
    assert.equal(pinned.maximumLevel,7)
    assert.equal(pinned.resolveTile(tile),'http://127.0.0.1/terra/v1/imagery/blue-marble/revisions/'+expected.blueMarble+'/0/1/0.jpg')
    assert.equal(pinned.urlForTile(tile),pinned.resolveTile(tile))
    assert.equal(pinned.attribution,source.attribution)
    // Exercise the actual published Viewer imagery facade and manifest
    // validation, replacing only the rendering runtime with a local recorder.
    const sdk = self.TerraWebSdk
    const scenarios = [[expected.glo90,128],['job-'+'f'.repeat(32),128],[expected.srtm,64]]
    for (const [dataset,dimension] of scenarios) {
      const root = '/terra/v1/datasets/'+dataset+'/'
      const origin = dataset.startsWith('job-') ? 'http://localhost:18769' : 'http://127.0.0.1'
      const manifest = sdk.common.validateManifest({schema:'terra.dataset-manifest',schema_version:1,
        dataset_id:dataset.startsWith('job-') ? dataset : 'globe',patch_dim:dimension,format_version:1,height_scale:1,
        transform:{kind:'cylindrical',radius:6371000,bounds:[[-180,-90],[180,90]]},
        endpoints:{root:root+'roots/{i}/{j}/{k}', detail:root+'patches/{i}/{j}/{k}'}},null,true)
      assert.equal(manifest.patchDimension,dimension)
      assert.equal(sdk.common.joinServiceUrl(origin,manifest.rootEndpoint),origin+root+'roots/{i}/{j}/{k}')
      const viewer = new sdk.viewer.TerraViewer({manifest, getView:() => ({}),destroy() {},
        switchImagerySource(texture) { manifest.texture = texture }},{mode:'globe'})
      try {
        for (const [id] of imagery) {
          if (id === 'none') continue
          const aerial = id === 'bing-aerial' || id === 'esri-world-imagery'
          let image = aerial ? sdk.viewer.createXyzImagerySource({id,projection:'EPSG:3857',tileSize:256,
            url:'/terra/v1/imagery/aerial/'+id+'/{z}/{x}/{y}',minimumLevel:id === 'bing-aerial' ? 1 : 0,maximumLevel:19})
            : sdk.imagery.resolveImageryProfile(id,'',id,origin)
          if (id === 'blue-marble') image = versionedBlue(image,expected.blueMarble)
          viewer.imagery.setSource(image)
          assert.equal(manifest.texture.id,id)
          const address = image.resolveTile({level:0,matrix:image.matrixLevelOffset,column:0,row:0})
          const url = new URL(address,origin)
          assert.equal(url.origin,origin)
          const relative = {'tianditu-img-c':'tianditu/img-c/0/0/0.jpg','tianditu-img-w':'tianditu/img-w/1/0/0.jpg',
            'blue-marble':'blue-marble/revisions/'+expected.blueMarble+'/0/0/0.jpg',
            'bing-aerial':'aerial/bing-aerial/1/0/0','esri-world-imagery':'aerial/esri-world-imagery/0/0/0'}
          assert.equal(url.pathname,'/terra/v1/imagery/'+relative[id])
        }
        viewer.imagery.setSource(false)
        assert.equal(manifest.texture.id,'none')
      } finally { viewer.destroy() }
    }
  }
}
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
  assert.equal(base,'/assets/')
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
assert.ok(read('index.html').includes('href="/demo/globe/"'))
assert.ok(!read('index.html').includes('<iframe'))
assert.equal(read('docs/quickstart/index.html').includes("resolveImageryProfile('blue-marble'"), production)
const index = JSON.parse(read('downloads/index.json'))
assert.equal(index.schema,'terra.product-downloads.v1')
assert.deepEqual(index.builder.assets.map(a=>a.kind),['builder','services','tools'])
assert.equal(index.sdk.tag,info.tag)
assert.equal(index.builder.prerelease,index.builder.tag.includes('-'))
for (const asset of [...index.sdk.assets,...index.builder.assets]) {
  assert.ok(asset.bytes>0 && downloads.includes('href="'+asset.url+'"') && downloads.includes(asset.sha256))
  if (asset.url.startsWith('/')) {
    assert.equal(asset.bytes,fs.statSync(file(asset.url)).size)
    assert.equal(sha(fs.readFileSync(file(asset.url))),asset.sha256)
  }
}
if (index.builder.base.startsWith('/') || process.env.TERRA_BUILDER_RELEASE_DIR) {
  const prefix='/downloads/builder/'+index.builder.tag+'/'
  assert.equal(index.builder.base,prefix)
  const expected = ['SHA256SUMS','manifest.json','index.html',...index.builder.assets.map(a=>a.file)]
  assert.deepEqual(fs.readdirSync(file(prefix)).sort(),expected.sort())
  assert.ok(index.builder.assets.every(a=>a.url===prefix+a.file))
  assert.ok(read('skills/index.html').includes(prefix+index.builder.prefix+'-tools.tar.gz'))
  for (const name of ['SHA256SUMS','manifest.json'])
    assert.deepEqual(fs.readFileSync(file(prefix+name)),fs.readFileSync(path.join(__dirname,'../apps/releases/builder',name)))
  execFileSync('sha256sum',['--check','--strict','SHA256SUMS'],{cwd:file(prefix)})
}
assert.ok(!fs.readdirSync(file('downloads')).some(f=>f.includes('source')))
assert.ok(!downloads.includes('source.tar') && !JSON.stringify(index).includes('source.tar'))
for (const part of ['integrate','layers','interaction']) {
  const name='skills/terra-sdk-'+part+'/SKILL.md'
  assert.equal(read(name),execFileSync('tar',['-xOzf',file(info.skills),name],{encoding:'utf8'}))
}
console.log('Static site and product downloads verified',info.tag,index.builder.tag)
