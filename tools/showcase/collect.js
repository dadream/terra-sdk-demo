'use strict'

// Batch preparation only. An explicit mode distinguishes a network refresh
// from replaying existing, filtered responses without access to the gateway.
const fs = require('node:fs')
const path = require('node:path')
const {python,lookup,gateway} = require('./common')
const tdt = require('./tianditu')
const read = file=>JSON.parse(fs.readFileSync(file,'utf8'))
const write = (file,data)=>fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n',{flag:'wx'})

function validate([mode,...args],data) {
  if (mode==='admin') {
    if (data.status!==200 || data.data?.district?.[0]?.gb!==args[0]) throw Error('Wrong administrative root')
  } else if (mode==='geocode') {
    if (data.keyWord!==args[0] || String(data.status)!=='0') throw Error('Wrong address')
  } else {
    const view=mode==='view'
    const [code,...terms]=args
    const expected=view?[terms[1]]:terms
    if (!Array.isArray(data.points) || !Array.isArray(data.queries) || data.queries.length!==expected.length ||
        data.sourceCRS!=='EPSG:4490' || data.queries.some((q,i)=>
          !Number.isInteger(q.total) || q.total<0 || q.received!==q.total ||
          !Number.isInteger(q.kept) || q.kept<0 || q.kept>q.received ||
          (view ? q.queryType!==2 || q.mapBound!==code.split(',').map(Number).join(',') || q.level!==Number(terms[0]) || q.keyWord!==expected[i] :
            q.specify!==code || (mode==='name'?q.queryType!==12 || q.keyWord!==expected[i]:
              q.queryType!==13 || q.dataTypes!==expected[i])))) throw Error('Mismatched or incomplete POI response')
  }
}

function csv(points) {
  function cell(value) {
    const s=String(value??'')
    if (typeof value==='string' && /^\s*[=+@-]/.test(s)) throw Error('Unexpected formula in address table')
    return '"'+s.replaceAll('"','""')+'"'
  }
  const rows=[['分组','天地图原名','省','市','区县','原始地址','经度','纬度','类别','点位ID']]
  for (const p of points) rows.push([p.group,p.name,p.province,p.city,p.county,p.address,...p.center,p.typeName,p.hotPointID])
  return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n'
}

async function collect(plan,dir,mode,prior) {
  if (!['--gateway','--local','--replay'].includes(mode) || (mode==='--replay')!==!!prior ||
      !Array.isArray(plan.area) || !plan.area.length || !plan.area.every(n=>typeof n==='string') ||
      !Object.keys(plan.queries||{}).length) throw Error('Invalid collection mode or plan')
  const gb=lookup(plan.area)
  fs.mkdirSync(dir)
  const queries=[],candidates=[]
  for (const [key,command] of Object.entries(plan.queries)) {
    if (!/^[a-z][a-z0-9_-]*$/.test(key) || ['points','indexed'].includes(key) || !Array.isArray(command) || !command.every(a=>typeof a==='string') ||
        !['admin','category','name','view','geocode'].includes(command[0])) throw Error('Invalid query entry')
    const [kind,...args]=command
    const params=['view','geocode'].includes(kind)?command:[kind,gb,...args]
    const file=key+'.json'
    const data=prior?read(path.join(prior,file)):mode==='--gateway'?gateway('tianditu',params):
      await tdt.run(params,process.env.TIANDITU_TOKEN)
    validate(params,data)
    if (!prior) write(path.join(dir,file),data)
    if (!data.points) continue
    queries.push(...data.queries)
    for (const p of data.points) {
      if (gb.endsWith('00') || gb===p.countyCode) candidates.push(p)
    }
  }
  const ids=tdt.byId(candidates)
  const points=plan.selection?plan.selection.map(({id,name,group})=>{
    const p=ids.get(id)
    if (!p || p.name!==name) throw Error('Check selected POI '+name)
    return {...p,group}
  }):[...ids.values()]
  if (new Set(points.map(p=>p.hotPointID)).size!==points.length) throw Error('Duplicate selection')
  const counts={received:queries.reduce((n,q)=>n+q.received,0),unique:ids.size,selected:points.length}
  const input=path.join(dir,'points.json'),output=path.join(dir,'indexed.json')
  write(input,{source:'国家地理信息公共服务平台·天地图地名搜索 V2',sourceCRS:'EPSG:4490',gb,queries,counts,points})
  python('kdtree.py',input,output)
  fs.writeFileSync(path.join(dir,'addresses.csv'),csv(read(output).points),{flag:'wx'})
  return {gb,...counts}
}

if (require.main===module) {
  const [recipe,dir,mode,prior]=process.argv.slice(2)
  if (!recipe || !dir || !mode) {
    console.error('Usage: node collect.js PLAN.json NEW_DIR (--gateway | --local | --replay BATCH_DIR)')
    process.exitCode=1
  } else collect(read(recipe),dir,mode,prior).then(result=>console.log(JSON.stringify(result)),err=>{
    console.error(err.message)
    process.exitCode=1
  })
}
module.exports={collect,csv}
