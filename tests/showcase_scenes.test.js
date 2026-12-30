'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {runInNewContext}=require('node:vm')
const {cases}=require('../apps/product/showcase_data')
const {template,shared,assets}=require('../scripts/showcase')
const base='../apps/site/showcase/'
const read=path=>readFileSync(require.resolve(base+path),'utf8')

test('scene links round-trip validated state without sharing incidental URL parameters',async()=>{
  const location=new URL('https://example.org/showcase/passes/?lang=en&scene=sea&unknown=123#private')
  const calls=[],copies=[],button={}
  const history={state:{index:3},replaceState(state,title,url) {
    calls.push([state,title])
    location.href=url
  }}
  const window={prompt:(label,value)=>copies.push([label,value])}
  const navigator={clipboard:{writeText:async href=>copies.push(href)}}
  const document={documentElement:{lang:'en'},querySelector:()=>button}
  runInNewContext(read('shared/scenes.js'),{window,document,location,URL,history,navigator,
    setTimeout:()=>{},clearTimeout:()=>{}})
  const {initial,update}=window.ShowcaseScene
  assert.equal(initial.get('scene'),'sea')
  update({scene:'town',side:'west'})
  update({scene:'town',side:'west'})
  assert.equal(initial.get('scene'),'sea')
  assert.deepEqual(calls,[[history.state,'']])
  assert.equal(location.searchParams.get('lang'),'en')
  assert.equal(location.hash,'#private')
  await button.onclick()
  assert.equal(copies[0],'https://example.org/showcase/passes/?scene=town&side=west')
  update({scene:null,side:undefined,sample:0})
  assert.equal(location.searchParams.has('side'),false)
  assert.equal(location.searchParams.get('sample'),'0')
  navigator.clipboard=null
  await button.onclick()
  assert.deepEqual(copies[1],['Copy scene link','https://example.org/showcase/passes/?sample=0'])
})

test('every live case includes the shared theme, bilingual guide and working snapshot example',async()=>{
  assert.ok(shared.includes('panels.css') && shared.includes('scenes.js'))
  const release={globeDatasets:{glo90:'globe-id'},version:'test',runtime:{id:'sdk-id'}}
  const document={querySelector:selector=>{
    assert.equal(selector,'#globe')
    return {width:1360,height:626}
  }}
  let view,horizontalFov
  const coord=p=>assert.ok(Array.isArray(p) && [2,3].includes(p.length) && p.every(Number.isFinite))
  const path=points=>{ assert.ok(points.length>1); points.forEach(coord) }
  const viewer={
    setRoute:({coordinates})=>path(coordinates),getRouteView:()=>({mode:'globe'}),
    setPois:pins=>{ assert.ok(pins.length); pins.forEach(p=>coord(p.coordinate)) },
    camera:{
      setView:next=>{ assert.equal(next.mode,'globe'); view=next },
      setVerticalFovRadians:angle=>{
        assert.equal(view.fixedPosition,true)
        horizontalFov=360/Math.PI*Math.atan(Math.tan(angle/2)*1360/626)
      },
      flyTo:coord,playRoute:path
    },
    project:p=>{coord(p); return {visible:false}},
    queryTerrain:p=>{coord(p); return {available:false}}
  }
  for (const {id,api} of cases) {
    const html=template(read(id+'/index.html'),'v1',release)
    for (const text of ['shared/panels.css?rev=v1','shared/scenes.js?rev=v1','数据准备','Data preparation',
      '技术实现','How it works','运行时接口','Runtime API','href="/docs/api/"','href="/docs/quickstart/"'])
      assert.ok(html.includes(text),id+' '+text)
    assert.equal(html.includes('data-copy-scene'),!['gpx','gorge','transect'].includes(id),id)
    assert.doesNotMatch(html,/REVISION|<!-- sdk:|\/docs\/public\/API_REFERENCE.md/)
    for (const name of api) assert.ok(html.includes('<code>'+name+'()</code>'),id+' '+name)
    const code=html.match(/<div class="snippet"><pre[^>]*><code>([^]*?)<\/code>/)[1]
      .replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&quot;','"').replaceAll('&amp;','&')
    const fetch=async url=>{
      assert.ok(url.startsWith('./') && assets[id].includes(url.slice(2)),url)
      return {json:()=>JSON.parse(read(id+'/'+url.slice(2)))}
    }
    await runInNewContext('(async()=>{'+code+'})()',{viewer,fetch,document})
    if (id==='skyline') assert.ok(Math.abs(horizontalFov-20.26)<1e-8)
    const styles=[...html.matchAll(/<link rel="stylesheet" href="([^?]+)\?/g)]
      .map(([,href])=>read(href.startsWith('/')?href.slice('/showcase/'.length):id+'/'+href)).join('\n')
    assert.doesNotMatch(styles,/(?:color|background|border):[^;{}]*(?:#fff(?:fff)?\b|\bwhite\b)/i,id)
    for (const prop of ['--base','--raised','--hover','--gold','--surface','--ink','--mint','--muted'])
      assert.ok(styles.includes(prop+':'),id+' missing '+prop)
  }
})
