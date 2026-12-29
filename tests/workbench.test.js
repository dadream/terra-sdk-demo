'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {Script} = require('node:vm')
const {setImmediate:tick} = require('node:timers/promises')
const read = name => readFileSync(join(__dirname,'../apps/site/demo/terrain',name),'utf8')
const source = new Script(read('jobs.js')+'\n'+read('app.js'))
const grid = require('../apps/site/demo/terrain/grid')
const tiles = ['N39E116','N40E116']
const node = () => ({
  textContent:'', children:[], value:'',
  append(...items) { this.children.push(...items) },
  setAttribute(k,v) { this[k] = v },
  replaceChildren(...items) { this.children = items },
  showModal() { this.open = true },
  close() { this.open = false; this.onclose?.() },
  scrollIntoView() { this.scrolled = true }
})
const find = (el, prefix) => el.textContent.startsWith(prefix) ? el :
  el.children.map(child=>find(child,prefix)).find(Boolean)
const base = {id:'job1',mode:'planar',tileIds:tiles,createdAt:'2026-12-01T00:00:00Z',
  parts:[{tileIds:tiles,publicationStatus:'ready',publicationId:'pub1'}]}

async function workspace(job,{secure=true,guest=false}={}) {
  const el = Object.fromEntries([...read('index.html').matchAll(/\bid="([^"]+)"/g)].map(([,id]) => [id,node()]))
  const radios = ['globe','planar'].map(value => ({value,checked:value==='globe'}))
  delete el.credentials
  el['auth-form'].content = {cloneNode() {
    el.credentials = {elements:{username:node(),password:node()},reset() {}}
    return el.credentials
  }}
  const document = {body:{dataset:{}},addEventListener() {},getElementById:id=>el[id],createElement:node,
    querySelector:()=>radios.find(r=>r.checked),querySelectorAll:key=>key==='input[name=mode]' ? radios : []}
  const user = {id:'owner',username:'owner'}, calls = [], map = {
    setCatalog() {}, setSelection(ids) { this.ids = [...ids] }, focus(id) { this.focused = id }
  }
  const fetch = async (url,{method}) => {
    const path = url.slice('/api/terrain/v1'.length).split('?')[0]
    calls.push(method+' '+path)
    const reply = data => ({ok:true,json:async()=>data})
    switch (path) {
      case '/catalog':return reply({catalogVersion:'rev',tiles,secure})
      case '/me':return reply({user:guest ? null : user})
      case '/session':return reply({user})
      case '/jobs':return reply({jobs:[job],total:1})
      case '/tiles':return reply({parts:[tiles],tiles:[],bytes:42})
      case '/jobs/job1/retry':return {ok:false,status:409,json:async()=>({error:{message:'目录已更新，请重新选择'}})}
      default:throw Error('Unexpected '+path)
    }
  }
  let time = Date.parse('2026-12-01T12:00:00Z')
  const timers = new Set()
  function advance(ms) {
    time += ms
    for (const task of [...timers]) if (task.deadline <= time) {
      timers.delete(task)
      task.fn()
    }
  }
  source.runInNewContext({window:{isSecureContext:true,location:{hash:'#jobs'},addEventListener() {},confirm:()=>true},
    document,fetch,AbortController,URLSearchParams,TerraGrid:{...grid,create:()=>map},
    TerraPreview:{create:()=>({close() {}})},Date:class extends Date { static now() {return time} },
    setTimeout(fn,ms) { const task = {fn,deadline:time+ms}; timers.add(task);return task },
    clearTimeout(task) { timers.delete(task) }})
  await tick()
  return {el,radios,map,calls,timers,advance}
}

test('direct task entry keeps HTTP read-only and returns to the task list after secure sign-in',async()=>{
  const http = await workspace(base,{secure:false})
  assert.equal(http.el['task-login'].hidden,true)
  assert.equal(http.el.submit.hidden,true)
  assert.equal(http.el.credentials,undefined)
  assert.deepEqual(http.calls,['GET /catalog'])
  const {el} = await workspace({...base,status:'building'},{guest:true})
  assert.equal(el['task-login'].hidden,false)
  el['task-login'].onclick()
  el.credentials.elements.username.value = 'owner'
  el.credentials.elements.password.value = 'correct-passphrase'
  await el.credentials.onsubmit({preventDefault() {}})
  await tick()
  assert.equal(el.jobs.scrolled,true)
  assert.equal(el['task-gate'].hidden,true)
  const steps = el.list.children[0].children.find(child=>child['aria-label']==='生产进度')
  assert.equal(steps.children.find(child=>child['aria-current']==='step').textContent,'构建中')
})

test('retry respects server conflict and loading an old selection only fetches current metadata',async()=>{
  const {el,calls,map,radios} = await workspace({...base,status:'failed',error:'源数据版本已更新'})
  assert.ok(find(el.list,'源数据版本已更新'))
  await find(el.list,'重新排队').onclick()
  assert.match(el['job-status'].textContent,/目录已更新/)
  const reuse = find(el.list,'载入选区')
  reuse.onclick()
  await tick()
  assert.deepEqual(map.ids,tiles)
  assert.equal(map.focused,tiles[0])
  assert.equal(radios[1].checked,true)
  assert.equal(el['new-job'].scrolled,true)
  assert.deepEqual(calls.slice(-2),['GET /jobs','GET /tiles'])
  assert.ok(!calls.includes('POST /jobs'))
  await el.logout.onclick()
  reuse.onclick()
  assert.deepEqual(map.ids,[])
  assert.equal(el['job-count'].textContent,'')
})

test('self-host link is public, expiry and share controls update locally without extra requests',async()=>{
  const job = {...base,status:'succeeded',artifactStatus:'ready',bytes:2048,expiresAt:'2026-12-01T14:00:00Z',
    parts:[{...base.parts[0],shareExpiresAt:'2026-12-01T12:30:00Z'}]}
  const {el,timers,calls,advance} = await workspace(job)
  assert.equal(find(el.list,'自托管指南').href,'/docs/self-host/')
  assert.equal(find(el.list,'↓ 下载').href,'/api/terrain/v1/jobs/job1/download')
  assert.ok(find(el.list,'更新分享链接'))
  advance(1800000)
  assert.ok(!find(el.list,'撤销分享'))
  assert.ok(find(el.list,'限时分享'))
  advance(5400000)
  assert.ok(find(el.list,'成果已到期'))
  assert.ok(!find(el.list,'↓ 下载'))
  assert.ok(!find(el.list,'查看地形'))
  assert.ok(!find(el.list,'限时分享'))
  assert.equal(timers.size,0)
  assert.deepEqual(calls,['GET /catalog','GET /me','GET /jobs'])
})
