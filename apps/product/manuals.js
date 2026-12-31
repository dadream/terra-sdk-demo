'use strict'

const {escape,link,t,snippet}=require('./ui')

// Paths are independent of the archive version. Keep the original Markdown
// alongside the readable pages, including in portable builds.
const manuals = {
  QUICKSTART:['docs/manual/quickstart/','快速上手','First steps'],
  API_REFERENCE:['docs/api/','API 参考','API reference'],
  DATA_AND_IMAGERY:['docs/manual/data-and-imagery/','数据与影像','Data and imagery'],
  ARCHITECTURE:['docs/manual/architecture/','运行架构','Architecture'],
  RELEASE_NOTES:['docs/manual/release-notes/','发行说明','Release notes']
}

function anchor(label) {
  return label.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s+/g,'-')
}
function destination(url) {
  if (url==='http://localhost:8000/example.html?sample=grid') return '/assets/example.html?sample=grid'
  const match=/^(?:([A-Z_]+)\.md)?(?:#([\p{L}\p{N}_-]+))?$/u.exec(url)
  if (!match || !url || (match[1] && !Object.hasOwn(manuals,match[1]))) return null
  return (match[1]?'/'+manuals[match[1]][0]:'')+(match[2]?'#'+match[2]:'')
}

// Only the constructs found in the five SDK guides are supported. Escape all
// source text, including HTML examples. Never copy arbitrary HTML or link URLs.
function inline(text) {
  let out='',start=0
  for (const match of text.matchAll(/`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g)) {
    out+=escape(text.slice(start,match.index))
    const [raw,code,bold,label,url]=match
    if (code) out+='<code>'+escape(code)+'</code>'
    else if (bold) out+='<strong>'+escape(bold)+'</strong>'
    else {
      const path=destination(url)
      out+=path?link(path,label):escape(raw)
    }
    start=match.index+raw.length
  }
  return out+escape(text.slice(start))
}

function render(markdown) {
  const rows=markdown.replace(/\r\n/g,'\n').trim().split('\n')
  const title=rows.shift().replace(/^# /,'')
  const toc=[],html=[]
  let i=0
  while (i<rows.length) {
    const row=rows[i++]
    if (!row.trim()) continue
    if (row.startsWith('```')) {
      const code=[]
      while (i<rows.length && rows[i]!=='```') code.push(rows[i++])
      if (i===rows.length) throw Error('Unclosed code block in '+title)
      i++
      html.push(snippet(code.join('\n')))
    } else if (/^#{2,3} /.test(row)) {
      const label=row.replace(/^#+ /,''),id=anchor(label),level=row.startsWith('### ')?3:2
      if (!id || toc.some(h=>h.id===id)) throw Error('Invalid heading in '+title+' '+label)
      toc.push({label,id,level})
      html.push(`<h${level} id="${id}">${inline(label)}</h${level}>`)
    } else if (row.startsWith('|') && /^\|\s*:?-+/.test(rows[i])) {
      const cells=r=>r.slice(1,-1).split('|').map(x=>x.trim())
      const headings=cells(row)
      i++
      html.push('<div class="manual-table" tabindex="0"><table><thead><tr>'+
        headings.map(s=>'<th scope="col">'+inline(s)+'</th>').join('')+'</tr></thead><tbody>')
      while (rows[i]?.startsWith('|')) {
        const data=cells(rows[i++])
        if (data.length!==headings.length) throw Error('Malformed SDK table in '+title)
        html.push('<tr>'+data.map(s=>'<td>'+inline(s)+'</td>').join('')+'</tr>')
      }
      html.push('</tbody></table></div>')
    } else if (row.startsWith('- ')) {
      const items=[row]
      while (rows[i]?.startsWith('- ')) items.push(rows[i++])
      html.push('<ul>'+items.map(r=>'<li>'+inline(r.slice(2))+'</li>').join('')+'</ul>')
    } else if (!row.startsWith('[快速上手](') && !row.startsWith('[API 手册](')) {
      html.push('<p>'+inline(row)+'</p>')
    }
  }
  return {title,toc,html:html.join('\n')}
}

function page(name,markdown,{info,suffix}) {
  const [dir,zh,en]=manuals[name]
  const {title,toc,html}=render(markdown)
  const switcher=Object.values(manuals).map(([path,z,e])=>
    link('/'+path,z,e,path===dir?'current':'')).join('')
  return `<main class="wrap manual">
    <div class="manual-trail">${link('/docs/','← 文档','← Documentation','accent')}<small>SDK ${escape(info.tag)}</small>
      ${link('/docs/public/'+name+'.md','原文 Markdown ↗','Markdown ↗','accent')}</div>
    <div class="manual-tabs">${switcher}</div>
    <div class="manual-columns">
      <aside>
        <h2>${t('本页目录','On this page')}</h2>
        <div class="manual-search" hidden>
          <label>${t('查找本页内容','Search this page')}<input type="search" placeholder="API · flyTo" autocomplete="off"></label>
          <button id="manual-toggle" type="button" aria-expanded="false" aria-controls="manual-sections">
            <span>${t('目录','Contents')}</span><span>${t('收起','Close')}</span>
          </button>
          <div role="status"></div>
        </div>
        <div id="manual-sections" class="manual-toc">${toc.map(h=>link('#'+h.id,h.label,null,'level-'+h.level)).join('')}</div>
      </aside>
      <article lang="zh-CN">
        <small>${t(zh,en+' · Chinese edition')}</small>
        <h1>${escape(title)}</h1>
        ${html}
        <div class="resource-bar">${link('/docs/quickstart/','接入教程','Integration guide')}
          ${link('/showcase/','应用案例','Showcase')}${link('/downloads/','下载中心','Downloads')}</div>
      </article>
    </div>
    <script defer src="/manual.js?rev=${suffix}"></script>
  </main>`
}

module.exports={manuals,render,page}
