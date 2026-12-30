'use strict'

// Only the build can assign public revisions. The URL chooses names and,
// for a private preview, a task and partition, never a service address.
const TerraGlobe = (() => {
  const imagery = [
    ['none', 'demo.layers.none'], ['blue-marble', 'demo.layers.blue'],
    ['tianditu-img-c', 'demo.layers.tdtC'], ['tianditu-img-w', 'demo.layers.tdtW'],
    ['bing-aerial', 'demo.layers.bing'], ['esri-world-imagery', 'demo.layers.esri']
  ]
  const terrain = [['glo90', 'demo.layers.glo90'], ['srtm', 'demo.layers.srtm']]
  const jobs = '/demo/terrain/#jobs'

  // Public camera snapshots live in the fragment. Never copy a task, a share
  // token, test switches or other parameters from the incoming URL.
  function readCamera(hash, mode) {
    if (!hash || hash.length > 170 || !hash.startsWith('#camera=')) return null
    const parts = hash.slice(8).split(',')
    if (parts.length !== 6 || !parts.every(s => /^-?\d+(?:\.\d+)?$/.test(s))) return null
    const [x,y,heightMeters,rangeMeters,headingDegrees,tiltDegrees] = parts.map(Number)
    const globe = mode === 'globe'
    if ((!globe && mode !== 'planar') || Math.abs(x) > (globe ? 180 : 4e7) ||
        Math.abs(y) > (globe ? 90 : 4e7) || Math.abs(heightMeters) > 1e5 ||
        rangeMeters < 0.1 || rangeMeters > 19*6371000 ||
        Math.abs(headingDegrees) > 360 || tiltDegrees < 0 || tiltDegrees > 89.5) return null
    const target = globe ? {longitudeDegrees:x, latitudeDegrees:y, heightMeters} : {x,y,heightMeters}
    return {schema:'terra.view-state.v2', mode, target, rangeMeters, headingDegrees, tiltDegrees}
  }

  function cameraURL(origin, view, {offline, terrain:name, imagery:source}) {
    if (!view?.target || view.schema !== 'terra.view-state.v2' || ['mine','shared'].includes(name)) return null
    const globe = view.mode === 'globe'
    const {x,y,longitudeDegrees,latitudeDegrees,heightMeters=0} = view.target
    const values = [globe?longitudeDegrees:x,globe?latitudeDegrees:y,heightMeters,
      view.rangeMeters,view.headingDegrees,view.tiltDegrees]
    if (!values.every(Number.isFinite)) return null
    const hash = '#camera='+values.map((n,i)=>n.toFixed(i<2 && globe ? 7 : 4)).join(',')
    if (!readCamera(hash,view.mode)) return null
    const url = new URL('/demo/'+view.mode+'/',origin)
    if (globe && offline) url.searchParams.set('offline','1')
    else if (globe) {
      if (name && !['glo90','srtm','beijing','beijing128','1'].includes(name)) return null
      if (name) url.searchParams.set('terrain',name)
      if (!imagery.some(([id])=>id===source)) return null
      url.searchParams.set('imagery',source)
    }
    url.hash = hash
    return url.href
  }

  function select(data, params, catalog) {
    const value = params.get('terrain')
    const mine = value === 'mine', shared = value === 'shared'
    const privateView = mine || shared
    const requested = privateView ? value : value === '1' ? 'srtm' : terrain.find(([id]) => id === value)?.[0] || 'glo90'
    const name = !privateView && catalog && !catalog.terrain.includes(requested) ? catalog.terrain[0] : requested
    const fallback = privateView || value === '1' ? 'none' : 'blue-marble'
    const image = imagery.find(([id])=>id===params.get('imagery'))?.[0] || fallback
    return {name, privateView, shared, ...(catalog && {catalog}), view: shared ? params.get('view') : null,
      dataset: data[name], patchDim: name === 'srtm' ? 64 : 128,
      blue: data.blueMarble, imagery: catalog && !catalog.imagery.includes(image) ? 'none' : image,
      job: mine ? params.get('job') : null, part: mine ? params.get('part') : null}
  }

  function urlFor(selection, name, image, location) {
    const url = new URL(location.pathname, location.href)
    for (const key of ['embed','debug','webgl','profile','execution','transport','bootstrap','cache','terrainDataMaxLevel']) {
      if (location.searchParams.has(key)) url.searchParams.set(key, location.searchParams.get(key))
    }
    url.searchParams.set('terrain', name)
    if (name === 'mine') {
      url.searchParams.set('job', selection.job)
      url.searchParams.set('part', selection.part)
    }
    if (name === 'shared') url.searchParams.set('view', selection.view)
    url.searchParams.set('imagery', image)
    return url
  }

  function versionedBlue(source, revision) {
    if (!/^img-[0-9a-f]{24}$/.test(revision)) throw Error('Invalid Blue Marble revision')
    const alias = '/terra/v1/imagery/blue-marble/'
    const pin = url => url.replace(alias, alias + 'revisions/' + revision + '/')
    const resolveTile = tile => pin(source.resolveTile(tile))
    return {...source, texture:{...source.texture, url_template:pin(source.texture.url_template)},
      resolveTile, urlForTile:resolveTile}
  }

  function checkManifest(selection, manifest) {
    const {dataset, privateView, patchDim} = selection
    const base = '/terra/v1/datasets/' + dataset + '/'
    const revision = privateView ? selection.revision : dataset
    if (manifest.dataset_id !== (privateView ? dataset : 'globe') || manifest.patch_dim !== patchDim ||
        manifest.endpoints?.root !== base + 'roots/{i}/{j}/{k}' ||
        manifest.endpoints?.detail !== base + 'patches/{i}/{j}/{k}' ||
        ((!privateView || selection.shared || manifest.content_revision !== undefined || manifest.bootstrap) &&
          (manifest.content_revision !== revision || manifest.bootstrap?.url !== base + 'bootstrap.bin' ||
          manifest.availability?.url !== base + 'availability.bin')))
      throw Error('Terrain manifest mismatch · ' + selection.name)
  }

  function wait(signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, 1500)
      const abort = () => {
        clearTimeout(timer)
        reject(signal.reason)
      }
      if (signal.aborted) abort()
      else signal.addEventListener('abort', abort, {once:true})
    })
  }

  async function readPart(selection, signal, wake) {
    if (selection.shared) {
      if (!/^[0-9a-f]{32}$/.test(selection.view)) throw Error('分享地址无效。')
      const response = await fetch('/api/terrain/v1/shares/session',{credentials:'same-origin',mode:'same-origin',
        cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal})
      if (!response.ok) throw Error('分享不可用，请重新打开有效的分享链接。')
      const {mode,part,expiresAt} = await response.json()
      if (mode !== 'globe' || part?.publicationId !== selection.view ||
          !['starting','ready'].includes(part.publicationStatus) || !(Date.parse(expiresAt) > Date.now()))
        throw Error('分享已失效或发生变化，请重新打开分享链接。')
      return {...part,expiresAt}
    }
    const {job:id, part:index} = selection
    if (!/^[0-9a-f]{32}$/.test(id) || !/^[0-3]$/.test(index)) throw Error('任务或分区编号无效。')
    const path = '/api/terrain/v1/jobs/' + id + (wake ? '/publications' : '')
    const options = {credentials:'same-origin', mode:'same-origin', cache:'no-store',
      referrerPolicy:'same-origin', redirect:'error', signal}
    if (wake) Object.assign(options, {method:'POST', body:JSON.stringify({part:Number(index),expectedPublicationId:wake}),
      headers:{'Content-Type':'application/json', 'X-Terra-Request':'1'}})
    const response = await fetch(path, options)
    if (response.status === 401) throw Error('请先登录，然后从我的任务打开地形。')
    if ([403,404].includes(response.status)) throw Error('任务不存在或当前账号无权查看。')
    if (response.status === 409) throw Error('预览状态已变化，请返回我的任务。')
    if (!response.ok) throw Error('任务服务不可用（HTTP ' + response.status + '）。')
    const {job} = await response.json()
    if (job?.id !== id || job.mode !== 'globe' || job.status !== 'succeeded')
      throw Error('需要已完成的球面地形任务。')
    const part = job.parts?.[index]
    if (!part) throw Error('任务中没有这个分区。')
    if (job.artifactStatus === 'expired' || part.publicationStatus === 'expired' || Date.parse(job.expiresAt) <= Date.now())
      throw Error('成果已过期，请重新生产。')
    if (job.artifactStatus !== 'ready') throw Error('成果仍在整理，请稍后重试。')
    const reasons = {revoked:'已撤销', failed:'加载失败', unpublished:'未启用预览'}
    if (!['ready','starting','sleeping'].includes(part.publicationStatus))
      throw Error('分区' + (reasons[part.publicationStatus] || '不可用') + '，请返回我的任务重新启用预览。')
    return {...part, expiresAt:job.expiresAt}
  }

  async function prepare(selection, lifetime, onInvalid) {
    if (!window.isSecureContext || document.body.dataset.personal !== 'true')
      throw Error('请从安全的地形生产入口登录并查看任务。')
    // Reach ready within one bounded window including network time. A revoked
    // publication is never recreated by following a previously shared URL.
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(60000)])
    if (window.BroadcastChannel && !selection.shared) {
      const channel = new BroadcastChannel('terra-terrain-session')
      channel.onmessage = () => onInvalid(Error('登录状态已变化，请重新打开任务。'))
      lifetime.addEventListener('abort', () => channel.close(), {once:true})
    }
    let part = await readPart(selection, signal)
    const publication = part.publicationId
    if (!/^[0-9a-f]{32}$/.test(publication)) throw Error('预览编号无效。')
    if (part.publicationStatus === 'sleeping') part = await readPart(selection, signal, publication)
    while (part.publicationStatus === 'starting') {
      await wait(signal)
      part = await readPart(selection, signal)
    }
    if (part.publicationStatus !== 'ready') throw Error('分区未能唤醒，请返回任务重试。')
    if (part.datasetId !== 'job-' + publication) throw Error('预览状态已变化，请重新打开。')
    TerraPreview.manifestPath(part)
    if (!Array.isArray(part.tileIds) || !part.tileIds.length || part.tileIds.length > 4 ||
        !part.tileIds.every(id => TerraGrid.corner(id))) throw Error('任务分幅无效。')
    selection.dataset = part.datasetId
    selection.tiles = part.tileIds
    selection.revision = part.revision
    selection.initial = TerraPreview.globeView(part.tileIds, TerraGrid)
    const expires = Date.parse(part.expiresAt)
    if (Number.isFinite(expires)) {
      const timer = setTimeout(() => onInvalid(Error(selection.shared ? '分享已到期。' : '成果已过期，请重新生产。')),
        Math.max(0,expires - Date.now()))
      lifetime.addEventListener('abort', () => clearTimeout(timer), {once:true})
    }
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) return
      try {
        const current = await readPart(selection, AbortSignal.any([lifetime, AbortSignal.timeout(15000)]))
        if (current.publicationStatus !== 'ready' || current.datasetId !== selection.dataset)
          throw Error('预览状态已变化，请重新打开。')
      } catch (error) { if (!lifetime.aborted) onInvalid(error) }
    }, {signal:lifetime})
  }

  function mount(selection, text, change, focus, signal) {
    const $ = id => document.getElementById(id)
    const radios = []
    const localize = (node,key) => {
      node.dataset.i18n = key
      node.textContent = text(key)
    }
    const terrains = terrain.filter(([id])=> !selection.catalog || selection.catalog.terrain.includes(id))
    if (selection.privateView) terrains.push([selection.name,'demo.layers.'+selection.name])
    const sources = imagery.filter(([id])=> !selection.catalog || selection.catalog.imagery.includes(id))
    const group = (name, entries, selected, label) => {
      const field = document.createElement('fieldset'), legend = document.createElement('legend')
      localize(legend,label)
      field.append(legend)
      for (const [id,key] of entries) {
        const row = document.createElement('label'), input = document.createElement('input')
        const title = document.createElement('span')
        input.type = 'radio'
        input.name = name
        input.value = id
        input.checked = selected === id
        input.disabled = true
        input.addEventListener('change', () => change(name,id), {signal})
        radios.push(input)
        localize(title,key)
        row.append(input,title)
        if (id === 'mine') row.append(' ' + (Number(selection.part)+1))
        field.append(row)
      }
      $('layer-options').append(field)
    }
    group('terrain', terrains, selection.name, 'demo.layers.terrain')
    group('imagery', sources, selection.imagery, 'demo.imagery')
    if (selection.name === 'mine') {
      $('layer-tasks').href = jobs
      $('layer-tasks').hidden = false
    }
    document.querySelector('.imagery-control').hidden = true
    localize(document.querySelector('.workspace-heading-copy strong'), 'demo.layers.title')
    const aside = document.querySelector('.workspace-panel')
    aside.setAttribute('data-i18n-aria-label','demo.layers.title')
    aside.setAttribute('aria-label',text('demo.layers.title'))
    $('globe-layers').hidden = false
    function refresh() {
      const source = selection.privateView ? selection.revision : selection.dataset
      $('layer-revision').textContent = (selection.name === 'srtm' ? 'SRTM' : 'Copernicus DEM GLO-90') +
        ' · ' + selection.patchDim + (source ? '\n' + source : '') +
        (selection.imagery === 'blue-marble' ? '\n' + selection.blue : '')
      const title = document.querySelector('.workspace-heading-copy small')
      delete title.dataset.i18n
      title.textContent = [terrains.find(([name]) => name === selection.name),
        imagery.find(([name]) => name === selection.imagery)].map(([,key]) => text(key)).join(' · ')
      for (const input of radios)
        input.checked = input.value === (input.name === 'terrain' ? selection.name : selection.imagery)
    }
    refresh()
    window.addEventListener('terra-language-change', refresh, {signal})
    return {refresh, ready() {
      for (const id of selection.tiles || []) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = id
        button.addEventListener('click', () => focus(TerraPreview.globeView([id], TerraGrid)), {signal})
        $('layer-tiles').append(button)
      }
      for (const input of radios) input.disabled = false
      refresh()
    }, close() {
      for (const input of radios) input.disabled = true
      $('layer-tiles').replaceChildren()
      $('layer-revision').textContent = ''
    }}
  }

  return {select, urlFor, versionedBlue, checkManifest, prepare, mount, imagery, terrain, jobs, readCamera, cameraURL}
})()

if (typeof module !== 'undefined') module.exports = TerraGlobe
