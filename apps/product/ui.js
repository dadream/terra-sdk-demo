'use strict'

function escape(value) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}
function t(zh, en) {
  return `<span data-en="${escape(en)}">${escape(zh)}</span>`
}
function link(url,zh,en,cls='') {
  return `<a class="${cls}" href="${escape(url)}">${en ? t(zh,en) : escape(zh)}</a>`
}
function snippet(code) {
  return `<div class="snippet"><pre tabindex="0"><code>${escape(code)}</code></pre><button type="button" data-copy>${t('复制','Copy')}</button></div>`
}
function title(label,words,detail) {
  return `<div class="intro"><small>${label}</small><h1>${t(...words)}</h1><p>${t(...detail)}</p></div>`
}
const sdk = 'https://github.com/dadream/terra-sdk-public'
const builder = 'https://github.com/dadream/terra-builder'
const brand = `<a class="brand" href="/"><svg width="33" height="30" viewBox="0 0 33 30" fill="none" aria-hidden="true"><path d="M1 21l15 8 16-8M1 15l15 8 16-8M1 9l15 8 16-8L16 1Z" stroke="currentColor" stroke-width="2"/></svg>Terra</a>`

function navigation(page,online,terrainDemo,planarCities) {
  const path='/'+page
  function item(url,zh,en,cls='nav-item') {
    const current=path===url?' aria-current="page"':''
    return `<a class="${cls}" href="${escape(url)}"${current}>${t(zh,en)}</a>`
  }
  function group(zh,en,links) {
    const active=links.some(([url])=>path.startsWith(url))?' current':''
    return `<details class="nav-group${active}" name="terra-nav">
      <summary>${t(zh,en)}</summary>
      <div>${links.map(args=>item(...args)).join('')}</div>
    </details>`
  }
  const products=group('产品','Products',[
    ['/products/','产品概览','Overview'],['/products/sdk/','Terra SDK','Terra SDK'],
    ['/products/builder/','Terra Builder','Terra Builder'],['/products/server/','Terra Server','Terra Server']
  ])
  const demos=online?group('在线体验','Live demos',[
    ['/demo/globe/','三维地球','Globe'],['/demo/planar/','平面地形','Planar terrain'],
    ...(planarCities ? [
      ['/demo/planar/?city=wellington','惠灵顿 · 平面','Wellington · Planar'],
      ['/demo/planar/?city=queenstown','皇后镇 · 平面','Queenstown · Planar']
    ] : [])
  ]):item('/demo/globe/','网格地球','Grid globe')
  const terrain=terrainDemo?group('地形生产','Build terrain',[
    ['/demo/terrain/','选择区域','Select an area'],['/demo/terrain/#jobs','我的任务','My jobs']
  ]):item('/docs/self-host/','本地构建','Self-host')
  const developers=group('开发者','Developers',[
    ['/docs/','文档与示例','Documentation'],['/docs/quickstart/','快速接入 SDK','SDK quick start'],
    ['/docs/api/','API 参考','API reference'],['/docs/self-host/','构建与托管','Build and host'],
    ['/skills/','智能体 Skills','Agent skills'],['/docs/#faq','常见问题','FAQ']
  ])
  return `<nav class="site-nav" aria-label="Terra">
    <button type="button" class="nav-toggle" hidden aria-controls="nav-links" aria-expanded="false">
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M2 4h16M2 10h16M2 16h16"/></svg>
      ${t('菜单','Menu')}
    </button>
    <div id="nav-links">${products}${item('/showcase/','应用案例','Showcase',path.startsWith('/showcase/')?'nav-item current':'nav-item')}
      ${demos}${item('/services/','数据集','Datasets')}${terrain}${developers}${item('/contact/','联系作者','Contact')}</div>
    ${item('/downloads/','下载','Downloads','nav-download')}
  </nav>`
}

function layout({suffix,info,terrainDemo},page,heading,main) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="referrer" content="same-origin">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'self'">
<meta name="description" content="Terra 开源三维地形工具。构建地形与影像，在自己的服务器上托管数据，以 Web SDK 开发手机和桌面交互地图。">
<title data-en="${escape(heading[1])} | Terra">${escape(heading[0])} | Terra</title>
<link rel="stylesheet" href="/styles.css?rev=${suffix}"><link rel="stylesheet" href="/product.css?rev=${suffix}">
${page==='contact/'?`<link rel="stylesheet" href="/contact/contact.css?rev=${suffix}">`:''}</head>
<body class="product" data-mode="${info.deployment}">
<header class="site-header">${brand}${navigation(page,info.deployment==='production',terrainDemo,info.planarCities)}</header>
${main}
<footer>${brand}<div>${link('/docs/#compatibility','版本兼容','Compatibility')} ${link('/docs/#faq','常见问题','FAQ')} ${link('/license/','许可与数据','License & data')}</div>
<div>${link('/contact/','联系作者','Contact')} ${link(sdk,'GitHub ↗ SDK')} ${link(builder,'GitHub ↗ Builder')}</div></footer>
<div class="reading-actions">
  <button type="button" id="back-to-top" class="reading-action" hidden>
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 4h14M12 20V8m-6 6 6-6 6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>${t('回到顶部','Back to top')}
  </button>
</div>
<script src="/site.js?rev=${suffix}"></script><script src="/datasets.js?rev=${suffix}"></script>
<script src="/product.js?rev=${suffix}"></script>
${page==='contact/'?`<script src="/contact/contact.js?rev=${suffix}"></script>`:''}</body></html>`
}
module.exports = {escape,t,link,snippet,title,sdk,builder,layout}
