'use strict'

const {t,link,snippet,title,sdk,builder,layout} = require('./ui')
const docs = require('./guides')
const selfHost = require('./self-host')
const products = {
  sdk: ['SDK','开发交互式 Web 地图','Build interactive Web maps',
    '用 JavaScript 或 TypeScript 在网页里展示地球或局部地形，控制相机、切换图层、拾取高程。',
    'Add a globe or a local terrain scene to a page with JavaScript or TypeScript. Move the camera, switch layers and pick elevations.'],
  builder: ['Builder','构建地形与影像','Build terrain and imagery',
    '从高程数据和 RGB 影像生成地形库与影像合包。通过分幅清单管理更新，导出指定版本。',
    'Turn elevation and RGB imagery into terrain databases and imagery packs. Track changes by tile and export a specific version.'],
  server: ['Server','托管自己的数据','Host your own data',
    '用两套只读容器提供地形和影像服务。固定数据修订，让客户端按需获取瓦片。',
    'Serve terrain and imagery from two read-only containers. Clients fetch tiles on demand from pinned revisions.']
}
const symbols = {
  sdk:'M3 5h26v19H3zM3 10h26M11 28h10M16 24v4M7 20l5-6 4 4 5-6 4 5',
  builder:'M2 9l14-7 14 7-14 7zM2 16l14 7 14-7M2 23l14 7 14-7M9 6l14 7M9 13l14-7',
  server:'M3 4h26v9H3zM3 19h26v9H3zM7 8.5h1m3 0h1m8 0h5M7 23.5h1m3 0h1m8 0h5M16 13v6'
}
function productList() {
  return `<div class="triptych">${Object.entries(products).map(([key,[name,cn,en,zh,detail]]) =>
    `<a class="route" href="/products/${key}/">
    <svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32"><path d="${symbols[key]}"/></svg>
    <small>TERRA ${name.toUpperCase()}</small><b aria-hidden="true">↗</b>
    <h3>${t(cn,en)}</h3><p>${t(zh,detail)}</p></a>`).join('')}</div>`
}

const featured = [
  ['taishan','登泰山','Mount Tai','四条登山线与高程剖面','Four ascents and elevation profiles'],
  ['passes','山海关','Shanhai Pass','从角山到海岸的关隘地形','Read the terrain from ridge to coast'],
  ['places','探索中国','Explore China','河北地名与分级标注','Explore place labels across Hebei'],
  ['skyline','雪山观景台','Gongga Peak Lookout','从两个视角辨认贡嘎群峰','Identify peaks from two viewpoints'],
  ['ancient-trails','徽杭古道','Huihang Trail','GPX 轨迹与沿途村镇','Follow a GPX track past villages'],
  ['dem-study','同一座山的两份剖面','Two profiles, one peak','比较 GLO-90 和 SRTM 高程','Compare GLO-90 and SRTM heights']
]
function highlights({suffix,showcases}) {
  const live=showcases?.size>0
  return `<section class="highlights">
    <small>01 &nbsp; / &nbsp; SHOWCASE</small>
    <div class="section-title"><h2>${live?t('精选应用案例','Featured maps'):t('精选案例预览','Featured previews')}</h2>
      ${link('/showcase/','全部案例 →','All cases →','accent')}</div>
    ${live?'':`<p>${t('此版本提供图文预览。交互地图需要地形和影像服务。','This edition includes illustrated previews. Interactive maps require terrain and imagery services.')}</p>`}
    <div class="feature-cases">${featured.map(([id,zh,en,caption,english],i)=>
      `<a href="/showcase/${id}/"><img src="/assets/showcase/${id}.svg?rev=${suffix}" width="480" height="240" loading="${i<3?'eager':'lazy'}" alt="">
        <div><h3>${t(zh,en)}<span aria-hidden="true">↗</span></h3><p>${t(caption,english)}</p></div>
      </a>`).join('')}</div>
    <div class="project-invite">${t('想用自己的路线或地形做一版？','Want to map your own route or landscape?')}
      ${link('/contact/','联系作者 →','Contact the author →','accent')}</div></section>`
}

