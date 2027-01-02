'use strict'
// Public city routes only. The native listener is isolated on a private Docker network.
const http = require('node:http')
const fs = require('node:fs')
const crypto = require('node:crypto')
const {pipeline} = require('node:stream')
const catalog = require('./catalog.json')
const sha = data => crypto.createHash('sha256').update(data).digest('hex')
const datasets = new Map(), previews = new Map(), indices = new Map()
const immutable = 'public, max-age=31536000, immutable'
const prefix = '/terra/v1/'
for (const [city, info] of Object.entries(catalog.cities)) {
  for (const tile of info.images) {
    const path = city+'/'+tile+'.webp'
    previews.set(prefix+'planar/'+path,fs.readFileSync('previews/'+path))
  }
  for (const part of info.parts) {
    const path = 'data/'+info.batch+'/pair-'+part.block+'/'
    const meta = JSON.parse(fs.readFileSync(path+'imagery/imagery.json'))
    if (meta.kind !== 'planar-tms' || meta.matrix.maximum_level !== 5 ||
        !part.id.startsWith(meta.id+'-') || datasets.has(part.id)) throw Error(part.id)
    const base = prefix+'imagery/'+part.id
    const texture = {...meta.matrix, kind:meta.kind, id:part.id, tile_size:256,
      bounds:[[0,0],[2048,2048]], url_template:base+'/{z}/{x}/{y}.jpg',
      manifest_url:base+'/manifest'}
    datasets.set(part.id,{path, texture, part, city, revision:meta.revision})
  }
}

const atlases = new Map()
for (const [city, info] of Object.entries(catalog.cities)) {
  const id = 'nz-city-' + info.revision
  const roots = new Map(), overview = new Map()
  const cells = info.parts.map(part=>{
    const [x,y] = part.block.split('-').map(Number)
    if (part.bounds[0] !== info.origin[0]+x*2048 || part.bounds[1] !== info.origin[1]+y*2048)
      throw Error('Unexpected block origin')
    roots.set(x+','+(15-y),part)
    return [x,15-y,part.low-1,part.high+1]
  })
  const dir = 'previews/'+city+'/atlas/'
  for (const filename of fs.readdirSync(dir)) {
    if (/^[0-3]-\d-\d\.jpg$/.test(filename))
      overview.set(filename.replaceAll('-','/'),fs.readFileSync(dir+filename))
  }
  if (!overview.has('0/0/0.jpg')) throw Error('Missing atlas root')
  const bounds = [[0,0],[32768,32768]], base = prefix+'datasets/'+id+'/'
  const texture = {...datasets.get(info.parts[0].id).texture,id,bounds,maximum_level:9,
    url_template:prefix+'imagery/'+id+'/{z}/{x}/{y}.jpg',manifest_url:prefix+'imagery/'+id+'/manifest'}
  const manifest = {schema:'terra.dataset-manifest',schema_version:1,format_version:1,
    dataset_id:id,content_revision:id,patch_dim:64,height_scale:1/512,levels:{minimum:0,maximum:10},
    transform:{kind:'planar',radius:0,bounds},textures:[texture],planar_atlas:{depth:4,cells},
    endpoints:{root:base+'roots/{i}/{j}/{k}',detail:base+'patches/{i}/{j}/{k}'},
    georeference:{city,crs:catalog.crs,origin:info.origin}}
  atlases.set(id,{info,roots,manifest,overview,texture})
  info.dataset=id
}

