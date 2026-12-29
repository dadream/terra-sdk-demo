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

function layout({suffix,info,terrainDemo},page,heading,main) {
  const entries = [
    ['/products/','产品','Products'], ['/showcase/','应用案例','Showcase'], ['/demo/globe/','地球','Globe'], ['/demo/planar/','平面','Planar'],
    ['/services/','数据集','Datasets'], ['/docs/','文档','Docs'], ['/skills/','Skills','Skills'],
    ...(terrainDemo ? [['/demo/terrain/','地形生产','Build terrain'],['/demo/terrain/#jobs','我的任务','My jobs']] : []),
    ['/downloads/','下载','Downloads']
  ]
  const nav = entries.map(([url,zh,en])=>link(url,zh,en,'nav-item'+(url==='/downloads/'?' action':'')+
    (('/'+page).startsWith(url)?' current':''))).join('')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="referrer" content="same-origin">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'self'">
<meta name="description" content="Terra 开源三维地形工具。构建地形与影像，在自己的服务器上托管数据，以桌面 Web SDK 开发交互地图。">
<title data-en="${escape(heading[1])} | Terra">${escape(heading[0])} | Terra</title>
<link rel="stylesheet" href="/styles.css?rev=${suffix}"><link rel="stylesheet" href="/product.css?rev=${suffix}"></head>
<body class="product" data-mode="${info.deployment}">
<header class="site-header">${brand}<nav aria-label="Terra">${nav}</nav></header>
${main}
<footer>${brand}<div>${link('/docs/#compatibility','版本兼容','Compatibility')} ${link('/docs/#faq','常见问题','FAQ')} ${link('/license/','许可与数据','License & data')}</div>
<div>${link(sdk,'GitHub ↗ SDK')} ${link(builder,'GitHub ↗ Builder')}</div></footer>
<script src="/site.js?rev=${suffix}"></script><script src="/datasets.js?rev=${suffix}"></script>
<script src="/product.js?rev=${suffix}"></script></body></html>`
}
module.exports = {escape,t,link,snippet,title,sdk,builder,layout}
