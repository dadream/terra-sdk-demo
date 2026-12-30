'use strict'

// This file also runs by itself via "node - ... < tianditu.js" in the gateway.
// Only allowlisted fields leave the gateway. Keep credentials out of CLI arguments.
const validGb = code=>typeof code==='string' && /^156[1-9]\d{5}$/.test(code)
const validName = name=>typeof name==='string' && !!name.trim() && name.length<=120
const validBox = b=>Array.isArray(b) && b.length===4 && validXY(b[0],b[1]) &&
  validXY(b[2],b[3]) && b[0]<b[2] && b[1]<b[3]
const validXY = (x,y)=>Number.isFinite(x) && Number.isFinite(y) && Math.abs(x)<=180 && Math.abs(y)<=90
const contains = ([w,s,e,n],x,y)=>w<=x && x<=e && s<=y && y<=n
const sleep = ()=>new Promise(resolve=>setTimeout(resolve,300))

class QueryError extends Error {}

function safeJSON(data,token) {
  const text=JSON.stringify(data)
  if (!token || text.includes(token) || /tk=|tk%3d/i.test(text)) throw new QueryError('unsafe output')
  return text
}

function drivePoint(value) {
  if (typeof value!=='string' || !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(value.trim()))
    throw new QueryError('Invalid driving coordinate')
  const xy=value.split(',').map(Number)
  if (!validXY(...xy)) throw new QueryError('Invalid driving coordinate')
  return xy
}

// /drive returns XML as text/html, including the credential in <parameters>.
// Read only plain numeric fields of a single result. Never forward the XML,
// echoed request, turn instructions or upstream error messages.
function plannedDrive(text) {
  const xml=text.trim().replace(/^<\?xml\s[^>]*\?>\s*/i,'')
    .replace(/^<result(?:\s+(?:orig|mid|dest)=(?:'[-\d.,; ]*'|"[-\d.,; ]*"))+\s*>/i,'<result>')
  const invalid=()=>new QueryError('Invalid driving response')
  if (!/^<result>[\s\S]*<\/result>$/i.test(xml) || /<!|<error\b/i.test(xml)) throw invalid()
  function field(name,optional=false) {
    const tags=[...xml.matchAll(new RegExp('</?'+name+'\\b[^>]*>','gi'))]
    if (optional && !tags.length) return null
    if (tags.length!==2 || tags[0][0].toLowerCase()!=='<'+name+'>' ||
        tags[1][0].toLowerCase()!=='</'+name+'>') throw invalid()
    return xml.slice(tags[0].index+tags[0][0].length,tags[1].index).trim()
  }
  field('result')
  const status=field('status',true)
  if (status!==null && !['0','200'].includes(status)) throw invalid()
  const km=field('distance'),distanceKm=Number(km)
  if (!/^\d+(?:\.\d+)?$/.test(km) || !Number.isFinite(distanceKm) || distanceKm<=0) throw invalid()
  const coordinates=field('routelatlon').replace(/;$/,'').split(';').map(drivePoint)
  const [a,b]=coordinates[0]
  if (!coordinates.some(([x,y])=>x!==a || y!==b)) throw invalid()
  return {source:'天地图驾车路线规划',sourceCRS:'EPSG:4490',kind:'planned-driving',distanceKm,coordinates}
}

