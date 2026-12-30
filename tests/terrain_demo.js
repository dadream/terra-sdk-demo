'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {Script} = require('node:vm')
const {setImmediate:tick} = require('node:timers/promises')
const grid = require('../apps/site/demo/terrain/grid')
const preview = require('../apps/site/demo/terrain/preview')
const read = file => readFileSync(join(__dirname,'../apps/site/demo/terrain',file),'utf8')
const html = read('index.html')
const tiles = ['N39E115','N39E116','N40E115','N40E116','N85E012','N31E121']
const datasetId = 'job-'+'6'.repeat(32)
const manifestPath = '/terra/v1/datasets/'+datasetId+'/manifest'

test('canonical SW corner, date line, polar and keyboard coordinate search',() => {
  assert.equal(grid.tile(-.001,-.001),'S01W001')
  assert.equal(grid.tile(180,90),'N89W180')
  assert.equal(grid.tile(-180,-90),'S90W180')
  assert.equal(grid.tile(10,-90.01),null)
  assert.equal(grid.locate('116.4， 39.9'),'N39E116')
  assert.equal(grid.locate(' n39 e116 '),'N39E116')
  assert.equal(grid.locate('-179.5 -24.9'),'S25W180')
  for (const raw of ['S00W001','N90W180','N39E180','N39W000','100,91','181 0','N39E115foo'])
    assert.equal(grid.locate(raw),null)
  for (let lon=-180; lon<180; lon+=1) {
    for (let lat=-90; lat<90; lat+=1) {
      assert.deepEqual(grid.corner(grid.tile(lon,lat)),[lon,lat])
    }
  }
})

test('box excludes edge-only neighbours, wraps both ways and rejects extra tiles atomically', () => {
  assert.deepEqual(grid.box([117,41],[115,39]),tiles.slice(0,4))
  assert.deepEqual(grid.box([179,65],[181,66]),['N65E179','N65W180'])
  assert.deepEqual(grid.box([-179.2,65.7],[-180.2,65]),['N65E179','N65W180'])
  assert.deepEqual(grid.box([1,90],[2,90]),['N89E001'])
  assert.deepEqual(grid.box([1,-92],[2,-91]),[])
  assert.equal(grid.box([0,0],[2.01,2]),null)
  assert.equal(grid.box([-180,-90],[180,90]),null)
})

test('preview accepts only the assigned private manifest and centers across the antimeridian', () => {
  assert.equal(preview.manifestPath({datasetId,manifestPath}),manifestPath)
  for (const path of [manifestPath+'/..','//other.invalid/path','/terra/v1/datasets/globe/manifest']) {
    assert.throws(() => preview.manifestPath({datasetId,manifestPath:path}))
  }
  const target = preview.globeView(['N65E179','N65W180'],grid).target
  assert.equal(target.longitudeDegrees,-180)
  assert.equal(target.latitudeDegrees,65.5)
  const sparse = preview.globeView(['N39E116','N31E121'],grid).target
  assert.equal(sparse.longitudeDegrees,116.5)
  assert.equal(sparse.latitudeDegrees,39.5)
})

const node = () => ({
  value:'',children:[],textContent:'',open:false,
  append(...items) { this.children.push(...items) },
  replaceChildren(...items) { this.children = items },
  reset() { for (const input of Object.values(this.elements)) input.value = '' },
  showModal() { this.open = true }, close() { this.open = false; this.onclose?.() },
  click() { return this.onclick?.() }, setAttribute() {}, addEventListener() {}, scrollIntoView() {},
  getBoundingClientRect() { return {width:820,height:640} }
})
const controls = () => Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id]) => [id,node()]))
const text = el => [el.textContent,...el.children.map(text)].join(' ')

