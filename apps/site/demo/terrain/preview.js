'use strict'

const TerraPreview = (() => {
  function manifestPath(part) {
    if (!/^job-[0-9a-f]{32}$/.test(part.datasetId) ||
        part.manifestPath !== '/terra/v1/datasets/' + part.datasetId + '/manifest')
      throw Error('服务地址无效，请刷新任务。')
    return part.manifestPath
  }

  function globeView(ids, grid) {
    const [origin] = grid.corner(ids[0])
    const corners = ids.map(id => grid.corner(id))
    const xs = corners.map(([x]) => origin + grid.wrap(x-origin))
    const ys = corners.map(([,y]) => y)
    const west = Math.min(...xs), east = Math.max(...xs) + 1
    const south = Math.min(...ys), north = Math.max(...ys) + 1
    // A sparse globe can include widely separated regions. Looking at the
    // bounding-box center would put the camera over an unselected tile.
    if ((east-west)*(north-south) !== ids.length) return globeView([ids[0]],grid)
    const target = {longitudeDegrees:grid.wrap((west+east)/2), latitudeDegrees:(south+north)/2, heightMeters:0}
    return {mode:'globe', target, rangeMeters:190000 * Math.max(north-south, east-west),
      tiltDegrees:20, headingDegrees:0}
  }

  function create(grid) {
    const $ = id => document.getElementById(id)
    const dialog = $('preview')
    let active
    function dispose() {
      const session = active
      if (!session) return
      active = null
      session.observer?.disconnect()
      session.inputs?.destroy()
      if (session.viewer) {
        session.viewer.off('statechange',session.render)
        session.viewer.destroy().catch(() => {})
      }
      $('canvas-holder').replaceChildren()
      $('preview-tiles').replaceChildren()
      $('preview-tiles').hidden = true
      for (const id of ['scene-status','pick','view-info','attribution']) $(id).textContent = ''
      $('copy').onclick = null
    }

    function close() {
      dispose()
      if (dialog.open) dialog.close()
    }
    dialog.addEventListener('close', () => { if (!dialog.open) dispose() })
    for (const [id,run] of Object.entries({
      reset:cam => active.initial ? cam.setView(active.initial) : cam.reset(),
      'view-in':cam => cam.zoomBy(.78), 'view-out':cam => cam.zoomBy(1.28),
      tilt:cam => cam.setTilt(45), top:cam => cam.topDown()
    })) {
      $(id).onclick = () => {
        if (active?.viewer) run(active.viewer.camera)
      }
    }
    function pick(canvas, session, part) {
      let start
      canvas.addEventListener('pointerdown', event => {
        start = event.button === 0 && event.isPrimary ? event : null
      })
      canvas.addEventListener('pointerup', event => {
        if (active !== session || event.pointerId !== start?.pointerId ||
            Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY) > 5) return
        const rect = canvas.getBoundingClientRect()
        const hit = session.viewer.pickGround({x:event.clientX-rect.left,y:event.clientY-rect.top})
        const text = $('pick')
        if (!hit) text.textContent = '未拾取到地表，请在地形就绪后重试。'
        else if (hit.mode === 'globe') {
          const id = grid.tile(hit.longitudeDegrees,hit.latitudeDegrees)
          text.textContent = hit.longitudeDegrees.toFixed(5)+'°, '+hit.latitudeDegrees.toFixed(5)+'° · '+
            (part.tileIds.includes(id) ? id+' · 高程 '+hit.heightMeters.toFixed(1)+' 米' : '超出本分区范围')
        } else {
          text.textContent = '局部坐标 X '+hit.x.toFixed(2)+' 米，Y '+hit.y.toFixed(2)+' 米 · 高程 '+hit.heightMeters.toFixed(1)+' 米'
        }
      })
    }

    async function open(job, part) {
      close()
      const session = active = {}
      const canvas = document.createElement('canvas')
      $('canvas-holder').replaceChildren(canvas)
      const viewport = () => {
        const rect = canvas.getBoundingClientRect()
        return {width:Math.max(1,Math.round(rect.width)),height:Math.max(1,Math.round(rect.height)),
          devicePixelRatio:Math.min(2,window.devicePixelRatio || 1)}
      }
      const globe = job.mode === 'globe', base = document.body.dataset.runtime
      $('preview-title').textContent = globe ? '球面地形 · 128' : '平面地形 · 64'
      $('view-info').textContent = 'Copernicus DEM GLO-90 · '+part.tileIds.join(' / ')+' · 版本 '+part.revision+
        ' · 每幅西南角起向东、向北各 1°。'+(job.shared ? '限时只读分享。' : '个人预览。')
      $('copy').hidden = Boolean(job.shared)
      $('pick').textContent = '点击地形拾取高程，拖动平移，按住 Shift 拖动旋转。'
      $('scene-status').textContent = '加载地形…'
      dialog.showModal()
      try {
        const path = manifestPath(part)
        if (!job.shared) $('copy').onclick = async () => {
          try {
            await navigator.clipboard.writeText(location.origin + path)
            if (active === session) $('pick').textContent = '已复制清单地址。访问需要当前账号的登录会话。'
          } catch {
            if (active === session) $('pick').textContent = location.origin + path
          }
        }
        const sdk = window.TerraWebSdk.viewer
        const options = {mode:job.mode, canvas, viewport:viewport(), serviceOrigin:location.origin,
          manifestPath:path, wasmUrl:base+'terra_sdk.wasm', workerUrl:base+'terra_worker.js',
          attributionContainer:$('attribution'), interaction:{inertiaEnabled:true}, cacheMode:'no-store'}
        if (globe) {
          options.imagery = false
          options.initialView = session.initial = globeView(part.tileIds,grid)
        } // The planar manifest supplies its own planar-single relief texture.
        const viewer = await sdk.TerraViewer.create(options)
        if (active !== session) return await viewer.destroy()
        session.viewer = viewer
        if (globe && part.tileIds.length > 1) {
          const tiles = $('preview-tiles')
          tiles.hidden = false
          tiles.append('定位分幅')
          for (const id of part.tileIds) {
            const focus = document.createElement('button')
            focus.textContent = id
            focus.onclick = () => {
              if (active === session) viewer.camera.setView(globeView([id],grid))
            }
            tiles.append(focus)
          }
        }
        session.render = () => {
          if (active !== session) return
          const scene = viewer.getSceneState()
          $('scene-status').textContent = scene.status === 'failed' || scene.status === 'degraded'
            ? '部分数据加载失败，请刷新任务后重新预览。' : scene.coverage.available ? '' : '加载地形…'
        }
        viewer.on('statechange',session.render)
        session.render()
        session.inputs = sdk.bindInteraction(viewer,canvas,{earlyMouse:globe,wheelDefault:'prevent',mode:()=>'move'})
        pick(canvas,session,part)
        session.observer = new ResizeObserver(() => {
          if (active === session && canvas.clientWidth && canvas.clientHeight) viewer.resize(viewport())
        })
        session.observer.observe(canvas)
      } catch (error) {
        if (active === session) $('scene-status').textContent = '预览不可用，请确认服务已就绪且浏览器支持 WebGL。'
      }
    }
    return {open, close}
  }
  return {create, globeView, manifestPath}
})()

if (typeof module !== 'undefined') module.exports = TerraPreview
