'use strict'

const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const {aerialGateway} = require('./aerial')
const {imageryGateway} = require('./imagery')
const {imageryBudget} = require('./imagery_budget')
const {terrainRelay} = require('./terrain_relay')
const {control, UpstreamRequests} = require('./control')

function origin(value, name, external = false) {
  if (!value) return
  let url
  try { url = new URL(value) } catch {}
  if (!url || url.origin !== value ||
      !(url.protocol === 'http:' || external && url.protocol === 'https:'))
    throw Error('Invalid origin in ' + name)
  return value
}

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.tgz': 'application/gzip', '.gz': 'application/gzip', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'
}

function status(res, code) {
  res.writeHead(code, {'Cache-Control': 'no-store'})
  res.end()
}

async function staticFile(req, res, site, pathname, aerial) {
  let parts
  try { parts = decodeURIComponent(pathname).split('/') } catch { return status(res, 400) }
  if (parts.some(part => part.startsWith('.') || part.includes('\\') || part.includes('\0')))
    return status(res, 403)
  try {
    let file = path.join(site, ...parts)
    if ((await fs.promises.stat(file)).isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(308, {Location: pathname + '/'})
        return res.end()
      }
      file = path.join(file, 'index.html')
    }
    // Only a read-only, generated site should be mounted. Never serve links
    // out of the site into the gateway's data volumes or environment.
    if (await fs.promises.realpath(file) !== file) return status(res, 403)
    const stat = await fs.promises.stat(file)
    if (!stat.isFile()) return status(res, 404)
    const headers = {'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'}
    if (aerial && file === path.join(site, 'demo/globe/index.html')) {
      const ids = aerial.options(req)
      if (ids.length) {
        const text = await fs.promises.readFile(file, 'utf8')
        const tag = '<meta name="terra-local-imagery" data-root="' + aerial.root +
          '" content="' + ids.join(',') + '">'
        res.writeHead(200, {...headers, 'Cache-Control':'no-store'})
        return res.end(req.method === 'HEAD' ? undefined : text.replace('</head>', tag + '</head>'))
      }
    }
    res.writeHead(200, {...headers, 'Content-Length': stat.size})
    if (req.method === 'HEAD') return res.end()
    const stream = fs.createReadStream(file)
    stream.on('error', () => res.destroy())
    res.on('close', () => stream.destroy())
    stream.pipe(res)
  } catch {
    if (!res.headersSent) status(res, 404)
    else res.destroy()
  }
}