function hero(ctx) {
  const {info,packages,terrainDemo,production,globe}=ctx
  const openCases=ctx.showcases?.size>0?t('体验应用案例 →','Explore showcases →'):t('预览应用案例 →','Preview cases →')
  return `<main class="home"><section class="mast"><div class="wrap hero-grid"><div>
    <small>TERRA &nbsp; / &nbsp; OPEN SOURCE</small>
    <h1>${t('从真实地形','From real terrain')}<br>${t('到交互式三维世界','to interactive 3D')}</h1>
    <p>${t('Terra 是一套开源三维地形工具。在浏览器里探索全球与局部地形，也可以用自己的高程和影像构建地图、部署服务。','Terra is an open-source toolkit for 3D terrain. Explore the globe and local landscapes in a browser, or build and host maps with your own elevation data and imagery.')}</p>
    <div class="commands"><a class="solid" href="/showcase/">${openCases}</a>
      ${link('/docs/quickstart/','快速接入 SDK','SDK quick start','outline')}
      ${production?link('/demo/globe/','打开地球 ↗','Explore globe ↗','accent'):link('/demo/globe/','网格地球 ↗','Grid globe ↗','accent')}</div>
    <div class="versions">SDK ${info.tag} &nbsp; / &nbsp; BUILDER ${packages.builder.tag}</div></div>
    <figure><img src="/assets/relief.svg" width="750" height="510" alt="">
    <figcaption><span>${t('合成地形示意','Synthetic relief')}</span>
    <button data-start type="button" hidden></button></figcaption></figure>
    </div></section>
    <div class="wrap">${highlights(ctx)}
    <section><small>02 &nbsp; / &nbsp; PRODUCTS</small>
    <h2>${t('按你的任务选择工具','Choose a tool for your task')}</h2>${productList()}</section>
    <section class="split"><div><small>03 &nbsp; / &nbsp; DATA</small>
    <h2>${globe?t('从全球到局部','From global to local'):t('准备地形与影像','Prepare terrain and imagery')}</h2>
    <p>${globe?t('在同一视角比较 GLO-90 和 SRTM 高程，关闭影像查看山脊和接边。用 PS 1k 平面示例检查局部地形。','Compare GLO-90 and SRTM from the same viewpoint. Hide imagery to inspect ridges and seams, or study local terrain in the PS 1k planar demo.'):
      t('用 PS 1k 样本完成一次本地构建。平面演示与真实地形地球都需要数据服务，网格地球可以直接体验。','Build a local dataset with the PS 1k sample. Planar and real-terrain globe views require data services. The grid globe runs without them.')}</p></div>
    <div class="rows">${link('/services/','数据集与图源 →','Datasets and layers →')}
    ${info.planarCities?link('/demo/planar/?city=wellington','惠灵顿 · 1 米地形 ↗','Wellington · 1 m terrain ↗')+link('/demo/planar/?city=queenstown','皇后镇 · 1 米地形 ↗','Queenstown · 1 m terrain ↗'):''}
    ${production?link('/demo/planar/','PS 1k 平面演示 ↗','PS 1k planar demo ↗'):link('/docs/self-host/','搭建 PS 1k 平面服务 →','Host the PS 1k planar demo →')}
    ${terrainDemo?link('/demo/terrain/','选择区域并导出清单 →','Select an area and export a list →'):''}</div></section>
    <section class="split"><div><small>04 &nbsp; / &nbsp; QUICK START</small>
    <h2>${t('运行第一个网格地球','Run your first grid globe')}</h2>
    <p>${t('解压 Web 包，在 example.html 所在目录运行命令。用桌面浏览器打开下方地址，拖动地球查看编号网格，无需地图服务。','Unpack the Web archive and run the command next to example.html. Open the address in a desktop browser and drag the numbered grid globe. No map service is needed.')}</p>
    <div class="resource-bar">${link('/downloads/#web','下载 Web 包','Download Web')+link('/docs/quickstart/','接入教程 →','SDK quick start →')}</div></div>
    <div>${snippet('python3 -m http.server 8000 --bind localhost')}
    <code class="local-example">http://localhost:8000/example.html?sample=grid</code>
    ${link('/assets/example.html?sample=grid','直接在这里试运行 ↗','Try this example here ↗','accent')}</div></section>
    <section class="split"><div><small>05 &nbsp; / &nbsp; SELF-HOST</small>
    <h2>${t('在自己的服务器上运行','Host on your own server')}</h2>
    <p>${t('在 Linux amd64 上用 Docker 构建地形与影像，部署只读服务。也可以借助七项 Skills 完成接入、生产与托管。','Use Docker on Linux amd64 to build terrain and imagery and deploy read-only services. Seven agent skills can help with integration, production and hosting.')}</p></div>
    <div class="rows">${link('/docs/self-host/','构建与托管教程 →','Build and host →')+link('/skills/','智能体 Skills →','Agent skills →')+
      link('/license/','开源协议与数据 →','Licensing and data →')+link('/downloads/','下载中心 →','All downloads →')}</div>
    </section></div></main>`
}

