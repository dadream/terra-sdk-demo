'use strict'

// Render only the selected case's methods. The snippets are inert text and
// refer to the same public snapshots as the page, never imported GPX data.
const {t,snippet} = require('./ui')
const {cases}=require('./showcase_data')
const read=file=>`await fetch('./${file}.json').then(r => r.json())`
const atlas=`const {points} = ${read('atlas')}
viewer.setPois(points.map(p => ({
  id: p.id, coordinate: [...p.center, p.h],
  altitudeMode: 'absolute'
})))`
const road=`const {coordinates} = ${read('route')}
viewer.setRoute({
  id: 'road', coordinates, altitudeMode: 'surface'
})
viewer.camera.setView(viewer.getRouteView())`

const guides={
  skyline:{
    prep:['用 GLO-90 预先采样山脊和视线剖面。高尔寺山视点离地 60 米，群峰镜头的水平视场为 20.26°。窗口变化时按画布宽高重新换算垂直视场，俯瞰时恢复初始视场。示例需要支持动态视场角的 SDK，旧版页面会自动裁切画布。','Ridges and sight lines were sampled from GLO-90. The fixed eye at Gaoersi sits 60 m above ground. Recalculate the vertical angle on resize to keep a 20.26° horizontal view. Overview restores the original angle. The snippet requires runtime FOV support. With older SDK builds the page crops the canvas.'],
    code:`const {stations} = ${read('gongga')}
const p = stations.find(p => p.id === 'gaoersi')
viewer.camera.setView({
  schema: 'terra.eye-view.v1', mode: 'globe', fixedPosition: true,
  position: {
    longitudeDegrees: p.center[0],
    latitudeDegrees: p.center[1],
    heightMeters: p.sdkHeight + 60
  },
  headingDegrees: 130.73, pitchDegrees: 2.99
})
const {width, height} = document.querySelector('#globe')
const horizontal = 20.26 * Math.PI / 180
viewer.camera.setVerticalFovRadians(
  2 * Math.atan(Math.tan(horizontal / 2) * height / width)
)`,related:'dem-study'},
  places:{
    prep:['预先核对河北市县区划中心，建立 k-d 树。浏览时按视野筛选，再投影可见地名。','Hebei administrative centres are indexed in a k-d tree. Each view projects only candidate labels.'],
    code:`const {places} = ${read('hebei')}
await viewer.camera.flyTo(places[0].center, {
  altitudeMode: 'surface',
  rangeMeters: 76000, tiltDegrees: 15
})`,related:'historic-cities'},
  taishan:{
    prep:['按 GPX 轨迹累计里程，关联沿线地名。用同一里程同步地图、剖面和景点。','Along-track distances link GPX samples to nearby sights. One distance controls the map, profile and stops.'],
    code:`const {routes} = ${read('trails')}
const {id, points} = routes[0]
viewer.setRoute({
  id, coordinates: points, altitudeMode: 'absolute'
})
viewer.camera.setView(viewer.getRouteView())`,related:'skyline'},
  passes:{
    prep:['按山地、关城和海口整理地名，预采样两段地形。相机停稳后再检测地点遮挡。','Places are grouped by scene. Two profiles were sampled in advance. A settled view is used to test visibility.'],
    code:`const {points} = ${read('shanhaiguan')}
const gate = points.find(p => p.group === 'town')
await viewer.camera.flyTo(gate.center, {
  altitudeMode: 'surface', rangeMeters: 2400,
  tiltDegrees: 42
})`,related:'dem-study'},
  gorge:{
    prep:['为峡谷相机预设目标、朝向、俯仰和视距。变换视角时平滑飞入目标位置。','Each shot stores a target, heading, tilt and range. Fly the camera between presets.'],
    code:`await viewer.camera.flyTo([100.14, 27.23, 2100], {
  rangeMeters: 10500, headingDegrees: 36,
  tiltDegrees: 62, durationMs: 1400
})`,related:'transect'},
  'historic-cities':{
    prep:['按历史街区和地标整理正定点位，同一地点可关联多个章节。','Group verified Zhengding locations by district and landmark. A location can appear in multiple chapters.'],
    code:atlas,related:'heritage-sites'},
  'heritage-sites':{
    prep:['核对河北国保名录及参观点，保留同一项目下的多处遗存。筛选后更新地图点位。','Match public sites against the heritage list, retaining multiple sites per listing. Update points after filtering.'],
    code:atlas,related:'attractions'},
  attractions:{
    prep:['按 4A、5A 名录关联景点，区分联合景区、入口和取景位置。','Match 4A and 5A listings to component attractions, entrances and viewpoints.'],
    code:atlas,related:'passes'},
  'ancient-trails':{
    prep:['用轨迹外包框筛选天地图地名，计算距路线最近的里程，保留地名原始坐标。','Filter place names using the track bounds and compute the nearest distance along the trail. Retain the original coordinates.'],
    code:`const {points} = ${read('huihang')}
viewer.setRoute({
  id: 'huihang', altitudeMode: 'absolute',
  coordinates: points.map(([x, y, h]) => [x, y, h])
})`,related:'gpx'},
  'sichuan-drive':{
    prep:['整理分段驾车规划折线，预采样地形。回放时按地形与影像的加载情况调整播放。','Join driving legs and pre-sample heights. Playback accounts for terrain and imagery coverage.'],
    code:`const {coordinates} = ${read('route')}
viewer.camera.playRoute(coordinates, {
  rangeMeters: 8200, tiltDegrees: 29,
  lookAheadMeters: 2000, durationMs: 96000
})`,related:'cycling'},
  cycling:{
    prep:['以驾车规划折线为样本，预采样地形，沿里程滑动等长窗口比较高差。','Sample terrain along a planned driving route, then compare rises in equal distance windows.'],
    code:road,related:'sichuan-drive'},
  gpx:{
    prep:['浏览器按轨迹段解析，沿途查询地形。示例代码仅读取随页提供的轨迹片段。','Segments are parsed locally and terrain is sampled along each segment. The snippet only uses the bundled example.'],
    code:`const segments = ${read('sample')}
viewer.setRoute({
  id: 'sample', coordinates: segments[0],
  altitudeMode: 'absolute'
})
viewer.camera.setView(viewer.getRouteView())`,related:'taishan'},
  transect:{
    prep:['在地图上拾取两端，沿大圆弧等距布点。实时查询地形，端点变化时取消旧查询。','Pick the endpoints, sample a great-circle arc and cancel pending terrain queries when the line changes.'],
    code:`const p = await viewer.queryTerrain(
  [100.14, 27.23],
  {sampleSpacingMeters: 90, timeoutMs: 8000}
)
if (p.available) console.log(p.heightMeters)`,related:'dem-study'},
  'dem-study':{
    prep:['用 queryTerrain 在两份地形库上预采样相同的 69 个位置。页面读取配对高程，在 GLO-90 上投影测线。','Use queryTerrain offline for 69 matched locations in each dataset. The page projects the paired transect onto GLO-90.'],
    code:`const {rows} = ${read('profiles')}
for (const [s, lon, lat, glo, srtm] of rows) {
  if (glo == null || srtm == null) continue
  const p = viewer.project([lon, lat, glo])
  if (p.visible) console.log(s, p.x, p.y, glo - srtm)
}`,related:'passes'}
}

