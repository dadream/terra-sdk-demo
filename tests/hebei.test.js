'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {load,filter,locate}=require('../apps/site/showcase/shared/hebei_model')
const {fit}=require('../apps/site/showcase/shared/hebei_map')
const base='../apps/site/showcase/'
const ids=['historic-cities','heritage-sites','attractions']
const [city,heritage,scenic]=ids.map(id=>load(require(base+id+'/atlas.json'),id))

test('each Hebei place has one source position across all three catalogues',()=>{
  const county=new Map(require(base+'places/hebei.json').places.map(p=>[p.gb,p.name]))
  const all=new Map()
  for (const model of [city,heritage,scenic]) {
    for(const p of model.points) {
      assert.equal(county.get(p.gb),p.county,p.id)
      if(all.has(p.id)) assert.deepEqual(p,all.get(p.id))
      all.set(p.id,p)
    }
    assert.equal(locate(model.entries,'longxing').id,'longxing')
    const p=model.byId.get('longxing')
    assert.equal(p.sourceId,'296EFF02A7408BAE')
    assert.match(p.address,/中山东路109号/)
    assert.equal(locate(model.entries,'__proto__'),null)
    assert.equal(locate(model.entries,'unlisted'),null)
    assert.equal(locate(model.entries,'../places/'),null)
  }
  assert.equal(all.size,45)
  assert.equal(new Set([...all.values()].map(p=>p.sourceId)).size,45)
  assert.ok(city.entries.every(e=>e.year===1994))
  assert.deepEqual(filter(city.entries,{category:'district'}).map(e=>e.id),['kaiyuan','longxing'])
})

test('heritage filters combine era, category and original listing batch, keeping merged sites together',()=>{
  assert.equal(heritage.entries.length,9)
  assert.equal(heritage.points.length,12)
  assert.equal(locate(heritage.entries,'bell').era[0],'唐至清')
  assert.deepEqual(filter(heritage.entries,{batch:'3'}).map(e=>e.id),['xuanhua','kaiyuan'])
  const [xuanhua]=filter(heritage.entries,{category:'building',era:'明',batch:'3'})
  assert.deepEqual(xuanhua.stops.map(s=>s.id),['qingyuan','zhenshuo'])
  assert.deepEqual(filter(heritage.entries,{batch:'3',category:'tomb'}),[])
  assert.equal(filter(heritage.entries,{era:'清',category:'tomb'}).length,2)
})

test('the Hebei rating list counts projects once and separates the old city from the January 4A sample',()=>{
  const all=filter(scenic.entries,{category:'5A'})
  assert.equal(all.length,14)
  assert.equal(all.find(e=>e.id==='tangshan').stops.length,4)
  assert.equal(all.find(e=>e.id==='zhengding').year,2026)
  assert.equal(filter(all,{region:'唐山'}).length,2)
  const local=filter(scenic.entries,{category:'4A'})
  assert.deepEqual(local.map(e=>e.id),['longxing','rongguo','anji'])
  assert.equal(local.every(e=>e.region[0]==='石家庄' && e.source==='municipal'),true)
  assert.equal(scenic.points.every(p=>p.gb.startsWith('15613')),true)
  assert.equal(scenic.points.length,38)
})

test('malformed place coordinates, duplicate subjects, unknown stop IDs and external sources fail closed',()=>{
  for(const change of [
    d=>d.points[0].center[0]='115',d=>d.points[0].center.reverse(),d=>d.points[0].h=null,
    d=>d.points[0].gb='156110101',d=>d.points[0].sourceId=d.points[1].sourceId,
    d=>d.entries.push(d.entries[0]),d=>d.entries[0].category='6A',
    d=>d.entries[0].stops.push(d.entries[0].stops[0]),d=>d.entries[0].stops[0].id='unknown',
    d=>d.references.rating.href='https://gov.cn.example.org/',d=>d.entries[0].source='constructor'
  ]) {
    const data=structuredClone(scenic)
    change(data)
    assert.throws(()=>load(data,scenic.id),/Invalid Hebei atlas/)
  }
  assert.throws(()=>load(scenic,heritage.id),/Invalid Hebei atlas/)
})

test('camera fits groups away from drawers and keeps closer views at measured ground height',()=>{
  for(const dims of [{width:1360,height:690,left:350,right:78,top:77,bottom:38},
    {width:390,height:530,left:9,right:52,top:110,bottom:36}]) {
    const group=fit(dims,scenic.points,'all',false)
    assert.ok(group.rangeMeters>500000)
    assert.equal(group.tiltDegrees,0)
    for(const atlas of [city,heritage,scenic]) {
      for(const entry of atlas.entries) {
        const points=entry.stops.map(s=>atlas.byId.get(s.id))
        const pose=fit(dims,points,'group',atlas===city)
        const pin=fit(dims,[points[0]],'spot',atlas===city)
        assert.ok(pose.rangeMeters>pin.rangeMeters)
        assert.equal(pin.target.heightMeters,points[0].h)
        assert.ok(pin.target.latitudeDegrees>points[0].center[1])
        if(dims.left>dims.right) assert.ok(pin.target.longitudeDegrees<points[0].center[0])
      }
    }
  }
})

test('the three pages share a themed panel and include the pinned terrain and attribution',()=>{
  const css=readFileSync(require.resolve(base+'shared/hebei.css'),'utf8')
  assert.doesNotMatch(css,/#fff(?:fff)?\b|rgb\(255,\s*255,\s*255\)|:\s*white\b/i)
  for(const id of ids) {
    const html=readFileSync(require.resolve(base+id+'/index.html'),'utf8')
    assert.ok(html.includes('data-atlas="'+id+'"'))
    assert.match(html,/data-glo90="TERRAIN"/)
    assert.match(html,/天地图/)
    assert.match(html,/Bing Aerial · EPSG:3857/)
    assert.doesNotMatch(html,/\bon\w+=|<iframe/)
  }
})
