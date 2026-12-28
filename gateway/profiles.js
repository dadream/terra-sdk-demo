'use strict'

const TIANDITU_PROFILE = {
  id: 'tianditu-img-c',
  kind: 'global-geodetic',
  srs: 'EPSG:4490',
  bounds: [[-180, -90], [180, 90]],
  tileSize: 256,
  levelZeroColumns: 2,
  levelZeroRows: 1,
  matrixLevelOffset: 1,
  maximumLevel: 17
}

const mercatorLatitude = 85.0511287798066
const TIANDITU_PROFILES = {
  'tianditu-img-c': TIANDITU_PROFILE,
  'tianditu-img-w': {
    ...TIANDITU_PROFILE,
    id: 'tianditu-img-w',
    kind: 'global-mercator',
    srs: 'EPSG:3857',
    bounds: [[-180, -mercatorLatitude], [180, mercatorLatitude]],
    levelZeroRows: 2
  }
}

function parseInteger(value) {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) {
    return null
  }
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : null
}

function parseTilePath(urlPath) {
  const match = /^\/terra\/v1\/imagery\/tianditu\/img-([cw])\/([0-9]+)\/([0-9]+)\/([0-9]+)(\.jpg)?$/.exec(
    urlPath)
  if (!match) {
    return null
  }
  const mercator = match[1] === 'w'
  const level = parseInteger(match[2])
  const column = parseInteger(match[3])
  const row = parseInteger(match[4])
  // img-c keeps its zero-based SDK levels. img-w exposes the actual
  // square WMTS matrices, starting with a 2x2 grid at z=1.
  if (level === null || column === null || row === null ||
      (mercator ? !match[5] || level < 1 || level > 18 : level > 17)) {
    return null
  }
  const rows = 2 ** level
  const columns = mercator ? rows : rows * 2
  if (row >= rows || column >= columns) {
    return null
  }
  return mercator ? { level, column, row, matrixSet:'w' } : { level, column, row }
}

function imageryManifest(profile, origin, routeId) {
  const id = routeId || profile.id
  const layer = id === 'tianditu-img-c' ? 'tianditu/img-c' :
    id === 'tianditu-img-w' ? 'tianditu/img-w' : id
  return {
    schema: 'terra.imagery-manifest',
    schema_version: 1,
    id,
    kind: profile.kind,
    srs: profile.srs,
    bounds: profile.bounds,
    tile_size: profile.tileSize,
    matrix: {
      origin: 'top-left',
      matrix_level_offset: profile.matrixLevelOffset,
      level_zero_columns: profile.levelZeroColumns,
      level_zero_rows: profile.levelZeroRows,
      minimum_level: 0,
      maximum_level: profile.maximumLevel
    },
    format: 'image/jpeg',
    ...(TIANDITU_PROFILES[id] && {url_level_offset: id === 'tianditu-img-w' ? 1 : 0}),
    url_template: `${origin}/terra/v1/imagery/${layer}/{z}/{x}/{y}.jpg`
  }
}

function upstreamUrl(tile, token) {
  const matrixSet = tile.matrixSet === 'w' ? 'w' : 'c'
  const subdomain = (tile.level + tile.column + tile.row) % 8
  const query = new URLSearchParams({
    SERVICE: 'WMTS',
    REQUEST: 'GetTile',
    VERSION: '1.0.0',
    LAYER: 'img',
    STYLE: 'default',
    TILEMATRIXSET: matrixSet,
    TILEMATRIX: String(matrixSet === 'w' ? tile.level : tile.level + 1),
    TILEROW: String(tile.row),
    TILECOL: String(tile.column),
    FORMAT: 'tiles',
    tk: token
  })
  return `https://t${subdomain}.tianditu.gov.cn/img_${matrixSet}/wmts?${query}`
}


const BLUE_MARBLE = {...TIANDITU_PROFILE, id: 'blue-marble', srs: 'EPSG:4326',
  matrixLevelOffset: 0, maximumLevel: 7}

function sendImageryManifest(res, profile, origin, head, revision, condition) {
  const manifest = imageryManifest(profile, origin)
  if (revision) {
    manifest.revision = revision
    manifest.url_template = manifest.url_template.replace('/{z}', '/revisions/' + revision + '/{z}')
  }
  const body = Buffer.from(JSON.stringify(manifest) + '\n')
  const etag = '"' + require('node:crypto').createHash('sha256').update(body).digest('hex') + '"'
  res.setHeader('ETag', etag)
  res.setHeader('Cache-Control', revision ? 'public, no-cache' : 'public, max-age=60')
  if (condition === etag) { res.writeHead(304); return res.end() }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.terra.imagery+json;version=1',
    'Content-Length': body.length
  })
  res.end(head ? undefined : body)
}

module.exports = {parseTilePath, upstreamUrl, TIANDITU_PROFILES, BLUE_MARBLE, sendImageryManifest}
