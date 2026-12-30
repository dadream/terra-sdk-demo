'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const landmarks = require('../apps/site/showcase/taishan/landmarks')
const file = require('../apps/site/showcase/taishan/landmarks.json')
const review = require('../apps/site/showcase/taishan/tools/landmark_review.json')
const {plan,snapshot} = require('../apps/site/showcase/taishan/tools/import_landmarks')
const routes = require('../apps/site/showcase/taishan/trails').load(require('../apps/site/showcase/taishan/trails.json'))

test('published sights match the reviewed catalog and cover every zone and kind',()=>{
  const points = landmarks.load(file)
  assert.deepEqual(points.map(({lon,lat,h,...entry})=>entry),review)
  for (const lang of [0,1]) {
    const texts = points.map(p=>p.intro[lang])
    assert.ok(texts.every(text=>text.length>=12 && text.length<=(lang ? 180 : 62)))
    assert.equal(new Set(texts).size,points.length)
  }
  assert.ok(points.every(p=>Number.isInteger(p.h)))
  for (const [key,labels] of [['zone',landmarks.zones],['kind',landmarks.kinds]]) {
    assert.deepEqual(new Set(points.map(p=>p[key])),new Set(Object.keys(labels)))
    for (const pair of Object.values(labels)) assert.ok(pair.length===2 && pair.every(s=>s.trim()))
  }
})

test('four routes keep the entire directory but suppress redundant map pins per route',()=>{
  const expected = {
    hongmen:['中天门','十八盘','南天门','天街','玉皇顶'],
    dongyudao:['中天门','十八盘','南天门','天街','玉皇顶'],
    tianwaicun:['南天门','天街','玉皇顶'],taohuayu:['玉皇顶']
  }
  const points = structuredClone(file.points)
  for (const {id,data,trail} of routes) {
    const rows = landmarks.candidates(points,data)
    assert.equal(rows.length,points.length)
    assert.ok(rows.every(r=>r.s>=0 && r.s<=trail.length && r.distance>=0 && Number.isFinite(r.distance)))
    const duplicates = rows.filter(r=>r.duplicate).map(r=>r.landmark.name)
    assert.deepEqual(duplicates.sort(),expected[id].sort())
    assert.equal(landmarks.filter(rows,'summit','玉皇顶').length,1)
  }
  assert.deepEqual(points,file.points)
})

test('nearest point uses metric projections, interpolates original mileage and clamps at both ends',()=>{
  const vertices = [[117,36,0],[117.002,36,180],[117.002,36.001,290]]
  const close = (a,b)=>assert.ok(Math.abs(a-b)<0.001,a+' vs '+b)
  const first = landmarks.nearest({lon:117.0005,lat:35.9999},vertices)
  close(first.s,45)
  close(first.distance,11.11949)
  const second = landmarks.nearest({lon:117.0021,lat:36.0006},vertices)
  close(second.s,246)
  close(second.distance,8.9958)
  assert.equal(landmarks.nearest({lon:116.999,lat:36},vertices).s,0)
  assert.equal(landmarks.nearest({lon:117.002,lat:36.002},vertices).s,290)
  const turn = landmarks.nearest({lon:117.002,lat:36},vertices)
  assert.deepEqual(turn,{distance:0,s:180})
})

test('ranking prioritises rank, then the active zone, then distance. Bilingual filtering preserves that order',()=>{
  const data = {id:'hongmen',stations:[],parts:[{vertices:[[117,36.21,0],[117.01,36.21,900]]}]}
  const points = [
    {name:'远门',en:'Far Gate',lon:117.001,lat:36.213,zone:'hongmen',rank:1},
    {name:'古桥',en:'Bridge',lon:117.001,lat:36.21,zone:'hongmen',rank:2},
    {name:'山门',en:'Hill Gate',lon:117.001,lat:36.21,zone:'summit',rank:1},
    {name:'近门',en:'Near Gate',lon:117.001,lat:36.211,zone:'hongmen',rank:1}
  ]
  const rows = landmarks.candidates(points,data)
  const names = (zone,query)=>landmarks.filter(rows,zone,query).map(r=>r.landmark.name)
  assert.deepEqual(names('','  '),['近门','远门','山门','古桥'])
  assert.deepEqual(names('hongmen',' 门 '),['近门','远门'])
  assert.deepEqual(names('',' gATe '),['近门','远门','山门'])
  assert.deepEqual(names('summit','bridge'),[])
})

