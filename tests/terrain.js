'use strict'

// Bounded loopback check against the two running Terra Builder images and Demo.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const port = Number(process.env.DEMO_PORT || 18768)
assert(Number.isInteger(port) && port > 0 && port < 65536)

async function read(path, headers = {}, expected = 200) {
  assert.match(path, /^\/[a-zA-Z0-9_./-]+$/)
  return new Promise((resolve, reject) => {
    const req = http.get({host: '127.0.0.1', port, path, headers, agent: false,
      signal: AbortSignal.timeout(5000)}, res => {
      const chunks = []
      let bytes = 0
      res.on('data', data => {
        bytes += data.length
        if (bytes > 4 * 1024 * 1024) res.destroy(Error('Unexpected response size'))
        else chunks.push(data)
      })
      res.once('error', reject)
      res.once('end', () => {
        if (res.statusCode !== expected) return reject(Error(path + ' returned ' + res.statusCode))
        resolve({body: Buffer.concat(chunks), headers: res.headers})
      })
    })
    req.once('error', reject)
  })
}

async function main() {
  const release = JSON.parse((await read('/downloads/release_manifest.json')).body)
  for (const kind of ['web', 'source', 'npm']) {
    const file = await read('/downloads/' + release[kind + '_archive'])
    assert.equal(crypto.createHash('sha256').update(file.body).digest('hex'), release[kind + '_sha256'])
  }
  const dataset = JSON.parse((await read('/terra/v1/datasets/globe/manifest')).body)
  assert.match(dataset.content_revision, /^globe-[a-f0-9]{16}$/)
  const base = '/terra/v1/datasets/' + dataset.content_revision + '/'
  assert.equal(dataset.bootstrap.url, base + 'bootstrap.bin')
  const pack = (await read(dataset.bootstrap.url)).body
  assert.equal(pack.length, dataset.bootstrap.bytes)
  assert.equal(pack.toString('ascii', 0, 4), 'TBT1')
  const index = JSON.parse((await read(dataset.availability.url)).body)
  assert.equal(index.root_patch_count, 8)
  assert.equal(index.prefix_closed, dataset.availability.prefix_closed)
  assert.equal(pack.readUInt8(8), 1)
  const root = base + 'roots/' + [10, 14, 18].map(offset => pack.readInt32LE(offset)).join('/')
  const record = await read(root)
  assert.deepEqual(record.body, pack.subarray(26, 26 + pack.readUInt32LE(22)))
  assert(record.headers.etag)
  await read(root, {'If-None-Match': record.headers.etag}, 304)
  console.log('Verified SDK downloads, terrain revision, snapshot, root bytes and ETag', dataset.content_revision)
}
main().catch(error => { console.error(error); process.exitCode = 1 })
