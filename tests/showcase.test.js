'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {groups,cases,collections} = require('../apps/product/showcase_data')

const {applications}=require('../scripts/showcase')
function render(dataset) {
  const pages={}
  require('../apps/product/showcase')((path,title,html)=>{pages[path]=html},applications(dataset))
  return pages
}

test('category links survive reload and back navigation, with no map or service dependencies',()=>{
  const events = {}
  const filters = ['all','collections',...Object.keys(groups)].map(filter=>({
    dataset:{filter},
    setAttribute(key,value) { this[key]=value },
    addEventListener(key,listener) { this[key]=listener }
  }))
  const html=render()['showcase/']
  const cards=[...html.matchAll(/class="show-card"[^>]*?(?:data-count="(\d+)" )?data-group="([^"]+)"[^]*?href="([^"]+)"/g)]
    .map(([,count,group,href])=>({dataset:{count,group},href}))
  const counter={}
  const location = {hash:'#history'}
  const document = {
    querySelectorAll: key=>({'.show-filters button':filters,'.show-card':cards}[key]||[]),
    querySelector: key=>key==='#show-count'?counter:null, addEventListener() {}
  }
  const window = {TerraSiteI18n:{language:'zh-CN'},addEventListener(key,listener) { events[key]=listener }}
  runInNewContext(readFileSync(require.resolve('../apps/site/product.js'),'utf8'),{location,window,document})
  function check(group) {
    assert.deepEqual(filters.filter(b=>b['aria-pressed']==='true').map(b=>b.dataset.filter),[group])
    const counts={all:13,collections:3,explore:3,travel:5,terrain:2,heritage:2,history:2}
    assert.equal(cards.filter(c=>!c.hidden).length,counts[group],group)
  }
  check('history')
  assert.equal(counter.textContent,'2 个主题合集 · 3 个案例')
  assert.deepEqual(cards.filter(c=>!c.hidden).map(c=>c.href),['/showcase/collections/passes/','/showcase/collections/hiking/'])
  for (const button of filters) {
    button.click()
    assert.equal(location.hash,button.dataset.filter)
    location.hash='#'+location.hash
    events.hashchange()
    check(button.dataset.filter)
  }
  location.hash='#unknown'
  events.hashchange()
  check('all')
  assert.equal(counter.textContent,'3 个主题合集 · 14 个案例')
  window.TerraSiteI18n.language='en'
  events['terra-language-change']()
  assert.equal(counter.textContent,'3 collections · 14 cases')
})

test('fourteen maps have unique entries in the gallery or their parent collections',()=>{
  const live=render('globe-1234567890abcdef'),offline=render()
  const ids=cases.map(c=>c.id)
  assert.equal(ids.length,14)
  assert.deepEqual(new Set(ids),applications('globe-1234567890abcdef'))
  assert.deepEqual(collections.map(c=>c.id),['passes','cities','hiking'])
  const contents=['showcase/',...collections.map(c=>'showcase/collections/'+c.id+'/')]
  const cards=contents.map(dir=>live[dir]).join('')
  assert.equal((cards.match(/进入地图/g)||[]).length,ids.length)
  assert.doesNotMatch(cards,/方案预览|<canvas/)
  for (const dir of contents) assert.doesNotMatch(offline[dir],/进入地图|\/\?\w+=/)
  for (const id of ids) {
    const dir='showcase/'+id+'/'
    assert.equal(cards.split('href="/'+dir+'"').length,2,id)
    assert.equal(live[dir],undefined)
    assert.match(offline[dir],/Concept preview/)
  }
  assert.match(live['showcase/collections/hiking/'],/徽杭古道/)
  assert.match(live['showcase/collections/hiking/'],/Huihang Trail/)
  assert.match(offline['showcase/passes/'],/中国雄关图志 · 山海关/)
})

test('collection shortcuts identify existing chapters, routes and city landmarks',()=>{
  const directory='../apps/site/showcase/'
  const source=id=>readFileSync(require.resolve(directory+id+'/index.html'),'utf8')
  const trails=require(directory+'taishan/trails').load(require(directory+'taishan/trails.json'))
  const atlas=require(directory+'shared/hebei_model').load(require(directory+'historic-cities/atlas.json'),'historic-cities')
  for (const {members} of collections) for (const {id,stops,param} of members) {
    for (const value of Object.keys(stops)) {
      if (param==='route') assert.ok(trails.some(t=>t.id===value))
      else if (param==='place') assert.ok(atlas.entries.some(e=>e.stops.some(s=>s.id===value)))
      else assert.ok(source(id).includes('data-'+param+'="'+value+'"'))
    }
  }
})
