'use strict'

const {t,link,snippet,title,sdk,builder} = require('./ui')
const {manuals} = require('./manuals')
const instructions = {
  sdk:[
    ['terra-sdk-integrate','用本地 npm 包创建平面 Viewer，接入容器尺寸变化，并在离开页面时释放资源。','Create a planar viewer from the local npm package. Support resizing and teardown.'],
    ['terra-sdk-layers','在 GLO-90 和 SRTM 之间切换地形并保留视角，提供无影像选项。','Switch between GLO-90 and SRTM without losing the camera pose. Add a terrain-only option.'],
    ['terra-sdk-interaction','添加高程拾取，检查 Worker 初始化和首次加载失败原因。','Add elevation picking and diagnose worker startup and first-load failures.']
  ],
  builder:[
    ['terra-terrain-build','检查我的 DEM 清单、坐标系和 NoData，给出平面或球面构建参数。','Check the DEM list, CRS and NoData. Recommend planar or globe build settings.'],
    ['terra-imagery-build','用新的 tileList.txt 更新指定影像版本，并导出只读合包。','Update a named imagery version from tileList.txt and export a read-only pack.'],
    ['terra-dataset-release','校验地形和影像，核对修订并报告实际读取过的记录。','Verify both datasets and report revisions and the records actually checked.'],
    ['terra-dataset-host','用 Compose 在回环地址启动只读服务，回读清单和一片影像。','Host the dataset on loopback with Compose and read its manifest and a tile.']
  ]
}
function skills({packages}) {
  function group(id, label, pkg) {
    const file=packages[id].assets.find(a=>a.kind===pkg)
    return `<section><small>${packages[id].tag}</small><h2>${label}</h2>
    <p>${link(file.url,'下载 '+label,'Download '+label,'accent')} · ${link('/downloads/#'+pkg,'核对 SHA-256','Verify SHA-256')}</p>
    ${snippet('mkdir terra-'+id+'-kit && tar -xzf '+file.file+' -C terra-'+id+'-kit\ncd terra-'+id+'-kit'+(id==='builder' ? '/'+packages.builder.prefix : ''))}
    ${instructions[id].map(([name,zh,en])=>`<div class="skill-row">
      <h3>${link(id==='sdk'?'/skills/'+name+'/SKILL.md':builder+'/blob/'+packages.builder.tag+'/skills/'+name+'/SKILL.md',name+' ↗')}</h3>
      <div class="snippet"><pre tabindex="0"><code>$${name} ${t(zh,en)}</code></pre><button data-copy>${t('复制','Copy')}</button></div></div>`).join('')}</section>`
  }
  return `<main class="wrap guide">${title('AGENT SKILLS',['让智能体使用 Terra','Terra for agents'],
    ['下载对应包，校验后在空目录解压。让智能体读取 skills/ 下对应的 SKILL.md，或将整个技能目录复制到智能体的技能路径。保留同包文档和脚本，每个包在独立终端操作。','Verify each archive and unpack in a fresh directory. Point your agent to a SKILL.md inside skills/ or install the full skill directory. Keep companion docs and scripts together. Use a separate shell for each kit.'])}
    <p>${t('SDK 开发还需 Web 或 npm 包。构建和托管需对应 Docker 镜像，运行前先确认数据路径和输出位置。','Use Web or npm for SDK development. Building and hosting require the matching images. Check input and output paths before running.')}</p>
    ${group('sdk','SDK Skills','skills')}${group('builder','Builder Tools','tools')}</main>`
}

