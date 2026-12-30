'use strict'

// One on-demand check on an authorised service host. On the gateway this
// single file runs on stdin. Neither POI records nor polylines leave it.
class ProbeError extends Error {}
function check(ok,message) {
  if (!ok) throw new ProbeError(message)
}
const term=value=>typeof value==='string' && value.length<=80 && !!value.trim() && !/[|\r\n]/.test(value)
const adcode=value=>typeof value==='string' && /^[1-9]\d{5}$/.test(value)
function coordinate(value) {
  if (typeof value!=='string' || !/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(value)) return false
  const [x,y]=value.split(',').map(Number)
  return Math.abs(x)<=180 && Math.abs(y)<=90
}
function validate({gb,area,command}) {
  check(typeof gb==='string' && /^156[1-9]\d{5}$/.test(gb) && term(area),'Invalid workbook division')
  check(Array.isArray(command) && command.every(v=>typeof v==='string'),'Invalid Amap command')
  const [mode,...args]=command
  const validEndpoint=name=>{
    if (!term(name) || coordinate(name)) return false
    if (mode==='route') return true
    if (!name.includes(area)) return false
    return (mode==='route-address' && /\d+号$/.test(name)) ||
      (mode==='route-village' && name.endsWith('村'))
  }
  const ok=mode==='admin' ? args.length===1 && /^[0-3]$/.test(args[0]) :
    mode==='name' || mode==='geocode' ? args.length===1 && term(args[0]) :
    mode==='category' ? args.length===1 && /^\d{6}$/.test(args[0]) :
    ['driving','walking','bicycling'].includes(args[0]) && args.length===3 &&
      args.slice(1).every(validEndpoint) && args[1]!==args[2]
  check(ok,'Expected admin, name, category, geocode, route, route-address or route-village')
  return {adcode:gb.slice(3),mode,sourceCRS:'GCJ-02'}
}

