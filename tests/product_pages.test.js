'use strict'

const assert=require('node:assert/strict')
const {test}=require('node:test')
const {pages}=require('../apps/product/pages')
const {cases}=require('../apps/product/showcase_data')
const {applications}=require('../scripts/showcase')
const {builderRelease}=require('../scripts/downloads')

function render(production,globe=production,terrainDemo=production) {
  const info={deployment:production?'production':'offline',tag:'v1.2.3',version:'1.2.3',runtime:{abi:1,workerProtocol:1}}
  if (globe) info.globeDatasets={glo90:'globe-1111111111111111',srtm:'globe-2222222222222222',blueMarble:'img-'+'3'.repeat(24)}
  const assets=['web','npm','skills'].map(kind=>({
    kind,file:'sample-'+kind+'.tgz',url:'/downloads/sample-'+kind+'.tgz',sha256:'c'.repeat(64),bytes:128
  }))
  const packages={builder:builderRelease(),sdk:{tag:info.tag,url:'/downloads/',assets}}
  return pages({info,packages,production,globe,terrainDemo,showcases:applications(info.globeDatasets?.glo90),suffix:'abcdef123456'})
}

test('home points to six versioned case covers and separates a grid example from self-hosting',()=>{
  const home=render(true)['']
  const cards=[...home.matchAll(/href="\/showcase\/([a-z-]+)\/"><img src="\/assets\/showcase\/([a-z-]+)\.svg\?rev=abcdef123456"/g)]
  assert.equal(cards.length,6)
  assert.equal(new Set(cards.map(m=>m[1])).size,6)
  for (const [,slug,cover] of cards) {
    assert.equal(slug,cover)
    assert.ok(cases.some(item=>item.id===slug),slug)
  }
  const mast=home.split('<main')[1].split('</section>')[0]
  for (const href of ['/showcase/','/docs/quickstart/','/demo/globe/']) assert.ok(mast.includes('href="'+href+'"'))
  assert.doesNotMatch(mast,/self-host/)
  assert.match(home,/href="\/assets\/example.html\?sample=grid"/)
  assert.match(home,/href="\/docs\/self-host\/"/)
  assert.doesNotMatch(home,/<iframe|terra_browser_bundle/)
})

test('navigation has seven main choices with native submenus and a separate download link',()=>{
  const site=render(true)
  const header=site[''].match(/<header[\s\S]*?<\/header>/)[0]
  const roots=header.replaceAll(/<details[\s\S]*?<\/details>/g,'<group>')
  assert.equal(roots.match(/<group>|<a class="nav-/g).length,7)
  assert.ok(roots.includes('class="nav-download" href="/downloads/"'))
  assert.match(roots,/hidden aria-controls="nav-links" aria-expanded="false"/)
  for (const url of ['/products/sdk/','/demo/globe/','/demo/planar/','/demo/terrain/#jobs','/docs/api/','/skills/']) {
    assert.ok(header.includes('href="'+url+'"'))
  }
  assert.match(site['products/builder/'],/href="\/products\/builder\/" aria-current="page"/)
  assert.match(site['downloads/'],/在线版.*SDK v1\.2\.3/)
})

test('offline and unconfigured builds offer working local paths instead of inactive maps',()=>{
  const offline=render(false)
  assert.doesNotMatch(offline[''],/href="\/demo\/(?:planar|terrain)\/|体验应用案例/)
  assert.match(offline[''],/网格地球/)
  assert.match(offline[''],/图文预览/)
  assert.match(offline['downloads/'],/静态版.*SDK v1\.2\.3/)
  const serviceOnly=render(true,false,false)
  assert.match(serviceOnly[''],/href="\/demo\/planar\/"/)
  assert.doesNotMatch(serviceOnly[''],/href="\/demo\/terrain\/|体验应用案例/)
})
