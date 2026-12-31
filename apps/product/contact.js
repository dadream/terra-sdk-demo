'use strict'

const {escape,t,link,sdk,builder}=require('./ui')
const {cases}=require('./showcase_data')

const email='mebanche@qq.com'
const topics=[
  {id:'exhibit',name:['文旅与展陈','Tourism & exhibits'],example:'taishan',
    lead:['选一条路线或一个讲解点，看看怎样在手机或展厅大屏上演示。','Pick a route or a landmark to explore on a phone or an exhibition display.'],
    prompt:['地点和希望讲清的内容','location and story to tell']},
  {id:'integration',name:['GIS 接入与部署','GIS integration'],example:'dem-study',
    lead:['从一块样区开始，评估高程、影像和现有系统如何接入。','Start with a sample area and review how elevation and imagery fit your existing system.'],
    prompt:['现有系统、样区与数据格式','existing system, sample area and data formats']},
  {id:'race',name:['山地赛事','Mountain races'],example:'cycling',
    lead:['选一个组别，把关键爬坡、补给点和赛道高差讲给选手听。','Choose a course and show riders its climbs, aid stations and elevation changes.'],
    prompt:['赛事日期、组别和赛道难点','event date, category and key sections']},
  {id:'education',name:['研学与内容共创','Education & media'],example:'skyline',
    lead:['从一个地理问题出发，用多个角度和剖面做一次互动讲解。','Start with a geography question, then explore it through viewpoints and terrain profiles.'],
    prompt:['希望观众理解的问题','question for the audience']}
]

function contact({suffix}) {
  const examples=cases.map(({id,title,group})=>{
    const topic=group==='terrain'?'integration':['cycling','gpx'].includes(id)?'race':
      ['skyline','gorge','places'].includes(id)?'education':'exhibit'
    return {id,title,topic,cover:'/assets/showcase/'+id+'.svg?rev='+suffix}
  })
  return `<main class="wrap contact-page" data-examples="${escape(JSON.stringify(examples))}">
    <div class="contact-intro">
      <small>TERRA &nbsp; / &nbsp; ${t('联系作者','CONTACT')}</small>
      <h1>${t('想把自己的路线做成互动地图？','Have a route you want to map?')}</h1>
      <p>${t('我是 Terra 的作者。我可以帮你把路线、地形或讲解内容做成能在手机、电脑和展厅大屏上操作的三维地图。',
        'I build Terra. I can help you turn a route, terrain dataset or story into an interactive 3D map for phones, computers and exhibition screens.')}</p>
      <div class="contact-address">
        <a id="contact-email" href="mailto:${email}">${email}</a>
        <button type="button" id="copy-email" hidden>${t('复制邮箱','Copy email')}</button>
      </div>
      <div id="email-status" role="status"></div>
      <div id="services" role="group" aria-label="合作方向 / Project type" hidden>
        ${topics.map(({id,name,example,lead,prompt})=>`<button type="button" data-topic="${id}" data-example="${example}"
          data-lead="${escape(JSON.stringify(lead))}" data-prompt="${escape(JSON.stringify(prompt))}">${t(...name)}</button>`).join('')}
      </div>
      <p id="offer" aria-live="polite"></p>
      <a id="reference" target="_blank" rel="noopener noreferrer" hidden><img alt="" width="118" height="59"><span></span></a>
    </div>
    <div id="brief">
      <h2>${t('约 20 分钟聊聊项目','Plan a 20-minute call')}</h2>
      <p>${t('写一句需求就可以，时间通过邮件确认。首次联系请勿附上私人轨迹或受限资料。',
        'A sentence about your project is enough. We’ll agree on a time by email. Please leave out private tracks and restricted data.')}</p>
      <div id="contact-draft" hidden>
        <label for="draft">${t('沟通提纲','Email outline')}</label>
        <textarea id="draft" readonly rows="7" spellcheck="false"></textarea>
      </div>
      <div class="contact-actions">
        ${link('mailto:'+email,'写邮件 ↗','Write email ↗','solid')}
        <button type="button" id="copy" hidden>${t('复制提纲','Copy outline')}</button>
      </div>
      <div id="result" role="status"></div>
      <p class="contact-help">${t('公开技术问题可发到','For public technical questions, use')} GitHub Issues ·
        ${link(sdk+'/issues','SDK ↗')} · ${link(builder+'/issues','Builder ↗')}</p>
    </div>
  </main>`
}

module.exports={contact,email}
