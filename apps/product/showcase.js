'use strict'

const {t,link} = require('./ui')
const {groups,cases,collections} = require('./showcase_data')
const implementation = require('./showcase_guide')

const preview = () => t('方案预览','Concept preview')
const directory = collection => 'showcase/collections/'+collection.id+'/'
const action = live => `<span class="show-action">${live?t('进入地图','Open map'):preview()} <span aria-hidden="true">↗</span></span>`

function gallery(active,cover,byId,parents) {
  // Index a collection under every subject in it. Huihang is both a hiking
  // destination and the historic trail previously linked under #history.
  const entries=collections.map(c=>({...c,filters:['collections',...new Set(c.members.map(m=>byId.get(m.id).group))]}))
  const standalone=cases.filter(c=>!parents.has(c.id)).map(c=>({...c,filters:[c.group]}))
  const filters={all:['全部','All'],collections:['合集','Collections'],...groups}
  const cards=[...entries,...standalone]
  return `<main class="wrap showcase">
    <div class="show-head">
      <div><small>TERRA &nbsp; / &nbsp; SHOWCASE</small><h1>${t('应用案例','Showcase')}</h1></div>
      <p id="show-count" aria-live="polite">${t(collections.length+' 个主题合集 · '+cases.length+' 个案例',collections.length+' collections · '+cases.length+' cases')}</p>
      <button type="button" id="show-layout" aria-pressed="false" hidden>${t('精简列表','Compact list')}</button>
    </div>
    <div class="show-filters" role="group" aria-label="分类 / Categories">${Object.entries(filters).map(([key,name])=>
      `<button type="button" data-filter="${key}" aria-pressed="${key==='all'}">${t(...name)}</button>`).join('')}</div>
    <button type="button" id="show-filter-return" class="reading-action" hidden></button>
    <div class="show-grid">${cards.map(item=>{
      const {id,title,lead,group,filters,members}=item
      const featured=id==='skyline'
      const url=members?'/'+directory(item):'/showcase/'+id+'/'
      const badge=members?`<span class="collection-label"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m2 6 8-4 8 4-8 4Zm0 4 8 4 8-4m-16 4 8 4 8-4"/></svg>${t('合集','Collection')}</span>`:''
      if (members) {
        const jumps=members.filter(m=>active.has(m.id)).map(({id,name,param,stops})=>{
          const value=Object.keys(stops)[0]
          return link('/showcase/'+id+'/?'+param+'='+value,name[0]+' ↗',name[1]+' ↗')
        })
        return `<article class="show-card" data-count="${members.length}" data-group="${filters.join(' ')}">
          <a class="collection-main" href="${url}">
            <div class="show-art">${cover('collection-'+id,true)}${badge}</div>
            <div class="show-copy"><h2>${t(...title)}<b aria-hidden="true">→</b></h2>
              <p>${t(...lead)}</p><small>${t(...item.scope)}</small></div>
          </a>
          ${jumps.length?`<div class="collection-jumps"><span>${t('直达','Jump to')}</span>${jumps.join('')}</div>`:''}
        </article>`
      }
      return `<a class="show-card" ${featured?'data-featured ':''}data-group="${filters.join(' ')}" href="${url}">
        <div class="show-art">${cover(id,featured)}</div>
        <div class="show-copy">
          <small>${t(...groups[group])}${featured?' &nbsp; / &nbsp; '+t('川西雪山','Western Sichuan'):''}</small>
          <h2>${t(...title)}</h2><p>${t(...lead)}</p>
          ${action(active.has(id))}
        </div>
      </a>`
    }).join('')}</div>
    <div class="project-invite">${t('想为自己的展项、赛道或课程制作地图？','Need a map for an exhibit, race or class?')}
      ${link('/contact/','联系作者 →','Contact the author →','accent')}</div>
  </main>`
}

function collectionPage({title,members,scope},active,cover,byId) {
  return `<main class="wrap showcase">
    ${link('/showcase/','← 应用案例','← Showcase','accent')}
    <div class="show-head"><h1>${t(...title)}</h1><p>${t(...scope)}</p></div>
    <div class="destinations">${members.map(({id,name,region,stops,param})=>{
      const {group,lead}=byId.get(id)
      const live=active.has(id)
      return `<article class="destination">
        <a data-group="${group}" href="/showcase/${id}/">
          <div class="show-art">${cover(id,true)}</div>
          <div class="show-copy"><small>${t(...region)}</small><h2>${t(...name)}</h2>
            <p>${t(...lead)}</p>${action(live)}</div>
        </a>
        ${live?`<div class="stops"><span>${t('直达','Jump to')}</span>${Object.entries(stops).map(([value,label])=>
          link('/showcase/'+id+'/?'+param+'='+value,...label)).join('')}</div>`:''}
      </article>`
    }).join('')}</div>
  </main>`
}

function concept({id,group,title,lead,scene},parent,cover) {
  const back=parent?link('/'+directory(parent),'← '+parent.title[0],'← '+parent.title[1],'accent'):
    link('/showcase/','← 应用案例','← Showcase','accent')
  return `<main class="wrap showcase">
    ${back}
    <div class="show-summary"><div><small>${t(...groups[group])} &nbsp; / &nbsp; ${preview()}</small>
    <h1>${t(...title)}</h1><p>${t(...lead)}</p></div>${cover(id,true)}</div>
    <div class="show-details"><div><h2>${t('体验设计','Experience')}</h2><p>${t(...scene)}</p>
      <p>${t('当前构建未接入三维地球，封面为示意图。','This build has no globe data. Cover art is illustrative.')}</p></div>
    <div><h2>${t('SDK 接口','SDK methods')}</h2>
      <p>GLO-90 &nbsp; + &nbsp; Bing Aerial · EPSG:3857</p>
      ${implementation(id)}</div></div>
  </main>`
}

function showcase(page,active=new Set(),suffix='') {
  const cover=(id,eager)=>`<img src="/assets/showcase/${id}.svg${suffix?'?rev='+suffix:''}" alt="" width="480" height="240" loading="${eager?'eager':'lazy'}">`
  const byId=new Map(),parents=new Map()
  for (const item of cases) {
    const {id,group}=item
    if (!/^[a-z][a-z0-9-]*$/.test(id) || byId.has(id) || !Object.hasOwn(groups,group))
      throw Error('Invalid showcase entry: '+id)
    byId.set(id,item)
  }
  for (const collection of collections) {
    for (const {id} of collection.members) {
      if (!byId.has(id) || parents.has(id)) throw Error('Invalid collection member: '+id)
      parents.set(id,collection)
    }
    page(directory(collection),collection.title,collectionPage(collection,active,cover,byId))
  }
  page('showcase/', ['应用案例','Showcase'], gallery(active,cover,byId,parents))
  for (const item of cases) {
    if (active.has(item.id)) continue
    page('showcase/'+item.id+'/',item.title,concept(item,parents.get(item.id),cover))
  }
}

module.exports = showcase