test('private viewer loads all assets from staged runtime, uses default planar relief and tears down', async () => {
  const el = controls(), options = []
  let destroyed = 0, bindings = 0, focused
  const mock = {viewer:{
    TerraViewer:{async create(settings) {
      options.push(settings)
      return {on() {},off() {},camera:{setView(view) { focused = view.target }},getSceneState:() => ({coverage:{available:true}}),async destroy() { destroyed++ }}
    }},
    bindInteraction() { bindings++; return {destroy() { bindings-- }} }
  }}
  const source = new Script(read('preview.js')+'\nTerraPreview.create(grid)')
  const viewer = source.runInNewContext({window:{TerraWebSdk:mock},grid,location:{origin:'https://test.invalid'},
    document:{getElementById:id => el[id],createElement:node,body:{dataset:{runtime:'/assets/preview-test/'}}},
    ResizeObserver:class { observe() {} disconnect() {} }})
  for (const mode of ['globe','planar']) {
    await viewer.open({mode},{tileIds:tiles.slice(0,4),datasetId,manifestPath})
    const next = options.at(-1)
    assert.equal(next.mode,mode)
    assert.equal(next.cacheMode,'no-store')
    assert.equal(next.manifestPath,manifestPath)
    assert.equal(next.serviceOrigin,'https://test.invalid')
    assert.equal(next.workerUrl,'/assets/preview-test/terra_worker.js')
    assert.equal(next.wasmUrl,'/assets/preview-test/terra_sdk.wasm')
    assert.equal(next.imagery,mode === 'globe' ? false : undefined)
    assert.equal(bindings,1)
    assert.equal(el.preview.open,true)
    if (mode === 'globe') {
      el['preview-tiles'].children.at(-1).click()
      assert.equal(focused.longitudeDegrees,116.5)
      assert.equal(focused.latitudeDegrees,40.5)
    } else assert.equal(el['preview-tiles'].hidden,true)
    viewer.close()
    assert.equal(el.preview.open,false)
    assert.equal(bindings,0)
  }
  const creating = viewer.open({mode:'globe'},{tileIds:[tiles[0]],datasetId,manifestPath})
  viewer.close()
  await creating
  assert.equal(destroyed,3)
})

async function page({browser=true,server=true,i18n}={}) {
  const el = controls(), requests = [], listeners = {}
  const fields = Object.fromEntries(['username','password','email','phone'].map(key => [key,node()]))
  delete el.credentials
  el['auth-form'].content = {cloneNode() {
    el.credentials = {...node(),elements:fields}
    return el.credentials
  }}
  const radio = {...node(),value:'globe'}
  const document = {body:{dataset:{}},getElementById:id => el[id], createElement:node, querySelector:() => radio,
    querySelectorAll:key => key === 'input[name=mode]' ? [radio] : [], addEventListener() {}}
  let events, selected, job, retry = true
  const timers = new Set()
  async function fetch(url,options) {
    assert.ok(url.startsWith('/api/terrain/v1/'))
    assert.equal(options.cache,'no-store')
    assert.equal(options.credentials,'same-origin')
    assert.equal(options.mode,'same-origin')
    assert.equal(options.referrerPolicy,'same-origin')
    const path = url.slice('/api/terrain/v1'.length).split('?')[0]
    const data = options.body && JSON.parse(options.body)
    requests.push({path,data,options})
    if (options.method !== 'GET') {
      assert.equal(options.headers['X-Terra-Request'],'1')
      assert.equal(options.headers['Content-Type'],'application/json')
    }
    const reply = body => ({ok:true,json:async () => body})
    switch (path) {
      case '/catalog': return reply({tiles,catalogVersion:'v1',secure:server})
      case '/me': return reply({user:null})
      case '/tiles': {
        const ids = new URL(url,'https://test.invalid').searchParams.get('ids').split(',')
        return reply({tiles:ids.map(id=>({id,bytes:2048,lastModified:'2026-01-01'})),bytes:ids.length*2048,parts:ids.includes('N31E121') ? ids.map(id=>[id]) : [ids]})
      }
      case '/users':
      case '/session': return reply({user:{username:data.username,id:'actor'}})
      case '/selections': return reply({selectionId:'select-1'})
      case '/jobs':
        if (options.method === 'GET') return reply({jobs:job?[job]:[],total:job?1:0})
        if (retry) { retry = false; throw Error('lost response') }
        job = {id:'task-1',mode:data.mode,tileIds:selected,status:'queued',ahead:3,parts:[],createdAt:new Date().toISOString()}
        return reply({job})
      default: throw Error(path)
    }
  }
  const source = new Script(read('jobs.js')+'\n'+read('app.js'))
  source.runInNewContext({document,fetch,crypto,AbortController,URLSearchParams,
    setTimeout(fn) { timers.add(fn); return fn }, clearTimeout(id) { timers.delete(id) },
    window:{isSecureContext:browser,TerraSiteI18n:i18n,addEventListener(name,listener) { listeners[name]=listener }},
    TerraGrid:{...grid,create(value) { events=value; return {setSelection(ids) { selected=ids }, setCatalog() {}} }},
    TerraPreview:{create:() => ({close() {}})}})
  await tick()
  return {el,requests,events,radio,fields,listeners,timers}
}

