'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {client,run,merge,batch,safeJSON} = require('../tools/showcase/tianditu')
const {plan} = require('../apps/site/showcase/taishan/tools/fetch_landmarks')

const token = 'synthetic-tianditu-key'
const wait = ()=>{}
const county = '156341824'
const center = {lng:118.8,lat:30.14}
const root = {gb:county,pgb:'156341800',level:2,name:'绩溪县',center}
const town = {gb:county+'001',pgb:county,level:1,name:'示例镇',center}
const village = {gb:town.gb+'001',pgb:town.gb,level:0,name:'示例村',center}
const district = row=>({status:200,data:{district:[row]}})
const poi = {hotPointID:'A',name:'示例村',lonlat:'118.8,30.14',countyCode:county,
  typeCode:'260111',typeName:'行政村',province:'安徽省',city:'宣城市',county:'绩溪县',address:'示例镇一号'}
const page = (pois,count=pois.length)=>({status:{infocode:'1000'},count:String(count),pois})
const query = {queryType:13,specify:county,dataTypes:'260111'}

// Record the actual URL and options outside transport error handling.
function service(reply) {
  const calls=[]
  async function request(url,options) {
    calls.push({url,options})
    return {ok:true,json:async()=>reply(url,calls.length-1)}
  }
  return {calls,api:client(token,request,wait),run:args=>run(args,token,request,wait),
    batch:input=>batch(input,token,request,wait)}
}

test('administrative V2 uses the county GB and two child levels without boundaries',async()=>{
  const tree={...root,children:[{...town,children:[village]}]}
  const mock=service(()=>district({...tree,extra:token,center:{...center,extra:token}}))
  assert.deepEqual(await mock.run(['admin',county]),district(tree))
  const [{url,options}]=mock.calls
  assert.equal(url.origin+url.pathname,'https://api.tianditu.gov.cn/v2/administrative')
  assert.equal(options.redirect,'error')
  assert.deepEqual(Object.fromEntries(url.searchParams),{keyword:county,childLevel:'2',extensions:'false',tk:token})
})

test('a county-only response is valid and does not invent villages',async()=>{
  for (const row of [root,{...root,children:[]}]) {
    const mock=service(()=>district(row))
    const [result]=(await mock.api.administrative(county,2)).data.district
    assert.equal(result.gb,county)
    assert.deepEqual(result.children??[],[])
    assert.equal(mock.calls.length,1)
  }
})

test('administrative trees reject boundaries, mismatched roots, parents, duplicates and excess depth',async()=>{
  for (const row of [{...root,gb:'156341825'},{...root,boundary:'geometry'},
    {...root,children:[{...town,boundary:'geometry'}]},
    {...root,children:[{...town,pgb:'156000000'}]},{...root,children:[town,town]}]) {
    await assert.rejects(service(()=>district(row)).api.administrative(county),/administrative/i)
  }
  const mock=service(()=>district({...root,children:[{...town,children:[village]}]}))
  await assert.rejects(mock.run(['admin',county,'1']),/hierarchy/)
  assert.equal(mock.calls[0].url.searchParams.get('childLevel'),'1')
})

test('category pagination advances by the raw count and retains only the requested county and public fields',async()=>{
  const mock=service((_,i)=>i===0?page([{...poi,countyCode:'156341825'}],2):
    page([{...poi,phone:'private',url:'?tk='+token}],2))
  const result=await mock.run(['category',county,'260111'])
  assert.deepEqual(result.points,[poi])
  assert.equal(result.sourceCRS,'EPSG:4490')
  assert.deepEqual(result.queries,[{...query,count:300,show:2,total:2,received:2,kept:1}])
  assert.equal(mock.calls.length,2)
  for (const [start,{url}] of mock.calls.entries()) {
    assert.equal(url.pathname,'/v2/search')
    assert.equal(url.searchParams.get('type'),'query')
    assert.deepEqual(JSON.parse(url.searchParams.get('postStr')),{...query,start,count:300,show:2})
  }
})

test('name queries retain first-seen ID order and per-term counts before deduplication',async()=>{
  const other={...poi,hotPointID:'B'}
  const mock=service((_,i)=>i?page([{...poi},other]):page([poi]))
  const result=await mock.run(['name',county,'示例村','示例'])
  assert.deepEqual(result.points,[poi,other])
  assert.deepEqual(result.queries.map(q=>[q.queryType,q.specify,q.keyWord,q.total,q.kept]),
    [[12,county,'示例村',1,1],[12,county,'示例',2,2]])
  const city=await service(()=>page([poi])).run(['name','156341800','示例村'])
  assert.deepEqual(city.points,[poi])
})

test('merge rejects missing IDs or conflicts in location, identity, category or address',()=>{
  const row=point=>({query:{...query,start:0},total:1,received:1,points:[point]})
  assert.throws(()=>merge([row({...poi,hotPointID:''})]),/Missing hotPointID/)
  for (const changes of [{name:'别村'},{lonlat:'118.7,30.14'},{countyCode:'156341825'},
    {typeCode:'260112'},{address:'示例镇二号'}])
    assert.throws(()=>merge([row(poi),row({...poi,...changes})]),/Conflicting hotPointID/)
})

