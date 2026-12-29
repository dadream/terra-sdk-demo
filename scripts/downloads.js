'use strict'

const {createHash} = require('node:crypto')
const {readFileSync} = require('node:fs')
const path = require('node:path')

// Promote a specific container release by checking in its two published metadata
// files together. Large archives stay on GitHub. Never take a URL from a manifest.
function builderRelease(dir = path.join(__dirname, '../apps/releases/builder')) {
  const bytes = readFileSync(path.join(dir,'manifest.json'))
  const m = JSON.parse(bytes)
  const sums = new Map()
  for (const line of readFileSync(path.join(dir,'SHA256SUMS'),'utf8').trimEnd().split('\n')) {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9_.-]+)$/.exec(line)
    if (!match || sums.has(match[2])) throw Error('Invalid Builder checksum file')
    sums.set(match[2],match[1])
  }
  if (sums.size !== 5 || !sums.has('index.html') ||
      sums.get('manifest.json') !== createHash('sha256').update(bytes).digest('hex') ||
      m.schema !== 'terra.container-release.v1' || !/^v\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(m.version) ||
      m.platform !== 'linux/amd64' || !/^[a-f0-9]{40}$/.test(m.source_commit) || m.artifacts?.length !== 3)
    throw Error('Invalid Builder manifest')
  const prefix = 'terra-' + m.version + '-linux-amd64'
  const repo = 'https://github.com/dadream/terra-builder'
  const base = repo + '/releases/download/' + m.version + '/'
  const assets = Object.entries({builder:['builder'], services:['server','gateway'], tools:[]}).map(([kind,roles]) => {
    const item = m.artifacts.find(entry => entry.kind === kind)
    const file = prefix + '-' + kind + '.tar.gz'
    if (!item || item.file !== file || !Number.isSafeInteger(item.bytes) || item.bytes < 1 ||
        !sums.has(file) || sums.get(file) !== item.sha256 || JSON.stringify(item.images) !== JSON.stringify(roles) ||
        roles.some(role => m.images?.[role]?.platform !== m.platform || !/^sha256:[a-f0-9]{64}$/.test(m.images[role].id)))
      throw Error('Invalid Builder asset ' + kind)
    return {kind,file,bytes:item.bytes,sha256:item.sha256,url:base+file}
  })
  return {tag:m.version,prerelease:m.version.includes('-'),platform:m.platform,commit:m.source_commit,
    url:repo+'/releases/tag/'+m.version,base,prefix,assets}
}

function downloads(info, manifest, input) {
  return {schema:'terra.product-downloads.v1', builder:builderRelease(), sdk:{
    tag:info.tag,platform:'desktop-web',prerelease:false,
    url:'https://github.com/dadream/terra-sdk-public/releases/tag/'+info.tag,
    assets:manifest.targets.map(kind => {
      const file = manifest[kind+'_archive']
      return {kind,file,bytes:input(file).length,sha256:manifest[kind+'_sha256'],url:info[kind]}
    })
  }}
}
module.exports = {downloads,builderRelease}