function client(token,request=fetch,wait=sleep) {
  if (!token) throw new QueryError('Missing Tianditu token')
  async function get(path,query,format='json') {
    const url = new URL('https://api.tianditu.gov.cn/'+path)
    url.search = new URLSearchParams({...query,tk:token})
    try {
      const response = await request(url,{redirect:'error',signal:AbortSignal.timeout(18000)})
      if (!response.ok) throw new QueryError('Tianditu HTTP error')
      return await response[format]()
    } catch {
      // Transport exceptions can contain the complete URL.
      throw new QueryError('Tianditu request failed')
    }
  }
  async function drive(origin,destination) {
    const orig=drivePoint(origin).join(','),dest=drivePoint(destination).join(',')
    if (orig===dest) throw new QueryError('Expected distinct driving endpoints')
    const text=await get('drive',{type:'search',postStr:JSON.stringify({orig,dest,style:0})},'text')
    const result=plannedDrive(text)
    safeJSON(result,token)
    await wait()
    return result
  }
  async function administrative(keyword,childLevel=2) {
    if (!validGb(keyword) || !Number.isInteger(childLevel) || childLevel<0 || childLevel>4)
      throw new QueryError('Expected a nine-digit GB code and a child level from 0 to 4')
    const reply=await get('v2/administrative',{keyword,childLevel,extensions:false})
    const roots=reply.data?.district
    if (reply.status!==200 || !Array.isArray(roots) || roots.length!==1 || roots[0].gb!==keyword)
      throw new QueryError('Unexpected administrative root')
    const seen=new Set()
    function point(node,depth,parent) {
      const {gb,pgb,name,level,center,children=[],boundary}=node
      if (typeof gb!=='string' || !/^156\d+$/.test(gb) || seen.has(gb) || !validName(name) ||
          typeof pgb!=='string' || !Number.isInteger(level) || level<0 || level>4 || !validXY(center?.lng,center?.lat) || boundary ||
          !Array.isArray(children) || depth>childLevel ||
          (parent && (pgb!==parent.gb || level>=parent.level))) throw new QueryError('Invalid administrative hierarchy')
      seen.add(gb)
      const row={gb,pgb,name,center:{lng:center.lng,lat:center.lat},level}
      if (children.length || (depth<childLevel && level>2))
        row.children=children.map(child=>point(child,depth+1,row))
      return row
    }
    const result={status:200,data:{district:[point(roots[0],0)]}}
    safeJSON(result,token)
    return result
  }

  async function search({queryType,specify,keyWord,dataTypes,mapBound,level},accept=()=>true) {
    let args
    if (queryType===13 && validGb(specify) && /^\d{6}$/.test(dataTypes)) args={queryType,specify,dataTypes}
    else if (queryType===12 && validGb(specify) && validName(keyWord)) args={queryType,specify,keyWord}
    else if (queryType===2 && validName(keyWord) && validBox(mapBound) &&
        Number.isInteger(level) && level>=1 && level<=20)
      args={queryType,keyWord,mapBound:mapBound.join(','),level}
    else throw new QueryError('Invalid search parameters')
    const pages=[]
    let start=0,total
    do {
      const query={...args,start,count:300,show:2}
      const reply=await get('v2/search',{type:'query',postStr:JSON.stringify(query)})
      const status=Number(reply.status?.infocode ?? reply.status)
      const rows=reply.pois ?? []
      const raw=reply.count===undefined && !rows.length ? 0 : reply.count
      const size=typeof raw==='number' || (typeof raw==='string' && /^\d+$/.test(raw))?Number(raw):NaN
      if (status!==1000 || !Number.isSafeInteger(size) || size<0 || !Array.isArray(rows) ||
          rows.length>query.count || start+rows.length>size || (!rows.length && start<size))
        throw new QueryError('Invalid search response')
      if (total!=null && total!==size) throw new QueryError('Search count changed')
      if (size>1500 || pages.length>=50) throw new QueryError('Narrow the search to at most 1500 results and 50 pages')
      total=size
      const points=[]
      for (const row of rows) {
        const {name,lonlat,countyCode,typeCode,typeName,hotPointID,address,province,city,county}=row
        const xy=typeof lonlat==='string'?lonlat.split(','):[]
        if (xy.length!==2 || xy.some(v=>!v.trim()) || !validXY(...xy.map(Number)) ||
            !validName(name) || !validName(hotPointID)) throw new QueryError('Invalid search point')
        const p={name,lonlat,countyCode,typeCode,typeName,hotPointID,address,province,city,county}
        if (Object.values(p).some(v=>v!=null && typeof v!=='string')) throw new QueryError('Invalid search fields')
        const [x,y]=xy.map(Number)
        if ((queryType!==2 || contains(mapBound,x,y)) && accept(p,x,y)) points.push(p)
      }
      pages.push({query,status,total,received:rows.length,points})
      start+=rows.length
      await wait()
    } while (start<total)
    safeJSON(pages,token)
    return pages
  }

  async function geocode(keyWord) {
    if (!validName(keyWord)) throw new QueryError('Missing address')
    const reply=await get('geocoder',{ds:JSON.stringify({keyWord})})
    const {lon,lat,level,score}=reply.location||{}
    if (String(reply.status)!=='0' || !validXY(Number(lon),Number(lat)) ||
        [lon,lat].some(n=>n==null || String(n).trim()==='') ||
        [lon,lat,level,score].some(v=>v!=null && !['string','number'].includes(typeof v)))
      throw new QueryError('Invalid geocoding result')
    const result={keyWord,status:reply.status,lon,lat,level,score}
    safeJSON(result,token)
    await wait()
    return result
  }
  return {administrative,search,geocode,drive}
}