function implementation(id,live=false) {
  const {api}=cases.find(c=>c.id===id)
  const {prep,code,related}=guides[id]
  const next=cases.find(c=>c.id===related)
  const contact=`<a class="case-contact" href="/contact/?case=${id}" target="_blank" rel="noopener noreferrer">${t('联系作者 ↗','Contact the author ↗')}</a>`
  const share=live&&!['gpx','gorge','transect'].includes(id)
  const content=`<p><b>${t('数据准备','Data preparation')}</b> ${t(...prep)}</p>
    <p><b>${t('运行时接口','Runtime API')}</b> ${api.map(k=>`<code>${k}()</code>`).join(' ')}</p>
    ${live?`<p>${t('示例需要已初始化的 viewer，数据路径相对于当前页面。','Use an initialized viewer. Data paths are relative to this page.')}</p>${snippet(code)}`:''}
    <div class="case-resources">
      <a href="/docs/api/" target="_blank" rel="noopener">${t('SDK 接口手册 ↗','API reference ↗')}</a>
      <a href="/docs/quickstart/" target="_blank" rel="noopener">${t('快速接入 ↗','Quick start ↗')}</a>
      <a href="/showcase/${related}/">${t(...next.title)} →</a>
    </div>`
  if(!live) return content+contact
  return `<div class="case-guide">
    <details><summary>${t('技术实现','How it works')}</summary>${content}</details>
    ${share?`<button type="button" data-copy-scene>${t('复制场景链接','Copy scene link')}</button>`:''}
    ${contact}
  </div>`
}

module.exports=implementation
