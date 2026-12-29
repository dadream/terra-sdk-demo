'use strict'

const {isIP} = require('node:net')

// Count tiles rather than HTTP calls. One batch can request the equivalent
// of hundreds of individual GETs, even if every tile happens to be cached.
function imageryBudget(env, now = () => performance.now()) {
  if (env.TERRA_UPSTREAM_ORIGIN) return () => true
  const rate = Number(env.TERRA_IMAGERY_TILE_RATE ?? 0)
  const maxBatches = Number(env.TERRA_IMAGERY_BATCH_LIMIT ?? 2)
  const trust = env.TERRA_IMAGERY_TRUST_EDGE || '0'
  if (!Number.isInteger(rate) || rate < 0 || rate > 10000 ||
      !Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 4 || !['0','1'].includes(trust))
    throw Error('Invalid imagery per-client budget')
  if (!rate) return () => true
  const clients = new Map()
  const burst = Math.max(512, rate * 2)
  const expires = Math.ceil(burst / rate * 1000)
  const local = env.TERRA_IMAGERY_TUNNEL_ORIGIN && new URL(env.TERRA_IMAGERY_TUNNEL_ORIGIN).host
  let sweep = 0

  return function admit(req, res, cost = 1) {
    const forwarded = req.headers['x-terra-client']
    const ip = trust === '1' && req.headers.host !== local && isIP(forwarded)
      ? forwarded : req.socket.remoteAddress
    const time = now()
    const post = req.method === 'POST'
    function deny(delay) {
      req.resume()
      res.writeHead(429, {'Cache-Control':'no-store','Retry-After':String(Math.max(1, Math.ceil(delay)))})
      res.end()
      return false
    }
    let client = clients.get(ip)
    if (!client) {
      if (time >= sweep) {
        for (const [key, entry] of clients)
          if (!entry.active && time - entry.time >= expires) clients.delete(key)
        sweep = time + 1000
      }
      if (clients.size >= 8192) return deny(1)
      clients.set(ip, client = {time, tokens:burst, active:0})
    }
    client.tokens = Math.min(burst, client.tokens + (time - client.time) * rate / 1000)
    client.time = time
    if (post && client.active >= maxBatches) return deny(1)
    if (client.tokens < cost) return deny((cost - client.tokens) / rate)
    client.tokens -= cost
    if (post) {
      ++client.active
      res.once('close', () => --client.active)
    }
    return true
  }
}

module.exports = {imageryBudget}
