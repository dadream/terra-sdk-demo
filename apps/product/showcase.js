'use strict'

const {t,link} = require('./ui')
const {groups,cases} = require('./showcase_data')

const preview = () => t('方案预览','Concept preview')
const cover = id => `<img src="/assets/showcase/${id}.svg" alt="" width="480" height="208" loading="lazy">`

function gallery(globe) {
  const filters = {all:['全部','All'], ...groups}
  return `<main class="wrap showcase">
    <div class="show-head"><div><small>TERRA SDK &nbsp; / &nbsp; SHOWCASE</small>
      <h1>${t('应用案例','Showcase')}</h1></div>
      <p>${t('从市县地名到山间古道，探索三维地球的不同用法。',
        'Explore ideas for a 3D globe, from local place names to mountain trails.')}</p></div>
    <div class="show-filters" role="group" aria-label="分类 / Categories">${Object.entries(filters).map(([key,name])=>
      `<button type="button" data-filter="${key}" aria-pressed="${key==='all'}">${t(...name)} <span>${key==='all'?cases.length:cases.filter(c=>c.group===key).length}</span></button>`).join('')}</div>
    <div class="show-grid">${cases.map(({id,group,title,lead})=>`<a class="show-card" data-group="${group}" href="/showcase/${id}/">
      ${cover(id)}<div><small>${t(...groups[group])}</small><h2>${t(...title)}</h2><p>${t(...lead)}</p>
      <div class="show-action">${globe && id==='places'?t('进入地图','Open map'):preview()}<span aria-hidden="true">→</span></div></div></a>`).join('')}</div>
  </main>`
}

function concept({id,group,title,lead,scene,api}) {
  return `<main class="wrap showcase">
    ${link('/showcase/','← 应用案例','← Showcase','accent')}
    <div class="show-summary"><div><small>${t(...groups[group])} &nbsp; / &nbsp; ${preview()}</small>
    <h1>${t(...title)}</h1><p>${t(...lead)}</p></div>${cover(id)}</div>
    <div class="show-details"><div><h2>${t('体验设计','Planned experience')}</h2><p>${t(...scene)}</p>
      <p>${t('交互地图尚未开放。封面为示意图。','The interactive map is not yet available. Cover art is illustrative.')}</p></div>
    <div><h2>${t('SDK 接口','SDK methods')}</h2>
      ${api.map(method=>`<code>${method}()</code>`).join(' ')}
      <p>GLO-90 &nbsp; + &nbsp; ${t('天地图','Tianditu')} img_c · EPSG:4490</p>
      ${link('/docs/public/API_REFERENCE.md','查阅 SDK 手册 →','Read the SDK reference →','accent')}</div></div>
  </main>`
}

function showcase(page,globe) {
  page('showcase/', ['应用案例','Showcase'], gallery(globe))
  const ids = new Set()
  for (const item of cases) {
    const {id,group,title} = item
    if (!/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id) || !Object.hasOwn(groups,group))
      throw Error('Invalid showcase entry: '+id)
    ids.add(id)
    if (id==='places' && globe) continue
    page('showcase/'+id+'/', title, concept(item))
  }
}

module.exports = showcase
