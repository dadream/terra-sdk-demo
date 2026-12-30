'use strict'

const {test}=require('node:test')
const assert=require('node:assert/strict')
const {client,run}=require('../tools/showcase/tianditu')

const token='synthetic-drive-credential'
const origin='101.9783,30.05716',dest='101.49139,30.04785'
const args=['drive',origin,dest]
const distance='<distance>78.06</distance>'
const line='<routelatlon>'+origin+';101.97826,30.05739;'+dest+'; </routelatlon>'
const result=fields=>'<result><parameters><key>'+token+'</key></parameters>'+fields+'</result>'
const mock=body=>async()=>new Response(body,{headers:{'content-type':'text/html'}})
const wait=()=>{}
const checkError=error=>{
  assert.doesNotMatch(String(error),/synthetic-drive-credential|tk=|<key>|<result>|https:\/\//)
  return true
}

test('drive requests style 0 and retains only the planned geometry and kilometre distance',async()=>{
  let request,waited=0
  const body='<?xml version="1.0" encoding="UTF-8"?>\n'+result(
    '<routes><item><streetDistance>4</streetDistance><strguide>Instruction</strguide></item></routes>'+
    distance+'<duration>150</duration>'+line).replace('<result>',
      "<result orig='"+origin+"' mid=''        dest='"+dest+"'>")
  const data=await run(args,token,async(url,options)=>{
    request={url,options}
    return mock(body)()
  },()=>{waited++})
  const {url,options}=request
  assert.equal(url.origin+url.pathname,'https://api.tianditu.gov.cn/drive')
  assert.equal(options.redirect,'error')
  assert.ok(options.signal instanceof AbortSignal)
  assert.equal(url.searchParams.get('tk'),token)
  assert.equal(url.searchParams.get('type'),'search')
  assert.deepEqual(JSON.parse(url.searchParams.get('postStr')),{orig:origin,dest,style:0})
  assert.equal(waited,1)
  assert.deepEqual(data,{source:'天地图驾车路线规划',sourceCRS:'EPSG:4490',kind:'planned-driving',
    distanceKm:78.06,coordinates:[[101.9783,30.05716],[101.97826,30.05739],[101.49139,30.04785]]})
})

test('invalid or coincident driving endpoints stop before any network access',async()=>{
  let calls=0
  for (const argv of [['drive'],['drive',origin],[...args,'extra'],
    ...['',origin,'101.978300,30.057160','101,','101,91','181,36','1e2,30','1,2,3',null].map(s=>['drive',origin,s])])
    await assert.rejects(run(argv,token,()=>{calls++},wait),checkError)
  assert.equal(calls,0)
})

test('driving responses require a single result, positive distance and at least two distinct valid vertices',async()=>{
  const good=result(distance+line)
  for (const xml of [JSON.stringify({status:403,message:token}),'<html>'+good+'</html>',
    good+good,good.slice(0,-9),result('<status>403</status>'+distance+line),
    result('<error>'+token+'</error>'+distance+line),result(distance),result(line),
    result(distance+line+line),result(distance+line+distance),result(distance+line+'<distance/>'),
    ...['','0','-2','Infinity','1e4','0x10',token].map(s=>result('<distance>'+s+'</distance>'+line)),
    ...['','1,2','1,2;1.0,2','101,30;181,30','1,2;3,91','1,2;;3,4','1,2;3,','1,2;3,4,5',token]
      .map(s=>result(distance+'<routelatlon>'+s+'</routelatlon>'))])
    await assert.rejects(run(args,token,mock(xml),wait),checkError)
})

test('transport errors, rejected HTTP responses and credential echoes never include the raw URL or XML',async()=>{
  for (const request of [async url=>{ throw Error('Failed '+url.href) },
    async()=>new Response(result(distance+line),{status:403}),
    async()=>({ok:true,text:async()=>{ throw Error('Bad XML '+result(token)) }})])
    await assert.rejects(client(token,request,wait).drive(origin,dest),{message:'Tianditu request failed'})
  await assert.rejects(run(args,'78.06',mock(result(distance+line)),wait),/unsafe output/)
})