function product(id,{packages,terrainDemo,suffix,showcases}) {
  const sections={
    builder:[
      ['选输入','Choose inputs','DEM 先检查坐标系、分辨率、NoData 和覆盖。按 tileList.txt 指定多幅输入。局部工程用平面，全球数据用球面。','Check CRS, resolution, NoData and coverage. List sheets in tileList.txt. Use planar for local scenes or globe for global datasets.'],
      ['确定参数','Set parameters','以小区域试算容差和并行度，记录耗时、峰值内存与成果大小。全球 GLO-90 使用 128 网格。更大的网格减少块数量，也提高单块的内存需求。','Benchmark tolerance and workers on a small area. Record time, peak memory and size. Global GLO-90 uses 128 segments. Larger patches mean fewer records and more memory per patch.'],
      ['影像生产和更新','Build and update imagery','一次性生产用 build --output。持续更新用 build --workspace 持久化 BDB，登记清单，原图由用户保存。update 默认更新 main，--version 指向命名版。export 从选定快照生成合包。','Use build --output for one-off runs or build --workspace for persistent BDB. Keep originals alongside the registered lists. Update main by default or specify --version. Export the selected snapshot as a pack.']
    ],
    server:[
      ['只读服务','Read-only serving','原生服务按需读取地形根和细节记录。网关提供影像合包、快照清单和缓存校验。挂载已校验的成果目录，保持生产工作库离线。','The native service reads terrain roots and detail records. The gateway serves imagery packs, manifests and cache validators. Mount verified releases and keep working databases offline.'],
      ['多数据集','Multiple datasets','Server 镜像托管只读地形与影像。公共目录列出允许访问的修订。本站的账号、在线生产和限时分享另由区域 API 管理，自托管这些功能需要单独部署。','Server images host read-only terrain and imagery. Public catalogs list approved revisions. Accounts, online jobs and expiring shares require a separate regional API deployment.'],
      ['切换与回滚','Cutover and rollback','发布前检查真实记录和可用性索引，用新修订运行验证。保留上个数据目录，在校验完成后切换映射。','Verify real records and availability against the new revision. Keep the previous directory for rollback before changing the mapping.']
    ],
    sdk:[
      ['选择入口','Choose an entry point','静态网站使用 Web 包。已有构建系统的应用从 npm 归档安装 @terra/sdk，获得 ESM 与类型声明。','Use the Web package for a static site. Bundled applications can install @terra/sdk from the local npm archive for ESM and types.'],
      ['组织图层','Configure layers','在同源服务中配置 manifestPath，切换地形时用 getView() 保存相机，重建 Viewer 时传入 initialView。仅切换图源用 imagery.setSource。','Use a same-origin manifestPath. Save the camera with getView() and pass initialView to the next Viewer. Use imagery.setSource to change only imagery.'],
      ['运行与释放','Manage lifetime','按容器尺寸更新视口，卸载时释放交互绑定和 Viewer。Worker、Wasm 与主脚本要来自同一次构建。','Resize with the container and destroy interaction and viewer resources on unmount. Use the worker, Wasm and main script from one build.']
    ]
  }
  const pkg=id==='sdk'?packages.sdk:packages.builder
  const [scene,zh,en]={
    sdk:['taishan','登泰山 · 路线播放和高程剖面','Mount Tai · route playback and terrain profiles'],
    builder:['dem-study','同一座山的两份剖面 · 对照高程数据','Two profiles · compare two elevation sources'],
    server:['skyline','远望贡嘎 · 浏览按需加载的地形与航拍影像','Gongga Peak Lookout · explore streamed terrain and imagery']
  }[id]
  return `<div class="commands">${link('/downloads/#'+({server:'services',sdk:'web',builder:'builder'})[id],'下载 '+pkg.tag,'Download '+pkg.tag,'solid')}
    ${link(id==='sdk'?'/docs/quickstart/':'/docs/self-host/','快速上手','Get started','outline')}
    ${id==='builder'&&terrainDemo?link('/demo/terrain/','试做区域地形','Try a region','accent'):''}</div>
    <a class="demo-link" href="/showcase/${scene}/">
      <img src="/assets/showcase/${scene}.svg?rev=${suffix}" width="480" height="240" alt="">
      <div><small>${showcases?.has(scene)?t('体验案例','Open map'):t('案例预览','Case preview')}</small><br>${t(zh,en)} ↗</div>
    </a>
    ${sections[id].map(([zh,en,a,b],i)=>`<section class="split"><h2><small>0${i+1} &nbsp;</small>${t(zh,en)}</h2><p>${t(a,b)}</p></section>`).join('')}
    <div class="resource-bar">${link('/skills/','使用 Skills','Use skills')}${link(pkg.url,'版本说明 ↗','Release notes ↗')}
    ${id==='sdk'?link('/docs/api/','API'):link(builder+'/blob/'+pkg.tag+'/docs/'+(id==='server'?'TERRAIN_SERVICE_V1':'IMAGERY_WORKFLOW')+'.md','操作手册 ↗','Manual ↗')}</div>`
}