test('runtime rejects malformed coordinates, identifiers, unexpected fields and provenance changes',()=>{
  const [a,b] = file.points
  for (const patch of [{id:b.id},{id:'broken'},{lon:b.lon,lat:b.lat},{lat:36.31},{lon:116.99},
    {lon:NaN},{lat:'36.25'},{h:Infinity},{h:-10},{zone:'constructor'},{kind:'unknown'},
    {rank:0},{stop:'km3'},{en:'  '},{name:''},{unreviewed:true},{intro:['缺少英文']},
    {intro:['','text']},{reference:'https://tsgw.taian.gov.cn.example.org/invalid'}])
    assert.throws(()=>landmarks.load({...file,points:[{...a,...patch},b]}),/Invalid landmark/)
  for (const patch of [{schema:'v0'},{crs:'EPSG:3857'},{source:'other'},{adjustment:'shift'},
    {terrain:'globe-invalid'},{acquired:'bad'},{points:[]}])
    assert.throws(()=>landmarks.load({...file,...patch}),/catalog/)
})

const catalog = [
  {id:'0000000000000001',name:'甲门',en:'Gate A',zone:'hongmen',kind:'gate',rank:1,intro:['门','A gate']},
  {id:'0000000000000002',name:'乙寺',en:'Temple B',zone:'taohuayu',kind:'temple',rank:2,intro:['寺','A temple']}
]
const a = {hotPointID:catalog[0].id,name:'甲门',typeCode:'180400',countyCode:'156370902',lonlat:'117.101,36.24'}
const b = {hotPointID:catalog[1].id,name:'乙寺',typeCode:'190401',countyCode:'156370911',lonlat:'117.02,36.26'}
const page = (...points)=>({status:1000,received:points.length,points})
const dataset = 'globe-0123456789abcdef'

test('plan joins by reviewed ID in catalog order and rejects ambiguous or out-of-scope results',()=>{
  const other = {...a,hotPointID:'0000000000000003',lonlat:'117.12,36.23'}
  const make = (pages,revision=dataset)=>plan(pages,revision,catalog)
  assert.deepEqual(make([page(other,b),page(a),page(a)]),{dataset,samples:[
    {id:a.hotPointID,coordinate:[117.101,36.24]},{id:b.hotPointID,coordinate:[117.02,36.26]}
  ]})
  assert.throws(()=>make([page(other,b)]),/Unmatched/)
  assert.throws(()=>make([page(a,b),page({...a,lonlat:other.lonlat})]),/Conflicting/)
  for (const patch of [{name:'甲门索道'},{countyCode:'156370923'},{typeCode:'260111'}])
    assert.throws(()=>make([page({...a,...patch},b)]),/Unmatched/)
  for (const lonlat of ['117.020,36.260','117.20,36.21','117.1,36.25,40','NaN,36.25','36.25,117.1'])
    assert.throws(()=>make([page({...a,lonlat},b)]),/position/)
  assert.throws(()=>make([page(a,b)],'bad'),/revision/)
  assert.throws(()=>make([{...page(a,b),received:1}]),/page/)
  assert.throws(()=>make([{...page(a,b),status:429}]),/page/)
})