const packagesCopy = {
  web:['Web','解压后通过本地 HTTP 打开 example.html?sample=grid。包内含 JS、Worker、Wasm 与类型声明。','Serve example.html?sample=grid over loopback HTTP. Includes JS, Worker, Wasm and types.'],
  npm:['npm','在应用中使用 ESM 和 TypeScript。用 npm 从本地 .tgz 安装。','Install the local .tgz with npm for ESM and TypeScript.'],
  skills:['SDK Skills','三项开发 Skills 和五份 API 与接入文档，供智能体与开发者使用。','Three development skills and five guides for developers and agents.'],
  builder:['Builder','离线构建镜像。生产、校验地形与影像，支持影像版本更新。','Build and validate terrain and imagery. Supports imagery versions.'],
  services:['Server','两个只读镜像，提供地形服务和影像合包网关。搭配工具包部署。','Two read-only images for terrain and packed imagery. Deploy with Tools.'],
  tools:['Tools','Compose 配置、四项构建和托管 Skills、PS 1k 示例与手册。','Compose files, four production and hosting skills, PS 1k sample and guides.']
}
function downloadCards(group) {
  return `<div class="triptych">${group.assets.map(({kind,file,bytes,sha256,url})=>{
    const [name,zh,en]=packagesCopy[kind]
    const size=bytes<1048576 ? (bytes/1024).toFixed(1)+' KiB' : (bytes/1048576).toFixed(1)+' MiB'
    return `<article class="package" id="${kind}"><small>${size}</small><h3>${name}</h3><p>${t(zh,en)}</p>
    <a download class="solid" data-release-asset="${kind}" href="${url}">↓ &nbsp; ${t('下载','Download')} ${name}</a>
    <button type="button" data-copy-download hidden>${t('复制下载链接','Copy download link')}</button>
    <details><summary>SHA-256</summary><code data-checksum="${kind}">${sha256}</code>
    ${snippet(`printf '%s\\n' '${sha256}  ${file}' | sha256sum --check --strict`)}</details></article>`
  }).join('')}</div>`
}
function downloads({packages:{sdk:client,builder:tools},info,showcases}) {
  return `<main class="wrap guide releases">${title('RELEASES',['下载中心','Downloads'],
    ['第一次使用，下载 Web 包即可运行网格地球。已有前端工程，选择 npm。制作数据需要 Builder 和 Tools，托管已有数据需要 Server 和 Tools。',
      'Start with the Web archive to run a grid globe, or use npm in an existing project. Get Builder and Tools to produce datasets, or Server and Tools to host existing ones.'])}
    <div class="release-note"><strong>${showcases?.size?t('在线版','Online edition'):t('静态版','Static edition')} · SDK ${client.tag}</strong>
    <span>${showcases?.size?t('交互案例使用本站的数据服务。下载包不含在线地形和影像。','Interactive maps use this site’s services. Downloads exclude hosted terrain and imagery.'):
      t('案例提供图文预览。网格地球无需地图服务，真实地形和影像需要另行部署。','Cases include illustrated previews. The grid globe runs without map services. Real terrain and imagery need a separate deployment.')}</span></div>
    <div class="resource-bar">${link('/docs/quickstart/','快速接入 SDK →','SDK quick start →')}${link('#builder','构建与托管下载 ↓','Build and host downloads ↓')}
      ${link('/docs/#compatibility','版本兼容与升级','Compatibility and upgrades')}</div>
    <section><small>DESKTOP WEB &nbsp; / &nbsp; ${client.prerelease?t('预览版','Preview'):t('正式版','Stable')}</small>
    <p class="download-tip">${t('微信内若无法下载，请复制下载链接，在系统浏览器中打开。','If a download is blocked in WeChat, copy its link and open it in your browser.')}</p>
    <h2>Terra SDK <em>${client.tag}</em></h2>${downloadCards(client)}
    <div class="resource-bar">${link('/docs/manual/release-notes/','发行说明','Release notes')}
    ${link('/downloads/release_manifest.json','Manifest')}${link('/downloads/SHA256SUMS','SHA256SUMS')}
    ${link('/downloads/terra-sdk-'+info.version+'.spdx.json','SPDX')}${link(sdk+'/releases','历史版本 ↗','All releases ↗')}</div>
    ${snippet('npm install ./'+client.assets.find(a=>a.kind==='npm').file)}</section>
    <section><small>LINUX / AMD64 &nbsp; · &nbsp; DOCKER &nbsp; / &nbsp; ${tools.prerelease?t('预览版','Preview'):t('正式版','Stable')}</small>
    <h2>Builder &amp; Server <em>${tools.tag}</em></h2>${downloadCards(tools)}
    <div class="resource-bar">${link('/docs/self-host/','构建与托管','Build & host')}${link(tools.base+'manifest.json','Manifest ↗')}
    ${link(tools.base+'SHA256SUMS','SHA256SUMS ↗')}${link(tools.url,'发行说明 ↗','Release notes ↗')}${link(builder+'/releases','历史版本 ↗','All releases ↗')}</div>
    <p>${t('请将 SDK 和容器下载到不同目录，避免覆盖各自的 SHA256SUMS。容器包不含生产地图或访问凭据。',
      'Keep SDK and container downloads in separate directories to preserve each SHA256SUMS. The containers include no production maps or credentials.')}</p>
    ${snippet('docker image load --input '+tools.prefix+'-services.tar.gz\ntar -xzf '+tools.prefix+'-tools.tar.gz')}</section>
    <div class="resource-bar">${link('/downloads/index.json','机器可读下载清单','Machine-readable downloads')}</div></main>`
}

