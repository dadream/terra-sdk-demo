'use strict'

// Compare to the *existing* route markers. Snapping each new POI to the
// nearest stretch of trail would hide along-track errors and branch mistakes.
const fs = require('node:fs')
const {byId: poiIndex} = require('../../../../../tools/showcase/tianditu')
const path = require('node:path')
const {load} = require('../trails')

// A name can refer to a different feature than the GPX marker. Only two
// individual gates identify the same object on both sides of this comparison.
const checks = [
  ['hongmen','关帝庙','关帝庙附近起步点','起步位置与庙宇代表点不同'],
  ['zhongtianmen','中天门','中天门'],
  ['kaishan','十八盘','十八盘起点碑附近','区间与起点碑不同'],
  ['nantianmen','南天门','南天门'],
  ['tianjie','天街','天街牌坊附近','街道与牌坊不同'],
  ['yuhuangding','玉皇顶','玉皇顶步行终点','步行终点与峰顶代表点不同']
]
const round = x=>Math.sign(x)*Math.round(Math.abs(x)*100)/100
const radians = Math.PI/180
function number(x) {
  if (typeof x==='string' && x.trim()) x = Number(x)
  if (!Number.isFinite(x)) throw Error('Invalid landmark coordinate')
  return x
}

// Local tangent approximation using WGS84 radii at the mean latitude.
function measure([x,y],lon,lat) {
  lon = number(lon)
  lat = number(lat)
  if (Math.abs(lon)>180 || Math.abs(lat)>90) throw Error('Invalid landmark coordinate')
  const phi = (lat+y)/2*radians, e2 = 0.0066943799901413165
  const w = 1-e2*Math.sin(phi)**2, n = 6378137/Math.sqrt(w)
  const east = (lon-x)*radians*n*Math.cos(phi)
  const north = (lat-y)*radians*n*(1-e2)/w
  return {coordinate:[lon,lat],eastM:east,northM:north,distanceM:Math.hypot(east,north)}
}

function median(values) {
  const sorted = values.toSorted((a,b)=>a-b), i = Math.floor(sorted.length/2)
  return sorted.length%2 ? sorted[i] : (sorted[i-1]+sorted[i])/2
}

function summary(values) {
  return values.length ? {count:values.length,medianM:round(median(values)),maxM:round(Math.max(...values))} : {count:0}
}

// Screening rules for this showcase, not a survey accuracy specification.
// One observation per independent landmark. Never merge the three services
// or count the common Red Gate / East Imperial segment more than once.
function assess(controls,extent) {
  const groups = new Set(controls.map(p=>p.group))
  if (groups.size!==controls.length || groups.has(undefined)) throw Error('Repeated or missing control group')
  const policy = {minGroups:4,minSpanFraction:0.5,minBiasM:20,maxMedianRatio:0.5}
  const failures = []
  if (groups.size<policy.minGroups) failures.push('insufficient-independent-groups')
  const span = [0,1].map(axis=>{
    const values = controls.map(p=>p.reference[axis])
    return values.length ? (Math.max(...values)-Math.min(...values))/(extent[axis+2]-extent[axis]) : 0
  })
  if (span.some(f=>f<policy.minSpanFraction)) failures.push('limited-spatial-coverage')
  const bias = sample=>[median(sample.map(p=>p.eastM)),median(sample.map(p=>p.northM))]
  const [east,north] = controls.length ? bias(controls) : [0,0]
  if (Math.hypot(east,north)<policy.minBiasM) failures.push('no-material-bias')
  const before = summary(controls.map(p=>Math.hypot(p.eastM,p.northM)))
  const leaveOneOut = controls.length<2 ? [] : controls.map(p=>{
    const [x,y] = bias(controls.filter(q=>q.group!==p.group))
    return {group:p.group,residualM:Math.hypot(p.eastM-x,p.northM-y)}
  })
  const after = summary(leaveOneOut.map(p=>p.residualM))
  if (after.count && (after.medianM>before.medianM*policy.maxMedianRatio || after.maxM>before.maxM))
    failures.push('inconsistent-held-out-errors')
  return {policy,groups:[...groups],extent,spanFraction:span.map(round),
    medianOffsetM:controls.length ? {east:round(east),north:round(north)} : null,
    before,leaveOneOut:leaveOneOut.map(({group,residualM})=>({group,residualM:round(residualM)})),
    after,failures,applied:false,
    recommendation:failures.length ? 'retain-original' : 'review-translation',
    proposedShiftM:failures.length ? null : {east:round(-east),north:round(-north)}}
}