test('terrain export binds exact plan bytes and review order, preserving positions and rejecting missing heights',()=>{
  const bytes = Buffer.from(JSON.stringify(plan([page(a,b)],dataset,catalog))+'\n')
  const ok = {available:true,source:'cbdam-query',status:'ready',heightMeters:217.8,sampleSpacingMeters:90}
  const saved = {planSHA256:createHash('sha256').update(bytes).digest('hex'),
    results:[ok,{...ok,status:'limited',heightMeters:502.1}]}
  const make = (input=bytes,samples=saved,entries=catalog)=>snapshot(input,samples,'2026-12-30',entries)
  const output = make()
  assert.equal(output.terrain,dataset)
  assert.deepEqual(landmarks.load(output),[
    {...catalog[0],lon:117.101,lat:36.24,h:218},{...catalog[1],lon:117.02,lat:36.26,h:502}
  ])
  assert.throws(()=>make(bytes.subarray(0,-1)),/plan/)
  assert.throws(()=>make(bytes,{...saved,results:[ok]}),/plan/)
  assert.throws(()=>make(bytes,saved,catalog.toReversed()),/Missing terrain/)
  for (const patch of [{available:false},{source:'reference-sphere'},{heightMeters:NaN},{sampleSpacingMeters:0},{status:'failed'}])
    assert.throws(()=>make(bytes,{...saved,results:[{...ok,...patch},ok]}),/Missing terrain/)
})

test('CSV preserves original coordinates and gives separate distance and chainage for each GPX',()=>{
  const {table} = require('../apps/site/showcase/taishan/tools/landmark_table')
  const gpx = require('../apps/site/showcase/taishan/trails.json')
  const text = table(file,gpx)
  assert.ok(text.startsWith('\uFEFF景点,'))
  const [header,...lines] = text.trim().split('\r\n')
  assert.equal(lines.length,file.points.length)
  assert.equal(header.split(',').length,22)
  const p = file.points.find(p=>p.name==='经石峪')
  const cells = lines.find(line=>line.startsWith('经石峪,')).split(',')
  assert.deepEqual(cells.slice(3,7),[String(p.lon),String(p.lat),String(p.h),file.crs])
  assert.ok(lines.some(row=>row.includes(p.intro[0]) && row.endsWith(p.reference)))
  for (const [i,{data}] of routes.entries()) {
    const {s,distance} = landmarks.nearest(p,data.parts[0].vertices)
    assert.deepEqual(cells.slice(7+2*i,9+2*i),[String(Math.round(distance)),(s/1000).toFixed(3)])
  }
  assert.match(table({...file,points:[{...p,en:'Test, "Temple"'}]},gpx),/"Test, ""Temple"""/)
  assert.throws(()=>table({...file,points:[{...p,name:'=1+1'}]},gpx),/formula/)
})

test('search checks page totals before spatial filtering and keeps credentials and unrelated fields out of results',async()=>{
  const {collect} = require('../apps/site/showcase/taishan/tools/fetch_landmarks')
  const call = async response=>collect('category','synthetic-key',async(url,options)=>{
    assert.equal(url.origin,'https://api.tianditu.gov.cn')
    assert.equal(url.pathname,'/v2/search')
    assert.equal(options.redirect,'error')
    const query = JSON.parse(url.searchParams.get('postStr'))
    assert.equal(query.queryType,13)
    return {ok:true,json:async()=>({status:{infocode:1000},...response(query)})}
  },()=>{})
  const text = await call(({start})=>({count:'2',pois:[start ? {...a,phone:'unused'} : {...a,lonlat:'116,36'}]}))
  assert.doesNotMatch(text,/synthetic-key|phone|unused/)
  const results = JSON.parse(text)
  assert.equal(results.length,12)
  assert.deepEqual(results[0].points,[])
  assert.deepEqual(results[1].points,[a])
  assert.equal(results[1].query.start,1)
  await assert.rejects(call(()=>({count:1,pois:[]})),/Invalid search/)
  await assert.rejects(call(({start})=>({count:start?3:2,pois:[a]})),/count changed/)
  await assert.rejects(call(()=>({count:1,pois:[{...a,name:'synthetic-key'}]})),/unsafe/)
})