function overview(ctx) {
  return `<main class="wrap guide">${title('TERRA',['产品','Products'],[
    '用 SDK 将地图嵌入网页。已有高程和影像时，用 Builder 生成数据，再交给 Server 托管。',
    'Embed maps with the SDK. If you have elevation and imagery files, process them with Builder and serve the results with Server.'
  ])}${productList()}
    <section class="split"><div><small>GET STARTED</small>
      <h2>${t('从哪里开始','Where to start')}</h2>
      <p>${t('先查看一个案例，或按手头的数据和环境选择教程。','Explore a case or choose a tutorial for your data and environment.')}</p></div>
      <div class="rows">${ctx.showcases?.size?link('/showcase/taishan/','在线体验 · 登泰山 ↗','Live map · Mount Tai ↗'):link('/showcase/','浏览案例预览 →','Browse case previews →')}
        ${link('/docs/quickstart/','快速接入 · 只需 Web 包 →','Quick start · Web archive only →')}
        ${link('/docs/self-host/','完整部署 · Linux 与 Docker →','Self-host · Linux and Docker →')}</div>
    </section></main>`
}

function pages(ctx) {
  const result = {}
  const page=(path,heading,content)=>{ result[path]=layout(ctx,path,heading,content) }
  page('',['三维地形生产与可视化','Terrain production and visualization'],hero(ctx))
  require('./showcase')(page,ctx.showcases,ctx.suffix)
  page('products/',['产品','Products'],overview(ctx))
  page('contact/',['联系作者','Contact the author'],require('./contact').contact(ctx))
  for (const [id,[name,cn,en,zh,detail]] of Object.entries(products)) {
    const path='products/'+id+'/'
    page(path,[name,name],`<main class="wrap guide">${title('TERRA / '+name.toUpperCase(),[cn,en],[zh,detail])}${docs.product(id,ctx)}</main>`)
  }
  page('downloads/',['下载','Downloads'],downloads(ctx))
  page('docs/',['文档与示例','Documentation'],docs.guides(ctx))
  page('docs/self-host/',['构建与托管','Build and host'],selfHost(ctx))
  page('skills/',['智能体技能','Agent skills'],docs.skills(ctx))
  page('services/',['数据集与图源','Datasets & layers'],docs.datasets(ctx))
  return result
}
module.exports = {pages,layout}
