'use strict'

const fs = require('node:fs')
const {createHash} = require('node:crypto')
const {crc32} = require('node:zlib')
const sha = value => createHash('sha256').update(value).digest('hex')

class Problem extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

function check(ok, status = 422, code = 'invalid', message = '请检查输入的内容') {
  if (!ok) throw new Problem(status, code, message)
}

// Maximal east-west runs, joined only if adjacent rows have identical spans.
// Starting after a gap keeps E179 and W180 adjacent for any selection of <=4.
function rectangles(tiles) {
  const columns = new Set(tiles.map(t => t.x))
  const start = Math.min(...[...columns].filter(x => !columns.has(x === -180 ? 179 : x - 1)))
  const ordered = tiles.map(t => ({...t, x: t.x < start ? t.x + 360 : t.x}))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const runs = []
  for (const t of ordered) {
    const run = runs.at(-1)
    if (run && run.y === t.y && run.right + 1 === t.x) {
      run.right++
      run.ids.push(t.id)
    } else runs.push({left: t.x, right: t.x, y: t.y, ids: [t.id]})
  }
  const out = []
  for (const row of runs) {
    const part = out.find(r => r.y + 1 === row.y && row.left === r.left && row.right === r.right)
    if (part) {
      part.ids.push(...row.ids)
      part.y++
    } else out.push(row)
  }
  return out.map(r => r.ids.sort())
}

function catalog(dir) {
  const txt = fs.readFileSync(dir + '/tileList.txt', 'utf8')
  const inventory = fs.readFileSync(dir + '/sources.jsonl', 'utf8')
  const version = sha('copernicus-dem-90m\n' + sha(txt) + '\n' + sha(inventory) + '\n')
  const stems = new Set(txt.trimEnd().split(/\r?\n/))
  const lookup = new Map()
  for (const line of inventory.trimEnd().split('\n')) {
    const {key, bytes, etag, last_modified: lastModified} = JSON.parse(line)
    const [stem] = key.split('/')
    const match = /^Copernicus_DSM_COG_30_([NS])(\d{2})_00_([EW])(\d{3})_00_DEM$/.exec(stem)
    if (!match || !stems.delete(stem) || key !== stem + '/' + stem + '.tif' ||
        !Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{32}(-\d+)?$/.test(etag) ||
        !lastModified) throw Error('Invalid GLO-90 catalog entry')
    const [, ns, lat, ew, lon] = match
    const id = ns + lat + ew + lon
    const x = Number(lon) * (ew === 'E' ? 1 : -1)
    const y = Number(lat) * (ns === 'N' ? 1 : -1)
    if (x < -180 || x >= 180 || y < -90 || y >= 90 || Object.is(x, -0) ||
        Object.is(y, -0) || lookup.has(id)) throw Error('Invalid tile coordinates')
    lookup.set(id, {id, x, y, bytes, lastModified, stem, line})
  }
  if (stems.size || txt.trimEnd().split('\n').length !== lookup.size) throw Error('Incomplete inventory')
  function select({catalogVersion, tileIds}) {
    check(catalogVersion === version, 409, 'catalog_changed', '分幅目录已更新，请刷新后重新选择')
    check(Array.isArray(tileIds) && tileIds.length >= 1 && tileIds.length <= 4 &&
      new Set(tileIds).size === tileIds.length && tileIds.every(id => lookup.has(id)),
    422, 'tiles', '请选择 1–4 个不同且有数据的分幅')
    const selected = tileIds.slice().sort().map(id => lookup.get(id))
    return {catalogVersion, tiles: selected.map(({id, bytes, lastModified}) => ({id, bytes, lastModified})),
      bytes: selected.reduce((s, t) => s + t.bytes, 0), parts: rectangles(selected),
      polar: selected.some(t => t.y < -85 || t.y >= 85),
      rows: selected.map(({id, stem, line}) => ({id, stem, line}))}
  }
  return {version, tiles: [...lookup.keys()], select}
}

function files(rows) {
  return {'tileList.txt': rows.map(t => t.stem + '\n').join(''),
    'sources.jsonl': rows.map(t => t.line + '\n').join('')}
}

// Two small ASCII-named STORE entries, no filesystem paths or user-defined names.
function inputZip(entries) {
  const blocks = [], index = []
  let offset = 0
  for (const [name, text] of Object.entries(entries)) {
    const payload = Buffer.from(text)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(33, 12) // DOS 1980-01-01
    header.writeUInt32LE(crc32(payload), 14)
    header.writeUInt32LE(payload.length, 18)
    header.writeUInt32LE(payload.length, 22)
    header.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(20, 4)
    header.copy(central, 6, 4)
    central.writeUInt32LE(offset, 42)
    blocks.push(header, Buffer.from(name), payload)
    index.push(central, Buffer.from(name))
    offset += header.length + name.length + payload.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(index.length / 2, 8)
  end.writeUInt16LE(index.length / 2, 10)
  const directory = Buffer.concat(index)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...blocks, directory, end])
}

module.exports = {catalog, check, Problem, files, inputZip, sha}
