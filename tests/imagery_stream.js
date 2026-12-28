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

test('Blue Marble v1 batches cannot mix revisions, aliases, origins or out-of-range coordinates',async () => {
  const alias = base + '/terra/v1/imagery/blue-marble/'
  const first = alias + 'revisions/img-' + 'a'.repeat(24) + '/'
  const second = alias + 'revisions/img-' + '0'.repeat(24) + '/'
  const root = '0/1/0.jpg'
  const media = 'application/vnd.terra.tiles-v1'
  const transport = {fetch:() => ({promise:Promise.resolve({status:200, headers:{'x-terra-imagery-stream':'1'}})})}
  const sent = []
  const platform = {AbortController, setTimeout, clearTimeout, fetch:async (path,opts) => {
    sent.push(path)
    assert.equal(opts.headers['Content-Type'],media)
    assert.equal(opts.body.byteLength,12)
    const payload = Buffer.alloc(17)
    payload.writeUInt16LE(200,2)
    payload.writeUInt32LE(1,4)
    return new Response(payload,{headers:{'Content-Type':media}})
  }}
  enableImageryStream(transport,platform,base,{})
  await transport.fetch(alias+'revisions/img-123/'+root).promise
  assert.equal(transport.fetchBatch,undefined)
  for (const entry of [first,second,alias]) {
    await transport.fetch(entry+root).promise
    assert.ok(transport.canBatch(entry+'7/255/127.jpg'))
    assert.ok(!transport.canBatch(entry+'7/256/127.jpg'))
    assert.ok(!transport.canBatch(entry+'8/0/0.jpg'))
    await transport.fetchBatch([entry+root],1,() => {}).promise
  }
  assert.deepEqual(sent,[first+'batch',second+'batch',alias+'batch'])
  for (const bad of [alias,second,first.replace(base,'https://other.invalid')])
    assert.throws(() => transport.fetchBatch([first+root,bad+root],1,() => {}),/Invalid tile/)
})
