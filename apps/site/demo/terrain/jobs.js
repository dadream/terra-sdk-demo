'use strict'

function terrainJobs({$, api, request, element, button, bytes, preview, globeDemo, reuse}) {
  const tr = (zh,en) => globalThis.window?.TerraSiteI18n?.language === 'en' ? en : zh
  const stages = {queued:['排队中','Queued'], preparing:['准备中','Preparing'], building:['构建中','Building'], validating:['校验中','Validating'],
    packaging:['打包中','Packaging'], succeeded:['已完成','Complete'], failed:['失败','Failed'], cancelling:['取消中','Cancelling'], cancelled:['已取消','Cancelled']}
  const publications = {unpublished:['未启动','Not started'], starting:['启动中','Starting'], ready:['预览就绪','Preview ready'], sleeping:['待加载','Inactive'],
    failed:['预览失败','Preview failed'], revoked:['已撤销','Revoked'], expired:['已过期','Expired']}
  const retry = {unpublished:['启用预览','Enable preview'], sleeping:['加载预览','Load preview'], failed:['重试预览','Retry preview'], revoked:['重新启用预览','Re-enable preview']}
  const steps = ['queued','preparing','building','validating','packaging']
  const hour = 60 * 60 * 1000
  const format = when => new Date(when).toLocaleString(tr('zh-CN','en'),{hour12:false})
  const elapsed = job => {
    const seconds = Math.max(0,Math.floor(((job.finishedAt ? Date.parse(job.finishedAt) : Date.now()) - Date.parse(job.startedAt))/1000))
    return (seconds >= 60 ? Math.floor(seconds/60)+tr(' 分 ',' min ') : '') + seconds%60+tr(' 秒',' s')
  }
  let offset = 0, poll, generation = 0, revision = 0, loading, busy = false, signedIn = false
  const limit = 20
  const status = value => { $('job-status').textContent = value }
  function clearShare() {
    $('share-link').value = ''
    $('share-copy').onclick = null
    $('share-status').textContent = $('share-info').textContent = ''
  }
  $('share').onclose = clearShare
  function showShare({share}) {
    const field = $('share-link')
    field.value = location.origin+'/demo/terrain/#share='+share.token
    $('share-info').textContent = tr('有效至 ','Expires ')+format(share.expiresAt)+tr('。关闭后无法取回原链接。','. Copy the link before closing. It cannot be recovered.')
    $('share-tunnel').hidden = location.hostname !== 'localhost'
    $('share-copy').onclick = async () => {
      const value = field.value
      try {
        await navigator.clipboard.writeText(value)
        if (field.value === value) $('share-status').textContent = tr('已复制分享链接。','Preview link copied.')
      } catch {
        if (field.value !== value) return
        field.select()
        $('share-status').textContent = tr('链接已选中，请手动复制。','Link selected. Copy it manually.')
      }
    }
    $('share').showModal()
    return refresh()
  }
  function clear() {
    clearTimeout(poll)
    loading?.abort()
    revision++
  }
  function controls() {
    for (const id of ['refresh','filter']) $(id).disabled = !signedIn || busy
    $('list').inert = $('pages').inert = busy
  }
  function identify(user) {
    generation++
    clear()
    preview.close()
    if ($('share').open) $('share').close()
    clearShare()
    busy = false
    signedIn = Boolean(user)
    offset = 0
    $('filter').value = ''
    $('pages').hidden = true
    $('list').replaceChildren()
    $('job-count').textContent = ''
    $('job-filters').hidden = !signedIn
    status('')
    controls()
    if (user) refresh()
  }
  function submitted(job) {
    offset = 0
    $('filter').value = ''
    $('jobs').scrollIntoView({block:'start'})
    return refresh(tr('已提交 ','Submitted ')+job.id+(job.status === 'queued' ? tr(' · 前方 ',' · Ahead in queue ')+job.ahead+tr(' 个任务',' jobs') : ''))
  }
  async function action(path, method, data, onSuccess) {
    if (!signedIn || busy) return
    clear()
    busy = true
    const token = generation
    controls()
    status(tr('处理中…','Working…'))
    let result, failure
    try {
      result = await request(path,method,data)
    } catch (error) {
      failure = error.message
    } finally {
      if (token === generation) {
        busy = false
        controls()
      }
    }
    if (token !== generation) return
    if (failure) return refresh(failure)
    if (!result) return
    if (onSuccess) return onSuccess(result)
    return refresh()
  }

  function partition(path, job, part, index) {
    const row = element('div',null,'row part')
    const state = part.publicationStatus
    row.append(element('span',tr('分区 ','Part ')+(index+1)+' · '+part.tileIds.join(' / ')+' · '+tr(...publications[state]),
      state === 'failed' ? 'warning' : 'small'))
    const buttons = element('div',null,'controls')
    row.append(buttons)
    const prepare = {part:index,
      expectedPublicationId:['ready','sleeping','starting'].includes(state) ? part.publicationId : undefined}
    const publish = () => action(path+'/publications','POST',prepare)
    if (globeDemo && job.mode === 'globe' && ['ready','sleeping','starting'].includes(state)) {
      const link = element('a',tr('查看地形','View terrain'),'download')
      link.href = '/demo/globe/?terrain=mine&job='+encodeURIComponent(job.id)+'&part='+index+'&imagery=none'
      buttons.append(link)
    } else if (state === 'ready') {
      // A successful job can outlive its preview. Check for idle teardown
      // before opening an address displayed in an older task list.
      buttons.append(button(tr('查看地形','View terrain'), () => action(path,'GET',undefined, ({job:current}) => {
        const fresh = current.parts[index]
        if (fresh.publicationStatus === 'ready' && current.artifactStatus === 'ready') {
          preview.open(current,fresh)
          return refresh()
        }
        if (fresh.publicationStatus === 'sleeping') return publish()
        return refresh(tr('预览状态已更新，请检查任务。','Preview status changed. Review the job.'))
      })))
    } else if (retry[state]) buttons.append(button(tr(...retry[state]),publish))
    if (['ready','sleeping','starting','unpublished'].includes(state)) {
      const shared = Date.parse(part.shareExpiresAt) > Date.now()
      buttons.append(button(shared ? tr('更新分享链接','Replace link') : tr('限时分享','Share preview'), () => {
        if (!shared || window.confirm(tr('原链接和已打开的分享会话将失效，确认更新？','Revoke the previous link and open sessions, then generate a new link?')))
          return action(path+'/shares','POST',prepare,showShare)
      },'flat'))
    }
    if (Date.parse(part.shareExpiresAt) > Date.now()) {
      buttons.append(element('span',tr('分享至 ','Shared until ')+format(part.shareExpiresAt),'small'),
        button(tr('撤销分享','Revoke link'), () => action('/publications/'+encodeURIComponent(part.publicationId)+'/share','DELETE',{}),'flat'))
    }
    if (part.publicationId && ['ready','sleeping','starting','failed'].includes(state)) {
      buttons.append(button(tr('撤销预览','Revoke preview'), () => {
        if (window.confirm(tr('撤销此分区的预览和所有分享？下载包将保留至到期。','Revoke this preview and all shared links? Downloads remain available until expiry.')))
          return action('/publications/'+encodeURIComponent(part.publicationId),'DELETE',{})
      },'flat'))
    }
    return row
  }
  function progress(current) {
    const timeline = element('ol',null,'job-steps')
    timeline.setAttribute('aria-label',tr('生产进度','Build progress'))
    for (const [index,key] of steps.entries()) {
      const item = element('li',tr(...stages[key]),index < current ? 'done' : '')
      if (index === current) item.setAttribute('aria-current','step')
      timeline.append(item)
    }
    return timeline
  }
  function archive(job, path) {
    const group = element('div',null,'result')
    const link = element('a',tr('↓ 下载 ZIP · ','↓ Download ZIP · ')+bytes(job.bytes),'download')
    link.href = api+path+'/download'
    link.download = ''
    const links = element('div',null,'controls')
    const guide = element('a',tr('自托管指南 ↗','Self-hosting guide ↗'),'guide')
    guide.href = '/docs/self-host/'
    links.append(link,guide)
    group.append(links)
    const details = element('details')
    details.append(element('summary',tr('校验与部署','Verify and deploy')))
    if (job.sha256) details.append(element('code','SHA-256 '+job.sha256,'small'))
    details.append(element('p',tr('核对 ZIP 摘要后解压，按 dataset.json 的分区顺序挂载各地形库，如 parts/01/release。','Verify the ZIP checksum and extract it. Mount each library (e.g. parts/01/release) in the order shown in dataset.json. ')+
      (job.mode === 'planar' ? tr('请保留各分区的 georeference.json 用于平面坐标转换。','Keep georeference.json for coordinate conversion in each planar part. ') :
        tr('球面库只在所选分幅内有源数据覆盖。','Globe data covers only the selected tiles. '))+tr('原始高程文件和地图底图不在成果包内。','Source elevation files and basemap imagery are excluded.'),'small'))
    group.append(details)
    return group
  }
  function render(job) {
    const path = '/jobs/'+encodeURIComponent(job.id)
    const article = element('article'), header = element('div',null,'row')
    const left = Date.parse(job.expiresAt) - Date.now()
    const expired = job.artifactStatus === 'expired' || left <= 0
    const ahead = job.status === 'queued' ? tr(' · 前方 ',' · Ahead in queue ')+job.ahead+tr(' 个任务',' jobs') : ''
    const stage = steps.indexOf(job.status)
    header.append(element('h3',(job.mode === 'globe' ? tr('球面 · 128','Globe · 128') : tr('平面 · 64','Planar · 64'))+' · '+job.tileIds.join(' / ')),
      element('span',expired ? tr('成果已到期','Result expired') : tr(...stages[job.status])+ahead,
        job.status === 'failed' || expired ? 'warning' : 'status'))
    article.append(header,element('p',format(job.createdAt)+tr(' 提交 · ',' submitted · ')+job.parts.length+tr(' 个分区',' parts')+
      (job.startedAt ? tr(' · 用时 ',' · Duration ')+elapsed(job) : '')+' · '+job.id,'small'))
    if (stage >= 0) article.append(progress(stage))
    if (job.error) article.append(element('p',job.error,'warning'))
    if (job.status === 'succeeded') {
      if (expired) {
        article.append(element('p',tr('下载、预览和分享已关闭。载入选区可使用最新目录重新生产。','Downloads, previews and sharing have ended. Load the area to rebuild with the current catalog.'),'small'))
      } else if (job.artifactStatus !== 'ready') {
        article.append(element('p',tr('成果整理中…','Finalizing output…'),'small'))
      } else {
        if (job.expiresAt) article.append(element('p',format(job.expiresAt)+tr(' 到期（本地时间）',' expiry (local time)')+
          (left <= hour ? tr(' · 不足一小时，请及时下载。',' · Download within the hour.') : ''),left <= hour ? 'warning' : 'small'))
        article.append(archive(job,path))
        job.parts.forEach((part,index) => article.append(partition(path,job,part,index)))
      }
    }
    const buttons = element('div',null,'controls')
    if (['failed','cancelled'].includes(job.status)) {
      article.append(element('p',tr('重试会沿用原选区和模式。目录更新或需要缩小范围时，请载入选区后重新确认。','Retry keeps the same area and mode. To change the area or use a new catalog, load the selection and confirm again.'),'small'))
      buttons.append(button(tr('重新排队','Requeue'),() => action(path+'/retry','POST',{},({job}) => submitted(job))))
    } else if (stage >= 0) {
      buttons.append(button(tr('取消任务','Cancel job'), () => {
        if (window.confirm(tr('取消任务 ','Cancel job ')+job.id+tr('？','?'))) return action(path+'/cancel','POST',{})
      }))
    }
    if (reuse && ['failed','cancelled','succeeded'].includes(job.status)) {
      const token = generation
      buttons.append(button(tr('载入选区','Load selection'),() => {
        if (token === generation && signedIn && !busy) status(reuse(job) || '')
      },'flat'))
    }
    if (buttons.children.length) article.append(buttons)
    return article
  }
  function changing(job) {
    if (['failed','cancelled'].includes(job.status)) return false
    return job.status !== 'succeeded' || job.artifactStatus === 'staging' ||
      job.parts.some(part => part.publicationStatus === 'starting')
  }
  // Keep deadlines visible even if no jobs are running. Repaint locally
  // at the next deadline without polling or extending the user's session.
  function paint(jobs, token, watch) {
    if (token !== revision || !signedIn) return
    $('list').replaceChildren(...jobs.map(render))
    if (!watch) return
    const now = Date.now()
    let next = Infinity
    for (const job of jobs) {
      const end = Date.parse(job.expiresAt)
      if (job.artifactStatus !== 'ready' || !(end > now)) continue
      next = Math.min(next, end - now > hour ? end - hour : end)
      for (const part of job.parts) {
        const share = Date.parse(part.shareExpiresAt)
        if (share > now) next = Math.min(next,share)
      }
    }
    if (Number.isFinite(next)) poll = setTimeout(() => paint(jobs,token,true),next-now)
  }
  async function refresh(note='',remaining=240) {
    if (!signedIn || busy || document.hidden) return
    clear()
    const token = revision
    loading = new AbortController()
    const filter = $('filter').value
    try {
      const query = '?limit='+limit+'&offset='+offset+(filter ? '&status='+encodeURIComponent(filter) : '')
      const {jobs,total} = await request('/jobs'+query,'GET',undefined,{signal:loading.signal})
      if (token !== revision) return
      if (!jobs.length && offset) {
        offset = 0
        return refresh(note,remaining)
      }
      const active = jobs.some(changing)
      $('job-count').textContent = ' · '+(filter ? tr(...stages[filter])+' ' : '')+total+tr(' 项',' jobs')
      paint(jobs,token,!active || !remaining)
      if (!jobs.length) $('list').append(element('p',filter ? tr('没有此状态的任务。','No jobs with this status.') : tr('暂无任务。先在地图上选择 1–4 幅地形。','No jobs yet. Select 1–4 tiles to begin.'),'empty'))
      $('pages').hidden = total <= limit
      $('previous').disabled = !offset
      $('next').disabled = offset+limit >= total
      $('page').textContent = Math.floor(offset/limit)+1+' / '+Math.ceil(total/limit)+tr(' 页 · 共 ',' · Total ')+total+tr(' 个任务',' jobs')
      status(note)
      if (active) {
        if (remaining) poll = setTimeout(() => refresh('',remaining-1),5000)
        else status(tr('自动刷新已暂停，点击“刷新”继续。','Automatic updates paused. Click Refresh to resume.'))
      }
    } catch (error) {
      if (token === revision) status(error.message+tr(' 请点击“刷新”重试。',' Click Refresh to retry.'))
    }
  }
  $('filter').onchange = () => { offset=0; refresh() }
  $('refresh').onclick = () => refresh()
  $('previous').onclick = () => { offset=Math.max(0,offset-limit); refresh() }
  $('next').onclick = () => { offset+=limit; refresh() }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear() })
  return {identify, refresh, submitted}
}