test('view sends the requested map level and trims near matches to the inclusive bounds',async()=>{
  const edge={...poi,hotPointID:'B',lonlat:'118.7,30.2'}
  const mock=service(()=>page([poi,edge,{...poi,hotPointID:'C',lonlat:'118.91,30.2'}]))
  const mapBound='118.7,30.1,118.9,30.2'
  const result=await mock.run(['view',mapBound,'12','示例村'])
  assert.deepEqual(JSON.parse(mock.calls[0].url.searchParams.get('postStr')),
    {queryType:2,mapBound,level:12,keyWord:'示例村',start:0,count:300,show:2})
  assert.deepEqual(result.points,[poi,edge])
  assert.equal(result.queries[0].received,3)
  assert.equal(result.queries[0].kept,2)
  const [batchView]=await mock.batch({queries:[{queryType:2,mapBound:mapBound.split(',').map(Number),level:12,keyWord:'示例村'}]})
  assert.deepEqual(batchView.points,[poi,edge])
})

test('geocoder sends a single address, preserves match quality and discards extra metadata',async()=>{
  const keyWord='安徽省绩溪县示例镇一号'
  const location={lon:'118.8',lat:30.14,level:'村',score:92}
  const mock=service(()=>({status:'0',location:{...location,raw:token}}))
  assert.deepEqual(await mock.run(['geocode',keyWord]),{keyWord,status:'0',...location})
  const [{url}]=mock.calls
  assert.equal(url.pathname,'/geocoder')
  assert.deepEqual(JSON.parse(url.searchParams.get('ds')),{keyWord})
  for (const lon of ['',null,'181'])
    await assert.rejects(service(()=>({status:0,location:{...location,lon}})).api.geocode(keyWord),/geocoding/)
})

test('search rejects partial pages, changing totals and malformed points while allowing zero results',async()=>{
  assert.deepEqual(merge(await service(()=>page([])).api.search(query)).points,[])
  for (const response of [page([],1),page([poi],0),page([],-1),page([poi],1.5),page([poi],1501),
    page([{...poi,lonlat:'118.8,'}]),page([{...poi,address:{}}]),page([{...poi,hotPointID:''}])])
    await assert.rejects(service(()=>response).api.search(query),/Invalid search|Narrow the search/)
  await assert.rejects(service((_,i)=>page([poi],i?3:2)).api.search(query),/count changed/)
})

test('invalid arguments and mixed plans fail before a request',async()=>{
  const mock=service(()=>page([]))
  for (const args of [['admin','341824'],['admin',county,'5'],['category',county,'2601'],
    ['name',county,' '],['view','120,30,119,31','4','镇'],['view','118,,119,31','4','镇']])
    await assert.rejects(mock.run(args))
  for (const input of [{queries:[]},{queries:[query],addresses:[]},{queries:[query],counties:['341824']},
    {queries:[query],bounds:[0,1,0,2]}]) await assert.rejects(mock.batch(input),/Invalid query plan/)
  assert.equal(mock.calls.length,0)
})

test('transport errors and echoed credentials cannot expose token-bearing URLs',async()=>{
  assert.throws(()=>client('',()=>{},wait),/Missing Tianditu token/)
  const api=client(token,async url=>{throw Error('failed '+url.href)},wait)
  await assert.rejects(api.search(query),{message:'Tianditu request failed'})
  await assert.rejects(service(()=>page([{...poi,address:token}])).api.search(query),/unsafe output/)
  const mock=service(()=>({status:0,location:{lon:117.1,lat:36.25}}))
  await assert.rejects(mock.batch({addresses:[{name:token,keyWord:'中天门'}]}),/unsafe output/)
  for (const value of [token,'?tk=other','?TK%3Dother'])
    assert.throws(()=>safeJSON({value},token),/unsafe output/)
})

test('Taishan plans retain per-page counts and intersect the allowed counties with inclusive bounds',async()=>{
  const input=plan('category')
  const a={...poi,countyCode:'156370902',lonlat:'117,36.2'}
  const b={...poi,hotPointID:'B',countyCode:'156370911',lonlat:'117.18,36.3'}
  const mock=service(()=>page([a,b,{...a,lonlat:'116.99,36.21'},{...a,countyCode:county}]))
  const rows=await mock.batch(input)
  assert.equal(rows.length,6)
  for (const [i,row] of rows.entries()) {
    assert.deepEqual(row.query,{...input.queries[i],start:0,count:300,show:2})
    assert.deepEqual([row.status,row.total,row.received],[1000,4,4])
    assert.deepEqual(row.points,[a,b])
  }
})

test('encoded batch plans preserve Taishan address labels and their geocoder responses',async()=>{
  const input=plan('short')
  const location={lon:117.1,lat:36.25,score:90,level:'景点'}
  const mock=service(()=>({status:0,location}))
  const rows=await mock.run(['batch',Buffer.from(JSON.stringify(input)).toString('base64url')])
  assert.deepEqual(rows,input.addresses.map(item=>({...item,status:0,...location})))
})