test('both security checks are required before instantiating a password form or reading identity', async () => {
  for (const setup of [{server:false},{browser:false}]) {
    const {el,requests,events} = await page(setup)
    events.select([tiles[0]],true)
    await tick()
    el.login.click()
    assert.equal(el.secure.hidden,false)
    assert.equal(el.online.hidden,true)
    assert.equal(el.login.hidden,true)
    assert.equal(el['job-help'].hidden,true)
    assert.match(el['access-status'].textContent,/只读/)
    assert.equal(el.auth.open,false)
    assert.equal(el.credentials,undefined)
    assert.equal(el.txt.disabled,false)
    assert.equal(el.submit.disabled,true)
    assert.deepEqual(requests.map(row=>row.path),['/catalog','/tiles'])
  }
})

test('changing language preserves the selected tiles and the secure sign-in gate',async () => {
  const i18n = {language:'en'}
  const {el,events,requests,listeners} = await page({i18n})
  assert.equal(el.online.hidden,false)
  assert.equal(el.login.hidden,false)
  assert.equal(el['access-status'].textContent,'Sign in to build')
  events.select([tiles[0]],true)
  await tick()
  assert.equal(el.submit.textContent,'Sign in and submit')
  const before = requests.length
  i18n.language = 'zh-CN'
  listeners['terra-language-change']()
  assert.equal(el.submit.textContent,'登录并提交')
  assert.equal(el.count.textContent,'1 / 4')
  assert.equal(requests.length,before)
})

test('guest selection survives signup, optional contact omitted, retry reuses job key, logout clears private data and timers', async () => {
  const {el,requests,events,radio,fields,timers} = await page()
  events.select(tiles.slice(0,4),false)
  await tick()
  events.select([tiles[4]],true)
  events.select(['N42W080'],false)
  assert.equal(el.count.textContent,'4 / 4')
  assert.equal(requests.filter(r=>r.path === '/tiles').length,1)
  radio.value='planar'
  radio.onchange()
  el.submit.click()
  assert.equal(el.auth.open,true)
  fields.username.value='测试'
  const submit = () => el.credentials.onsubmit({preventDefault() {}})
  await submit()
  assert.ok(!requests.some(r=>r.path === '/session'))
  el.switch.click()
  fields.password.value='abcdefabcdef'
  await submit()
  await tick()
  assert.equal(el.review.open,true)
  assert.equal(el.auth.open,false)
  assert.match(el['review-detail'].textContent,/平面.*64/)
  assert.deepEqual(requests.find(row=>row.path === '/users').data,{username:'测试',password:'abcdefabcdef'})
  assert.equal(requests.filter(r=>r.path === '/selections').length,0)
  await el.confirm.click()
  assert.equal(el.review.open,true)
  await el.confirm.click()
  await tick()
  assert.equal(el.review.open,false)
  const submitted = requests.filter(r=>r.path === '/jobs' && r.options.method === 'POST')
  assert.equal(requests.filter(r=>r.path === '/selections').length,1)
  assert.equal(submitted.length,2)
  assert.deepEqual(submitted[0].data,{selectionId:'select-1',mode:'planar'})
  const keys = submitted.map(row=>row.options.headers['Idempotency-Key'])
  assert.match(keys[0],/^[0-9a-f-]{36}$/)
  assert.equal(keys[0],keys[1])
  assert.match(text(el.list),/前方 3 个任务/)
  assert.equal(timers.size,1)
  await el.logout.click()
  assert.doesNotMatch(text(el.list),/task-1/)
  assert.equal(el.username.textContent,'')
  assert.equal(requests.at(-1).options.method,'DELETE')
  assert.equal(timers.size,0)
})

