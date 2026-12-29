'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {groups,cases} = require('../apps/product/showcase_data')

test('category links survive reload and back navigation, with no map or service dependencies',()=>{
  const events = {}
  const filters = ['all',...Object.keys(groups)].map(filter=>({
    dataset:{filter},
    setAttribute(key,value) { this[key]=value },
    addEventListener(key,listener) { this[key]=listener }
  }))
  const cards = cases.map(({group})=>({dataset:{group}}))
  const location = {hash:'#history'}
  const document = {
    querySelectorAll: key=>({'.show-filters button':filters,'.show-card':cards}[key]||[]),
    querySelector: ()=>null, addEventListener() {}
  }
  const window = {addEventListener(key,listener) { events[key]=listener }}
  runInNewContext(readFileSync(require.resolve('../apps/site/product.js'),'utf8'),{location,window,document})
  function check(group) {
    assert.deepEqual(filters.filter(b=>b['aria-pressed']==='true').map(b=>b.dataset.filter),[group])
    assert.deepEqual(cards.filter(c=>!c.hidden).map(c=>c.dataset.group),
      cases.filter(c=>group==='all'||c.group===group).map(c=>c.group))
  }
  check('history')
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
})