function tileIndex(ds) {
  if (indices.has(ds)) return indices.get(ds)
  const map = new Map()
  let offset = 0
  for (const line of fs.readFileSync(ds.path+'imagery/tiles.index','ascii').trim().split('\n')) {
    const [z,x,y,n,digest] = line.split(' '), size = Number(n)
    const key = z+'/'+x+'/'+y+'.jpg'
    if (map.has(key) || !Number.isSafeInteger(size) || size <= 0 || size > 1048576 ||
        !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid JPEG index')
    map.set(key,{offset,size,digest})
    offset += size
  }
  if (map.size !== 1365 || offset !== fs.statSync(ds.path+'imagery/imagery.pack').size)
    throw Error('Invalid pack')
  if (indices.size >= 12) indices.delete(indices.keys().next().value)
  indices.set(ds,map)
  return map
}

function handler(req,res) {
  let path = req.url.split('?')[0]
  const end = code => res.writeHead(code).end()
  if (!['GET','HEAD'].includes(req.method)) return end(405)
  const send = (data,type='application/json',cache='no-cache',sum=sha(data)) => {
    const etag = '"'+sum+'"'
    res.setHeader('ETag',etag)
    res.setHeader('Cache-Control',cache)
    if (req.headers['if-none-match']===etag) return end(304)
    res.writeHead(200,{'Content-Type':type,'Content-Length':data.length})
    res.end(req.method==='HEAD'?null:data)
  }
  if (path === prefix+'planar/catalog') return send(Buffer.from(JSON.stringify(catalog)))
  if (previews.has(path)) return send(previews.get(path),'image/webp')
  const match = /^\/terra\/v1\/(datasets|imagery)\/([a-z0-9-]+)\/(.+)$/.exec(path)
  if (!match) return end(404)
  let [,kind,id,tail] = match
  const atlas = atlases.get(id)
  if (atlas) {
    if (tail === 'manifest') return send(Buffer.from(JSON.stringify(kind === 'datasets' ? atlas.manifest : atlas.texture)))
    if (kind === 'imagery') {
      const preview=atlas.overview.get(tail)
      if (preview) return send(preview,'image/jpeg',immutable)
      const tile=/^([4-9])\/(\d{1,3})\/(\d{1,3})\.jpg$/.exec(tail)
      if (!tile) return end(404)
      const [,z,x,y] = tile.map(Number), size = 2**(z-4)
      const part = atlas.roots.get(Math.floor(x/size)+','+Math.floor(y/size))
      if (!part) return end(404)
      id=part.id
      tail=(z-4)+'/'+(x%size)+'/'+(y%size)+'.jpg'
    } else {
      const record=/^((?:roots|patches)\/-?\d+\/-?\d+\/)([0-9]{1,3})$/.exec(tail)
      const part=record && atlas.info.parts[Number(record[2])]
      if (!part) return end(404)
      id=part.id
      tail=record[1]+'268435456'
      path=prefix+'datasets/'+id+'/'+tail
    }
  }
  const ds = datasets.get(id)
  if (!ds) return end(404)
  if (match[1] === 'imagery') {
    if (tail === 'manifest') return send(Buffer.from(JSON.stringify({...ds.texture, revision:ds.revision})))
    if (tail === 'coverage.png' || tail === 'alpha.png')
      return fs.readFile(ds.path+tail,(err,b)=>err?end(500):send(b,'image/png',immutable))
    const tile = tileIndex(ds).get(tail)
    if (!tile) return end(404)
    const buffer = Buffer.alloc(tile.size)
    fs.open(ds.path+'imagery/imagery.pack','r',(err,fd)=>{
      if (err) return end(500)
      fs.read(fd,buffer,0,tile.size,tile.offset,(error,n)=>{
        fs.close(fd,()=>{})
        if (error || n!==tile.size || sha(buffer)!==tile.digest) return end(500)
        send(buffer,'image/jpeg',immutable,tile.digest)
      })
    })
    return
  }
  if (!/^(manifest|availability\.bin|bootstrap\.bin|(?:roots|patches)\/-?\d+\/-?\d+\/-?\d+)$/.test(tail))
    return end(404)
  const manifest = tail === 'manifest'
  const headers = {}
  if (!manifest && req.headers['if-none-match']) headers['if-none-match']=req.headers['if-none-match']
  const upstream = http.request({hostname:'native',port:8080,path,headers,
    method:manifest?'GET':req.method,timeout:20000}, reply=>{
    if (manifest && reply.statusCode === 200) {
      const chunks = []
      reply.on('data',b=>chunks.push(b)).on('error',()=>res.destroy()).on('end',()=>{
        try {
          const doc=JSON.parse(Buffer.concat(chunks))
          if (doc.content_revision!==ds.part.id || doc.dataset_id!==ds.part.id.slice(0,-17) || doc.transform.kind!=='planar' ||
              Math.abs(doc.height_scale-1/512)>1e-8) return end(502)
          doc.textures=[ds.texture]
          doc.levels.maximum=doc.availability.max_reconstructable_level
          doc.georeference={crs:catalog.crs,bounds:ds.part.bounds,origin:'southwest',city:ds.city}
          send(Buffer.from(JSON.stringify(doc)))
        } catch {end(502)}
      })
      return
    }
    const keep = {}
    for (const [name,value] of Object.entries(reply.headers))
      if (/^(content-type|content-length|etag|cache-control|x-terra-.*)$/.test(name)) keep[name]=value
    res.writeHead(reply.statusCode,keep)
    pipeline(reply,res,()=>{})
  })
  upstream.on('timeout',()=>upstream.destroy())
  upstream.on('error',()=>res.headersSent?res.destroy():end(502))
  upstream.end()
}
http.createServer((req,res)=>{
  try {handler(req,res)} catch {res.writeHead(500).end()}
}).listen(8080,'0.0.0.0')