test('planar latitude restriction preserves full selection and manifest downloads', async () => {
  const {events,el,radio} = await page()
  events.select([tiles[4]],true)
  await tick()
  radio.value='planar'
  radio.onchange()
  assert.equal(el.submit.disabled,true)
  assert.equal(el.zip.disabled,false)
  radio.value='globe'
  radio.onchange()
  assert.equal(el.submit.disabled,false)
  assert.equal(el.count.textContent,'1 / 4')
})

test('private task publishes a partition, polls startup, verifies before viewing and revokes without removing ZIP', async () => {
  const el = controls(), calls = [], scheduled = new Set()
  const part = {tileIds:tiles.slice(0,4),publicationStatus:'sleeping',publicationId:'p1'}
  const job = {id:'id1',tileIds:part.tileIds,mode:'globe',status:'succeeded',artifactStatus:'ready',
    parts:[part],createdAt:new Date().toISOString(),bytes:3000}
  let viewed
  function element(type,content) { return {...node(),type,textContent:content || ''} }
  function button(content,onclick) { return {...element('button',content),onclick} }
  const request = async (path,method,data) => {
    calls.push({path,method,data})
    if (path.startsWith('/jobs?')) return {jobs:[job],total:1}
    if (method === 'POST') part.publicationStatus='starting'
    if (method === 'DELETE') part.publicationStatus='revoked'
    return {job}
  }
  const source = new Script(read('jobs.js')+'\nterrainJobs(params)')
  const jobs = source.runInNewContext({
    params:{$:id=>el[id],api:'/prefix',request,button,element,bytes:n=>n+'B',
      preview:{close() {},open(job,part) { viewed=part }}},
    AbortController,document:{addEventListener() {}},window:{confirm:()=>true},
    setTimeout(f) { scheduled.add(f); return f }, clearTimeout(f) { scheduled.delete(f) }
  })
  const find = (label,target=el.list) => target.textContent.startsWith(label) ? target :
    target.children.map(child=>find(label,child)).find(Boolean)
  jobs.identify({id:'actor'})
  await tick()
  assert.equal(find('↓ 下载').href,'/prefix/jobs/id1/download')
  await find('加载预览').click()
  assert.equal(calls.at(-2).path,'/jobs/id1/publications')
  assert.equal(calls.at(-2).data.part,0)
  assert.equal(calls.at(-2).data.expectedPublicationId,'p1')
  assert.equal(scheduled.size,1)
  part.publicationStatus='ready'
  await [...scheduled][0]()
  assert.equal(scheduled.size,0)
  await find('查看地形').click()
  assert.equal(calls.at(-2).path,'/jobs/id1')
  assert.equal(viewed,part)
  await find('撤销').click()
  assert.equal(calls.at(-2).path,'/publications/p1')
  assert.equal(calls.at(-2).method,'DELETE')
  assert.ok(find('重新启用预览'))
  assert.ok(find('↓ 下载'))
  assert.equal(scheduled.size,0)
})

test('disjoint regions stay in one globe library and split for planar output after password login', async () => {
  assert.ok(html.includes('<meta name="referrer" content="same-origin">'))
  const {el,events,requests,fields,radio} = await page()
  events.select(['N39E116','N31E121'],false)
  await tick()
  assert.match(el.summary.textContent,/1 个地形库/)
  el.submit.click()
  fields.username.value = '已有账号'
  fields.password.value = 'aaaaaaaaaaaa'
  await el.credentials.onsubmit({preventDefault() {}})
  assert.ok(requests.find(row => row.path === '/session' && row.options.method === 'POST'))
  assert.equal(el.review.open,true)
  assert.match(el['review-detail'].textContent,/分区 1 · N39E116 \/ N31E121/)
  el.review.close()
  radio.value='planar'
  radio.onchange()
  assert.match(el.summary.textContent,/2 个地形库/)
  el.submit.click()
  assert.match(el['review-detail'].textContent,/分区 2 · N31E121/)
})

