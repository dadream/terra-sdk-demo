(function () {
  'use strict'

  const storageKey = 'terra.siteLanguage'
  const catalog = {
    'language.label': ['语言', 'Language'],
    'nav.primary': ['主导航', 'Primary navigation'],
    'nav.home': ['Terra SDK 首页', 'Terra SDK home'],
    'nav.features': ['功能', 'Features'],
    'nav.quickstart': ['快速开始', 'Quickstart'],
    'nav.services': ['服务', 'Services'],
    'nav.downloads': ['下载', 'Downloads'],
    'nav.license': ['协议', 'License'],
    'nav.terrain': ['地形生产', 'Terrain builder'],
    'nav.globe': ['球面演示', 'Globe Demo'],
    'nav.planar': ['平面演示（需数据）', 'Planar demo (requires data)'],
    'common.desktop': ['桌面 Web', 'Desktop Web'],
    'common.release': ['正式版', 'Stable release'],
    'common.footer': ['面向桌面浏览器的轻量三维地形可视化。', 'Lightweight 3D terrain for desktop browsers.'],




    'quickstart.title': ['快速开始 | Terra SDK', 'Quickstart | Terra SDK'],
    'quickstart.eyebrow': ['快速开始', 'Quickstart'],
    'quickstart.heading': ['接入 Web SDK', 'Get started with the Web SDK'],
    'quickstart.intro': ['在浏览器中使用 ES 模块或全局脚本。脚本、Worker 和 Wasm 必须来自同一版本。', 'Use ES modules or a global script in a browser. Keep the script, Worker and Wasm on the same version.'],
    'quickstart.esm.intro': ['安装下载的 npm 归档，或从 Web 包直接导入 terra.mjs。', 'Install the downloaded npm archive or import terra.mjs directly from the Web package.'],
    'quickstart.esm.body': ['模块会自动加载对应 Worker 和 Wasm。应用也可以显式传入 workerUrl 和 wasmUrl。', 'The module locates the corresponding Worker and Wasm files automatically. Applications can override workerUrl and wasmUrl.'],
    'quickstart.web.title': ['桌面 Web', 'Desktop Web'],
    'quickstart.terrainLevel': ['上例假设地形库最高为 20 级。terrainDataMaxLevel 接受 0 到 39 的整数，实际最高层级未知时请省略。影像矩阵编号由图源独立指定。', 'This example assumes terrain data up to level 20. Set terrainDataMaxLevel to an integer from 0 to 39 or omit it if the limit is unknown. The imagery source defines its own matrix identifiers.'],
    'quickstart.web.intro': ['解压 Web 发行包，通过 HTTPS 或本机回环 HTTP 打开 example.html?sample=grid。下例改用同源地形服务，保留同包的 Worker 与 Wasm。', 'Extract the Web archive and serve example.html?sample=grid over HTTPS or loopback HTTP. This example uses a same-origin terrain service and the bundled Worker and Wasm.'],
    'quickstart.web.imagery': ['标准 TMS 与 WMTS 的接入示例见包内 README.md。', 'See README.md in the archive for TMS and WMTS examples.'],
    'quickstart.web.limits': ['桌面 Web 默认并发 8 个影像请求，maximumTextureRequests 上限为 48。maximumTileBytes 默认每片 512 KiB，超限响应会被拒绝。请按图源保证的最大响应体大小配置。', 'Desktop Web defaults to 8 concurrent imagery requests and supports up to 48 via maximumTextureRequests. maximumTileBytes defaults to 512 KiB per tile. Larger responses are rejected. Use a bound guaranteed by the source.'],
    'quickstart.web.body': ['使用 viewer.camera 控制相机。将 viewer.resize、pause、resume 接入宿主生命周期，卸载时调用并等待 closeMap()。', 'Control the camera with viewer.camera. Call viewer.resize, pause and resume with the host lifecycle, then await closeMap() when the host unmounts.'],
    'quickstart.verify.title': ['验证下载内容', 'Verify the download'],
    'quickstart.verify.body': ['从下载页获取 SHA256SUMS，与三份归档放在同一目录后执行以下命令。单独下载时，也可将文件的 SHA-256 与下载页中的值比对。', 'Save SHA256SUMS from Downloads alongside all three archives, then run the command below. For one file, compare its SHA-256 digest with the value on the download page.'],
    'quickstart.download': ['下载 Web SDK', 'Download the Web SDK'],
    'quickstart.footer': ['以软件包为起点，通过可观测运行时状态完成集成。', 'Package-first integration with observable runtime state.'],

    'license.title': ['许可协议 | Terra SDK', 'Licensing | Terra SDK'],
    'license.eyebrow': ['许可协议', 'Licensing'],
    'license.heading': ['轻量 SDK 采用 MIT 许可', 'The lightweight SDK uses the MIT license'],
    'license.intro': ['浏览器独立包、npm 安装包和 Skills 包均附带 LICENSE。请在分发时保留其中的版权和许可声明。', 'The browser bundle, npm package and Skills archive each include a LICENSE file. Keep its copyright and license notices with redistributed copies.'],
    'license.files.title': ['许可范围', 'License scope'],
    'license.files.body': ['本页说明适用于本站发布的桌面 Web SDK。仓库中的其他组件与历史归档各有许可，请以对应版本的许可文件为准。', 'This page covers the desktop Web SDK distributed on this site. For other repository components and older archives, consult the license files for that version.'],
    'license.evidence.title': ['发行清单', 'Release inventory'],
    'license.evidence.body': ['release_manifest.json 和 SHA256SUMS 列出本次发行的归档及其摘要。SPDX 2.3 清单记录每个归档的许可和校验值。', 'See release_manifest.json and SHA256SUMS for the archives shipped in each release. The SPDX 2.3 inventory records the license and checksum of each package.'],
    'license.data.title': ['托管数据与影像', 'Hosted data and imagery'],
    'license.data.body': ['SDK 归档不含地形数据或托管影像。使用 NASA Blue Marble、天地图、Bing 或 Esri 等影像时，请核对提供方的访问条件与署名要求。', 'Terrain data and hosted imagery are separate from the SDK archives. Check access and attribution requirements with each imagery provider, including NASA Blue Marble, Tianditu, Bing and Esri.'],
    'license.warranty.title': ['数据服务', 'Data services'],
    'license.warranty.body': ['静态站点包含网格演示。接入地形或影像时，请自行配置服务、数据授权与访问凭据。', 'The static site provides a grid demo. Configure your own services, data permissions and credentials for terrain and imagery.'],
    'license.footer': ['请检查每个归档中随附的许可声明。', 'Review the notices included in each archive.'],

    'demo.title.globe': ['三维地球 | Terra', '3D globe | Terra'],
    'demo.title.planar': ['平面地形 | Terra', 'Planar terrain | Terra'],
    'demo.viewer.globe': ['Terra 球面地形查看器', 'Terra globe viewer'],
    'demo.viewer.planar': ['Terra 平面地形查看器', 'Terra planar viewer'],
    'demo.controls': ['地形控制', 'Terrain controls'],
    'demo.layers.workspace': ['三维地球', '3D globe'],
    'demo.grid': ['网格地球', 'Grid globe'],
    'demo.plane.info': ['局部地形与影像 · 单击地表查看平面坐标和高程', 'Local terrain and imagery. Click the surface for coordinates and elevation.'],
    'demo.plane.error': ['平面示例需要同源 PS 1k 服务。请按教程启动服务，或先体验离线网格地球。', 'This example needs the PS 1k service on the same origin. Set it up locally or try the offline grid globe.'],
    'demo.plane.guide': ['搭建 PS 1k', 'Set up PS 1k'],
    'demo.share': ['分享视角', 'Share view'],
    'demo.share.info': ['链接包含公开图层与当前视角的坐标、距离和方向。', 'This link includes the public layers and the coordinates, range and direction of your current view.'],
    'demo.share.copy': ['复制链接', 'Copy link'],
    'demo.share.manual': ['请手动复制选中的链接', 'Copy the selected link manually'],
    'demo.developer': ['开发者', 'Developer'],
    'demo.layers.title': ['地形与影像', 'Terrain and imagery'],
    'demo.layers.terrain': ['地形', 'Terrain'],
    'demo.layers.glo90': ['全球 GLO-90', 'Global GLO-90'],
    'demo.layers.srtm': ['全国 SRTM', 'China SRTM'],
    'demo.layers.mine': ['我的地形 · 分区', 'My terrain · Part'],
    'demo.layers.shared': ['分享的地形 · 只读', 'Shared terrain · Read only'],
    'demo.layers.none': ['无', 'None'],
    'demo.layers.blue': ['Blue Marble', 'Blue Marble'],
    'demo.layers.tdtC': ['天地图 · 经纬度', 'Tianditu · 4490'],
    'demo.layers.tdtW': ['天地图 · 墨卡托', 'Tianditu · 3857'],
    'demo.layers.bing': ['Bing Aerial', 'Bing Aerial'],
    'demo.layers.esri': ['Esri World Imagery', 'Esri World Imagery'],
    'demo.layers.jobs': ['返回我的任务', 'Back to my jobs'],
    'demo.layers.outside': ['超出本分区范围', 'Outside this partition'],
    'demo.layers.reset': ['重置视角', 'Reset view'],
    'demo.layers.previous': ['返回原地形', 'Restore previous terrain'],
    'demo.layers.retry': ['重试', 'Retry'],
    'demo.workspace': ['三维地球', '3D globe'],
    'demo.workspace.planar': ['平面地形', 'Planar terrain'],
    'demo.tests': ['浏览地形', 'Explore terrain'],
    'demo.tests.subtitle': ['相机与交互', 'Camera and interaction'],
    'demo.flight.kicker': ['相机飞行', 'CAMERA FLIGHT'],
    'demo.flight.title': ['前往目的地', 'Go to a place'],
    'demo.flight.description': ['单击地表，查看坐标和高程。', 'Click the surface for coordinates and elevation.'],
    'demo.flight.destination': ['目的地', 'Destination'],
    'demo.destination.paris': ['巴黎 · 埃菲尔铁塔', 'Paris · Eiffel Tower'],
    'demo.destination.beijing': ['北京 · 长城', 'Beijing · Great Wall'],
    'demo.destination.suzhou': ['苏州 · 古典园林', 'Suzhou · Gardens'],
    'demo.destination.singapore': ['新加坡 · 滨海湾', 'Singapore · Marina Bay'],
    'demo.destination.newYork': ['纽约 · 曼哈顿', 'New York · Manhattan'],
    'demo.flight.start': ['飞往目的地', 'Fly to destination'],
    'demo.flight.stop': ['停止', 'Stop'],
    'demo.flight.progress': ['飞行进度', 'Flight progress'],
    'demo.flight.ready': ['准备就绪', 'Ready to fly'],
    'demo.flight.ascend': ['抬升', 'Ascend'],
    'demo.flight.cruise': ['巡航', 'Cruise'],
    'demo.flight.descend': ['下降', 'Descend'],
    'demo.flight.direct': ['飞行中', 'Flying'],
    'demo.flight.arc': ['飞行中', 'Flying'],
    'demo.scene.label': ['画面', 'Scene'],
    'demo.flight.arrived': ['相机已到达', 'Arrived (camera)'],
    'demo.flight.stopped': ['飞行已停止', 'Flight stopped'],
    'demo.interaction': ['交互与视角', 'Interaction and view'],
    'demo.interaction.hint': ['拖动平移 · 点加减或用滚轮缩放 · 旋转可用左右按钮', 'Drag to pan · Tap +/− or scroll to zoom · Use the arrows to rotate'],
    'demo.navigation': ['地图导航', 'Map navigation'],
    'demo.tilt': ['倾斜 45°', 'Tilt 45°'],
    'demo.view.tilt': ['倾斜', 'Tilt'],
    'demo.view.top': ['俯视', 'Top'],
    'demo.statusBar': ['地图状态', 'Map status'],
    'demo.cameraHeight': ['相机高度', 'Camera altitude'],
    'demo.cameraRange': ['视距', 'View distance'],
    'demo.center': ['中心', 'Center'],
    'demo.eyePosition': ['相机位置', 'Camera position'],
    'demo.groundHeight': ['相机下地形', 'Terrain below camera'],
    'demo.pick.ready': ['已显示地表', 'Rendered terrain'],
    'demo.pick.reference': ['参考球面', 'Reference sphere'],
    'demo.pick.approximate': ['近似地表', 'Approximate terrain'],
    'demo.pick.none': ['未拾取到地表', 'No surface hit'],
    'demo.scale': ['中心处近似比例尺', 'Approximate scale at center'],
    'demo.pointer': ['指针模式', 'Pointer mode'],
    'demo.pan': ['平移控制', 'Pan controls'],
    'demo.zoom': ['缩放控制', 'Zoom controls'],
    'demo.view': ['视角控制', 'View controls'],
    'demo.move': ['平移', 'Move'],
    'demo.look': ['视角', 'Look'],
    'demo.planar': ['平面 1k', 'Planar 1k'],
    'demo.top': ['俯视', 'Top'],
    'demo.globe': ['全球', 'Globe'],
    'demo.reset': ['复位', 'Reset'],
    'demo.debug': ['调试', 'Debug'],
    'demo.environment': ['环境', 'Environment'],
    'demo.toggleEnvironment': ['大气与雾', 'Atmosphere and fog'],
    'demo.environment.close': ['关闭环境设置', 'Close environment settings'],
    'demo.atmosphere': ['大气', 'Atmosphere'],
    'demo.sun': ['太阳', 'Sun'],
    'demo.observeSun': ['观察太阳', 'Observe Sun'],
    'demo.observeSunTitle': ['切换到近地平线视角观察太阳', 'Move to a near-horizon view of the Sun'],
    'demo.fog': ['雾', 'Fog'],
    'demo.sunAzimuth': ['太阳方位', 'Sun azimuth'],
    'demo.sunZenith': ['太阳天顶角', 'Sun zenith'],
    'demo.turbidity': ['浑浊度', 'Turbidity'],
    'demo.exposure': ['曝光', 'Exposure'],
    'demo.fogDensity': ['雾强度', 'Fog density'],
    'demo.imagery': ['影像', 'Imagery'],
    'demo.tianditu': ['天地图 img_c · EPSG:4490', 'Tianditu img_c · EPSG:4490'],
    'demo.tiandituW': ['天地图 img_w · EPSG:3857', 'Tianditu img_w · EPSG:3857'],
    'demo.beijing.option': ['北京 GLO-90 · 64 · 无影像', 'Beijing GLO-90 · 64 · no imagery'],
    'demo.beijing.option128': ['北京 GLO-90 · 128 · 无影像', 'Beijing GLO-90 · 128 · no imagery'],
    'demo.beijing.option128C': ['北京 128 · 天地图 EPSG:4490', 'Beijing 128 · Tianditu EPSG:4490'],
    'demo.beijing.reset': ['山区', 'Hills'],
    'demo.beijing.title': ['北京西山 · 90 米地形', 'Beijing hills · 90 m DEM'],
    'demo.beijing.coverage': ['东经 115–117°，北纬 39–41°。范围外为零高程。点“山区”定位西山，点击地表查看高程。', '115–117° E, 39–41° N. Zero elevation outside. Select Hills to locate the test area. Click the terrain for height.'],
    'demo.beijing.view': ['检查视角', 'Inspection view'],
    'demo.beijing.source': ['Copernicus DEM · GLO-90', 'Copernicus DEM · GLO-90'],
    'demo.beijing.unavailable': ['北京测试地形不可用，请切换至全球数据。', 'Beijing terrain is unavailable. Switch to a global layer.'],
    'demo.destination.ridge': ['北京西山 · 山脊与沟谷', 'Western Hills · ridges and valleys'],
    'demo.destination.seam': ['四幅交界 · 116°E, 40°N', 'Tile junction · 116°E, 40°N'],
    'demo.destination.extent': ['覆盖范围 · 四幅全貌', 'Extent · all four tiles'],
    'demo.terrainOnly': ['无（仅地形）', 'None (terrain only)'],
    'demo.pan.left': ['向左平移', 'Pan left'],
    'demo.pan.right': ['向右平移', 'Pan right'],
    'demo.pan.up': ['向上平移', 'Pan up'],
    'demo.pan.down': ['向下平移', 'Pan down'],
    'demo.zoom.in': ['放大', 'Zoom in'],
    'demo.zoom.out': ['缩小', 'Zoom out'],
    'demo.rotate.left': ['逆时针旋转', 'Rotate counterclockwise'],
    'demo.rotate.right': ['顺时针旋转', 'Rotate clockwise'],
    'demo.north': ['北向上', 'North up'],
    'demo.toggleDebug': ['切换诊断信息', 'Toggle diagnostics'],
    'demo.status.initializing': ['初始化中', 'Initializing'],
    'demo.status.loading': ['加载中', 'Loading'],
    'demo.status.refining': ['细化中', 'Refining'],
    'demo.status.inactive': ['已暂停', 'Paused'],
    'demo.status.contextLost': ['等待恢复画面', 'Waiting for graphics recovery'],
    'demo.status.capacity-limited': ['资源容量受限', 'Resource limit'],
    'demo.status.source-limited': ['数据源精度受限', 'Source resolution limit'],
    'demo.status.degraded': ['画质下降', 'Reduced quality'],
    'demo.status.ready': ['就绪', 'Ready'],
    'demo.status.failed': ['失败', 'Failed'],
    'demo.error.assets': ['未能加载地图组件，请刷新页面重试。', 'Map components failed to load. Refresh the page to retry.'],
    'demo.error.imagery': ['部分影像加载失败。', 'Some imagery failed to load.'],
    'demo.retryImagery': ['重试影像', 'Retry imagery'],
    'demo.frame': ['帧', 'frame'],
    'demo.patches': ['地形块', 'patches'],
    'demo.draws': ['绘制', 'draws'],
    'demo.textures': ['纹理', 'textures'],
    'demo.debug.modeLabel': ['模式', 'mode'],
    'demo.debug.diagnostics': ['诊断信息', 'Diagnostics'],
    'demo.debug.copy': ['复制诊断', 'Copy diagnostics'],
    'demo.debug.pause': ['暂停刷新', 'Pause updates'],
    'demo.debug.resume': ['继续刷新', 'Resume updates'],
    'demo.debug.copied': ['已复制', 'Copied'],
    'demo.debug.copyManual': ['已选中，请按 Ctrl/Cmd+C 复制', 'Selected — press Ctrl/Cmd+C to copy'],
    'demo.debug.copyUnavailable': ['无法自动复制，请手动选中文字', 'Unable to copy automatically — select the text manually'],
    'demo.debug.error': ['错误', 'error'],
    'demo.debug.transport': ['传输', 'transport'],
    'demo.debug.target': ['目标', 'target'],
    'demo.debug.range': ['距离', 'range'],
    'demo.debug.tilt': ['倾角', 'tilt'],
    'demo.debug.pitch': ['俯仰角', 'pitch'],
    'demo.debug.heading': ['方位', 'heading'],
    'demo.debug.terrain': ['地形', 'terrain'],
    'demo.debug.records': ['记录', 'records'],
    'demo.debug.failed': ['失败', 'failed'],
    'demo.debug.requests': ['请求', 'requests'],
    'demo.debug.terrainLod': ['地形精度', 'terrain precision'],
    'demo.debug.eyeHeight': ['眼点高度', 'eye altitude'],
    'demo.debug.terrainHeight': ['地面高度', 'ground elevation'],
    'demo.debug.eye': ['眼下地形', 'terrain under eye'],
    'demo.debug.front': ['前方地形', 'terrain ahead'],
    'demo.walk.enter': ['地面视角', 'Ground view'],
    'demo.walk.forward': ['前行5米', 'Walk 5m'],
    'demo.walk.stop': ['停止行走', 'Stop walking'],
    'demo.walk.exit': ['退出地面', 'Leave ground'],
    'demo.debug.noData': ['无细节数据', 'absent detail'],
    'demo.debug.geometry': ['几何', 'geometry'],
    'demo.debug.expected': ['预期', 'expected'],
    'demo.debug.missing': ['缺失', 'missing'],
    'demo.debug.omitted': ['省略', 'omitted'],
    'demo.debug.coverage': ['覆盖', 'coverage'],
    'demo.debug.roots': ['根节点', 'roots'],
    'demo.debug.imageryTarget': ['影像目标', 'imagery target'],
    'demo.debug.imageryLevels': ['影像层级', 'imagery levels'],
    'demo.debug.resolved': ['当前', 'resolved'],
    'demo.debug.transitionCoverage': ['过渡绘制', 'transition draws'],
    'demo.debug.exact': ['精确', 'exact'],
    'demo.debug.cache': ['纹理缓存', 'texture cache'],
    'demo.debug.presentation': ['呈现', 'presentation'],
    'demo.debug.fallback': ['回退', 'fallback'],
    'demo.debug.environment': ['环境', 'environment'],
    'demo.scenario.label': ['测试轨迹', 'Test trajectory'],
    'demo.scenario.flight': ['跨地区飞行', 'Regional flight'],
    'demo.scenario.reverse': ['旋转—反向—停止', 'Rotate, reverse, stop'],
    'demo.scenario.oblique': ['大倾角环视', 'Oblique orbit'],
    'demo.scenario.roam': ['缩放漫游', 'Zoom and roam'],
    'demo.scenario.S1': ['S1 · 滚轮缩放', 'S1 · Wheel zoom'],
    'demo.scenario.S2': ['S2 · 北京 → 巴黎', 'S2 · Beijing → Paris'],
    'demo.scenario.S3': ['S3 · 斜视拖动', 'S3 · Oblique drag'],
    'demo.scenario.S4': ['S4 · 延迟传输', 'S4 · Delayed transport'],
    'demo.scenario.S5': ['S5 · 换源与画面恢复', 'S5 · Imagery and context recovery'],
    'demo.scenario.S5Source': ['S5 · 需配置 reprojectedTiles', 'S5 · Requires reprojectedTiles'],
    'demo.scenario.S6': ['S6 · 小程序预算', 'S6 · Mini budget'],
    'demo.scenario.contextUnavailable': ['浏览器不支持模拟 WebGL 上下文丢失', 'Simulated WebGL context loss is unavailable'],
    'demo.scenario.contextTimeout': ['恢复 WebGL 上下文超时', 'WebGL context recovery timed out'],
    'demo.scenario.run': ['运行', 'Run'],
    'demo.scenario.stop': ['停止', 'Stop'],
    'demo.scenario.report': ['下载报告', 'Download report'],
    'demo.scenario.preparation': ['正在准备起点…', 'Preparing start…'],
    'demo.scenario.motion': ['正在执行轨迹…', 'Running trajectory…'],
    'demo.scenario.settlement': ['正在等待终点收敛…', 'Waiting for endpoint…'],
    'demo.scenario.complete': ['测试记录完成', 'Evidence recorded'],
    'demo.scenario.failed': ['测试未完成，可下载报告', 'Test incomplete; report available'],
    'demo.scenario.cancelled': ['测试已停止', 'Test stopped'],
    'demo.debug.frameClock': ['帧回调耗时 P95/P99', 'Frame callback P95/P99'],
    'demo.debug.cameraSubmit': ['相机到提交 P95', 'Camera to submit P95'],
    'demo.debug.inputApply': ['输入到应用 P95', 'Input to apply P95'],
    'demo.debug.inputSubmit': ['事件时间→提交 P95', 'Event to submit P95'],
    'demo.debug.receivedSubmit': ['监听器接收→提交 P95', 'Listener to submit P95'],
    'demo.debug.atomic': ['最长单步', 'Longest task step'],
    'demo.debug.streamActive': ['影像批次 活跃/待返回瓦片', 'Imagery batches active / tiles pending'],
    'demo.debug.streamTotals': ['批量瓦片 累计接收/失败/取消', 'Batch tiles received / failed / cancelled'],
    'demo.debug.feedback': ['GPU 可见性反馈', 'GPU visibility feedback'],
    'demo.debug.activeQueued': ['进行中/排队', 'Active/queued'],
    'demo.debug.pending': ['待提交', 'Pending'],
    'demo.debug.residency': ['影像驻留/加载中', 'Imagery resident/loading'],
    'demo.debug.tileHits': ['目标瓦片命中率', 'Target tile hit rate'],
    'demo.debug.subtiles': ['本帧子瓦片绘制', 'Subtile draws this frame'],
    'demo.debug.evictions': ['纹理淘汰', 'Texture evictions'],
    'demo.debug.workspace': ['CPU 输入工作区', 'CPU input workspace'],
    'demo.debug.staticIndex': ['静态索引缓冲', 'Static index buffer'],
    'demo.debug.groundSample': ['正在异步采样驻留地形', 'Sampling resident terrain asynchronously'],
    'demo.debug.drawCpu': ['绘制规划/命令/记账 P95', 'Draw plan/commands/commit P95'],
    'demo.debug.performance': ['性能', 'performance'],
    'demo.debug.full': ['完整更新', 'full'],
    'demo.debug.preview': ['相机预览', 'preview'],
    'demo.debug.render': ['渲染', 'render'],
    'demo.debug.wasmMemory': ['Wasm 实际/上限', 'Wasm actual/limit'],
    'demo.debug.terrainNodes': ['地形节点', 'Terrain nodes'],
    'demo.debug.pendingHeights': ['待重建高度', 'Pending height builds'],
    'demo.debug.terrainRecords': ['地形记录', 'Terrain records'],
    'demo.debug.terrainHeights': ['高度缓存', 'Height cache'],
    'demo.debug.constraint': ['相机约束（请求→实际）', 'Camera constraint (requested→actual)'],
    'demo.debug.phases': ['分段', 'phases'],
    'demo.debug.lod': ['LOD', 'LOD'],
    'demo.debug.read': ['读取', 'read'],
    'demo.debug.frameBuild': ['帧构建', 'frame build'],
    'demo.debug.rendererPhases': ['渲染器', 'renderer'],
    'demo.debug.submissionWait': ['提交完成等待', 'submission completion wait'],
    'demo.debug.drawSubmission': ['含绘制', 'with drawing'],
    'demo.debug.resourceSubmission': ['仅资源', 'resources only'],
    'demo.debug.geometryPrepare': ['几何准备', 'geometry'],
    'demo.debug.handoff': ['模型交接', 'model handoff'],
    'demo.debug.reserved': ['影像预留', 'imagery reserved'],
    'demo.debug.imageryRebuild': ['影像调度', 'imagery'],
    'demo.debug.on': ['开', 'on'],
    'demo.debug.off': ['关', 'off'],
    'demo.debug.loading': ['加载中', 'loading'],
    'demo.debug.direct': ['直接', 'direct'],
    'demo.build.title': ['地形生产 · GLO-90 | Terra SDK', 'Terrain builder · GLO-90 | Terra SDK'],
    'demo.build.planarDemo': ['平面演示', 'Planar demo'],
    'demo.build.jobs': ['我的任务', 'My jobs'],
    'demo.build.account': ['登录 / 注册', 'Sign in / Register'],
    'demo.build.logout': ['退出', 'Sign out'],
    'demo.build.intro': ['按经纬度或分幅编号定位，选取 1–4 幅数据。导出本地构建清单无需登录。', 'Find 1–4 tiles by coordinates or ID. Export a list for local builds without signing in.'],
    'demo.build.reload': ['重新读取', 'Reload'],
    'demo.build.readOnly': ['在线生产和查看个人任务需使用已配置的 HTTPS 入口。', 'Use the configured HTTPS site for online builds and personal jobs.'],
    'demo.build.newJob': ['新建任务', 'New job'],
    'demo.build.query': ['分幅编号或经度、纬度', 'Tile ID or longitude and latitude'],
    'demo.build.locate': ['定位', 'Locate'],
    'demo.build.beijing': ['北京四幅', 'Beijing × 4'],
    'demo.build.world': ['全球', 'World'],
    'demo.build.map': ['GLO-90 分幅地图。方向键平移，回车选取，加减键缩放。', 'GLO-90 tile map. Pan with arrows, select with Enter and zoom with + or −.'],
    'demo.build.boxTitle': ['拖动矩形选取，也可按住 Shift 拖动', 'Drag a rectangle or hold Shift and drag'],
    'demo.build.box': ['框选', 'Box select'],
    'demo.build.baseTitle': ['切换 NASA Blue Marble 影像底图', 'Toggle NASA Blue Marble imagery'],
    'demo.build.base': ['影像', 'Imagery'],
    'demo.build.zoomIn': ['放大', 'Zoom in'],
    'demo.build.zoomOut': ['缩小', 'Zoom out'],
    'demo.build.available': ['可选', 'Available'],
    'demo.build.selected': ['已选', 'Selected'],
    'demo.build.missing': ['无数据', 'No data'],
    'demo.build.gestures': ['点选分幅 · 拖动平移 · 点加减缩放 · 在地图外滑动翻页', 'Tap a tile · Drag to pan · Tap +/− to zoom · Scroll outside the map'],
    'demo.build.toMap': ['回地图 ↑', 'Map ↑'],
    'demo.build.toSelection': ['到选区 ↓', 'Selection ↓'],
    'demo.build.settings': ['生产设置', 'Build settings'],
    'demo.build.tiles': ['已选分幅', 'Selected tiles'],
    'demo.build.clear': ['清空', 'Clear'],
    'demo.build.local': ['本地构建', 'Local build'],
    'demo.build.builder': ['下载 Builder ↗', 'Get Builder ↗'],
    'demo.build.zip': ['↓ 输入包 ZIP', '↓ Input ZIP'],
    'demo.build.zipHelp': ['输入包仅含 tileList.txt 和源文件版本清单 sources.jsonl。原始高程文件由构建器读取。', 'Includes tileList.txt and sources.jsonl with source versions. The builder reads the actual elevation files.'],
    'demo.build.online': ['在线生产', 'Online build'],
    'demo.build.mesh': ['每条边的网格分段数', 'Segments per edge'],
    'demo.build.globe': ['球面', 'Globe'],
    'demo.build.planar': ['平面', 'Planar'],
    'demo.build.filter': ['按任务状态筛选', 'Filter by job status'],
    'demo.build.all': ['全部状态', 'All statuses'],
    'demo.build.queued': ['排队中', 'Queued'],
    'demo.build.preparing': ['准备中', 'Preparing'],
    'demo.build.building': ['构建中', 'Building'],
    'demo.build.validating': ['校验中', 'Validating'],
    'demo.build.packaging': ['打包中', 'Packaging'],
    'demo.build.succeeded': ['已完成', 'Complete'],
    'demo.build.failed': ['失败', 'Failed'],
    'demo.build.cancelling': ['取消中', 'Cancelling'],
    'demo.build.cancelled': ['已取消', 'Cancelled'],
    'demo.build.refresh': ['刷新', 'Refresh'],
    'demo.build.jobHelp': ['每个账号同时最多一个任务排队或生产，关闭页面后任务继续。成果仅本人可下载，分享仅允许限时预览指定分区。', 'Each account may have one queued or active job. Jobs continue after you leave. Downloads are private and shared previews expire.'],
    'demo.build.taskLogin': ['登录查看任务', 'Sign in to view jobs'],
    'demo.build.selectArea': ['选择生产区域', 'Select an area'],
    'demo.build.previous': ['上一页', 'Previous'],
    'demo.build.next': ['下一页', 'Next'],
    'demo.build.source': ['高程数据来自 Copernicus DEM GLO-90 · 每幅覆盖 1° × 1° · 标称分辨率 90 米。底图仅供定位，下载包不含底图影像。', 'Copernicus DEM GLO-90 · 1° × 1° tiles · Nominal resolution 90 m. Reference imagery is excluded from downloads.'],
    'demo.build.close': ['关闭', 'Close'],
    'demo.build.username': ['用户名', 'Username'],
    'demo.build.usernameHelp': ['中文、字母、数字、点、下划线或短横线。', 'Chinese characters, letters, digits, periods, underscores and hyphens.'],
    'demo.build.password': ['密码', 'Password'],
    'demo.build.registerHelp': ['用户名须唯一，不区分大小写。邮箱和电话可留空，填写后随账号保存。试用版暂不支持找回密码，请妥善保管。', 'Usernames must be unique and are case insensitive. Optional email and phone details are saved with your account. Keep your password safe as password recovery is unavailable.'],
    'demo.build.email': ['邮箱（选填）', 'Email (optional)'],
    'demo.build.phone': ['电话（选填）', 'Phone (optional)'],
    'demo.build.review': ['确认生产', 'Review build'],
    'demo.build.limits': ['任务按入队顺序逐个生产，每个账号每小时最多提交 12 个任务。成果保留 24 小时，仅本人可下载 ZIP。分享链接最长有效 1 小时，可提前撤销。', 'Jobs run in order. Up to 12 submissions per account per hour. Private ZIP downloads expire after 24 hours. Revoke shared links anytime within their 1-hour lifetime.'],
    'demo.build.confirm': ['确认加入队列', 'Add to queue'],
    'demo.build.share': ['限时分享预览', 'Share a temporary preview'],
    'demo.build.closeShare': ['关闭分享', 'Close sharing'],
    'demo.build.shareHelp': ['持有链接的人无需登录即可查看此分区，不能下载 ZIP 或管理任务。请仅发送给可信的人。', 'Anyone with the link can view this part without signing in. ZIP downloads and job controls stay private. Share with trusted recipients only.'],
    'demo.build.tunnel': ['接收者也需先建立到同一服务器的本地安全隧道。', 'Recipients also need a local secure tunnel to the same server.'],
    'demo.build.shareLink': ['限时分享链接', 'Temporary preview link'],
    'demo.build.copy': ['复制链接', 'Copy link'],
    'demo.build.preview': ['只读预览', 'Read-only preview'],
    'demo.build.shared': ['分享的地形', 'Shared terrain'],
    'demo.build.enter': ['进入地形生产', 'Open terrain builder'],
    'demo.build.closePreview': ['关闭预览', 'Close preview'],
    'demo.build.reset': ['复位', 'Reset'],
    'demo.build.tilt': ['倾斜', 'Tilt'],
    'demo.build.top': ['俯视', 'Top down'],
    'demo.build.address': ['复制服务地址', 'Copy service URL'],
    'demo.build.locateTile': ['定位球面分幅', 'Locate globe tile'],
    'demo.debug.ipAdapter': ['同源 IP 适配器', 'same-origin IP adapter']
  }

  let language = normalizeLanguage(readStoredLanguage())

  function normalizeLanguage(value) {
    return value === 'en' ? 'en' : 'zh-CN'
  }

  function readStoredLanguage() {
    try {
      return window.localStorage.getItem(storageKey)
    } catch (_) {
      return null
    }
  }

  function storeLanguage(value) {
    try {
      window.localStorage.setItem(storageKey, value)
    } catch (_) {
      // A blocked storage API must not prevent language switching.
    }
  }

  function t(key) {
    const value = catalog[key]
    if (!value) return key
    return value[language === 'en' ? 1 : 0]
  }

  function applyTranslations(root) {
    root.querySelectorAll('[data-i18n]').forEach((element) => {
      element.textContent = t(element.dataset.i18n)
    })
    for (const attribute of ['title', 'aria-label', 'content']) {
      const dataName = `i18n${attribute.split('-').map((part) =>
        part.charAt(0).toUpperCase() + part.slice(1)).join('')}`
      root.querySelectorAll(`[data-i18n-${attribute}]`).forEach((element) => {
        element.setAttribute(attribute, t(element.dataset[dataName]))
      })
    }
    document.documentElement.lang = language
    document.querySelectorAll('[data-language]').forEach((button) => {
      button.setAttribute('aria-pressed',
        button.dataset.language === language ? 'true' : 'false')
    })
    document.querySelectorAll('.language-switcher').forEach((element) => {
      element.setAttribute('aria-label', t('language.label'))
    })
  }

  function languageSwitcher() {
    const group = document.createElement('div')
    group.className = 'language-switcher'
    group.setAttribute('role', 'group')
    for (const option of [['zh-CN', '中文'], ['en', 'EN']]) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.language = option[0]
      button.textContent = option[1]
      button.addEventListener('click', () => setLanguage(option[0]))
      group.appendChild(button)
    }
    return group
  }

  function setLanguage(value, persist) {
    const next = normalizeLanguage(value)
    if (persist !== false) storeLanguage(next)
    if (next === language) return
    language = next
    applyTranslations(document)
    window.dispatchEvent(new CustomEvent('terra-language-change', {
      detail: { language }
    }))
  }

  function installSwitcher() {
    const target = document.querySelector('.site-header') ||
      document.querySelector('.viewer-tools')
    if (target && !target.querySelector('.language-switcher')) {
      target.appendChild(languageSwitcher())
    }
  }

  window.TerraSiteI18n = {
    get language() { return language },
    setLanguage,
    t
  }

  installSwitcher()
  applyTranslations(document)
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey) setLanguage(event.newValue, false)
  })
})()
