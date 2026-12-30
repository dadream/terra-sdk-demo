'use strict'

// Tile IDs describe the integer SW corner. Use unwrapped longitudes while
// drawing or dragging across the antimeridian, wrapping only for lookup.
const TerraGrid = (() => {
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x))
  const wrap = lon => lon - 360 * Math.floor((lon + 180) / 360)
  const digits = (n, length) => String(Math.abs(n)).padStart(length, '0')
  function tile(lon, lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || lat < -90 || lat > 90) return null
    const x = Math.floor(wrap(lon)), y = Math.min(89, Math.floor(lat))
    return (y < 0 ? 'S' : 'N') + digits(y, 2) + (x < 0 ? 'W' : 'E') + digits(x, 3)
  }
  function corner(id) {
    const match = /^([NS])(\d{2})([EW])(\d{3})$/.exec(id)
    if (!match) return null
    const x = +match[4] * (match[3] === 'E' ? 1 : -1), y = +match[2] * (match[1] === 'N' ? 1 : -1)
    return x >= -180 && x < 180 && y >= -90 && y < 90 && tile(x,y) === id ? [x,y] : null
  }
  function locate(raw) {
    const query = raw.toUpperCase().trim()
    const id = query.replace(/\s/g, '')
    if (corner(id)) return id
    const number = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)'
    const pair = new RegExp('^(' + number + ')(?:\\s*[,，]\\s*|\\s+)(' + number + ')$').exec(query)
    return pair && Math.abs(+pair[1]) <= 180 ? tile(+pair[1], +pair[2]) : null
  }
  function box(a, b) {
    if (Math.min(a[1],b[1]) > 90 || Math.max(a[1],b[1]) < -90) return []
    const ids = []
    const west = Math.floor(Math.min(a[0], b[0])), east = Math.max(west + 1, Math.ceil(Math.max(a[0], b[0])))
    const south = clamp(Math.floor(Math.min(a[1], b[1])),-90,89)
    const north = Math.min(90, Math.max(south + 1, Math.ceil(Math.max(a[1], b[1]))))
    if ((east - west) * (north - south) > 4) return null
    for (let y=south; y<north; y++) for (let x=west; x<east; x++) ids.push(tile(x,y))
    return ids
  }

  function create({canvas, select, message}) {
    const $ = id => document.getElementById(id)
    const ctx = canvas.getContext('2d')
    const land = document.createElement('canvas')
    land.width = 360
    land.height = 180
    let catalog = new Set(), selected = [], cursor = null, drag = null, boxMode = false
    let cx = 116, cy = 40, scale, width, height, pixelRatio, raf, debounce
    let images = true, visible = true
    const tiles = new Map()
    const tr = (zh,en) => globalThis.window?.TerraSiteI18n?.language === 'en' ? en : zh
    const places = [
      [116.4,39.9,'北京','Beijing'],[115.28,40.97,'张家口','Zhangjiakou'],[117.2,39.12,'天津','Tianjin'],[115.47,38.87,'保定','Baoding'],
      [121.47,31.23,'上海','Shanghai'],[113.27,23.13,'广州','Guangzhou'],[104.07,30.57,'成都','Chengdu'],[91.12,29.65,'拉萨','Lhasa'],
      [86.925,27.988,'珠峰','Everest'],[139.69,35.69,'东京','Tokyo'],[2.35,48.86,'巴黎','Paris'],[-74,40.71,'纽约','New York'],
      [151.21,-33.87,'悉尼','Sydney'],[36.82,-1.29,'内罗毕','Nairobi'],[-58.38,-34.6,'布宜诺斯艾利斯','Buenos Aires']
    ]
    const project = (x,y) => [width / 2 + (x-cx) * scale, height / 2 - (y-cy) * scale]
    const geographic = (x,y) => [cx + (x-width / 2) / scale, cy - (y-height / 2) / scale]
    function point(event) {
      const rect = canvas.getBoundingClientRect()
      return [event.clientX - rect.left, event.clientY - rect.top]
    }
    function redraw(viewChanged = false) {
      if (!visible) return
      if (!raf) raf = requestAnimationFrame(draw)
      if (viewChanged) {
        clearTimeout(debounce)
        debounce = setTimeout(loadBase, 110)
      }
    }
    function move(lon, lat, zoom = scale) {
      scale = clamp(zoom, Math.min(width / 360, height / 180), 460)
      cx = wrap(lon)
      const limit = Math.max(0, 90 - height / scale / 2)
      cy = clamp(lat, -limit, limit)
      redraw(true)
    }
    function resize() {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, Math.round(rect.width))
      height = Math.max(1, Math.round(rect.height))
      pixelRatio = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(width * pixelRatio)
      canvas.height = Math.round(height * pixelRatio)
      move(cx, cy, scale || Math.min(width / 4.5, height / 3.8))
    }
    function zoom(factor, anchor = [width / 2,height / 2]) {
      const before = geographic(...anchor)
      move(cx, cy, scale * factor)
      const after = geographic(...anchor)
      move(cx + before[0] - after[0], cy + before[1] - after[1])
    }
    function focus(id) {
      const [x,y] = corner(id)
      move(x + .5, y + .5, Math.min(width / 2.7, height / 2.7))
      cursor = [x + .5, y + .5]
      canvas.focus({preventScroll:true})
    }
    // Blue Marble uses a 2:1 top-left geodetic matrix. Limit requests to
    // the visible viewport and never fetch DEM data for map navigation.
    function baseTiles() {
      const z = clamp(Math.round(Math.log2(scale * 180 / 256)), 0, 7)
      const rows = 2 ** z, cols = 2 * rows, span = 180 / rows
      const [west,north] = geographic(0,0), [east,south] = geographic(width,height)
      const result = []
      const y1 = Math.max(0, Math.floor((90 - north) / span)), y2 = Math.min(rows, Math.ceil((90 - south) / span))
      for (let r=y1; r<y2; r++) {
        for (let c=Math.floor((west+180)/span); c<Math.ceil((east+180)/span); c++) {
          const [x,y] = project(c * span - 180, 90 - r * span)
          result.push({key:z + '/' + ((c % cols + cols) % cols) + '/' + r, x, y, size:span * scale})
        }
      }
      return result
    }
    function discard(key, entry) {
      entry.controller.abort()
      entry.image?.close()
      tiles.delete(key)
    }
    function loadBase() {
      const needed = new Set(images && visible ? baseTiles().map(t => t.key) : [])
      for (const [key, entry] of tiles) {
        if (!needed.has(key) && (!entry.image || !needed.size || tiles.size > 48)) discard(key, entry)
      }
      for (const key of needed) {
        if (tiles.has(key)) continue
        const entry = {controller:new AbortController()}
        tiles.set(key,entry)
        const timer = setTimeout(() => entry.controller.abort(), 12000)
        fetch('/terra/v1/imagery/blue-marble/' + key + '.jpg', {signal:entry.controller.signal})
          .then(response => response.ok ? response.blob() : Promise.reject())
          .then(blob => createImageBitmap(blob))
          .then(image => {
            if (tiles.get(key) !== entry) return image.close()
            entry.image = image
            redraw()
          }).catch(() => { /* The catalogue itself remains a usable land mask. */ })
          .finally(() => clearTimeout(timer))
      }
    }
    function text(value,x,y,fill,align='center',font='12px monospace') {
      ctx.save()
      ctx.font = font
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.textAlign = align
      ctx.strokeStyle = '#041711db'
      ctx.strokeText(value,x,y)
      ctx.fillStyle = fill
      ctx.fillText(value,x,y)
      ctx.restore()
    }
    function cell(id, color, line) {
      const [lon,lat] = corner(id)
      const [x,y] = project(cx + wrap(lon + .5 - cx) - .5, lat + 1)
      ctx.fillStyle = color
      ctx.strokeStyle = line
      ctx.lineWidth = 2
      ctx.fillRect(x, y, scale, scale)
      ctx.strokeRect(x + 1, y + 1, Math.max(2,scale - 2), Math.max(2,scale - 2))
      if (scale >= 80) text(id,x + scale / 2,y + scale / 2 + 4, '#ffe4b1','center','bold 13px monospace')
    }
    function draw() {
      raf = 0
      ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0)
      ctx.fillStyle = '#0b1a20'
      ctx.fillRect(0,0,width,height)
      const [west,north] = geographic(0,0), [east,south] = geographic(width,height)
      ctx.imageSmoothingEnabled = false
      const left = -180 + 360 * Math.floor((west+180) / 360)
      for (let lon=left; lon<east; lon+=360) {
        const [x,y] = project(lon,90)
        ctx.drawImage(land,x,y,360*scale,180*scale)
      }
      ctx.imageSmoothingEnabled = true
      ctx.globalAlpha = .75
      let hasBase = false
      if (images) {
        for (const {x,y,size,key} of baseTiles()) {
          const image = tiles.get(key)?.image
          if (image) {
            ctx.drawImage(image, Math.floor(x),Math.floor(y), Math.ceil(size)+1,Math.ceil(size)+1)
            hasBase = true
          }
        }
      }
      ctx.globalAlpha = 1
      $('credit').textContent = hasBase ? 'NASA Blue Marble' : tr('GLO-90 分幅目录','GLO-90 tile catalog')
      const step = [1,2,5,10,15,30,45,90].find(n => n*scale >= 60) || 90
      const fine = scale >= 14
      const grid = fine ? 1 : step
      const top = Math.min(90, Math.ceil(north/grid)*grid), bottom = Math.max(-90, Math.floor(south/grid)*grid)
      const first = Math.floor(west/grid)*grid
      ctx.lineWidth = 1
      ctx.strokeStyle = '#e1fff151'
      for (let x=first; x<east; x+=grid) {
        const [u,v] = project(x,top)
        for (let y=top; y>bottom; y-=grid) {
          const [,b] = project(x,y)
          if (fine && !catalog.has(tile(x,y-1))) {
            ctx.fillStyle = '#071119a6'
            ctx.fillRect(u,b,scale,scale)
          }
          if (scale > 104 && catalog.has(tile(x,y-1))) text(tile(x,y-1),u+scale/2,b+scale/2+4,'#e2f2eda8')
        }
        ctx.beginPath()
        ctx.moveTo(u,v)
        ctx.lineTo(u,project(x,bottom)[1])
        ctx.stroke()
        if (x % step === 0 && u > 34 && u < width - 160) text(wrap(x)+'°',u,22,'#c3ded4')
      }
      for (let y=bottom; y<=top; y+=grid) {
        const v = project(0,y)[1]
        ctx.beginPath()
        ctx.moveTo(0,v)
        ctx.lineTo(width,v)
        ctx.stroke()
        if (y % step === 0 && v > 30 && v < height-36) text(y+'°',10,v+4,'#c3ded4','left')
      }
      for (const [lon,lat,label,en] of places) {
        const [x,y] = project(cx+wrap(lon-cx),lat)
        if (scale < 55 || x<0 || y<0 || x>width || y>height) continue
        ctx.fillStyle = '#f3c563'
        ctx.beginPath()
        ctx.arc(x,y,3.5,0,2*Math.PI)
        ctx.fill()
        text(tr(label,en),x+8,y+4,'#ffe5a4','left','600 12px sans-serif')
      }
      const here = cursor || [cx,cy], id = tile(...here)
      if (id && fine && (cursor || document.activeElement === canvas)) {
        cell(id, '#f2c78120', catalog.has(id) ? '#ffe4b1' : '#ffb690')
      }
      for (const name of selected) cell(name,'#f2c78160','#f9c668')
      if (drag?.box) {
        ctx.strokeStyle = '#ffdd94'
        ctx.fillStyle = '#fcda6140'
        const args = [drag.sx,drag.sy,drag.dx,drag.dy]
        ctx.fillRect(...args)
        ctx.strokeRect(...args)
      }
      $('focus').textContent = id ? wrap(here[0]).toFixed(3)+'°, '+here[1].toFixed(3)+'° · '+id+
        (catalog.has(id) ? '' : tr(' 无数据',' no data')) : tr('超出纬度范围','Outside latitude range')
    }

    const mode = enabled => {
      boxMode = enabled
      $('box').setAttribute('aria-pressed',String(enabled))
    }
    function pick(p) {
      const id = tile(...p)
      if (id) select([id], true)
    }
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || drag || !e.isPrimary) return
      const [sx,sy] = point(e)
      canvas.setPointerCapture(e.pointerId)
      drag = {id:e.pointerId,sx,sy,cx,cy,box:boxMode || e.shiftKey,dx:0,dy:0}
    })
    canvas.addEventListener('pointermove', e => {
      const [x,y] = point(e)
      if (drag && drag.id === e.pointerId) {
        drag.dx = x - drag.sx
        drag.dy = y - drag.sy
        if (!drag.box && Math.hypot(drag.dx,drag.dy) > 4) {
          canvas.classList.add('dragging')
          move(drag.cx - drag.dx / scale, drag.cy + drag.dy / scale)
        }
      }
      cursor = geographic(x,y)
      redraw()
    })
    canvas.addEventListener('pointerup', e => {
      if (drag?.id !== e.pointerId) return
      const [x,y] = point(e), {sx,sy,box:boxing} = drag
      drag = null
      canvas.classList.remove('dragging')
      if (Math.hypot(x-sx,y-sy) <= 4) pick(geographic(x,y))
      else if (boxing) {
        const ids = box(geographic(sx,sy), geographic(x,y))
        if (ids) select(ids, false)
        else message(tr('框选超过 4 幅，请缩小范围。','Box contains more than 4 tiles. Select a smaller area.'))
        mode(false)
      }
      redraw()
    })
    canvas.addEventListener('lostpointercapture', () => {
      drag = null
      canvas.classList.remove('dragging')
      redraw()
    })
    canvas.addEventListener('pointerleave', () => { cursor=null; redraw() })
    canvas.addEventListener('wheel', e => {
      e.preventDefault()
      if (!drag) zoom(e.deltaY < 0 ? 1.35 : 1/1.35, point(e))
    }, {passive:false})
    canvas.addEventListener('keydown', e => {
      const shift = {ArrowUp:[0,1], ArrowDown:[0,-1], ArrowRight:[1,0], ArrowLeft:[-1,0]}[e.key]
      if (shift) {
        const [x,y] = corner(tile(...(cursor || [cx,cy])) || tile(cx,cy))
        const delta = Math.max(1,Math.round(65/scale))
        cursor = [wrap(x+.5+shift[0]*delta), clamp(y+.5+shift[1]*delta,-89.5,89.5)]
        move(...cursor)
      } else if (e.key === 'Enter' || e.key === ' ') pick(cursor || [cx,cy])
      else if (e.key === '+' || e.key === '=') zoom(1.5)
      else if (e.key === '-') zoom(1/1.5)
      else return
      e.preventDefault()
    })
    $('search').addEventListener('submit', e => {
      e.preventDefault()
      const id = locate($('query').value)
      if (id) {
        focus(id)
        message(catalog.has(id) ? id+tr(' 已定位，按回车或单击格网选择。',' located. Press Enter or click the tile to select.') : id+tr(' 暂无数据。',' has no data.'))
      } else message(tr('请输入 N39E116 形式的编号，或按经度、纬度输入坐标。','Enter a tile ID such as N39E116 or a longitude, latitude pair.'))
    })
    $('zoom-in').onclick = () => zoom(1.5)
    $('zoom-out').onclick = () => zoom(1/1.5)
    $('box').onclick = () => mode(!boxMode)
    $('base').onclick = () => {
      images = !images
      $('base').setAttribute('aria-pressed',String(images))
      redraw(true)
    }
    $('world').onclick = () => { cursor = null; move(0,0,0) }
    $('beijing').onclick = () => {
      cursor = null
      move(116,40,Math.min(width/3.5,height/3.45))
      select(['N39E115','N39E116','N40E115','N40E116'],false)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    function suspend() {
      visible = false
      clearTimeout(debounce)
      cancelAnimationFrame(raf)
      raf = 0
      loadBase()
    }
    function resume() {
      visible = !document.hidden
      if (visible) resize()
    }
    document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume())
    window.addEventListener('pagehide', suspend)
    window.addEventListener('pageshow', resume)
    window.addEventListener('terra-language-change', () => redraw())
    return {
      focus,
      setCatalog(ids) {
        catalog = new Set(ids)
        const ink = land.getContext('2d')
        ink.clearRect(0,0,360,180)
        ink.fillStyle = '#275246'
        for (const id of ids) {
          const pair = corner(id)
          if (pair) ink.fillRect(pair[0]+180,89-pair[1],1,1)
        }
        redraw()
      },
      setSelection(ids) { selected=ids; redraw() }
    }
  }
  return {tile, corner, locate, box, wrap, create}
})()

if (typeof module !== 'undefined') module.exports = TerraGrid