test('only spherical jobs link to the shared Globe when the dataset switcher is enabled',async () => {
  const el = controls()
  const job = {id:'6'.repeat(32),tileIds:tiles.slice(0,1),mode:'globe',status:'succeeded',
    artifactStatus:'ready',parts:[{tileIds:tiles.slice(0,1),publicationStatus:'ready'}],
    createdAt:new Date().toISOString(),bytes:3000}
  const source = new Script(read('jobs.js')+'\nterrainJobs(params)')
  const element = (type,content) => ({...node(),type,textContent:content || ''})
  const jobs = source.runInNewContext({
    params:{$:id=>el[id],api:'/prefix',globeDemo:true,request:async () => ({jobs:[job],total:1}),
      button:label=>element('button',label),element,bytes:n=>n+'B',preview:{close() {}}},
    AbortController,document:{addEventListener() {}},setTimeout,clearTimeout
  })
  const find = (label,target=el.list) => target.textContent.startsWith(label) ? target :
    target.children.map(child=>find(label,child)).find(Boolean)
  jobs.identify({id:'actor'})
  await tick()
  const href = '/demo/globe/?terrain=mine&job='+job.id+'&part=0&imagery=none'
  assert.equal(find('查看地形').href,href)
  job.parts[0].publicationStatus='sleeping'
  await jobs.refresh()
  assert.equal(find('查看地形').href,href)
  job.parts[0].publicationStatus='revoked'
  await jobs.refresh()
  assert.equal(find('查看地形'),undefined)
  assert.ok(find('重新启用预览'))
  job.mode='planar'
  job.parts[0].publicationStatus='ready'
  await jobs.refresh()
  assert.equal(find('查看地形').type,'button')
})

test('a link is exchanged in a secure POST then leaves no fragment, account or task requests',async () => {
  const token = '9'.repeat(64), pub = datasetId.slice(4)
  const part = {publicationStatus:'ready', publicationId:pub, datasetId, manifestPath, tileIds:[tiles[0]]}
  for (const mode of ['globe','planar','http','expired']) {
    const el = controls(), calls = [], listeners = {}, timers = new Set()
    const location = {hash:'#share='+token,pathname:'/demo/terrain/',replace(url) { this.target = url }}
    const window = {isSecureContext:mode !== 'http',location,
      history:{replaceState(_,title,path) { location.hash=''; location.target=path }},
      addEventListener:(event,handler)=>{ listeners[event]=handler }}
    const document = {getElementById:id=>el[id],querySelector:node,body:{dataset:{globeDemo:'true'}}, addEventListener() {}}
    const TerraPreview = {create:()=>({close() {},open(meta,result) { calls.push({meta,result}) }})}
    el.preview.querySelector = node
    const fetch = async (path,options) => {
      calls.push({path,options})
      assert.equal(location.hash,'')
      return {ok:mode !== 'expired',status:mode === 'expired' ? 404 : 200,json:async () =>
        ({mode,part,expiresAt:new Date(Date.now()+3600000).toISOString()})}
    }
    const script = new Script(read('app.js'))
    await script.runInNewContext({window,document,fetch,URLSearchParams,AbortController,TerraPreview,TerraGrid:grid,
      setTimeout(fn) { timers.add(fn); return fn },clearTimeout(fn) { timers.delete(fn) }})
    assert.equal(location.hash,'')
    assert.equal(location.target.includes(token),false)
    if (mode === 'http') assert.equal(calls.length,0)
    else {
      assert.equal(calls[0].path,'/api/terrain/v1/shares/session')
      assert.equal(calls[0].options.method,'POST')
      assert.equal(JSON.parse(calls[0].options.body).token,token)
      assert.equal(calls.length,mode === 'planar' ? 2 : 1)
    }
    if (mode === 'globe') assert.equal(location.target,'/demo/globe/?terrain=shared&view='+pub+'&imagery=none')
    else if (mode === 'planar') {
      assert.equal(calls[1].meta.shared,true)
      assert.equal(calls[1].result,part)
      assert.equal(location.target,'/demo/terrain/?shared='+pub)
    } else assert.match(el['shared-status'].textContent,/失效/)
    listeners.pagehide()
    assert.equal(timers.size,0)
  }
})
