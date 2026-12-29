'use strict'

const addresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

// Do not trust a local reverse proxy to identify its peer. The control URL
// must also stay outside the public edge route table.
function loopback(req) {
  if (!addresses.has(req.socket.remoteAddress)) return false
  return localOrigin(req, ['localhost', '127.0.0.1', '[::1]'])
}

function localOrigin(req, hosts) {
  if (Object.keys(req.headers).some(h => h === 'forwarded' || h.startsWith('x-forwarded-') || h === 'x-real-ip'))
    return false
  const {host, origin, referer, 'sec-fetch-site': site} = req.headers
  const suffix = req.socket.localPort === 80 ? '' : ':' + req.socket.localPort
  if (!hosts.some(local => host === local + suffix)) return false
  const expected = 'http://' + host
  if (origin && origin !== expected || site && site !== 'same-origin' && site !== 'none') return false
  return !referer || referer.startsWith(expected + '/')
}

// One shared registry accounts for all outbound clients, including requests
// queued on an agent, shared cache misses and sockets idle after a batch.
class UpstreamRequests extends Set {
  constructor() {
    super()
    this.total = 0
    this.sockets = new Set()
  }
  add(request) {
    ++this.total
    request.once('socket', socket => {
      if (this.sockets.has(socket)) return
      this.sockets.add(socket)
      socket.once('close', () => this.sockets.delete(socket))
    })
    return super.add(request)
  }
}

function control(upstream, terrain, aerial, imagery) {
  const started = Date.now()
  let dataRequests = 0, activeRequests = 0, apiRequests = 0
  function handle(req,res) {
    if (req.url.startsWith('/__local/')) {
      const allowed = req.method === 'GET' && req.url === '/__local/imagery/status' && loopback(req)
      res.writeHead(allowed ? 200 : 404, {'Cache-Control':'no-store', 'Content-Type':'application/json',
        'Cross-Origin-Resource-Policy':'same-origin'})
      if (!allowed) { res.end(); return true }
      res.end(JSON.stringify({started, pid:process.pid, enabled:aerial?.enabled || [],
        modes:aerial?.modes || {}, perSource:aerial?.perSource || {},
        apiRequests, dataRequests, activeRequests, upstreamRequests:upstream.total,
        activeUpstreamRequests:upstream.size, openSockets:upstream.sockets.size,
        terrain:terrain.stats(), imagery:imagery?.stats || {active:0,batches:0,pending:0,perSource:{}}}))
      return true
    }
    if (req.url.startsWith('/terra/v1/')) {
      ++apiRequests
      ++activeRequests
      res.once('close', () => --activeRequests)
    }
    return false
  }
  // Keep the original counter convention. Aerial discovery and tiles have
  // dedicated perSource counters and are accounted separately by observers.
  return {handle, count: () => ++dataRequests}
}

module.exports = {control, UpstreamRequests, loopback, localOrigin}