async function probe(plan,key,request=fetch,wait=()=>new Promise(resolve=>setTimeout(resolve,500))) {
  const meta=validate(plan)
  check(typeof key==='string' && !!key.trim(),'Set AMAP_KEY on the authorised service host')
  const {adcode:region,mode}=meta
  const [,value,origin,destination]=plan.command
  let calls=0
  async function get(path,params) {
    if (calls++) await wait()
    const url=new URL('https://restapi.amap.com/'+path)
    url.search=new URLSearchParams({...params,output:'JSON',key})
    let data
    try {
      const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(15000)})
      if (!response.ok) throw Error()
      data=await response.json()
    } catch {
      throw new ProbeError('Amap request failed at '+path)
    }
    const code=String(data?.infocode??'')
    check(String(data?.status)==='1' && code==='10000',
      'Amap rejected request'+(/^\d{5}$/.test(code)?' ('+code+')':''))
    return data
  }

  // A 2020 code may have been reassigned. Verify today's name and code
  // together, without downloading district geometry.
  const district=await get('v3/config/district',{keywords:region,extensions:'base',
    subdistrict:mode==='admin'?value:0})
  const roots=district.districts
  check(Array.isArray(roots) && roots.length===1 && roots[0]?.adcode===region &&
    roots[0].name===plan.area,'Check the current Amap district name and adcode against the workbook')
  const root=roots[0]
  if (mode==='admin') {
    const levels={province:0,city:0,district:0,street:0}
    let centers=0
    function visit(node,depth) {
      check(depth<=Number(value) && Object.hasOwn(levels,node.level) && adcode(node.adcode) &&
        Array.isArray(node.districts??[]),'Invalid Amap district tree')
      levels[node.level]++
      if (coordinate(node.center)) centers++
      for (const child of node.districts??[]) visit(child,depth+1)
    }
    visit(root,0)
    return {...meta,levels,centers}
  }

  // Checking one page is intentional. Counts refer to this page only.
  const inArea=p=>adcode(p.adcode) && p.adcode.startsWith(region.slice(0,
    region.endsWith('0000')?2:region.endsWith('00')?4:6))
  async function geocode(address) {
    // v3 city does not support county-level cities. Use a complete address
    // and check the returned adcode before counting any match.
    const {geocodes}=await get('v3/geocode/geo',{address})
    check(Array.isArray(geocodes),'Invalid Amap geocoding result')
    const within=geocodes.filter(p=>inArea(p) && coordinate(p.location))
    const doors=within.filter(p=>['门牌号','门址'].includes(p.level) && term(p.number) &&
      term(p.street) && address.endsWith(p.street+p.number))
    const villages=within.filter(p=>['村庄','村','村组级地名','乡村','自然村','行政村'].includes(p.level) &&
      address.endsWith('村') && p.formatted_address===address)
    return {returned:geocodes.length,within,doors,villages}
  }
  if (mode==='geocode') {
    const {returned,within,doors,villages}=await geocode(value)
    return {...meta,returned,located:within.length,matchedDoors:doors.length,matchedVillages:villages.length}
  }
  async function search(parameter) {
    const {pois}=await get('v5/place/text',{...parameter,region,city_limit:true,page_size:25,page_num:1})
    check(Array.isArray(pois) && pois.length<=25,'Invalid Amap POI page')
    const within=pois.filter(p=>inArea(p) && coordinate(p.location) && term(p.name))
    const exact=within.filter(p=>p.name===parameter.keywords)
    return {returned:pois.length,within,exact}
  }
  if (mode==='name' || mode==='category') {
    const {returned,within,exact}=await search(mode==='name'?{keywords:value}:{types:value})
    return {...meta,page:1,returned,located:within.length,withAddress:within.filter(p=>term(p.address)).length,
      ...(mode==='name'?{exact:exact.length}:{})}
  }

  // Resolve both ends in GCJ-02 within the same provider. Do not accept
  // pasted coordinates or silently select a similarly named POI.
  async function endpoint(name) {
    if (mode==='route-village') {
      const {returned,villages}=await geocode(name)
      check(returned===1 && villages.length===1,'Route endpoint missing or mismatched village')
      return villages[0].location
    }
    if (mode==='route-address') {
      const {returned,doors}=await geocode(name)
      check(returned===1 && doors.length===1,'Route endpoint missing or mismatched house number')
      return doors[0].location
    }
    const {returned,exact}=await search({keywords:name})
    check(returned<25 && exact.length===1,'Route endpoint missing, ambiguous or search page full')
    return exact[0].location
  }
  const format=xy=>xy.split(',').map(v=>Number(v).toFixed(6)).join(',')
  const a=format(await endpoint(origin)),b=format(await endpoint(destination))
  check(a!==b,'Coincident route endpoints')
  const {route}=await get('v5/direction/'+value,{origin:a,destination:b,show_fields:'polyline'})
  check(Array.isArray(route?.paths),'Invalid Amap route response')
  const summary=route.paths.map(({distance,steps})=>{
    check(Array.isArray(steps) && steps.length && Number(distance)>0 && Number.isFinite(Number(distance)),
      'Invalid Amap route steps')
    let vertices=0,complete=true
    for (const step of steps) {
      const line=typeof step.polyline==='string'?step.polyline.split(';'):[]
      if (line.length<2 || !line.every(coordinate) || new Set(line).size<2) complete=false
      else vertices+=line.length
    }
    return {steps:steps.length,vertices,complete}
  })
  return {...meta,travel:value,paths:summary}
}

async function main(args) {
  if (args[0]==='encoded' && module.id==='[stdin]') {
    const plan=JSON.parse(Buffer.from(args[1],'base64url'))
    return probe(plan,process.env.AMAP_KEY)
  }
  const [file,id,mode]=args
  check(args.length===3 && ['--check','--local','--gateway'].includes(mode),
    'Usage: node amap.js PLAN.json QUERY_ID (--check | --local | --gateway)')
  const {area,amap}=JSON.parse(require('node:fs').readFileSync(file,'utf8'))
  check(amap && Object.hasOwn(amap,id),'Unknown Amap check')
  const {lookup,gateway}=require('./common')
  const plan={gb:lookup(area),area:area.at(-1).trim(),command:amap[id]}
  const meta=validate(plan)
  if (mode==='--check') return {...meta,checkedOnly:true}
  return mode==='--gateway'?gateway('amap',plan):probe(plan,process.env.AMAP_KEY)
}

if (require.main===module || module.id==='[stdin]') {
  main(process.argv.slice(2)).then(summary=>console.log(JSON.stringify(summary)),error=>{
    console.error(error instanceof ProbeError?error.message:'Check Amap plan, workbook or gateway configuration')
    process.exitCode=1
  })
}
module.exports={probe,validate,main}
