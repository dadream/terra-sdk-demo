'use strict'

const http = require('node:http')
const {terrainCache} = require('./terrain_cache')

// The builder owns snapshots and protocol semantics. Forward matching Terra v1
// paths unchanged. Never accept an upstream URL or query from an HTTP client.
const route = /^\/terra\/v1\/datasets\/ps-1k\/(?:manifest|availability\.bin|bootstrap\.bin|(?:roots|patches)(?:\/-?\d{1,10}){3})$/
// The optional planar reference service owns its matching imagery too.
const planarTile = /^\/terra\/v1\/imagery\/ps-1k\/([0-2])\/([0-3])\/([0-3])\.jpg$/
const responseHeaders = ['content-type','content-length','x-terra-format-version','x-terra-checksum',
  'x-terra-no-descendants','retry-after','cache-control','age','etag','last-modified']

function terrainRelay(origin, upstream, concurrency, planarOrigin, {registry, onRequest, maxBytes}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
    throw Error('Invalid terrain concurrency')
  const globe = terrainCache(origin, upstream, {registry, onRequest, concurrency, maxBytes})
  const agent = new http.Agent({keepAlive:true, maxSockets:concurrency, maxFreeSockets:4, timeout:750})
  function handle(req, res) {
    if (globe.handle(req, res)) return true
    const tile = planarOrigin && planarTile.exec(req.url)
    if (tile) {
      if (+tile[2] >= 2 ** +tile[1] || +tile[3] >= 2 ** +tile[1]) return false
    } else if (!route.test(req.url)) return false
    const planar = tile || req.url.startsWith('/terra/v1/datasets/ps-1k/')
    const target = planar && planarOrigin ? planarOrigin : origin
    onRequest()
    function fail(code) {
      if (res.headersSent) return res.destroy()
      res.writeHead(code, {'Cache-Control':'no-store'})
      res.end()
    }
    if (upstream.size >= 256) {
      fail(503)
      return true
    }
    const headers = {accept:'*/*'}
    if (req.headers['if-none-match']) headers['if-none-match'] = req.headers['if-none-match']
    const request = http.request(target + req.url, {method:req.method, headers, agent}, reply => {
      const status = reply.statusCode
      if (reply.headers['content-encoding'] || status < 200 || (status >= 300 && status < 400 && status !== 304)) {
        reply.destroy()
        return fail(502)
      }
      const output = {}
      for (const key of responseHeaders) if (reply.headers[key]) output[key] = reply.headers[key]
      reply.on('error', () => res.destroy())
      res.writeHead(status, output)
      reply.pipe(res)
    })
    upstream.add(request)
    const timeout = setTimeout(() => {
      fail(504)
      request.destroy()
    }, 15000)
    res.once('close', () => { if (!res.writableFinished) request.destroy() })
    request.once('error', () => { if (!res.destroyed && !res.writableEnded) fail(502) })
    request.once('close', () => {
      clearTimeout(timeout)
      upstream.delete(request)
    })
    request.end()
    return true
  }
  return {handle, stats:globe.stats, close() { globe.close(); agent.destroy() }}
}
module.exports = {terrainRelay}