function guides({packages,info}) {
  const faq=[
    ['示例空白或首帧失败？','Blank screen or no first frame?',
     '通过 localhost 或 HTTPS 打开，确认画布尺寸和 WebGL 支持。检查 Worker、Wasm 请求是否成功，Wasm 的类型为 application/wasm。用 example.html?sample=grid 隔离网络问题。','Use localhost or HTTPS, check canvas size and WebGL support. Verify Worker and Wasm requests and the application/wasm MIME type. Try example.html?sample=grid to isolate network problems.'],
    ['如何排查地形有洞或影像错位？','Gaps in terrain or misaligned imagery?',
     '先关闭影像，核对地形范围、NoData、投影和索引。再检查图源的坐标系、层级偏移和矩阵行列方向。','Disable imagery and check bounds, NoData, projection and availability. Then verify the layer CRS, level offsets and tile orientation.'],
    ['为什么不能登录生产？','Why is sign-in disabled?',
     '公开 HTTP 或只读预览入口仅供选区和导出清单。请使用已启用账号的 HTTPS 入口。成果保留 24 小时，分享最长 1 小时，撤销后不再允许新读取。','Public HTTP and read-only previews support selection and export. Use an account-enabled HTTPS site to sign in. Results expire after 24 hours. Shares last at most one hour and revocation blocks new reads.'],
    ['如何反馈问题？','How do I report an issue?',
     '记录软件版本、公开数据修订、浏览器和复现步骤。移除登录信息、私人链接、密钥和本地路径，再选择对应的 GitHub 项目。','Include software version, public data revision, browser and steps. Remove credentials, private links, tokens and local paths before filing an issue.']
  ]
  return `<main class="wrap guide">${title('DOCUMENTATION',['文档与示例','Documentation'],
    ['第一次接触 Terra，可以先打开网格地球，再为应用接入真实地形。已有高程和影像时，也可以从生产和托管开始。','Start with the grid globe, integrate real terrain, or build and serve data from your own files.'])}
    <div class="rows">
      ${link('/docs/quickstart/','01　运行网格地球 · 无需地图服务 →','01　Run a grid globe without a map service →')}
      ${link('/docs/manual/quickstart/#在应用里加载自己的影像','02　用 JavaScript 接入自己的地图 →','02　Connect your map with JavaScript →')}
      ${link('/docs/self-host/','03　用 Docker 生产并托管 PS 1k →','03　Build and serve PS 1k with Docker →')}
    </div>
    <section><h2>${t('开发手册','Developer guides in Chinese')}</h2><div class="resource-bar">
    ${Object.values(manuals).map(([path,z,e])=>link('/'+path,z,e)).join('')}</div>
    <p>${t('在网页中查找接口和示例，或下载原始 Markdown。五份手册同步取自当前 SDK 发行包。','Search the guides online or download the original Markdown. All five guides ship with this version of the SDK.')}</p>
    <div class="resource-bar">${link('/showcase/','对照应用案例','Browse cases')}${link('/skills/','使用智能体 Skills','Agent skills')}${link('/downloads/#skills','离线文档包','Offline guides')}</div></section>
    <section id="compatibility"><h2>${t('版本兼容与升级','Compatibility and upgrades')}</h2>
    <dl><dt>SDK ${info.tag}</dt><dd>WebAssembly ABI ${info.runtime.abi} · Worker ${info.runtime.workerProtocol} · Desktop Web</dd>
    <dt>Builder / Server ${packages.builder.tag}</dt><dd>Linux amd64 · Docker Compose · Terra v1</dd>
    <dt>patch_dim</dt><dd>64 · 128 ${t('桌面预览','desktop preview')} · 256 ${t('实验','experimental')}</dd></dl>
    <p>${t('使用 128 或 256 地形至少需要 SDK 0.2.1。0.2.2 起开发文档和 Skills 一起交付。成套更新 JS、Worker、Wasm 和类型文件，先验证旧数据，再切换到新修订。手机和桌面浏览器使用同一份 Web 包。独立移动应用、小程序及 Native 包暂未发布。','Use SDK 0.2.1 or later for 128 and 256. Since 0.2.2, guides ship with Skills. Upgrade JS, Worker, Wasm and types together. Verify existing datasets before switching revisions. Phone and desktop browsers use the same Web package. Standalone mobile, mini program and native packages are not released.')}</p></section>
    <section id="faq"><h2>${t('常见问题','FAQ')}</h2>
    ${faq.map(([z,e,a,b])=>`<details><summary>${t(z,e)}</summary><p>${t(a,b)}</p></details>`).join('')}
    <div class="resource-bar">${link(sdk+'/issues','SDK Issues ↗')}${link(builder+'/issues','Builder & Server Issues ↗')}</div></section></main>`
}

