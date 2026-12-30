'use strict'

// Only the list of sights and the review area are specific to this case.
const {batch,safeJSON} = require('../../../../../tools/showcase/tianditu')
const controls = ['中天门','南天门','天街','十八盘','玉皇顶','关帝庙']
const counties = ['156370902','156370911']
const classes = ['180400','190401','260203']
// Names from the visitor map and official route descriptions that may be
// indexed as water, bridges, viewpoints or individual buildings.
const supplements = [
  '十八盘起点碑','天街牌坊','开山','龙门坊','快活三里','迎天坊','酌泉亭','虎山水库',
  '日观峰','北斗台','宋摩崖','梦仙龛','五岳独尊','后石坞','鲁班洞','探海石',
  '东御道','青阳堂','未央湖','汉阙','甘泉榭','启天亭','御道石屋','慈恩亭','东天门',
  '天外村','天地广场','龙潭水库','白龙池','黑龙潭','黄溪河水库','扇子崖','傲徕峰',
  '建岱桥','长寿桥','月亮洞','无极庙','五贤祠','洗心亭',
  '桃花峪','桃花源','钓鱼台','彩石溪','赤鳞溪','红雨川','龙湾','藏峰寺','后寨门',
  '一线泉','元宝石','天马池','螭霖鱼博物馆','赤鳞鱼博物馆','鹦鹉崖','二虎庙'
]

function plan(mode) {
  const area = {counties,bounds:[117,36.20,117.18,36.30]}
  if (mode==='category') return {...area,queries:counties.flatMap(specify=>
    classes.map(dataTypes=>({queryType:13,specify,dataTypes})))}
  if (mode==='names') return {...area,queries:supplements.map(keyWord=>
    ({queryType:12,specify:'156370900',keyWord}))}
  if (mode==='compare' || mode==='short') {
    const prefix = mode==='short'?'山东省泰安市':'山东省泰安市泰山风景名胜区'
    return {addresses:controls.map(name=>({name,keyWord:prefix+name}))}
  }
  throw Error('Invalid landmark mode')
}

async function collect(mode,token,request,wait) {
  return safeJSON(await batch(plan(mode),token,request,wait),token)
}
if (require.main===module) {
  if (process.argv[2]==='--plan') {
    console.log(Buffer.from(JSON.stringify(plan(process.argv[3]))).toString('base64url'))
  } else {
    collect(process.argv[2],process.env.TIANDITU_TOKEN).then(output=>console.log(output),()=>{
      console.error('Landmark request failed. Check the gateway and API configuration.')
      process.exitCode=1
    })
  }
}
module.exports={collect,plan}
