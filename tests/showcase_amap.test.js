'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {probe,validate,main}=require('../tools/showcase/amap')
const {lookup,gateway}=require('../tools/showcase/common')
const recipe=require('../tools/showcase/examples/zhengding.json')
const key='synthetic-service-key'
const area={gb:'156130123',area:'正定县'}
const root={name:area.area,adcode:'130123',level:'district',center:'114.5,38.1'}
const district={districts:[root]}
const poi={name:'甲',adcode:root.adcode,address:'示例地址',location:'114.511,38.13',id:'example'}
const other={...poi,location:'114.55,38.16',name:'乙'}

function mock(...replies) {
  const calls=[]
  async function request(url,options) {
    calls.push({path:url.pathname,params:Object.fromEntries(url.searchParams),options,origin:url.origin})
    const result=replies.shift()
    if (result instanceof Error) throw result
    return {ok:true,json:async()=>({status:'1',infocode:'10000',secret:key,...result})}
  }
  const run=(command,division=area)=>probe({...division,command},key,request,()=>{})
  return {calls,run}
}

test('offline plan check uses Excel, never loads a live key or reinterprets Tianditu categories',async()=>{
  assert.equal(lookup(recipe.area),area.gb)
  for (const command of Object.values(recipe.amap)) assert.equal(validate({...area,command}).adcode,'130123')
  const result=await main([require.resolve('../tools/showcase/examples/zhengding.json'),'temple','--check'])
  assert.deepEqual(result,{mode:'name',sourceCRS:'GCJ-02',adcode:'130123',checkedOnly:true})
  assert.throws(()=>gateway('../other',[]),/provider/)
})

test('administrative check requests no polygons and counts streets sharing one adcode',async()=>{
  const street={...root,level:'street',name:'甲镇'}
  const {run,calls}=mock({districts:[{...root,districts:[street,{...street,name:'乙镇'}]}]})
  const summary=await run(['admin','2'])
  assert.deepEqual(summary.levels,{province:0,city:0,district:1,street:2})
  assert.equal(summary.centers,3)
  assert.equal(calls[0].path,'/v3/config/district')
  assert.deepEqual(calls[0].params,{keywords:'130123',subdistrict:'2',extensions:'base',key,output:'JSON'})
  const changed=mock({districts:[{...root,name:'同编码新名称'}]})
  await assert.rejects(changed.run(['name','甲']),/district name/)
  assert.equal(changed.calls.length,1)
})

test('one POI page checks district, position and name, without returning raw records',async()=>{
  const rows=[poi,other,{...poi,adcode:'130100'},{...poi,location:'1,999'}]
  for (const mode of ['name','category']) {
    const {run,calls}=mock(district,{pois:rows})
    const output=await run([mode,mode==='name'?'甲':'110000'])
    assert.equal(output.returned,4)
    assert.equal(output.located,2)
    assert.equal(output.exact,mode==='name'?1:undefined)
    assert.doesNotMatch(JSON.stringify(output),/114\.511|示例地址|synthetic-service-key|甲|乙/)
    const {params,options,path,origin}=calls[1]
    assert.equal(origin,'https://restapi.amap.com')
    assert.equal(path,'/v5/place/text')
    assert.equal(params.city_limit,'true')
    assert.equal(params.region,'130123')
    assert.equal(params.page_size,'25')
    assert.equal(params.page_num,'1')
    assert.equal(params[mode==='name'?'keywords':'types'],mode==='name'?'甲':'110000')
    assert.equal(options.redirect,'error')
  }
  const {run,calls}=mock(district,{geocodes:[poi,{...other,adcode:'130124'}]})
  assert.equal((await run(['geocode','河北省正定县示例地址'])).located,1)
  assert.equal(calls[1].path,'/v3/geocode/geo')
  assert.equal(calls[1].params.city,undefined)
})

