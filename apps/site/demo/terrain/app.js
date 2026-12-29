'use strict'

const api = '/api/terrain/v1'
const $ = id => document.getElementById(id)
function element(tag, text, style) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (style) node.className = style
  return node
}
function button(text, click, style) {
  const node = element('button',text,style)
  node.type = 'button'
  node.onclick = click
  return node
}
function bytes(size) {
  if (!Number.isFinite(size)) return '大小未知'
  if (size < 1024) return size+' B'
  return size < 1048576 ? (size/1024).toFixed(1)+' KiB' : (size/1048576).toFixed(2)+' MiB'
}

async function call(path, method='GET', data, {key,signal,blob}={}) {
  // Keep Origin on same-origin POST/DELETE for server-side request checks.
  const options = {method, cache:'no-store', credentials:'same-origin', redirect:'error',
    mode:'same-origin', referrerPolicy:'same-origin'}
  if (method !== 'GET') {
    options.headers = {'Content-Type':'application/json', 'X-Terra-Request':'1'}
    if (key) options.headers['Idempotency-Key'] = key
    options.body = JSON.stringify(data || {})
  }
  const controller = new AbortController()
  options.signal = controller.signal
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort',abort,{once:true})
  const timer = setTimeout(abort,30000)
  try {
    const response = await fetch(api+path,options)
    if (!response.ok) {
      const payload = await response.json().catch(() => null)
      const error = Error(payload?.error?.message || '服务请求失败（'+response.status+'）')
      error.status = response.status
      throw error
    }
    if (response.status === 204) return {}
    return await (blob ? response.blob() : response.json())
  } catch (error) {
    if (error.status) throw error
    throw Error('网络或服务暂不可用，请重试。')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort',abort)
  }
}

