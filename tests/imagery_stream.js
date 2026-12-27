'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const {enableImageryStream} = require('../apps/site/demo/imagery_stream')
const base = 'https://example.invalid'

for (const version of [1, 2]) {
  test('same-origin imagery v' + version + ' opt-in and batch decoding', async () => {
    const layer = version === 1 ? 'img-c' : 'img-w'
    const root = '/terra/v1/imagery/tianditu/' + layer + '/'
    const url = root + (version - 1) + '/0/0.jpg'
    const media = 'application/vnd.terra.tiles-v' + version
    const get = () => ({promise: Promise.resolve({status: 200,
      headers: {'x-terra-imagery-stream': String(version)}})})
    const transport = {fetch: get}
    const platform = {AbortController, setTimeout, clearTimeout, fetch: async (path, options) => {
      assert.equal(path, root + 'batch')
      assert.equal(options.method, 'POST')
      assert.equal(options.mode, 'same-origin')
      assert.equal(options.headers['Content-Type'], media)
      assert.equal(options.body.byteLength, 12)
      assert.equal(options.body.getUint32(0, true), version - 1)
      const payload = Buffer.alloc(version === 1 ? 17 : 21)
      payload.writeUInt16LE(200, 2)
      payload.writeUInt32LE(1, 4)
      payload[payload.length - 1] = 99
      return new Response(payload, {headers: {'Content-Type': media}})
    }}
    enableImageryStream(transport, platform, base, {serviceOrigin: 'https://other.invalid'})
    assert.equal(transport.fetch, get)
    enableImageryStream(transport, platform, base, {})
    assert.equal(transport.fetchBatch, undefined)
    await transport.fetch(url).promise
    assert.ok(transport.canBatch(url))
    assert.ok(!transport.canBatch('https://other.invalid' + url))
    const rows = []
    const result = await transport.fetchBatch([url], 1,
      (id, status, bytes) => rows.push([id, status, ...bytes])).promise
    assert.equal(result.status, 204)
    assert.deepEqual(rows, [[0, 200, 99]])
  })
}
