'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {query} = require('../apps/site/showcase/shared/kdtree')
const hebei = require('../apps/site/showcase/places/hebei.json')

const root = path.resolve(__dirname,'..')
const divisions = 'tools/showcase/divisions.py'
const kdtree = 'tools/showcase/kdtree.py'

function run(args, expectedError) {
  const result = spawnSync('python3',['-B',...args],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']})
  assert.ifError(result.error)
  if (expectedError) {
    assert.notEqual(result.status,0)
    assert.equal(result.stdout,'')
    assert.match(result.stderr,expectedError)
  } else assert.equal(result.status,0,result.stderr)
  return result.stdout
}

function directory(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(),'terra-showcase-data-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  return name=>path.join(folder,name)
}

test('division lookup prints one exact nine-digit GB or reports all matching paths',()=>{
  assert.equal(run([divisions,'河北省','秦皇岛市','山海关区']),'156130303\n')
  assert.equal(run([divisions,'绩溪县']),'156341824\n')
  assert.equal(run([divisions,'北京市','朝阳区']),'156110105\n')
  assert.equal(run([divisions,'北京市']),'156110000\n')
  assert.equal(run([divisions,'徐州市','鼓楼区']),'156320302\n')
  run([divisions,'鼓楼区'],/Ambiguous.*南京市.*156320106.*徐州市.*156320302.*福州市.*开封市/)
  run([divisions,'河北省','绩溪县'],/No matching/)
  run([divisions,'河北'],/No matching/)
})

test('shared Python functions read the bundled table and build trees without mutating input',()=>{
  run(['-c',[
    'from tools.showcase.divisions import WORKBOOK, divisions, lookup, read_sheet',
    'from tools.showcase.kdtree import indexed, spatial_index',
    'assert sum(1 for _ in divisions()) == 2897',
    'assert read_sheet(WORKBOOK, lookup("河北省"))["156130303"] == ("山海关区", "156130300", 2)',
    'points = [{"lonlat": "0,0"}, {"lonlat": "-10,1"}]',
    'assert spatial_index(points) == [1, 0]',
    'assert indexed({"points": points})["bounds"] == [-10, 0, 0, 1]',
    'assert points == [{"lonlat": "0,0"}, {"lonlat": "-10,1"}]',
    'assert indexed({"points": []}) == {"points": [], "bounds": None, "index": []}',
    'assert spatial_index([], "kind") == {}'
  ].join('\n')])
})

test('single and grouped POI indexes query the original rows, including edge ties',t=>{
  const file = directory(t)
  const points = Array.from({length:51},(_,i)=>({
    name:'点'+i,hotPointID:String(1000+i),countyCode:i%2?'156130303':'156130304',
    lonlat:(119.75+(i%5)*.01)+','+(40+((i*3)%4)*.01)
  }))
  points[0].lonlat = '119.75,40.00'
  points.push({name:'西南',lon:-180,lat:-90,countyCode:'156130304',hotPointID:'2'},
    {name:'东北',center:[180,90],countyCode:'156130303',hotPointID:'3'})
  const raw = JSON.stringify({source:'test',points})
  const input = file('input.json'), output = file('indexed.json')
  fs.writeFileSync(input,raw)
  const single = JSON.parse(run([kdtree,input]))
  run([kdtree,input,output,'--group-by','countyCode'])
  const grouped = JSON.parse(fs.readFileSync(output))
  assert.equal(fs.readFileSync(input,'utf8'),raw)
  assert.equal(grouped.source,'test')
  assert.deepEqual(single.points,grouped.points)
  assert.deepEqual(single.points[0],{...points[0],center:[119.75,40]})
  assert.deepEqual(single.points.map(p=>p.name),points.map(p=>p.name))
  assert.deepEqual(single.bounds,[-180,-90,180,90])
  assert.deepEqual(grouped.bounds,single.bounds)
  assert.deepEqual(Object.keys(grouped.index).sort(),['156130303','156130304'])
  const ids = rows=>rows.map(p=>p.hotPointID).sort()
  for (const [key,index] of [[null,single.index],...Object.entries(grouped.index)]) {
    const rows = single.points.filter(p=>!key || p.countyCode===key)
    for (const [w,s,e,n] of [single.bounds,[119.75,40,119.75,40],[0,0,1,1],
      ...rows.map(({center:[x,y]})=>[x-.01,y-.01,x,y])]) {
      const expected = rows.filter(({center:[x,y]})=>w<=x && x<=e && s<=y && y<=n)
      assert.deepEqual(ids(query(single.points,index,w,s,e,n)),ids(expected))
    }
  }
})

test('invalid POIs, missing group keys and existing destinations leave no partial outputs',t=>{
  const file = directory(t)
  const input = file('points.json'), output = file('new.json')
  for (const p of [null,{}, {lonlat:'bad'}, {lonlat:'nan,0'}, {lonlat:'1,2,3'},
    {center:[false,1]}, {center:[181,0]}, {lon:0,lat:-91}, {lonlat:'0,0',center:[0,1]}]) {
    fs.writeFileSync(input,JSON.stringify({points:[p]}))
    run([kdtree,input,output],/points\[0\]/)
    assert.equal(fs.existsSync(output),false)
  }
  const raw = JSON.stringify({points:[{center:[0,0]}]})
  fs.writeFileSync(input,raw)
  run([kdtree,input,output,'--group-by','category'],/category/)
  assert.equal(fs.existsSync(output),false)
  run([kdtree,input,input],/File exists/)
  assert.equal(fs.readFileSync(input,'utf8'),raw)
})

test('the province exporter still reproduces Hebei ordering, indexes and workbook counts',t=>{
  const file = directory(t), tools = 'apps/site/showcase/places/tools/'
  function district(point) {
    const [lng,lat] = point.center
    const children = hebei.places.filter(p=>p.pgb===point.gb).map(district)
    return {...point,center:{lng,lat},children}
  }
  const response = JSON.stringify({status:200,data:{district:[district(hebei.province)]}})
  const input = file('response.json')
  fs.writeFileSync(input,response)
  const args = [tools+'tianditu_places.py',tools+'xzqh2020-03.xlsx',input,file('reports'),'--site-data']
  run([...args,input],/overwrite input/)
  assert.equal(fs.readFileSync(input,'utf8'),response)
  run([...args,file('site.json')])
  const data = JSON.parse(fs.readFileSync(file('site.json')))
  assert.deepEqual({...data,source:hebei.source},hebei)
  const report = JSON.parse(fs.readFileSync(file('reports/156130000-comparison.json')))
  assert.deepEqual(report.excelCounts,{4:1,3:11,2:168})
  assert.equal(report.identicalCounties,163)
})

test('a case recipe replays local responses to an indexed address list without a token',async t=>{
  const {collect,csv}=require('../tools/showcase/collect')
  const folder=directory(t)
  const gb='156130303',point={hotPointID:'abc',name:'测试地名',lonlat:'119.72,40',countyCode:gb,address:'街道"1"号'}
  const plan={area:['河北省','秦皇岛市','山海关区'],queries:{first:['name',point.name],second:['category','180400']},
    selection:[{id:point.hotPointID,name:point.name,group:'关城'}]}
  function save(key,query) {
    fs.writeFileSync(folder(key+'.json'),JSON.stringify({sourceCRS:'EPSG:4490',points:[point],
      queries:[{specify:gb,total:1,received:1,kept:1,...query}]}))
  }
  save('first',{queryType:12,keyWord:point.name})
  save('second',{queryType:13,dataTypes:'180400'})
  assert.deepEqual(await collect(plan,folder('run'),'--replay',folder('')),{gb,received:2,unique:1,selected:1})
  const {points,index,bounds}=JSON.parse(fs.readFileSync(folder('run/indexed.json')))
  assert.deepEqual(query(points,index,...bounds),[{...point,group:'关城',center:[119.72,40]}])
  assert.match(fs.readFileSync(folder('run/addresses.csv'),'utf8'),/"街道""1""号"/)
  assert.throws(()=>csv([{...points[0],address:'=1+1'}]),/formula/)
  await assert.rejects(collect(plan,folder('run'),'--replay',folder('')),/EEXIST/)
  const stale={...plan,selection:[{id:'abc',name:'另一个名称'}]}
  await assert.rejects(collect(stale,folder('stale'),'--replay',folder('')),/selected POI/)
  save('second',{queryType:13,dataTypes:'180400',specify:'156130302'})
  await assert.rejects(collect(plan,folder('wrong'),'--replay',folder('')),/Mismatched/)
  assert(!fs.existsSync(folder('wrong/indexed.json')))
})

test('the same indexer accepts both county-only responses and deeper V2 trees',t=>{
  const dir=directory(t), input=dir('admin.json')
  const county={name:'山海关区',gb:'156130303',pgb:'156130300',level:2,center:{lng:119.77,lat:39.98}}
  function index(record,error) {
    fs.writeFileSync(input,JSON.stringify({status:200,data:{district:[record]}}))
    const out=run([kdtree,input,'--group-by','level'],error)
    if (!error) return JSON.parse(out)
  }
  assert.deepEqual(index(county).index,{'2':[0]})
  const town={...county,name:'示例镇',gb:'156130303001',pgb:county.gb,level:1}
  const data=index({...county,children:[town]})
  assert.deepEqual(query(data.points,data.index[1],...data.bounds).map(p=>p.name),['示例镇'])
  index({...county,children:[{...town,pgb:'156130304'}]},/administrative record/)
  index({...county,boundary:[]},/administrative record/)
})
