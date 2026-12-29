'use strict'

const {t,link,snippet,title,sdk,builder,layout} = require('./ui')
const docs = require('./guides')
const selfHost = require('./self-host')
const products = {
  builder: ['Builder','构建地形与影像','Build terrain and imagery',
    '从一份 tileList.txt 开始。将 DEM 与 RGB 影像转换成地形库和影像合包，按区域维护后续更新。',
    'Build terrain databases and imagery packs from DEM and RGB files. Track changes by region with tileList.txt.'],
  server: ['Server','托管自己的数据','Host your own data',
    '用两套只读容器托管地形和影像。为每个数据集保留固定修订，让客户端按需获取瓦片。',
    'Serve terrain and imagery with two read-only containers. Clients request tiles from pinned dataset revisions.'],
  sdk: ['SDK','开发桌面 Web 地图','Build a desktop Web map',
    '同一套 Viewer API 显示平面和地球，支持切换图源、控制相机和拾取高程。',
    'Use one Viewer API for planar scenes and globes. Switch imagery, move the camera and pick elevations.']
}
function productList() {
  return `<div class="triptych">${Object.entries(products).map(([key,[name,cn,en,zh,detail]],i) =>
    `<a class="route" href="/products/${key}/"><small>0${i+1} &nbsp; TERRA ${name.toUpperCase()} <b>↗</b></small>
    <h3>${t(cn,en)}</h3><p>${t(zh,detail)}</p></a>`).join('')}</div>`
}
function hero({info,packages,terrainDemo}) {
  return `<main><section class="mast"><div class="wrap hero-grid"><div>
    <small>◉ &nbsp; TERRA &nbsp; / &nbsp; OPEN SOURCE</small>
    <h1>${t('从高程数据','From elevation data')}<br>${t('到三维地图','to a 3D map')}</h1>
    <p>${t('构建地形与影像，在自己的服务器上托管，再用 JavaScript 将地图放入网页。','Build terrain and imagery, serve them on your own infrastructure and add a map to your site with JavaScript.')}</p>
    <div class="commands">${link('/demo/globe/','打开地球 ↗','Explore globe ↗','solid')}${link('/showcase/','应用案例','Showcase','outline')}${link('/docs/self-host/','从示例开始','Start with a sample','outline')}</div>
    <div class="versions">SDK ${info.tag} &nbsp; / &nbsp; BUILDER ${packages.builder.tag}</div></div>
    <figure><img src="/assets/relief.svg" width="750" height="510" alt="">
    <figcaption><span>01 / ${t('示意地形','Synthetic relief')}</span>
    <button data-start type="button">▶ &nbsp; ${t('加载交互地球','Load interactive globe')}</button></figcaption></figure>
    </div></section>
    <div class="wrap"><section><small>01 &nbsp; / &nbsp; PRODUCTS</small>
    <h2>${t('按你的任务选择工具','Choose a tool for your task')}</h2>${productList()}</section>
    <section class="split"><div><small>02 &nbsp; / &nbsp; DATA</small>
    <h2>${t('在同一个视角比较数据','Compare data from the same viewpoint')}</h2>
    <p>${t('在地球上切换高程与影像，关闭影像可检查山脊和接边。用平面示例查看局部地形。','Switch terrain and imagery on the globe. Turn off imagery to inspect ridges and seams, or open the planar example for local terrain.')}</p></div>
    <div class="rows">${link('/demo/globe/','01　Globe 地球 ↗','01　Globe ↗')+link('/demo/planar/','02　PS 1k 平面 ↗','02　PS 1k planar ↗')+link('/services/','03　数据集和图源 →','03　Datasets & layers →')}
    ${terrainDemo?link('/demo/terrain/','04　选择区域 · 导出生产清单 →','04　Select an area and export a list →'):''}</div></section>
    <section class="split"><div><small>03 &nbsp; / &nbsp; AGENT SKILLS</small><h2>${t('让智能体参与开发','Develop with an agent')}</h2>
    <p>${t('从接入地图到托管数据，七项 Skills 提供真实 API、命令和检查步骤。','Seven skills cover integration, data production and hosting with API examples, commands and checks.')}</p>
    ${link('/skills/','查看所有 Skills →','Explore the skills →','accent')}</div><div class="snippet"><pre><code>$terra-sdk-layers ${t('为 Globe 增加无影像选项，切换地形时保持相机位置。','Let users disable imagery and retain the camera pose when switching terrain.')}</code></pre><button data-copy>${t('复制','Copy')}</button></div></section></div></main>`
}

const packagesCopy = {
  web:['Web','解压后从本地 HTTP 打开示例，含 JS、Worker、Wasm 与类型声明。','Unpack and serve locally. Includes JS, Worker, Wasm and types.'],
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
    <details><summary>SHA-256</summary><code data-checksum="${kind}">${sha256}</code>
    ${snippet(`printf '%s\\n' '${sha256}  ${file}' | sha256sum --check --strict`)}</details></article>`
  }).join('')}</div>`
}
function downloads({packages:{sdk:client,builder:tools},info}) {
  return `<main class="wrap guide">${title('RELEASES',['下载中心','Downloads'],
    ['在网页中使用地图，选择 Web 或 npm。生产数据选择 Builder 和 Tools，已有成果选择 Server 和 Tools。',
      'Choose Web or npm for your app, Builder and Tools for production, or Server and Tools to host existing datasets.'])}
    <section><small>DESKTOP WEB &nbsp; / &nbsp; ${t('正式版','Stable')}</small>
    <h2>Terra SDK <em>${client.tag}</em></h2>${downloadCards(client)}
    <div class="resource-bar">${link('/docs/quickstart/','接入教程','Quick start')}${link('/docs/public/RELEASE_NOTES.md','发行说明','Release notes')}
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
    <div class="resource-bar">${link('/downloads/index.json','机器可读下载清单','Machine-readable downloads')}${link('/docs/#compatibility','版本兼容与升级','Compatibility & upgrades')}</div></main>`
}

function pages(ctx) {
  const result = {}
  const page=(path,heading,content)=>{ result[path]=layout(ctx,path,heading,content) }
  page('',['三维地形生产与可视化','Terrain production and visualization'],hero(ctx))
  require('./showcase')(page,ctx.globe)
  page('products/',['产品','Products'],`<main class="wrap guide">${title('TERRA',['产品','Products'],['三个组件可以独立接入，也可以组合为完整的地图应用。','Use each component independently or combine all three in a mapping application.'])}${productList()}</main>`)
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