function terrainDemo() {
  const message = text => { $('notice').textContent = text }
  const mode = () => document.querySelector('input[name=mode]:checked').value
  const map = TerraGrid.create({canvas:$('map'),select,message})
  const preview = TerraPreview.create(TerraGrid)
  const jobs = terrainJobs({$,api,request,element,button,bytes,preview,reuse,globeDemo:document.body.dataset.globeDemo === 'true'})
  let version, secure = false, available = new Set(), ids = [], details, fetching, exporting = false
  let owner, account = new AbortController(), identityRevision = 0, attempt, signingIn = false
  let registering = false, afterLogin, submitting = false, channel, imported = false
  const selection = () => ({catalogVersion:version,tileIds:ids})
  const planarAllowed = () => ids.every(id => {
    const [,lat] = TerraGrid.corner(id)
    return lat >= -85 && lat < 85
  })
  async function request(path,method,data,options={}) {
    const scope = account
    try {
      return await call(path,method,data,{signal:scope.signal,...options})
    } catch (error) {
      if (scope === account && error.status === 401) {
        identify(null)
        message('登录已失效，请重新登录。')
      }
      throw error
    }
  }

  // The globe uses one sparse library. Only planar datasets are split into
  // the continuous rectangles returned by the tile metadata endpoint.
  const parts = () => mode() === 'globe' ? [ids] : details.parts
  function controls() {
    const polar = mode() === 'planar' && !planarAllowed()
    $('submit').disabled = !secure || !details || polar || submitting
    $('submit').hidden = !secure
    $('submit').textContent = owner ? '提交生产' : '登录并提交'
    $('zip').disabled = $('txt').disabled = !details || exporting
    $('clear').disabled = !ids.length
    if (details) $('summary').textContent = '源文件共 '+bytes(details.bytes)+' · '+parts().length+' 个地形库'
    $('parts').textContent = polar ? '平面地形支持南纬 85° 至北纬 85°，此选区请使用球面。' :
      (details ? parts().length+' 个分区 · ' : '') +
      (mode() === 'globe' ? '所选分幅共用一个球面地形库' : '按连续矩形分区，采用局部米制坐标') +
      (secure ? ' · 成果保留 24 小时' : '')
  }
  function renderTiles() {
    $('count').textContent = ids.length+' / 4'
    $('selection').replaceChildren()
    if (!ids.length) $('selection').append(element('p','在地图上点选分幅，或点击“北京四幅”试用。框选会替换当前选择。','empty'))
    for (const id of ids) {
      const source = details?.tiles.find(row => row.id === id)
      const row = element('div',null,'row tile')
      const [x,y] = TerraGrid.corner(id)
      const focus = button(id,() => map.focus(id),'flat')
      const label = element('div')
      label.append(focus,element('small','经 '+x+'°~'+(x+1)+'° · 纬 '+y+'°~'+(y+1)+'°'))
      const info = element('div')
      if (source) {
        const date = new Date(source.lastModified)
        info.append(element('small',bytes(source.bytes)),
          element('small',Number.isNaN(+date) ? '—' : date.toISOString().slice(0,10)))
        info.title = source.bytes+' B · '+source.lastModified
      }
      const remove = button('×',() => select([id],true),'remove')
      remove.setAttribute('aria-label','移除 '+id)
      row.append(label,info,remove)
      $('selection').append(row)
    }
    controls()
  }
  function select(chosen,toggle) {
    if (!version) return message('分幅目录尚未就绪。')
    const missing = chosen.filter(id => !available.has(id))
    if (missing.length) return message(missing.join('、')+' 无数据，已保留原选区。')
    if (!chosen.length) return message('请在有效纬度内框选。')
    const next = toggle ? (ids.includes(chosen[0]) ? ids.filter(id => id !== chosen[0]) : ids.concat(chosen)) : chosen
    if (next.length > 4) return message('每次最多 4 幅。请先移除不需要的分幅。')
    ids = next
    attempt = null
    map.setSelection(ids)
    loadTiles()
  }
  // Copy only the public tile IDs and mode. Resolve current metadata and
  // require a new review before submitting a job against today's catalogue.
  function reuse(job) {
    if (!owner || submitting) return
    const tiles = job.tileIds
    if (tiles.some(id => !available.has(id))) return '部分分幅已不可用，请手动重新选择。'
    if (ids.length && !window.confirm('用这项任务的分幅和模式替换当前选区？')) return
    for (const input of document.querySelectorAll('input[name=mode]')) input.checked = input.value === job.mode
    imported = true
    select([...tiles],false)
    $('new-job').scrollIntoView({block:'start'})
    map.focus(tiles[0])
  }
  async function loadTiles() {
    fetching?.abort()
    details = null
    message('')
    renderTiles()
    $('summary').textContent = ids.length ? '读取分幅信息…' : '请选择 1–4 幅。'
    if (!ids.length) return
    const controller = fetching = new AbortController()
    try {
      const query = new URLSearchParams({version,ids:ids.join(',')})
      const result = await call('/tiles?'+query,'GET',undefined,{signal:controller.signal})
      if (controller.signal.aborted) return
      details = result
      renderTiles()
    } catch (error) {
      if (controller.signal.aborted) return
      $('summary').textContent = error.message+' '
      $('summary').append(button('重试',loadTiles,'flat'))
      $('reload').hidden = false
    }
  }
  async function download(format) {
    if (!details || exporting) return
    exporting = true
    controls()
    try {
      const data = await call('/selections/export','POST',{...selection(),format},{blob:true})
      const link = element('a')
      link.href = URL.createObjectURL(data)
      link.download = format === 'txt' ? 'tileList.txt' : 'glo90-input.zip'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href),5000)
    } catch (error) {
      message(error.message)
    } finally {
      exporting = false
      controls()
    }
  }

  function access() {
    $('login').hidden = Boolean(owner) || !secure
    $('login').disabled = !secure
    $('task-login').hidden = Boolean(owner) || !secure
    $('task-gate').hidden = Boolean(owner)
    $('gate-message').textContent = secure ? '登录后可查看进度、预览和下载自己的成果。' :
      version ? '请通过本站 HTTPS 入口登录。当前可选择区域并下载输入清单。' : '正在检查登录入口…'
  }

  // Identity changes invalidate all in-flight user actions, task rows, and
  // WebGL resources. No session, credentials or results go to browser storage.
  function identify(user) {
    identityRevision++
    owner = user
    attempt = null
    account.abort()
    account = new AbortController()
    if ($('review').open) $('review').close()
    if ($('auth').open) $('auth').close()
    $('credentials')?.reset()
    $('username').textContent = owner?.username || ''
    $('logout').hidden = $('username').hidden = !owner
    access()
    if (imported) {
      imported = false
      ids = []
      map.setSelection(ids)
      loadTiles()
    }
    jobs.identify(owner)
    controls()
  }
  async function restore() {
    if (!secure || signingIn || document.hidden) return
    const token = ++identityRevision
    try {
      const {user} = await call('/me')
      if (token !== identityRevision) return
      if (user && user.id === owner?.id) return jobs.refresh()
      if (owner || user) identify(user)
    } catch (error) {
      if (token !== identityRevision) return
      identify(null)
      message(error.message)
    }
  }
  function authMode(register) {
    registering = register
    const form = $('credentials')
    form.elements.password.autocomplete = register ? 'new-password' : 'current-password'
    $('auth-status').textContent = ''
    $('optional').hidden = $('optional').disabled = !register
    $('authenticate').textContent = $('auth-title').textContent = register ? '注册并登录' : '登录'
    $('switch').textContent = register ? '已有账号？登录' : '首次使用？注册账号'
  }
  function authenticate(next) {
    if (!secure || owner || signingIn) return
    afterLogin = next
    authMode(false)
    $('auth').showModal()
  }
  async function signIn(event) {
    event.preventDefault()
    if (!secure || owner || signingIn || !$('auth').open) return
    const fields = $('credentials').elements
    const data = {username:fields.username.value.trim(),password:fields.password.value}
    if (!data.username || !data.password.trim() || [...data.password].length < 12 || [...data.password].length > 128) {
      $('auth-status').textContent = '请输入用户名和 12–128 个字符的密码。'
      return
    }
    if (registering) {
      for (const name of ['email','phone']) if (fields[name].value.trim()) data[name] = fields[name].value.trim()
    }
    const token = ++identityRevision
    signingIn = $('switch').disabled = $('authenticate').disabled = true
    $('auth-status').textContent = '请稍候…'
    try {
      const {user} = await call(registering ? '/users' : '/session','POST',data)
      if (token !== identityRevision) return
      const next = $('auth').open && afterLogin
      identify(user)
      channel?.postMessage('changed')
      if (next === 'review') showReview()
      if (next === 'jobs') $('jobs').scrollIntoView({block:'start'})
    } catch (error) {
      if (token === identityRevision) $('auth-status').textContent = error.message
    } finally {
      fields.password.value = ''
      signingIn = $('switch').disabled = $('authenticate').disabled = false
    }
  }
  async function signOut() {
    if (!owner || !secure) return
    $('logout').disabled = true
    const token = ++identityRevision
    try {
      await call('/session','DELETE',{})
      if (token !== identityRevision) return
      identify(null)
      channel?.postMessage('changed')
      message('已退出。排队和生产中的任务会继续执行。')
    } catch (error) {
      if (error.status === 401) identify(null)
      else message('退出失败，请重试。')
    } finally {
      $('logout').disabled = false
    }
  }
  function showReview() {
    if ($('submit').disabled) return
    if (!owner) return authenticate('review')
    const divisions = parts().map((part,index) => '分区 '+(index+1)+' · '+part.join(' / '))
    $('review-detail').textContent = (mode() === 'globe' ? '球面 · 128' : '平面 · 64')+
      ' · '+bytes(details.bytes)+'\n'+divisions.join('\n')+'\n目录版本 '+version
    $('review-status').textContent = ''
    $('review').showModal()
  }
  async function submit() {
    if (!owner || !secure || submitting || !$('review').open) return
    const scope = account
    submitting = $('confirm').disabled = true
    controls()
    $('review-status').textContent = '正在提交…'
    try {
      // A lost response must not create a second task on confirmation retry.
      if (!attempt) attempt = {key:crypto.randomUUID(),mode:mode()}
      const pending = attempt
      if (!pending.selectionId) {
        const result = await request('/selections','POST',selection())
        if (scope !== account) return
        pending.selectionId = result.selectionId
      }
      const {selectionId,mode:kind,key} = pending
      const {job} = await request('/jobs','POST',{selectionId,mode:kind},{key})
      if (scope !== account) return
      if (attempt === pending) attempt = null
      $('review').close()
      message('')
      jobs.submitted(job)
    } catch (error) {
      if (scope === account) {
        if ($('review').open) $('review-status').textContent = error.message
        else message(error.message)
      }
    } finally {
      submitting = $('confirm').disabled = false
      controls()
    }
  }
  function enableAuth() {
    if (!$('credentials')) {
      $('auth').append($('auth-form').content.cloneNode(true))
      $('credentials').onsubmit = signIn
      $('switch').onclick = () => authMode(!registering)
      $('auth').onclose = () => $('credentials')?.reset()
    }
    if (window.BroadcastChannel && !channel) {
      channel = new BroadcastChannel('terra-terrain-session')
      channel.onmessage = () => { identify(null); restore() }
    }
    access()
    restore()
  }
  async function catalog() {
    $('reload').hidden = true
    $('catalog').textContent = '读取分幅目录…'
    try {
      const result = await call('/catalog')
      if (!result.catalogVersion || !result.tiles?.length) throw Error('分幅目录为空。')
      version = result.catalogVersion
      available = new Set(result.tiles)
      $('catalog').textContent = available.size.toLocaleString('zh-CN')+' 幅可用 · '+version.slice(0,12)
      $('catalog').title = version
      map.setCatalog(result.tiles)
      $('beijing').disabled = false
      secure = window.isSecureContext && result.secure === true
      $('secure').hidden = secure
      if (secure) enableAuth()
      else {
        identify(null)
        $('credentials')?.remove()
      }
      ids = ids.filter(id => available.has(id))
      attempt = null
      map.setSelection(ids)
      loadTiles()
    } catch (error) {
      $('catalog').textContent = '目录不可用'
      if (!version) $('gate-message').textContent = '无法检查登录入口，请重新读取分幅目录。'
      $('reload').hidden = false
      message(error.message)
    }
  }
  $('reload').onclick = catalog
  $('login').onclick = () => authenticate(window.location?.hash === '#jobs' ? 'jobs' : null)
  $('task-login').onclick = () => authenticate('jobs')
  $('logout').onclick = signOut
  $('clear').onclick = () => { imported=false; ids=[]; attempt=null; map.setSelection(ids); loadTiles() }
  $('txt').onclick = () => download('txt')
  $('zip').onclick = () => download('zip')
  $('submit').onclick = showReview
  $('confirm').onclick = submit
  $('review').oncancel = event => { if (submitting) event.preventDefault() }
  for (const radio of document.querySelectorAll('input[name=mode]')) {
    radio.onchange = () => { attempt=null; controls() }
  }
  for (const close of document.querySelectorAll('dialog .close')) {
    close.onclick = () => {
      const dialog = close.closest('dialog')
      if (dialog !== $('review') || !submitting) dialog.close()
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) restore()
  })
  window.addEventListener('pagehide',() => {
    fetching?.abort()
    identify(null)
    channel?.close()
    channel = null
  })
  window.addEventListener('pageshow',event => { if (event.persisted) catalog() })
  identify(null)
  renderTiles()
  catalog()
}