async function createGateway(env, clients = {}) {
  const site = env.SITE_ROOT && fs.realpathSync(env.SITE_ROOT)
  if (site && (site === path.parse(site).root || !fs.statSync(site).isDirectory()))
    throw Error('Invalid SITE_ROOT')
  const relay = origin(env.TERRA_UPSTREAM_ORIGIN,'TERRA_UPSTREAM_ORIGIN')
  // Relay mode uses only the configured gateway, even if a parent process
  // exported provider credentials or an unrelated direct origin.
  if (relay) env = Object.fromEntries(Object.entries(env).filter(([key]) =>
    ['TERRA_UPSTREAM_ORIGIN','TERRA_WORKSTATION_LAN_ADDRESS','TERRA_BLUE_MARBLE_REVISION','TERRA_SRTM_REVISION','TERRA_GLO90_REVISION'].includes(key) ||
    key.startsWith('TERRA_TERRAIN_') ||
    key.startsWith('TERRA_IMAGERY_') && !key.endsWith('_ORIGIN')))
  const publicOrigin = origin(env.TERRA_IMAGERY_PUBLIC_ORIGIN, 'TERRA_IMAGERY_PUBLIC_ORIGIN', true)
  const blue = relay || origin(env.TERRA_IMAGERY_ORIGIN, 'TERRA_IMAGERY_ORIGIN')
  const cSource = origin(env.TERRA_TIANDITU_C_ORIGIN,'TERRA_TIANDITU_C_ORIGIN')
  const sources = blue || cSource || env.TIANDITU_TOKEN || env.BING_MAPS_KEY ||
    env.TERRA_BING_AERIAL_GENERATION || env.TERRA_ESRI_MAPSERVER
  if (sources && !relay && !publicOrigin) throw Error('TERRA_IMAGERY_PUBLIC_ORIGIN is required for imagery')
  const admit = imageryBudget(env)
  const upstream = new UpstreamRequests()
  const terrainOrigin = relay || origin(env.TERRA_TERRAIN_ORIGIN || 'http://terrain-gateway:8080','TERRA_TERRAIN_ORIGIN')
  const planarOrigin = relay || origin(env.TERRA_PLANAR_ORIGIN, 'TERRA_PLANAR_ORIGIN')
  const srtm = env.TERRA_SRTM_REVISION, glo90 = env.TERRA_GLO90_REVISION
  // The workstation uses a single trusted transport. Only public dataset
  // identifiers may be pinned here, never a secondary host or credentials.
  if (relay && (srtm || glo90) && !(srtm && glo90 && env.TERRA_BLUE_MARBLE_REVISION))
    throw Error('The dual terrain relay needs SRTM, GLO90 and Blue Marble revisions')
  const secondary = relay && srtm ? relay : origin(env.TERRA_GLO90_ORIGIN, 'TERRA_GLO90_ORIGIN')
  let registry, catalog
  if (srtm || glo90 || secondary) {
    if (!secondary || srtm === glo90 ||
        ![srtm,glo90].every(id => /^[a-f0-9]{16}$/.test(id)))
      throw Error('Expected SRTM and GLO-90 origins with distinct revisions')
    const primary = {origin:terrainOrigin, revision:'globe-' + srtm, dim:64}
    const global = {origin:secondary, revision:'globe-' + glo90, dim:128}
    registry = new Map([['globe',primary],[primary.revision,primary],[global.revision,global]])
    for (const [id, current] of [[env.TERRA_SRTM_PREVIOUS_REVISION, primary],
                                 [env.TERRA_GLO90_PREVIOUS_REVISION, global]]) {
      if (!id) continue
      const revision = 'globe-' + id
      if (!/^[a-f0-9]{16}$/.test(id) || registry.has(revision))
        throw Error('Expected distinct retained terrain revisions')
      registry.set(revision, {...current,revision})
    }
    // Public descriptors are an explicit allowlist. Never enumerate a private
    // registry, a user job, credentials or upstream URLs in the public catalog.
    const terrain = [primary,global].map(({revision,dim},i) => ({
      sourceId:i ? 'glo90' : 'srtm',mode:'globe',revision,patchDim:dim,
      manifestPath:'/terra/v1/datasets/' + revision + '/manifest',
      capabilities:{availability:true,bootstrap:'TBT1',prefixClosed:true}
    }))
    const imagery = []
    const revision = env.TERRA_BLUE_MARBLE_REVISION
    if (blue && revision) imagery.push({sourceId:'blue-marble',revision,srs:'EPSG:4326',
      manifestPath:'/terra/v1/imagery/blue-marble/revisions/' + revision + '/manifest',batch:1})
    if (relay || env.TIANDITU_TOKEN || cSource) imagery.push({sourceId:'tianditu-img-c',srs:'EPSG:4490',
      manifestPath:'/terra/v1/imagery/tianditu-img-c/manifest',batch:1})
    if (relay || env.TIANDITU_TOKEN) imagery.push({sourceId:'tianditu-img-w',srs:'EPSG:3857',
      manifestPath:'/terra/v1/imagery/tianditu-img-w/manifest',batch:2})
    if (relay || env.BING_MAPS_KEY || env.TERRA_BING_AERIAL_GENERATION) imagery.push({sourceId:'bing-aerial',
      discoveryPath:'/terra/v1/imagery/aerial/bing-aerial',srs:'EPSG:3857',batch:2})
    if (relay || env.TERRA_ESRI_MAPSERVER) imagery.push({sourceId:'esri-world-imagery',
      discoveryPath:'/terra/v1/imagery/aerial/esri-world-imagery',srs:'EPSG:3857',batch:2})
    const generation = require('node:crypto').createHash('sha256').update(JSON.stringify([terrain,imagery]))
      .digest('hex').slice(0,24)
    catalog = {etag:'"' + generation + '"',body:Buffer.from(JSON.stringify({
      schema:'terra.public-catalog.v1',generation,terrain,imagery
    }) + '\n')}
  }
  const onRequest = () => observer.count()
  const terrain = terrainRelay(terrainOrigin, upstream, Number(env.TERRA_TERRAIN_CONCURRENCY || 12),
    planarOrigin, {registry, onRequest, maxBytes:Number(env.TERRA_TERRAIN_MEMORY_MIB ?? 16) * 1024 * 1024})
  const aerial = sources && aerialGateway(env, upstream, clients.aerial)
  const imagery = sources && imageryGateway(blue, upstream, Number(env.TERRA_IMAGERY_CONCURRENCY || (relay ? 32 : 24)),
    {env, aerial, onRequest, admit, tiandituClient:clients.tianditu})
  const observer = control(upstream, terrain, aerial, imagery)
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\'))
      return status(res, 400)
    if (observer.handle(req, res)) return
    const pathname = req.url.split('?')[0]
    if (clients.selection && pathname.startsWith('/api/terrain/v1/'))
      return clients.selection(req,res)
    if (imagery && imagery.accepts(req)) return imagery.handle(req, res)
    if (req.method !== 'GET' && req.method !== 'HEAD') return status(res, 405)
    if (catalog && req.url === '/api/datasets/v1/catalog') {
      res.setHeader('Cache-Control','public, no-cache')
      res.setHeader('ETag',catalog.etag)
      if (req.headers['if-none-match'] === catalog.etag) return res.writeHead(304).end()
      res.writeHead(200, {'Content-Type':'application/json', 'Content-Length':catalog.body.length})
      return res.end(req.method === 'HEAD' ? undefined : catalog.body)
    }
    if (terrain.handle(req, res)) return
    if (aerial && pathname.startsWith(aerial.root)) {
      if (req.url !== pathname) return status(res,400)
      if (admit(req,res)) return aerial.handle(req,res)
      return
    }
    if (pathname === '/healthz') {
      res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'})
      return res.end(JSON.stringify({service:'terra-demo-gateway', status:'ok'}) + '\n')
    }
    if (pathname === '/favicon.ico') return status(res, 204)
    if (!site || pathname.startsWith('/terra/')) return status(res, 404)
    return staticFile(req, res, site, pathname, aerial)
  })
  let stopped
  function stop() {
    if (!stopped) {
      const closed = new Promise(resolve => server.close(resolve))
      server.closeAllConnections()
      terrain.close()
      if (aerial) aerial.close()
      for (const request of upstream) request.destroy()
      stopped = Promise.all([closed, imagery && imagery.close()])
    }
    return stopped
  }
  return {server, stop}
}

async function main() {
  const port = Number(process.env.PORT || 8080)
  const host = process.env.HOST || '0.0.0.0'
  const {server, stop} = await createGateway(process.env)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  server.on('error', error => {
    console.error('Gateway failed to listen', error.code)
    process.exitCode = 1
    stop()
  })
  server.listen(port, host, () => console.log('Terra gateway listening on port ' + server.address().port))
}
if (require.main === module) main().catch(error => {
  console.error('Could not start Terra gateway', error.message)
  process.exitCode = 1
})
module.exports = {createGateway}
