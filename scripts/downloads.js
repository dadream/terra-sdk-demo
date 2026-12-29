'use strict'

const {createHash} = require('node:crypto')
const {readFileSync, lstatSync, mkdirSync, copyFileSync} = require('node:fs')
const path = require('node:path')

// Promote a specific container release by checking in its two published metadata
// files together. Only derive URLs from validated names.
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

// A production mirror must match both pinned metadata files. Copy only the
// published files, then hash the staged copies before publishing the site.
function mirrorBuilder(group, source, site, pins = path.join(__dirname,'../apps/releases/builder')) {
  const base = '/downloads/builder/' + group.tag + '/'
  const dest = path.join(site,base)
  const read = name => {
    const file = path.join(source,name)
    if (!lstatSync(file).isFile()) throw Error('Expected Builder file: ' + name)
    return file
  }
  mkdirSync(dest,{recursive:true})
  for (const name of ['manifest.json','SHA256SUMS']) {
    const target = path.join(dest,name)
    copyFileSync(read(name),target)
    if (!readFileSync(target).equals(readFileSync(path.join(pins,name))))
      throw Error('Unpinned Builder release: ' + name)
  }
  const sums = readFileSync(path.join(dest,'SHA256SUMS'),'utf8')
  for (const line of sums.trimEnd().split('\n')) {
    const [sha,file] = line.split('  ')
    if (file === 'manifest.json') continue
    const item = group.assets.find(a => a.file === file)
    if (!item && file !== 'index.html') throw Error('Unexpected Builder file')
    const src = read(file)
    if (item && lstatSync(src).size !== item.bytes) throw Error('Wrong Builder size: ' + file)
    const target = path.join(dest,file)
    copyFileSync(src,target)
    if (createHash('sha256').update(readFileSync(target)).digest('hex') !== sha)
      throw Error('Builder checksum mismatch: ' + file)
  }
  return {...group,base,assets:group.assets.map(a=>({...a,url:base+a.file}))}
}

function downloads(info, manifest, input, site) {
  const mirror = process.env.TERRA_BUILDER_RELEASE_DIR
  const group = builderRelease()
  const builder = mirror ? mirrorBuilder(group,mirror,site) : group
  return {schema:'terra.product-downloads.v1', builder, sdk:{
    tag:info.tag,platform:'desktop-web',prerelease:false,
    url:'https://github.com/dadream/terra-sdk-public/releases/tag/'+info.tag,
    assets:manifest.targets.map(kind => {
      const file = manifest[kind+'_archive']
      return {kind,file,bytes:input(file).length,sha256:manifest[kind+'_sha256'],url:info[kind]}
    })
  }}
}
module.exports = {downloads,builderRelease,mirrorBuilder}
