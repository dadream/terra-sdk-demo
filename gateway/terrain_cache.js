'use strict'

// Transparent relay of Terra v1 records. Snapshot production and version
// ownership remain with the upstream terrain service.
const http = require('node:http')
const {fnv1a64} = require('./lib/core/viewer_common')

const route = /^\/terra\/v1\/datasets\/(globe(?:-[a-f0-9]{16})?)\/(manifest|availability\.bin|bootstrap\.bin|(?:roots|patches)(?:\/-?\d{1,10}){3})$/
const checksum = bytes => 'fnv1a64:' + fnv1a64(bytes)
const maxPack = 4 * 1024 * 1024

function terrainCache(origin, upstream, {registry, onRequest, concurrency, maxBytes}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64 ||
      !Number.isInteger(maxBytes) || maxBytes < 0 || maxBytes > 256 * 1024 * 1024)
    throw Error('Invalid terrain gateway budget')
  const agent = new http.Agent({keepAlive: true, maxSockets: concurrency, maxFreeSockets: 4})
  const cache = new Map(), pending = new Map()
  // Only a manifest from this pinned upstream can select a larger limit.
  // A matching versioned URL may be used after fetching the globe alias.
  const dimensions = new Map()
  function recordLimit(dataset, path) {
    const n = registry?.get(dataset)?.dim || dimensions.get(dataset) || 64
    if (n === 64) return 72 * 1024
    const side = n + (path.startsWith('roots/') ? 1 : 0)
    return side * side * 16 + 4096
  }
  let size = 0, hits = 0, shared = 0, reads = 0, closed = false
  function drop(key) {
    const entry = cache.get(key)
    if (entry) { cache.delete(key); size -= entry.cost }
  }
  function remember(key, result) {
    const policy = result.headers['cache-control'] || ''
    const seconds = Number(/(?:^|,)\s*max-age=(\d+)/i.exec(policy)?.[1])
    if (!(result.code === 200 || result.code === 404 && result.headers['x-terra-no-descendants'] === '1') ||
        !seconds || !/\bpublic\b/i.test(policy) ||
        /no-store|private|no-cache/i.test(policy) || !result.headers['x-terra-checksum']) return
    const cost = 512 + result.body.length
    const age = Number(result.headers.age || 0)
    if (cost > maxBytes || !Number.isFinite(age) || age < 0 || age >= seconds) return
    drop(key)
    while (size + cost > maxBytes) drop(cache.keys().next().value)
    const created = Date.now() - age * 1000
    cache.set(key, {result, cost, created, expires: created + Math.min(seconds, 31536000) * 1000})
    size += cost
  }
  function send(req, res, result) {
    if (res.destroyed) return
    const headers = {...result.headers}
    const match = req.headers['if-none-match']
    const unchanged = result.code === 200 && headers.etag && match &&
      match.split(',').some(item => item.trim() === '*' || item.trim().replace(/^W\//, '') === headers.etag)
    if (unchanged || result.code === 304) delete headers['content-length']
    res.writeHead(unchanged ? 304 : result.code, headers)
    res.end(unchanged || req.method === 'HEAD' ? undefined : result.body)
  }
  function error(code) {
    return {code, headers: {'cache-control': 'no-store', 'content-type': 'application/problem+json'},
      body: Buffer.from('{"error":{"code":"terrain_gateway_error"}}\n')}
  }
  function handle(req, res) {
    const parts = route.exec(req.url)
    if (!parts) return false
    const [, dataset, path] = parts
    const pin = registry?.get(dataset)
    if (registry && !pin) { send(req, res, error(404)); return true }
    onRequest?.()
    const key = req.url
    const cached = cache.get(key)
    const bypass = /no-cache|no-store|max-age=0/i.test(req.headers['cache-control'] || '')
    if (!bypass && cached && cached.expires > Date.now()) {
      ++hits
      cache.delete(key)
      cache.set(key, cached)
      send(req, res, {...cached.result, headers: {...cached.result.headers,
        age: String(Math.floor((Date.now() - cached.created) / 1000))}})
      return true
    }
    if (cached) drop(key)
    const condition = req.headers['if-none-match']
    const group = key + '\n' + (condition || '')
    let job = pending.get(group)
    if (!job) {
      if (closed || pending.size >= 256) { send(req, res, error(503)); return true }
      const headers = {accept: '*/*', 'user-agent': 'TerraTerrainGateway/1'}
      if (condition) headers['if-none-match'] = condition
      const request = http.get((pin?.origin || origin) + key, {agent, headers})
      ++reads
      upstream.add(request)
      job = {clients: new Map(), request}
      pending.set(group, job)
      const timer = setTimeout(() => { finish(error(504)); request.destroy() }, 12000)
      function finish(result) {
        if (pending.get(group) !== job) return
        clearTimeout(timer)
        pending.delete(group)
        if (result) {
          remember(key, result)
          for (const [client, owner] of job.clients) send(owner, client, result)
        }
        job.clients.clear()
      }
      job.cancel = () => { finish(null); request.destroy() }
      request.on('close', () => {
        upstream.delete(request)
        if (!pending.size) agent.destroy()
        finish(error(502))
      })
      request.on('error', () => finish(error(502)))
      request.on('response', response => {
        const code = response.statusCode, h = response.headers
        const limit = path === 'bootstrap.bin' ? maxPack : path.includes('/') ? recordLimit(dataset, path) : 1024 * 1024
        const fail = () => { finish(error(502)); response.destroy() }
        response.on('error', fail)
        if (Number(h['content-length']) > limit || h['content-encoding'] ||
            ![200, 304, 400, 404, 405, 429, 500, 502, 503, 504].includes(code)) return fail()
        const chunks = []
        let length = 0
        response.on('data', chunk => {
          length += chunk.length
          if (length > limit) fail()
          else chunks.push(chunk)
        })
        response.on('end', () => {
          const body = Buffer.concat(chunks)
          if (!response.complete || (code === 200 && !length) ||
              ((code === 200 || code === 404) && h['x-terra-checksum'] &&
                checksum(body) !== h['x-terra-checksum'])) return fail()
          if (path === 'manifest' && code === 200) {
            let value
            try { value = JSON.parse(body) } catch { /* Preserve opaque legacy replies. */ }
            if (pin && (value?.dataset_id !== 'globe' || value.content_revision !== pin.revision ||
                value.patch_dim !== pin.dim)) return fail()
            const n = value?.dataset_id === 'globe' && [128, 256].includes(value.patch_dim)
              ? value.patch_dim : 64
            dimensions.set(dataset, n)
            if (dataset === 'globe' && /^globe-[a-f0-9]{16}$/.test(value?.content_revision))
              dimensions.set(value.content_revision, n)
            while (dimensions.size > 32) dimensions.delete(dimensions.keys().next().value)
          }
          // A damaged pruning proof must never reach the viewer's negative
          // cache, even as a no-store HTTP response.
          if (code === 404 && dataset !== 'globe' && path.startsWith('patches/')) {
            let problem
            try { problem = JSON.parse(body) } catch { return fail() }
            const terminal = h['x-terra-no-descendants'] === '1'
            if (terminal || problem?.error?.descendants === 'none') {
              if (!terminal || !h['x-terra-checksum'] || body.length > 4096 ||
                  problem?.error?.code !== 'patch_not_found' || problem.error.descendants !== 'none') return fail()
            }
          }
          const output = {}
          for (const name of ['cache-control', 'age', 'content-type', 'etag', 'x-terra-format-version',
            'x-terra-checksum', 'x-terra-no-descendants', 'last-modified', 'retry-after'])
            if (h[name]) output[name] = h[name]
          if (code !== 304) output['content-length'] = String(length)
          if (code !== 200 && code !== 304 && !(code === 404 && path.startsWith('patches/') &&
              dataset !== 'globe' && output['x-terra-no-descendants'] === '1' &&
              checksum(body) === output['x-terra-checksum'])) output['cache-control'] = 'no-store'
          finish({code, body, headers: output})
        })
      })
    } else ++shared
    if (job.clients.size >= 128) { send(req, res, error(503)); return true }
    job.clients.set(res, req)
    res.once('close', () => {
      if (job.clients.delete(res) && !job.clients.size) job.cancel()
    })
    return true
  }
  return {handle, stats: () => ({entries: cache.size, bytes: size, hits, shared, reads, pending: pending.size}),
    close() {
      closed = true
      for (const job of pending.values()) {
        for (const client of job.clients.keys()) client.destroy()
        job.cancel()
      }
      agent.destroy()
      cache.clear()
      size = 0
    }}
}
module.exports = {terrainCache}