function datasets({info,globe,terrainDemo,production}) {
  const data = info.globeDatasets
  const row=(id,label,description,url)=>`<article data-layer="${id}"><div><h3>${label}</h3><p>${description}</p></div>
    ${url?link(url,'查看 ↗','View ↗','outline'):''}</article>`
  const rows = [
    ...(info.planarCities ? [
      row('wellington',t('惠灵顿','Wellington'),t('平面 · 2025 年 1 米地形与 0.25 米航片','Planar · 2025 terrain at 1 m and aerial imagery at 0.25 m'),'/demo/planar/?city=wellington'),
      row('queenstown',t('皇后镇','Queenstown'),t('平面 · 2021 年 1 米地形与 2026 年 0.25 米航片','Planar · 2021 terrain at 1 m and 2026 aerial imagery at 0.25 m'),'/demo/planar/?city=queenstown')
    ] : []),
    row('ps-1k','PS 1k',t('局部平面 · 地形与合包影像','Local plane · terrain and packed imagery'),production?'/demo/planar/':'/docs/self-host/'),
    row('ps-16k','PS 16k',t('高分辨率平面构建测试样例，仅供本地生产验证','High-resolution planar test fixture for local builds only')),
    ...[ ['glo90','Copernicus DEM GLO-90',t('全球 · 标称 90 米 · 网格 128','Global · nominal 90 m · grid 128')],
      ['srtm','SRTM',t('中国区域 · 网格 64','China · grid 64')] ].map(([id,label,dim])=>{
        const revision=data?.[id] || (production && id==='srtm'?'globe':null)
        return row(id,label,dim+(revision?`<code>/terra/v1/datasets/${revision}/manifest</code>`:''),
          revision?'/demo/globe/?terrain='+(globe?id:'1')+'&imagery=none':null)
      }),
    ...[['blue-marble','NASA Blue Marble','EPSG:4326'],['tianditu-img-c','天地图 img_c','EPSG:4490'],
      ['tianditu-img-w','天地图 img_w','EPSG:3857'],['bing-aerial','Bing Aerial','EPSG:3857'],
      ['esri-world-imagery','Esri World Imagery','EPSG:3857']].map(([id,label,crs])=>row(id,label,crs+
        (id==='blue-marble'&&globe ? `<code>/terra/v1/imagery/blue-marble/revisions/${data.blueMarble}/manifest</code>`:''),
        production?'/demo/globe/?imagery='+id:null))
  ]
  return `<main class="wrap guide">${title('CATALOG',['数据集与图源','Datasets and layers'],
    ['选择公开地形和影像，查看覆盖范围与服务修订。评估服务无生产 SLA，请自建生产服务并保留来源署名。','Review public datasets, coverage and revisions. This evaluation service carries no production SLA. Host your own data and preserve attribution.'])}
    ${globe?`<section data-catalog data-glo90="${data.glo90}" data-srtm="${data.srtm}" data-blue-marble="${data.blueMarble}">
    <small data-status>${t('站点固定修订','Pinned revisions')}</small><div class="commands">
    <label>${t('地形','Terrain')} <select id="terrain-choice"></select></label>
    <label>${t('影像','Imagery')} <select id="image-choice"></select></label>
    <a class="solid" id="open-combination" href="/demo/globe/">${t('打开组合 ↗','Open combination ↗')}</a>
    <button class="outline" type="button" data-copy-link>${t('复制公开链接','Copy public link')}</button></div>
    <details class="layer-sample"><summary>${t('显示当前组合的 SDK 示例','Show SDK code for this combination')}</summary>
    <p>${t('下例在 HTTPS 或本机回环服务中使用同源数据，需加载 Web 包的 terra_browser_bundle.js，准备有尺寸的 canvas 和署名容器 #credits。','Serve data on the same HTTPS or loopback origin. Load terra_browser_bundle.js and provide a sized canvas and #credits element.')}</p>
    <div data-example></div></details></section>`:''}
    <div class="datasets">${rows.join('')}</div><div class="resource-bar">
    ${link('/docs/manual/data-and-imagery/','接入自有图源','Use your own layers')}
    ${link('/showcase/dem-study/','案例 · 对比两份高程数据','Case · compare terrain samples')}${terrainDemo?link('/demo/terrain/','导出区域生产清单','Export regional inputs'):''}
    ${link('/license/','数据与授权说明','Data and attribution')}</div></main>`
}
module.exports={product,guides,skills,datasets}
