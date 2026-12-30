'use strict'

// GIS import uses the original longitude and latitude. Trail references are
// independent for each GPX, including where several paths join at the summit.
const fs = require('node:fs')
const marks = require('../landmarks')
const trails = require('../trails')

function table(file,gpx) {
  const routes = trails.load(gpx)
  const headers = ['景点','浏览分区','类别','经度','纬度','GLO-90参考高程_m','坐标系',
    ...routes.flatMap(({id})=>[marks.zones[id][0]+'线直距_m',marks.zones[id][0]+'线最近点里程_km']),
    '英文标注','天地图hotPointID','坐标来源','获取日期','景点介绍','英文介绍','介绍参考资料']
  const rows = marks.load(file).map(p=>{
    const refs = routes.flatMap(({data})=>{
      const {s,distance} = marks.nearest(p,data.parts[0].vertices)
      return [Math.round(distance),(s/1000).toFixed(3)]
    })
    return [p.name,marks.zones[p.zone][0],marks.kinds[p.kind][0],p.lon,p.lat,p.h,file.crs,
      ...refs,p.en,p.id,'天地图地名搜索 V2',file.acquired,...p.intro,p.reference || '本批点位相对位置']
  })
  function field(value) {
    const text = String(value)
    if (/^\s*[=+@-]/.test(text)) throw Error('Unexpected spreadsheet formula')
    return /[",\r\n]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text
  }
  return '\uFEFF'+[headers,...rows].map(row=>row.map(field).join(',')+'\r\n').join('')
}
if (require.main===module) {
  const [source,output] = process.argv.slice(2)
  fs.writeFileSync(output,table(JSON.parse(fs.readFileSync(source)),require('../trails.json')),{flag:'wx'})
}
module.exports = {table}