function audit({category,compare,short},file=require('../trails.json')) {
  const {data,trail} = load(file).find(route=>route.id==='hongmen')
  const points = file.routes.flatMap(r=>r.points)
  const xs = points.map(p=>p[0]), ys = points.map(p=>p[1])
  const extent = [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]
  if (category.some(page=>page.status!==1000)) throw Error('Unsuccessful landmark search')
  const pois = poiIndex(category.flatMap(page=>page.points))
  const controls = []
  const rows = checks.map(([id,name,marker,reason])=>{
    const {s} = data.stations.find(p=>p.id===id)
    const reference = trail.at(s).coordinate
    const matches = [...pois.values()].filter(p=>p.name===name && p.countyCode==='156370902')
    const category = matches.map(({hotPointID,typeCode,typeName,lonlat})=>{
      const pair = lonlat.split(',')
      if (pair.length!==2) throw Error('Invalid landmark coordinate')
      return {hotPointID,typeCode,typeName,...measure(reference,...pair)}
    })
    const exclusion = reason || (matches.length!==1 ? '同名匹配缺失或不唯一' :
      matches[0].typeCode!=='180400' ? '类别与门楼景点不一致' : null)
    if (!exclusion) controls.push({group:id,reference,...category[0]})
    function address(batch) {
      const hits = batch.filter(p=>p.name===name)
      if (hits.length!==1) throw Error('Expected one geocoder response for '+name)
      const {status,keyWord,score,level,lon,lat} = hits[0]
      if (String(status)!=='0') return {status,keyWord}
      const coincident = batch.filter(p=>p.name!==name && String(p.status)==='0' &&
        Number(p.lon)===Number(lon) && Number(p.lat)===Number(lat)).map(p=>p.name)
      return {status,keyWord,score,level,coincident,...measure(reference,lon,lat)}
    }
    return {id,name,marker,reference,chainageM:round(s),category,compare:address(compare),short:address(short),
      categoryEligible:!exclusion,exclusion}
  })
  const distances = list=>summary(list.map(p=>p.distanceM).filter(Number.isFinite))
  const report = {schema:'terra.taishan-landmark-audit.v1',route:'hongmen',
    method:'天地图 EPSG:4490 与 GPX EPSG:4326 近似对照。经度在前，局部椭球米制偏移为查询值减路线站点，东、北为正。',
    scope:'仅分类搜索中同一实体的独立点参与平移评估。两组地址编码仅供对照。站点为推断位置，不能据此确定测量精度。',
    rows,summary:{category:distances(rows.filter(p=>p.category.length===1).map(p=>p.category[0])),
      compare:distances(rows.map(p=>p.compare)),short:distances(rows.map(p=>p.short))},
    translation:assess(controls,extent)}
  for (const row of rows) {
    for (const result of [...row.category,row.compare,row.short]) {
      if (result.coordinate) for (const field of ['eastM','northM','distanceM']) result[field] = round(result[field])
    }
  }
  return report
}

function run(directory) {
  const read = name=>JSON.parse(fs.readFileSync(path.join(directory,name+'.json'),'utf8'))
  return audit({category:read('category'),compare:read('compare'),short:read('short')})
}

if (require.main===module) {
  if (process.argv.length!==4) throw Error('Usage: node audit_landmarks.js <batch> <output.json>')
  fs.writeFileSync(process.argv[3],JSON.stringify(run(process.argv[2]),null,2)+'\n',{flag:'wx'})
}
module.exports = {audit,assess,run}