test('profile groups preserve every nearby candidate exactly once as label capacity changes',()=>{
  const counts = {hongmen:54,dongyudao:32,tianwaicun:19,taohuayu:7}
  for (const {id,data,trail} of routes) {
    const rows = Object.freeze(landmarks.candidates(file.points,data))
    const nearby = rows.filter(row=>row.distance<=100).sort((a,b)=>a.s-b.s)
    assert.equal(nearby.length,counts[id],id)
    assert.ok(nearby.some(row=>row.duplicate))
    for (const slots of [1,4,11,64]) {
      const groups = landmarks.profileGroups(rows,trail.length,slots)
      const ordered = groups.flatMap(group=>group.rows)
      assert.equal(ordered.length,nearby.length)
      ordered.forEach((row,i)=>assert.equal(row,nearby[i]))
      let previous = -1
      for (const {lead,rows,slot} of groups) {
        assert.ok(Number.isInteger(slot) && slot>previous && slot<slots)
        assert.ok(rows.includes(lead))
        assert.ok(rows.every(row=>row.s>=slot*trail.length/slots && row.s<=(slot+1)*trail.length/slots))
        previous = slot
      }
    }
  }
})

test('profile labels keep empty intervals open and prefer rank, distinct names and central sights in that order',()=>{
  const row = (s,rank,duplicate=false,distance=0)=>({landmark:{rank},s,distance,duplicate})
  const start = row(0,2), center = row(50,2), station = row(49,2,true)
  const boundary = row(100,1,true,100), lower = row(150,2)
  const end = row(400,1,true)
  const rows = [end,station,lower,start,boundary,center,row(250,1,false,100.01)]
  assert.deepEqual(landmarks.profileGroups(rows,400,4),[
    {slot:0,lead:center,rows:[start,station,center]},
    {slot:1,lead:boundary,rows:[boundary,lower]},
    {slot:3,lead:end,rows:[end]}
  ])
  assert.equal(landmarks.profileGroups([start,station],400,4)[0].lead,start)
  assert.equal(landmarks.chapters(rows,100,200,4200)(100),boundary)
  assert.deepEqual(landmarks.profileGroups(rows,400,0),[])
  assert.deepEqual(landmarks.profileGroups(rows,0,4),[])
  assert.deepEqual(landmarks.profileGroups([],400,4),[])
})

test('playback uses the current segment, nearby sights and fixed reading intervals',()=>{
  const row = (s,distance,rank)=>({landmark:{rank},s,distance})
  const a = row(150,15,1), b = row(110,0,3), c = row(300,5,2)
  const list = [row(99,0,1),a,b,c,row(250,101,1),row(301,0,1)]
  const pick = landmarks.chapters(list,100,300,8500)
  assert.equal(pick(0),null)
  assert.equal(pick(100),a)
  assert.equal(pick(199),a)
  assert.equal(pick(200),c)
  assert.equal(pick(300),c)
  assert.equal(pick(300.1),null)
  assert.equal(landmarks.chapters(list,100,300,8500,b)(150),b)
  assert.equal(landmarks.chapters([row(120,105,1)],100,300,8500)(120),null)
  for (const {data,trail} of routes) {
    const candidates = landmarks.candidates(file.points,data)
    const duration = Math.max(8500,trail.length*6)
    const at = landmarks.chapters(candidates,0,trail.length,duration)
    const sights = new Set()
    let last, since = 0
    for (let time=0;time<duration;time+=40) {
      const entry = at(time/duration*trail.length)
      if (last!==entry) {
        if (last) assert.ok(time-since>=4160)
        last=entry
        since=time
      }
      if (entry) {
        assert.ok(entry.distance<=100)
        sights.add(entry)
      }
    }
    assert.ok(sights.size>=2)
  }
})
