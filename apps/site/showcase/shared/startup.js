'use strict'

// Run before the SDK. An embedded browser may never reach the case script.
window.ShowcaseStartup=(()=>{
  const debug=new URL(location.href).searchParams.get('debug')==='1'
  const coarse=window.matchMedia?.('(pointer: coarse)').matches
  const root=document.documentElement
  const tr=(cn,en)=>root.lang.startsWith('en')?en:cn
  const names={
    scripts:['页面和脚本','Page and scripts'],data:['案例数据','Case data'],
    manifest:['地形清单','Terrain manifest'],imagery:['影像服务','Imagery service'],
    sdk:['三维引擎','3D engine'],retry:['重试三维引擎','Engine retry'],frame:['首帧','First frame']
  }
  const now=()=>Math.round(performance.now())
  const steps={scripts:{start:0}}
  let timer,panel,title,report,viewer,issue='',last=now(),delay=0,finished=false
  let sceneInfo=[],refining=false

  // Never display raw exceptions, incoming links, tile IDs or user data.
  function category(error) {
    const message=typeof error?.message==='string'?error.message:''
    const http=/\bHTTP [1-5]\d\d\b/.exec(message)
    if (http) return http[0]
    if (/timed?\s*out/i.test(message)) return 'TimeoutError'
    for (const key of ['WebGL','Wasm','WebAssembly','Worker'])
      if (message.toLowerCase().includes(key.toLowerCase())) return key
    return ['TypeError','ReferenceError','SyntaxError','TimeoutError','AbortError','SecurityError',
      'CompileError','RuntimeError','NetworkError'].includes(error?.name)?error.name:'error'
  }
  function begin(key) {
    if (finished) return
    if (steps.scripts.end==null) end('scripts')
    if (key==='data' && steps.data) return
    steps[key]={start:now()}
  }
  function end(key,error) {
    if (finished || !steps[key] || steps[key].end!=null) return
    steps[key].end=now()
    if (error) steps[key].error=category(error)
  }
  function watch(instance,signal) {
    begin('frame')
    if (!debug || finished) return
    viewer=instance
    // A failed first frame can cause immediate teardown between two polls.
    signal.addEventListener('abort',()=>{
      readScene()
      viewer=null
    },{once:true})
  }
  function readScene() {
    refining=false
    if (!viewer) return
    try {
      const {scene,profile,budget,resources}=viewer.getStatus()
      const reasons=[...(scene.waitingReasons||[]),...(scene.limitationReasons||[])]
      sceneInfo=[scene.status+' · current='+scene.coverage.current+' · available='+scene.coverage.available]
      if (profile) sceneInfo.push(tr('资源档 ','Profile ')+profile)
      if (reasons.length) sceneInfo.push(reasons.join(', '))
      if (scene.error) sceneInfo.push(category(typeof scene.error==='string'?{message:scene.error}:scene.error))
      const mib=bytes=>Math.round(bytes/1048576)
      if (budget?.maximumResourceBytes && resources?.limits?.textures)
        sceneInfo.push(tr('总预算 ','Budget ')+mib(budget.maximumResourceBytes)+' MiB · '+
          tr('纹理上限 ','Textures ')+mib(resources.limits.textures)+' MiB')
      const nav=viewer.diagnostics?.snapshot().navigation
      if (nav) {
        refining=!scene.settled && !nav.capacityStops
        const s=nav.storage
        const records=s?tr('地形记录 ','Records ')+(s.recordBytes/1048576).toFixed(1)+'/'+mib(s.maximumRecordBytes)+' MiB · ':''
        sceneInfo.push(records+'capacityStops='+nav.capacityStops)
      }
    } catch { /* Keep the last sample if the viewer has already closed. */ }
  }
  function mount() {
    panel=document.createElement(debug?'details':'div')
    panel.id=debug?'case-debug':'case-slow'
    title=document.createElement(debug?'summary':'span')
    panel.append(title)
    const button=document.createElement('button')
    if (debug) {
      panel.open=true
      report=document.createElement('pre')
      panel.append(report)
      button.textContent=tr('复制诊断','Copy report')
      button.onclick=async()=>{
        const value=report.textContent
        try {
          await navigator.clipboard.writeText(value)
          button.textContent=tr('已复制','Copied')
        } catch { window.prompt(tr('复制诊断','Copy report'),value) }
      }
    } else {
      button.textContent=tr('重新加载并诊断','Reload with diagnostics')
      button.onclick=()=>{
        const url=new URL(location.href)
        url.searchParams.set('debug','1')
        location.href=url.href
      }
    }
    panel.append(button)
    document.body.append(panel)
  }
  function diagnostics(time,state) {
    const agent=navigator.userAgent
    const browser=(/MicroMessenger/i.test(agent)?'WeChat ':'')+
      (/Android/i.test(agent)?'Android':/iPhone|iPad/i.test(agent)?'iOS':'Web')
    const canvas=document.getElementById('globe')
    const lines=[browser+' · SDK '+document.body.dataset.sdkVersion+' · '+time+' ms',
      innerWidth+'×'+innerHeight+' @'+devicePixelRatio+' → '+canvas.width+'×'+canvas.height+
      ' · '+(navigator.onLine?'online':'offline')+(coarse?' · coarse':'')]
    if (!canvas.clientWidth || !canvas.clientHeight) lines.push(tr('画布尺寸为零','Zero-size canvas'))
    const navigation=performance.getEntriesByType?.('navigation')[0]
    if (navigation?.responseStart>0) lines.push(tr('主文档首字节 ','Document TTFB ')+Math.round(navigation.responseStart)+' ms')
    for (const [key,step] of Object.entries(steps)) {
      lines.push(tr(...names[key])+'  '+((step.end??time)-step.start)+' ms  '+
        (step.error || (step.end!=null?'✓':'…')))
    }
    if (steps.frame?.end && !steps.frame.error)
      lines.push(tr('首帧后 ','After first frame ')+(time-steps.frame.end)+' ms')
    if (issue) lines.push(issue)
    if (delay>250) lines.push(tr('最大计时延迟 ','Max timer delay ')+delay+' ms')
    const files={'terra_worker.js':'Worker','terra_sdk.wasm':'Wasm','bootstrap.bin':'bootstrap','availability.bin':'availability'}
    const resources=[]
    for (const entry of performance.getEntriesByType?.('resource') || []) {
      const file=new URL(entry.name,location.href).pathname.split('/').pop()
      if (Object.prototype.hasOwnProperty.call(files,file)) {
        const duration=entry.duration>=0?Math.round(entry.duration)+' ms':'—'
        resources.push(files[file]+' '+(entry.responseStatus>=400?'HTTP '+entry.responseStatus:duration))
      }
    }
    if (resources.length) lines.push(resources.slice(0,4).join(' · '))
    readScene()
    lines.push(...sceneInfo)
    if (state) lines.push(tr('页面 ','Page ')+state)
    report.textContent=lines.join('\n')
  }
  function stop() {
    finished=true
    clearTimeout(timer)
    viewer=null
    if (!debug) panel?.remove()
  }
  function tick() {
    if (finished) return
    const time=now()
    const state=root.dataset.scene==='failed' || document.getElementById('status').hidden ||
      document.body.dataset.map==='ready' ? root.dataset.scene : null
    if (state && !debug) return stop()
    if (document.hidden) {last=0;return}
    if (!panel) mount()
    if (debug) {
      if (last) delay=Math.max(delay,time-last-500)
      last=time
      if (state && steps.frame) end('frame',state==='failed'?Error('failed'):null)
      title.textContent=tr('地图启动诊断','Map startup')
      diagnostics(time,state)
    } else {
      const pending=Object.keys(steps).filter(k=>steps[k].end==null).map(k=>tr(...names[k]))
      title.textContent=tr('正在等待','Waiting for ')+(pending.join(' / ') || tr('地图','map'))
    }
    // A terrain budget can be exhausted during refinement, well after a
    // visible first frame. Keep its original time and bound the extra samples.
    if (state && (state==='failed' || !refining || !steps.frame || time-steps.frame.end>=15000)) stop()
    else timer=setTimeout(tick,debug?500:1000)
  }
  if (debug) {
    addEventListener('error',event=>{
      if (event.target?.tagName==='SCRIPT') issue='Script load error'
      else if (event.error) issue='JS '+category(event.error)
    },true)
    addEventListener('unhandledrejection',event=>{issue='Promise '+category(event.reason)})
    document.getElementById('globe').addEventListener('webglcontextlost',()=>{issue='WebGL context lost'})
    tick()
  } else timer=setTimeout(tick,8000)
  document.addEventListener('visibilitychange',()=>{
    if (finished) return
    clearTimeout(timer)
    last=0
    if (!document.hidden) timer=setTimeout(tick,debug?0:Math.max(0,8000-now()))
  })
  addEventListener('pagehide',stop,{once:true})
  return {begin,end,watch}
})()
