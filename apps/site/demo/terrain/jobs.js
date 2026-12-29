'use strict'

function terrainJobs({$, api, request, element, button, bytes, preview, globeDemo, reuse}) {
  const stages = {queued:'排队中', preparing:'准备中', building:'构建中', validating:'校验中',
    packaging:'打包中', succeeded:'已完成', failed:'失败', cancelling:'取消中', cancelled:'已取消'}
  const publications = {unpublished:'未启动', starting:'启动中', ready:'预览就绪', sleeping:'待加载',
    failed:'预览失败', revoked:'已撤销', expired:'已过期'}
  const retry = {unpublished:'启用预览', sleeping:'加载预览', failed:'重试预览', revoked:'重新启用预览'}
  const steps = ['queued','preparing','building','validating','packaging']
  const hour = 60 * 60 * 1000
  const format = when => new Date(when).toLocaleString('zh-CN',{hour12:false})
  const elapsed = job => {
    const seconds = Math.max(0,Math.floor(((job.finishedAt ? Date.parse(job.finishedAt) : Date.now()) - Date.parse(job.startedAt))/1000))
    return (seconds >= 60 ? Math.floor(seconds/60)+' 分 ' : '') + seconds%60+' 秒'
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
    $('share-info').textContent = '有效至 '+format(share.expiresAt)+'。关闭后无法取回原链接。'
    $('share-tunnel').hidden = location.hostname !== 'localhost'
    $('share-copy').onclick = async () => {
      const value = field.value
      try {
        await navigator.clipboard.writeText(value)
        if (field.value === value) $('share-status').textContent = '已复制分享链接。'
      } catch {
        if (field.value !== value) return
        field.select()
        $('share-status').textContent = '链接已选中，请手动复制。'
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
    return refresh('已提交 '+job.id+(job.status === 'queued' ? ' · 前方 '+job.ahead+' 个任务' : ''))
  }
  async function action(path, method, data, onSuccess) {
    if (!signedIn || busy) return
    clear()
    busy = true
    const token = generation
    controls()
    status('处理中…')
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
    row.append(element('span','分区 '+(index+1)+' · '+part.tileIds.join(' / ')+' · '+publications[state],
      state === 'failed' ? 'warning' : 'small'))
    const buttons = element('div',null,'controls')
    row.append(buttons)
    const prepare = {part:index,
      expectedPublicationId:['ready','sleeping','starting'].includes(state) ? part.publicationId : undefined}
    const publish = () => action(path+'/publications','POST',prepare)
    if (globeDemo && job.mode === 'globe' && ['ready','sleeping','starting'].includes(state)) {
      const link = element('a','查看地形','download')
      link.href = '/demo/globe/?terrain=mine&job='+encodeURIComponent(job.id)+'&part='+index+'&imagery=none'
      buttons.append(link)
    } else if (state === 'ready') {
      // A successful job can outlive its preview. Check for idle teardown
      // before opening an address displayed in an older task list.
      buttons.append(button('查看地形', () => action(path,'GET',undefined, ({job:current}) => {
        const fresh = current.parts[index]
        if (fresh.publicationStatus === 'ready' && current.artifactStatus === 'ready') {
          preview.open(current,fresh)
          return refresh()
        }
        if (fresh.publicationStatus === 'sleeping') return publish()
        return refresh('预览状态已更新，请检查任务。')
      })))
    } else if (retry[state]) buttons.append(button(retry[state],publish))
    if (['ready','sleeping','starting','unpublished'].includes(state)) {
      const shared = Date.parse(part.shareExpiresAt) > Date.now()
      buttons.append(button(shared ? '更新分享链接' : '限时分享', () => {
        if (!shared || window.confirm('原链接和已打开的分享会话将失效，确认更新？'))
          return action(path+'/shares','POST',prepare,showShare)
      },'flat'))
    }
    if (Date.parse(part.shareExpiresAt) > Date.now()) {
      buttons.append(element('span','分享至 '+format(part.shareExpiresAt),'small'),
        button('撤销分享', () => action('/publications/'+encodeURIComponent(part.publicationId)+'/share','DELETE',{}),'flat'))
    }
    if (part.publicationId && ['ready','sleeping','starting','failed'].includes(state)) {
      buttons.append(button('撤销预览', () => {
        if (window.confirm('撤销此分区的预览和所有分享？下载包将保留至到期。'))
          return action('/publications/'+encodeURIComponent(part.publicationId),'DELETE',{})
      },'flat'))
    }
    return row
  }
  function progress(current) {
    const timeline = element('ol',null,'job-steps')
    timeline.setAttribute('aria-label','生产进度')
    for (const [index,key] of steps.entries()) {
      const item = element('li',stages[key],index < current ? 'done' : '')
      if (index === current) item.setAttribute('aria-current','step')
      timeline.append(item)
    }
    return timeline
  }
  function archive(job, path) {
    const group = element('div',null,'result')
    const link = element('a','↓ 下载 ZIP · '+bytes(job.bytes),'download')
    link.href = api+path+'/download'
    link.download = ''
    const links = element('div',null,'controls')
    const guide = element('a','自托管指南 ↗','guide')
    guide.href = '/docs/self-host/'
    links.append(link,guide)
    group.append(links)
    const details = element('details')
    details.append(element('summary','校验与部署'))
    if (job.sha256) details.append(element('code','SHA-256 '+job.sha256,'small'))
    details.append(element('p','核对 ZIP 摘要后解压，按 dataset.json 的分区顺序挂载各地形库，如 parts/01/release。'+
      (job.mode === 'planar' ? '请保留各分区的 georeference.json 用于平面坐标转换。' :
        '球面库只在所选分幅内有源数据覆盖。')+'原始高程文件和地图底图不在成果包内。','small'))
    group.append(details)
    return group
  }
  function render(job) {
    const path = '/jobs/'+encodeURIComponent(job.id)
    const article = element('article'), header = element('div',null,'row')
    const left = Date.parse(job.expiresAt) - Date.now()
    const expired = job.artifactStatus === 'expired' || left <= 0
    const ahead = job.status === 'queued' ? ' · 前方 '+job.ahead+' 个任务' : ''
    const stage = steps.indexOf(job.status)
    header.append(element('h3',(job.mode === 'globe' ? '球面 · 128' : '平面 · 64')+' · '+job.tileIds.join(' / ')),
      element('span',expired ? '成果已到期' : stages[job.status]+ahead,
        job.status === 'failed' || expired ? 'warning' : 'status'))
    article.append(header,element('p',format(job.createdAt)+' 提交 · '+job.parts.length+' 个分区'+
      (job.startedAt ? ' · 用时 '+elapsed(job) : '')+' · '+job.id,'small'))
    if (stage >= 0) article.append(progress(stage))
    if (job.error) article.append(element('p',job.error,'warning'))
    if (job.status === 'succeeded') {
      if (expired) {
        article.append(element('p','下载、预览和分享已关闭。载入选区可使用最新目录重新生产。','small'))
      } else if (job.artifactStatus !== 'ready') {
        article.append(element('p','成果整理中…','small'))
      } else {
        if (job.expiresAt) article.append(element('p',format(job.expiresAt)+' 到期（本地时间）'+
          (left <= hour ? ' · 不足一小时，请及时下载。' : ''),left <= hour ? 'warning' : 'small'))
        article.append(archive(job,path))
        job.parts.forEach((part,index) => article.append(partition(path,job,part,index)))
      }
    }
    const buttons = element('div',null,'controls')
    if (['failed','cancelled'].includes(job.status)) {
      article.append(element('p','重试会沿用原选区和模式。目录更新或需要缩小范围时，请载入选区后重新确认。','small'))
      buttons.append(button('重新排队',() => action(path+'/retry','POST',{},({job}) => submitted(job))))
    } else if (stage >= 0) {
      buttons.append(button('取消任务', () => {
        if (window.confirm('取消任务 '+job.id+'？')) return action(path+'/cancel','POST',{})
      }))
    }
    if (reuse && ['failed','cancelled','succeeded'].includes(job.status)) {
      const token = generation
      buttons.append(button('载入选区',() => {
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
      $('job-count').textContent = ' · '+(filter ? stages[filter]+' ' : '')+total+' 项'
      paint(jobs,token,!active || !remaining)
      if (!jobs.length) $('list').append(element('p',filter ? '没有此状态的任务。' : '暂无任务。先在地图上选择 1–4 幅地形。','empty'))
      $('pages').hidden = total <= limit
      $('previous').disabled = !offset
      $('next').disabled = offset+limit >= total
      $('page').textContent = Math.floor(offset/limit)+1+' / '+Math.ceil(total/limit)+' 页 · 共 '+total+' 个任务'
      status(note)
      if (active) {
        if (remaining) poll = setTimeout(() => refresh('',remaining-1),5000)
        else status('自动刷新已暂停，点击“刷新”继续。')
      }
    } catch (error) {
      if (token === revision) status(error.message+' 请点击“刷新”重试。')
    }
  }
  $('filter').onchange = () => { offset=0; refresh() }
  $('refresh').onclick = () => refresh()
  $('previous').onclick = () => { offset=Math.max(0,offset-limit); refresh() }
  $('next').onclick = () => { offset+=limit; refresh() }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear() })
  return {identify, refresh, submitted}
}