test('routes use unique in-provider candidates, verify every step and return only coverage',async()=>{
  for (const mode of ['walking','bicycling','driving']) {
    const steps=[{polyline:'114.511,38.13;114.55,38.16'}]
    const {run,calls}=mock(district,{pois:[poi]},{pois:[other]},
      {route:{paths:[{distance:'123',steps},{distance:'432',steps:[...steps,{}]}]}})
    const output=await run(['route',mode,'甲','乙'])
    assert.equal(calls[3].path,'/v5/direction/'+mode)
    assert.equal(calls[3].params.show_fields,'polyline')
    assert.equal(calls[3].params.origin,'114.511000,38.130000')
    assert.deepEqual(output.paths,[{steps:1,vertices:2,complete:true},{steps:2,vertices:2,complete:false}])
    assert.doesNotMatch(JSON.stringify(output),/114\.511|polyline|synthetic-service-key/)
  }
  for (const pois of [[],[other],[poi,poi],Array(25).fill(other).with(0,poi)]) {
    const {run,calls}=mock(district,{pois})
    await assert.rejects(run(['route','walking','甲','乙']),/endpoint/)
    assert.equal(calls.length,2)
  }
})

test('address routes require unique house numbers in the workbook district, never a road centroid',async()=>{
  const command=recipe.amap.walk
  const from={...poi,street:'燕赵南大街',number:'109号',level:'门址'}
  const to={...other,street:'中山东路',number:'109号',level:'门牌号'}
  const steps=[{polyline:'114.511,38.13;114.55,38.16'}]
  const {run,calls}=mock(district,{geocodes:[from]},{geocodes:[to]},
    {route:{paths:[{distance:100,steps}]}})
  assert.equal((await run(command)).paths[0].complete,true)
  assert.equal(calls[1].params.address,command[2])
  assert.equal(calls[2].params.address,command[3])
  assert.equal(calls[3].params.destination,'114.550000,38.160000')
  for (const geocodes of [[from,from],[to],[{...from,number:'1号'}],[{...from,adcode:'130124'}],
    [{...from,level:'道路'}],[{...from,number:[]}],[]]) {
    const result=mock(district,{geocodes})
    await assert.rejects(result.run(command),/endpoint/)
    assert.equal(result.calls.length,2)
  }
  assert.throws(()=>validate({...area,command:['route-address','walking','开元寺','隆兴寺']}),/Expected/)
})

test('village routes reject township fallbacks, similarly named villages and multiple matches',async()=>{
  const {area:names,amap}=require('../tools/showcase/examples/miaofeng.json')
  const gb=lookup(names)
  const adcode=gb.slice(3)
  assert.equal(adcode,'110109')
  const area=names.at(-1)
  const district={districts:[{...root,adcode,name:area}]}
  const from={...poi,adcode,level:'村庄',formatted_address:amap.start[1]}
  const to={...other,adcode,level:'行政村',formatted_address:amap.finish[1]}
  const division={gb,area}
  assert.equal((await mock(district,{geocodes:[from]}).run(amap.start,division)).matchedVillages,1)
  const steps=[{polyline:'114.511,38.13;114.55,38.16'}]
  const {run}=mock(district,{geocodes:[from]},{geocodes:[to]},{route:{paths:[{distance:150,steps}]}})
  assert.deepEqual((await run(amap.ride,division)).paths,[{steps:1,vertices:2,complete:true}])
  for (const geocodes of [[from,from],[to],[{...from,level:'乡镇'}],[{...from,adcode:'110108'}]])
    await assert.rejects(mock(district,{geocodes}).run(amap.ride,division),/mismatched village/)
})

test('bad parameters, absent key, redirects, echoed credentials and service failures do not leak',async()=>{
  const {calls,run}=mock()
  for (const command of [['admin','4'],['route','driving','1,2','3,4'],['category','abc'],
      ['name',''],['name','a|b'],['geocode','a','b'],['walk','x','y'],['route','driving','a','a']])
    await assert.rejects(run(command),/Expected/)
  assert.equal(calls.length,0)
  await assert.rejects(probe({...area,command:['admin','2']},''),/AMAP_KEY/)
  for (const rejection of [new Error('https://example.org?key='+key),{status:0,info:key,infocode:key},
      {status:'0',info:key,infocode:'10001'}]) {
    await assert.rejects(mock(rejection).run(['admin','1']),error=>{
      assert.doesNotMatch(error.message,/synthetic-service-key|https?:/)
      if (rejection.infocode==='10001') assert.match(error.message,/10001/)
      return true
    })
  }
})