// Preserve source order, count each query before deduplication, and flag
// conflicting coordinates instead of silently picking one of them.
function byId(points) {
  const ids=new Map()
  for (const p of points) {
    if (!validName(p.hotPointID)) throw new QueryError('Missing hotPointID')
    const previous=ids.get(p.hotPointID)
    if (!previous) ids.set(p.hotPointID,p)
    else if (['lonlat','name','countyCode','typeCode','address'].some(key=>previous[key]!==p[key]))
      throw new QueryError('Conflicting hotPointID')
  }
  return ids
}

function merge(pages) {
  const queries=[]
  for (const {query,total,received,points} of pages) {
    const {start,...args}=query
    if (!start) queries.push({...args,total,received:0,kept:0})
    const stats=queries.at(-1)
    stats.received+=received
    stats.kept+=points.length
  }
  const ids=byId(pages.flatMap(page=>page.points))
  return {source:'天地图地名搜索 V2',sourceCRS:'EPSG:4490',queries,points:[...ids.values()]}
}

// A case can send a compact plan to the same stdin driver. Keep the full
// page counts for auditing, even when only a few records fall inside the box.
async function batch(plan,token,request,wait) {
  const api=client(token,request,wait)
  const {queries,addresses,counties,bounds}=plan
  const items=queries ?? addresses
  if (!Array.isArray(items) || !items.length || items.length>80 || (queries && addresses) ||
      (counties && (!Array.isArray(counties) || !counties.every(validGb))) ||
      (bounds && !validBox(bounds))) throw new QueryError('Invalid query plan')
  const rows=[]
  if (addresses) {
    for (const {name,keyWord} of addresses) {
      if (!validName(name)) throw new QueryError('Missing address name')
      rows.push({name,...await api.geocode(keyWord)})
    }
  } else {
    const keep=(point,x,y)=>(!counties || counties.includes(point.countyCode)) &&
      (!bounds || contains(bounds,x,y))
    for (const query of queries) rows.push(...await api.search(query,keep))
  }
  safeJSON(rows,token)
  return rows
}

async function run([mode,code,...values],token,request,wait) {
  if (mode==='batch' && !values.length)
    return batch(JSON.parse(Buffer.from(code,'base64url')),token,request,wait)
  const api=client(token,request,wait)
  if (mode==='admin' && values.length<=1)
    return api.administrative(code,values.length?Number(values[0]):2)
  if (mode==='geocode' && !values.length) return api.geocode(code)
  if (mode==='drive' && values.length===1) return api.drive(code,values[0])
  if (mode==='view' && values.length===2 && code.split(',').every(v=>v.trim())) {
    const mapBound=code.split(',').map(Number)
    return merge(await api.search({queryType:2,mapBound,level:Number(values[0]),keyWord:values[1]}))
  }
  if (!['name','category'].includes(mode) || !values.length || values.length>80)
    throw new QueryError('Expected admin, name, category, view, geocode or drive')
  const pages=[]
  for (const term of values) {
    const query=mode==='name'?{queryType:12,specify:code,keyWord:term}:{queryType:13,specify:code,dataTypes:term}
    // V2 may return near matches outside the named county.
    const keep=p=>code.endsWith('00') || p.countyCode===code
    pages.push(...await api.search(query,keep))
  }
  return merge(pages)
}

function output(promise,token) {
  promise.then(result=>console.log(safeJSON(result,token))).catch(error=>{
    console.error(error instanceof QueryError ? error.message : 'Tianditu query failed. Check the query and gateway.')
    process.exitCode=1
  })
}

module.exports={client,byId,merge,batch,run,output,safeJSON}
if (require.main===module || module.id==='[stdin]') {
  const token=process.env.TIANDITU_TOKEN
  // Encoded argument arrays survive remote shells, including spaces in names.
  const args=process.argv.slice(2)
  output(Promise.resolve().then(()=>run(args[0]==='encoded'?
    JSON.parse(Buffer.from(args[1],'base64url')):args,token)),token)
}
