'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {cases, collections} = require('../apps/product/showcase_data')
const cover = require('../apps/product/showcase_cover')

test('each collection and case has a distinct standalone landscape print',()=>{
  const cards = [...cases,...collections.map(item=>({...item,id:'collection-'+item.id}))]
  const prints = new Set()
  for (const item of cards) {
    const svg = cover(item)
    assert.equal(svg,cover(item),item.id)
    assert.match(svg,/^<svg [^>]*viewBox="0 0 480 240"[^>]*>[\s\S]*<\/svg>$/,item.id)
    assert.doesNotMatch(svg,/<(?:image|script|foreignObject|text|style)\b|undefined|NaN|Infinity/,item.id)
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(match=>match[1])
    assert.equal(new Set(ids).size,ids.length,item.id)
    for (const [,ref] of svg.matchAll(/(?:href="|url\()([^")]+)/g)) {
      assert.ok(ref.startsWith('#') && ids.includes(ref.slice(1)),item.id+' references '+ref)
    }
    prints.add(svg)
  }
  assert.equal(prints.size,cards.length)
})

test('missing artwork fails the build with the slug of the missing case',()=>{
  assert.throws(()=>cover({id:'unillustrated'}),/Missing showcase cover for unillustrated/)
})
