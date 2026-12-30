'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {render}=require('../apps/product/manuals')

test('SDK manuals preserve Chinese anchors, public references and copyable examples',()=>{
  const {title,toc,html}=render([
    '# API 参考','## 相机飞行','[此处](#相机飞行) [影像](DATA_AND_IMAGERY.md#影像)',
    '### Camera `flyTo`','| 参数 | 类型 |','| --- | --- |','| `x` | **number** |',
    '```js','a < b && b > c','```'
  ].join('\r\n'))
  assert.equal(title,'API 参考')
  assert.deepEqual(toc.map(h=>[h.level,h.id]),[[2,'相机飞行'],[3,'camera-flyto']])
  assert.match(html,/<h2 id="相机飞行">相机飞行<\/h2>/)
  assert.ok(html.includes('href="#相机飞行"'))
  assert.ok(html.includes('href="/docs/manual/data-and-imagery/#影像"'))
  assert.match(html,/<td><code>x<\/code><\/td><td><strong>number<\/strong><\/td>/)
  assert.ok(html.includes('<code>a &lt; b &amp;&amp; b &gt; c</code>'))
  assert.ok(html.includes('data-copy'))
})

test('SDK examples escape HTML and link only to known public destinations',()=>{
  const {html}=render(['# Guide','<script src="/app"></script>','[a](javascript:alert)',
    '[b](../API_REFERENCE.md)','[c](OTHER.md)','[d](https://example.com/)',
    '[<img>](API_REFERENCE.md)','[Grid](http://localhost:8000/example.html?sample=grid)'].join('\n'))
  assert.doesNotMatch(html,/<script|<img/)
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),
    ['/docs/api/','/assets/example.html?sample=grid'])
})

test('invalid SDK sections fail the build before publishing broken navigation',()=>{
  assert.throws(()=>render('# SDK\n## A\n## a'),/Invalid heading/)
  assert.throws(()=>render('# SDK\n```js\nfoo'),/Unclosed code block/)
  assert.throws(()=>render('# SDK\n| A | B |\n| -- | -- |\n| A |'),/Malformed SDK table/)
})