// A shared view never initializes the production form or reads the owner's
// account and jobs. The one-hour link is exchanged only in a POST body.
async function sharedView(fragment, expected) {
  const here = window.location
  const path = '/shares/session'
  if (fragment) window.history.replaceState(null,'',here.pathname)
  document.querySelector('main').hidden = document.querySelector('.account').hidden = true
  document.querySelector('.jobs-link').hidden = true
  $('shared').hidden = false
  const status = message => { $('shared-status').textContent = message }
  const life = new AbortController()
  const preview = TerraPreview.create(TerraGrid)
  let timer, poll, version
  function close() {
    life.abort()
    clearTimeout(poll)
    clearTimeout(timer)
    preview.close()
  }
  function fail() {
    if (life.signal.aborted) return
    close()
    status('分享已失效或暂不可用，请确认使用安全入口和最新链接。')
  }
  window.addEventListener('pagehide', close, {once:true})
  window.addEventListener('pageshow', event => { if (event.persisted) here.reload() })
  $('preview').addEventListener('close', () => {
    if (life.signal.aborted) return
    close()
    status('预览已关闭。可在分享有效期内刷新页面重新打开。')
  })
  try {
    if (!window.isSecureContext) throw Error()
    let token = fragment.slice('#share='.length)
    if (fragment ? !/^[0-9a-f]{64}$/.test(token) : !/^[0-9a-f]{32}$/.test(expected)) throw Error()
    status('正在验证分享链接…')
    const read = () => call(path,'GET',undefined,{signal:life.signal})
    let view = fragment ? await call(path,'POST',{token},{signal:life.signal}) : await read()
    token = fragment = ''
    const pub = view.part.publicationId
    if (life.signal.aborted || !/^[0-9a-f]{32}$/.test(pub) || (expected && pub !== expected)) throw Error()
    if (view.mode === 'globe' && document.body.dataset.globeDemo === 'true') {
      here.replace('/demo/globe/?terrain=shared&view='+pub+'&imagery=none')
      return
    }
    window.history.replaceState(null,'',here.pathname+'?shared='+pub)
    const ends = Date.parse(view.expiresAt)
    if (!Number.isFinite(ends) || ends <= Date.now()) throw Error()
    timer = setTimeout(fail,ends-Date.now())
    status('正在加载分享的地形…')
    for (let n=0; n<30 && view.part.publicationStatus === 'starting'; n++) {
      await new Promise(resolve => { poll = setTimeout(resolve,1500) })
      view = await read()
      if (view.part.publicationId !== pub) throw Error()
    }
    if (life.signal.aborted || view.part.publicationStatus !== 'ready') throw Error()
    version = view.part.revision
    document.addEventListener('visibilitychange', async () => {
      if (document.hidden) return
      try {
        const {part} = await read()
        if (part.publicationId !== pub || part.revision !== version || part.publicationStatus !== 'ready') fail()
      } catch { fail() }
    }, {signal:life.signal})
    status('只读预览，有效至 '+new Date(ends).toLocaleString('zh-CN')+'。')
    $('preview').querySelector('.close').onclick = () => $('preview').close()
    await preview.open({mode:view.mode,shared:true},view.part)
  } catch { fail() }
}

window.addEventListener('hashchange', () => {
  if (window.location.hash.startsWith('#share=')) window.location.reload()
})
function enter() {
  const fragment = window.location?.hash || ''
  const shared = new URLSearchParams(window.location?.search).get('shared')
  if (fragment.startsWith('#share=')) return sharedView(fragment,null)
  if (shared !== null) return sharedView('',shared)
  terrainDemo()
}
enter()
