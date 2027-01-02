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
const {cases,groups,collections} = require('../apps/product/showcase_data')
pages.push('contact/')
const gallery = read('showcase/index.html')
for (const [doc,[dir]] of Object.entries(require('../apps/product/manuals').manuals)) {
  pages.push(dir)
  const page=read(dir+'index.html')
  assert.ok(page.includes('href="/docs/public/'+doc+'.md"'))
  assert.match(page,/class="manual-toc"/)
  assert.match(page,/src="\/manual\.js\?rev=/)
  assert.equal(read('docs/public/'+doc+'.md'),execFileSync('tar',['-xOzf',file(info.skills),'docs/public/'+doc+'.md'],{encoding:'utf8'}))
}
assert.match(read('docs/quickstart/index.html'),/example\.html\?sample=grid/)
assert.match(read('docs/api/index.html'),/id="相机飞行"/)
const showcases = require('../scripts/showcase').applications(info.globeDatasets?.glo90)
const revision = gallery.match(/src="\/site\.js(\?rev=[0-9a-f]{12})"/)?.[1]
assert.ok(revision,'Missing site revision')
const caseAssets = {
  skyline:['model.js','map.js','skyline.js','skyline.css','gongga.json','gaoersi.jpg'],
  'historic-cities':['atlas.json'],
  'heritage-sites':['atlas.json'],
  attractions:['atlas.json'],
  'dem-study':['model.js','study.js','study.css','profiles.json'],
  'sichuan-drive':['route.json'],
  cycling:['route.json'],
  gpx:['model.js','gpx.js','gpx.css','sample.json'],
  gorge:['gorge.js','gorge.css'],
  passes:['model.js','map.js','profile.js','passes.js','passes.css','shanhaiguan.json'],
  transect:['profile.js','transect.js','transect.css'],
  'ancient-trails':['model.js','map.js','huihang.js','huihang.css','huihang.json']
}
assert.ok(read('index.html').includes('href="/showcase/"'))
assert.equal(new Set(cases.map(c=>c.id)).size,cases.length)
const parents=new Map()
for (const {id,title,members} of collections) {
  const dir='showcase/collections/'+id+'/'
  const html=read(dir+'index.html')
  pages.push(dir)
  assert.ok(gallery.includes('href="/'+dir+'"'))
  assert.ok(gallery.includes('src="/assets/showcase/collection-'+id+'.svg'+revision+'"'))
  assert.ok(title.every(value=>html.includes(value)))
  assert.doesNotMatch(html, /<iframe|<canvas|terra_browser_bundle|\/terra\/v1\//)
  for (const member of members) {
    assert.ok(!parents.has(member.id))
    parents.set(member.id,dir)
    for (const key of Object.keys(member.stops)) {
      const href='/showcase/'+member.id+'/?'+member.param+'='+key
      assert.equal(html.includes('href="'+href+'"'),showcases.has(member.id),href)
    }
  }
}
assert.equal((gallery.match(/class="show-card"/g)||[]).length,cases.length-parents.size+collections.length)
assert.deepEqual(fs.readdirSync(file('assets/showcase')).sort(),
  [...cases.map(c=>c.id+'.svg'),...collections.map(c=>'collection-'+c.id+'.svg')].sort())
for (const id of ['long-march','chongqing','peaks','great-wall','three-gorges','terrain-story'])
  assert.ok(!fs.existsSync(file('showcase/'+id)),id)
assert.deepEqual(new Set(cases.map(c=>c.group)),new Set(Object.keys(groups)))
assert.doesNotMatch(gallery, /<iframe|<canvas|terra_browser_bundle|\/terra\/v1\//)
pages.push('showcase/')
for (const {id,group,title} of cases) {
  const dir = 'showcase/'+id+'/'
  pages.push(dir)
  const parent=parents.get(id) || 'showcase/'
  const listing=read(parent+'index.html')
  assert.ok(listing.includes('data-group="'+group+'" href="/'+dir+'"'),id)
  assert.ok(listing.includes('src="/assets/showcase/'+id+'.svg'+revision+'"'),id)
  if (parents.has(id)) assert.ok(!gallery.includes('href="/'+dir+'"'))
  assert.ok(gallery.includes('data-filter="'+group+'"'))
  const detail = read(dir+'index.html')
  assert.ok(title.every(value=>detail.includes(value)),id)
  assert.ok(detail.includes('href="/'+parent+'"'),id)
  assert.match(detail,/Bing Aerial · EPSG:3857/)
  assert.doesNotMatch(detail,/img_c|tianditu-img-c/)
  const live = showcases.has(id)
  assert.equal(detail.includes('class="case-guide"'),live,id)
  assert.ok(detail.includes('href="/docs/api/"'),id)
  if (live) {
    assert.match(detail,/viewport-fit=cover/,id)
    assert.ok(detail.includes('/showcase/shared/panels.css'+revision+'"'),id)
    assert.ok(detail.includes('/showcase/shared/camera.css'+revision+'"'),id)
    assert.ok(detail.includes('/demo/poster.css'+revision+'"'),id)
    assert.ok(detail.includes('/demo/poster.js'+revision+'"'),id)
    assert.equal(detail.split('id="make-poster"').length,2,id)
    assert.ok(detail.includes('href="/contact/?case='+id+'"'),id)
    assert.doesNotMatch(detail,/<!-- camera:/,id)
    assert.equal(detail.split('id="tools" class="camera-tools"').length,2,id)
    assert.equal(detail.split('class="camera-scene"').length,2,id)
    assert.equal(detail.split('data-action="').length,11,id)
    assert.equal(detail.split('class="camera-angle"').length,2,id)
    for (const button of ['camera-toggle','north','tilt','spin-back',id==='gorge'?'orbit':'spin'])
      assert.equal(detail.split('id="'+button+'"').length,2,id+' '+button)
    if (['taishan','sichuan-drive','cycling','gpx','ancient-trails'].includes(id)) {
      for (const ext of ['css','js']) assert.ok(detail.includes('/shared/road-panel.'+ext+revision+'"'),id)
    }
    if (['dem-study','transect'].includes(id))
      assert.ok(detail.includes('/shared/section-panel.js'+revision+'"'),id)
    assert.ok(detail.includes('data-glo90="'+info.globeDatasets.glo90+'"'),id)
    assert.ok(detail.includes('data-sdk-version="'+manifest.sdk_version+'"'),id)
    assert.ok(detail.includes('data-sdk-release="'+manifest.web_release_id+'"'),id)
    const scripts = [...detail.matchAll(/<script src="([^"]+)"/g)].map(m=>new URL(m[1],'https://example.invalid/'+dir).href)
    assert.equal(scripts[0],'https://example.invalid/showcase/shared/startup.js'+revision,id)
    assert.equal(scripts[1],'https://example.invalid/showcase/shared/camera.js'+revision,id)
    const loaders = scripts.filter(url=>url.includes('terra_browser_bundle.js') || url.includes('/shared/globe.js'))
    assert.deepEqual(loaders,[
      'https://example.invalid'+info.globe128Runtime.base+'terra_browser_bundle.js'+revision,
      'https://example.invalid/showcase/shared/globe.js'+revision
    ],id)
  } else assert.doesNotMatch(detail,/data-sdk-version|data-sdk-release|shared\/globe\.js/)
  if (Object.hasOwn(caseAssets,id)) {
    const card = listing.split('href="/'+dir+'"')[1].split('</a>')[0]
    assert.equal(card.includes('进入地图'),live)
    assert.equal(card.includes('方案预览'),!live)
    const assets = caseAssets[id]
    assert.deepEqual(fs.readdirSync(file(dir)).sort(),['index.html',...(live ? assets : [])].sort())
    if (live) {
      assert.match(detail,/<canvas id="globe"/)
      assert.doesNotMatch(detail,/REVISION|<iframe|data-filter=|data-fixture/)
      for (const asset of assets) {
        if (asset.endsWith('.json'))
          assert.deepEqual(JSON.parse(read(dir+asset)),require('../apps/site/'+dir+asset))
        else assert.ok(detail.includes('./'+asset+revision+'"'))
      }
      if (id==='skyline') {
        const {stations,peaks}=JSON.parse(read(dir+'gongga.json'))
        assert.deepEqual(stations.map(s=>[s.id,s.peaks.length]),[['gaoersi',6],['yaha',3]])
        assert.ok(peaks.every(p=>Number.isFinite(p.altitude)))
        assert.ok(detail.includes('./gongga.json'))
        const photo=detail.match(/<img\b[^>]*\bid="photo"[^>]*>/)?.[0]
        assert.ok(photo?.includes('data-src="./gaoersi.jpg'+revision+'"'))
        assert.doesNotMatch(photo,/\ssrc=/,'Load the photograph only when comparison is requested')
        assert.deepEqual(fs.readFileSync(file(dir+'gaoersi.jpg')),
          fs.readFileSync(path.join(__dirname,'../apps/site',dir,'gaoersi.jpg')))
        for (const control of ['ridge','bearing','lenses','compare','blend','mix','reading','toggle-analysis']) assert.ok(detail.includes('id="'+control+'"'),control)
      }
      if (id==='ancient-trails') for (const script of ['profile','stroke'])
        assert.ok(detail.includes('../taishan/'+script+'.js'+revision+'"'))
      if (id==='passes') assert.ok(detail.includes('../taishan/stroke.js'+revision+'"'))
      if (assets.includes('route.json')) {
        for (const file of ['road.css','road-model.js','road-map.js','road.js'])
          assert.ok(detail.includes('/showcase/shared/'+file+revision+'"'),id+' '+file)
      }
      if (assets.includes('atlas.json')) {
        for (const file of ['hebei.css','hebei_model.js','hebei_map.js','hebei.js'])
          assert.ok(detail.includes('/showcase/shared/'+file+revision+'"') ||
            detail.includes('../shared/'+file+revision+'"'),id+' '+file)
      }
      if (id==='dem-study') for (const file of ['map.js','passes.css'])
        assert.ok(detail.includes('../passes/'+file+revision+'"'))
      if (id==='gorge') assert.match(detail,/href="\/showcase\/transect\/"/)
      continue
    }
  }
  if (id==='places') {
    assert.deepEqual(fs.readdirSync(file(dir)).sort(),
      live ? ['hebei.json','index.html','places.css','places.js','spatial.js'] : ['index.html'])
    if (live) assert.deepEqual(fs.readdirSync(file('showcase/shared')).sort(),[
      'globe.js','kdtree.js','panels.css','camera.css','camera.js','scenes.js','startup.js','hebei.css','hebei_model.js','hebei_map.js','hebei.js',
      'road.css','road-model.js','road-map.js','road.js','road-panel.js','road-panel.css','section-panel.js'].sort())
    else assert.ok(!fs.existsSync(file('showcase/shared/kdtree.js')))
  }
  if (id==='taishan') {
    const card = listing.split('href="/'+dir+'"')[1].split('</a>')[0]
    assert.equal(card.includes('进入地图'),live)
    assert.deepEqual(fs.readdirSync(file(dir)).sort(),
      (live ? ['index.html','taishan.js','profile.js','stroke.js','imagery.js','taishan.css','route.js','trails.js','trails.json',
        'landmarks.js','landmarks.json'] : ['index.html']).sort())
    if (live) {
      assert.deepEqual(JSON.parse(read(dir+'trails.json')),require('../apps/site/showcase/taishan/trails.json'))
      assert.deepEqual(JSON.parse(read(dir+'landmarks.json')),require('../apps/site/showcase/taishan/landmarks.json'))
      assert.match(detail,/\.\/landmarks\.js\?rev=/)
      assert.match(detail,/<canvas id="globe"/)
      assert.doesNotMatch(detail,/data-fixture|<iframe/)
      continue
    }
  }
  if (id==='places' && live) {
    const scripts = [...detail.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1])
    assert.deepEqual(scripts.slice(-4),[
      '/showcase/shared/globe.js','/showcase/shared/kdtree.js','./spatial.js','./places.js'
    ].map(src=>src+revision))
    assert.match(detail,/<canvas id="globe"/)
    assert.match(detail,/href="\/showcase\/"/)
    assert.match(detail,/id="snapshot"/)
    assert.doesNotMatch(detail+read(dir+'places.js'),/id="coords"|° [EN]/)
    assert.doesNotMatch(detail,/<select|<input|<iframe|data-filter=/)
    assert.ok(gallery.includes('进入地图'))
    assert.deepEqual(JSON.parse(read(dir+'hebei.json')),require('../apps/site/showcase/places/hebei.json'))
    continue
  }
  assert.ok(detail.includes('src="/assets/showcase/'+id+'.svg'+revision+'"'))
  assert.match(detail,/GLO-90 .*Bing Aerial · EPSG:3857/)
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
    if (page==='contact/' && href==='mailto:mebanche@qq.com') continue
    if (href.startsWith('https://github.com/dadream/')) {
      assert.match(href,/^https:\/\/github\.com\/dadream\/terra-(?:sdk-public|builder)(?:\/|$)/)
      continue
    }
    if (page==='showcase/taishan/' && ([
      'http://lbs.tianditu.gov.cn/server/search2.html',
      'https://www.openstreetmap.org/copyright',
      'https://tsgw.taian.gov.cn/picture/0/92634d383ad0477bbb2cf0a7ead9fd07.jpg',
      'https://tubudili.com/zh/taishan-hongmen-yuhuangding/',
      'https://tubudili.com/zh/trails/'
    ].includes(href) || /^https:\/\/tsgw\.taian\.gov\.cn\/art\/\d{4}\/\d+\/\d+\/art_\d+_\d+\.html$/.test(href))) continue
    if (page==='showcase/skyline/' && [
      'https://www.dili360.com/cng/article/p5350c3d7e155837.htm',
      'https://www.dili360.com/cng/article/p5350c3d90dd0689.htm',
      'https://www.forestry.gov.cn/c/www/lcdt/529413.jhtml'
    ].includes(href)) continue
    if (page==='showcase/places/' && href==='http://lbs.tianditu.gov.cn/server/administrative2.html') continue
    if (['showcase/historic-cities/','showcase/heritage-sites/','showcase/attractions/'].includes(page) &&
        href==='http://lbs.tianditu.gov.cn/server/search2.html') continue
    if (page==='showcase/passes/' && [
      'https://zhuanti.mct.gov.cn/csxz2022/hebei/detail_g7yU_707/4396.html',
      'https://www.xiongan.gov.cn/2024-10/14/c_1212405062.htm',
      'https://wenwu.hebei.gov.cn/system/2024/05/30/030291598.shtml',
      'http://lbs.tianditu.gov.cn/server/search2.html'
    ].includes(href)) continue
    if (page==='showcase/ancient-trails/' && [
      'https://tubudili.com/zh/huihang-trail/',
      'https://www.cnjx.gov.cn/Content/show/1121214.html',
      'https://www.cnjx.gov.cn/OpennessContent/show/2726792.html',
      'https://qlf.lanews.com.cn/contenet/2012-05/10/content_5012877.htm',
      'http://lbs.tianditu.gov.cn/server/search2.html'
    ].includes(href)) continue
    if (['showcase/gorge/','showcase/transect/'].includes(page) &&
        href==='https://www.wikidata.org/wiki/Q1460797') continue
    const url = new URL(href.replaceAll('&amp;', '&'), 'https://example.invalid/' + page)
    assert.equal(url.origin, 'https://example.invalid')
    const target = url.pathname + (url.pathname.endsWith('/') ? 'index.html' : '')
    assert.ok(fs.statSync(file(target)).isFile(), target)
    if (url.hash && !(target === '/demo/terrain/index.html' && url.hash==='#jobs'))
      assert.ok(read(target).includes('id="' + decodeURIComponent(url.hash.slice(1)) + '"'),href)
    if (target.endsWith('.js')) new Script(read(target), {filename: target})
  }
}
const production = info.deployment === 'production'
const nzEnabled = production && process.env.TERRA_NZ_PLANAR === '1'
const cities = ['wellington', 'queenstown']
assert.deepEqual(info.planarCities, nzEnabled ? cities : undefined)
for (const page of ['index.html', 'services/index.html']) {
  for (const city of cities) {
    assert.equal(read(page).includes('href="/demo/planar/?city=' + city + '"'), nzEnabled, page + ' ' + city)
  }
}
const planarPage = read('demo/planar/index.html')
const citiesScript = planarPage.indexOf('src="/demo/planar.js?rev=')
assert.equal(citiesScript >= 0, nzEnabled)
assert.ok(!read('demo/globe/index.html').includes('src="/demo/planar.js'))
if (nzEnabled) {
  assert.ok(citiesScript < planarPage.indexOf('src="/demo/app.js'))
  new Script(read('demo/planar.js'))
}
if (production) {
  for (const [key, pair] of Object.entries(require('../apps/production.json')))
    assert.ok(catalog.includes("'" + key + "': " + JSON.stringify(pair)), 'Incorrect production text: ' + key)
  assert.ok(read('index.html').includes('href="/demo/planar/"'))
}
const preview = process.env.TERRA_BEIJING_REVISION
const globePage = read('demo/globe/index.html')
assert.match(globePage,/id="make-poster"/)
assert.ok(globePage.includes('/demo/poster.js'+revision+'"'))
assert.ok(globePage.includes('/demo/poster.css'+revision+'"'))
assert.doesNotMatch(read('demo/planar/index.html'),/make-poster|demo\/poster/)
for (const part of ['capture','compose','qr']) assert.ok(read('demo/poster/'+part+'.js').includes('export function'))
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
assert.equal(index.sdk.url,'/docs/manual/release-notes/')
assert.ok(read('products/sdk/index.html').includes('href="'+index.sdk.url+'"'))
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
