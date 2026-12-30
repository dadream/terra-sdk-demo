'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {createContext,runInContext} = require('node:vm')
const data = require('../apps/site/showcase/places/hebei.json')
const tree = require('../apps/site/showcase/shared/kdtree')
const {query} = require('../apps/site/showcase/places/spatial')

test('Hebei preserves the Tianditu snapshot, only city and county centers', () => {
  assert.equal(data.sourceCRS, 'EPSG:4490')
  assert.equal(data.province.gb, '156130000')
  assert.deepEqual(data.source.parameters, {keyword:'156130000',childLevel:2,extensions:false})
  assert.doesNotMatch(JSON.stringify(data), /boundary|tk=|token/i)
  assert.equal(data.index[3].length, 11)
  assert.equal(data.index[2].length, 167)
  const byId = new Map(data.places.map(p=>[p.gb,p]))
  assert.equal(byId.size, 178)
  assert.deepEqual(byId.get('156130123').center, [114.565135,38.145693])
  for (const p of data.places) {
    if (p.level === 3) assert.equal(p.pgb, data.province.gb)
    else assert.equal(byId.get(p.pgb).level, 3)
  }
})

test('a single tree handles custom coordinates and equal split values on both branches', () => {
  const rows = [[0,0],[2,1],[0,-1],[-2,0],[0,0],[0,1],[-2,1]].map(([lon,lat])=>({lon,lat}))
  const ids = [3,0,6,2,4,5,1]
  const coordinates = p=>[p.lon,p.lat]
  const hits = tree.query(rows,ids,0,0,0,0,coordinates)
  assert.equal(hits.length,2)
  assert.equal(hits[0],rows[0])
  assert.equal(hits[1],rows[4])
  assert.deepEqual(tree.query(rows,ids,-2,-1,2,1,coordinates),[2,0,3,6,5,4,1].map(i=>rows[i]))
  assert.deepEqual(tree.query(rows,[],-2,-1,2,1,coordinates),[])
})

test('classic browser scripts and Node return the same original records in median order', () => {
  const browser = createContext({})
  browser.window = browser
  for (const script of ['shared/kdtree','places/spatial'])
    runInContext(readFileSync(require.resolve('../apps/site/showcase/'+script),'utf8'),browser)
  const places = runInContext('PlaceIndex',browser)
  const bounds = [-180,-90,180,90]
  for (const level of [2,3]) {
    const ids = data.index[level]
    const expected = tree.query(data.places,ids,...bounds)
    assert.equal(expected[0],data.places[ids[Math.floor(ids.length/2)]])
    assert.deepEqual(Array.from(browser.ShowcaseKdTree.query(data.places,ids,...bounds)),expected)
    assert.deepEqual(Array.from(places.query(data,level,...bounds)),expected)
  }
})

test('k-d queries match a full scan, including edges, point windows and empty regions', () => {
  const windows = [[-180,-90,180,90],[0,0,1,1]]
  for (const {center:[x,y]} of data.places)
    windows.push([x,y,x,y], [x-.1,y-.2,x,y], [x,y,x+1,y+1])
  for (const level of [2,3]) for (const [w,s,e,n] of windows) {
    const ids = points => points.map(p=>p.gb).sort()
    assert.deepEqual(ids(query(data,level,w,s,e,n)),ids(data.places.filter(({level:l,center:[x,y]})=>
      l===level && w<=x && x<=e && s<=y && y<=n)))
  }
})

test('city and county trees prune distant places before screen projection', () => {
  const {candidates} = require('../apps/site/showcase/places/spatial')
  const view = {target:{longitudeDegrees:114.565135,latitudeDegrees:38.145693},rangeMeters:32000,tiltDegrees:15}
  const local = candidates(data,view,1.6,true)
  assert(local.length<20)
  assert(local.some(p=>p.name==='正定县'))
  assert(candidates(data,view,1.6,false).every(p=>p.level===3))
  assert.equal(candidates(data,{...view,tiltDegrees:85},1.6,true).length,178)
  assert.equal(candidates(data,{...view,target:{longitudeDegrees:5,latitudeDegrees:3}},1.6,true).length,0)
})

test('pins project the rendered height and keep it while the terrain updates', () => {
  const {project} = require('../apps/site/showcase/places/spatial')
  const point = data.places.find(p=>p.gb==='156130709')
  const heights = new Map()
  let tilt = 0, heightMeters = 1248, visible = true, samples = 0
  const viewer = {
    project([lon,lat,z=0]) {
      assert.deepEqual([lon,lat],point.center)
      return {visible,x:300,y:200-z*tilt}
    },
    sampleRenderedSurface(center) {
      assert.equal(center,point.center)
      ++samples
      return {heightMeters}
    }
  }
  assert.equal(project(viewer,point,heights).y,200)
  tilt = .05
  heightMeters = null
  assert.equal(project(viewer,point,heights).y,200-1248*tilt)
  heightMeters = 1250
  assert.equal(project(viewer,point,heights).y,200-1250*tilt)
  visible = false
  assert.equal(project(viewer,point,heights),undefined)
  assert.equal(samples,3)
  assert.deepEqual(point.center,[115.276165,40.972906])
})

test('the SDK owns altitude and the trajectory between destinations', () => {
  const {destination} = require('../apps/site/showcase/places/spatial')
  const point = data.places.find(p=>p.gb==='156130709')
  let rangeMeters = 1530000, visible = true
  const viewer = {camera:{getView:()=>({rangeMeters})},project:()=>({visible})}
  const zoom = destination(viewer,point)
  assert.deepEqual(zoom.coordinate,point.center)
  assert.deepEqual(zoom.options,{rangeMeters:18000,headingDegrees:0,tiltDegrees:15,altitudeMode:'surface',surfaceTimeoutMs:700,
    path:'direct',durationMs:3200})
  visible = false
  assert.equal(destination(viewer,point).options.path,'auto')
  visible = true
  rangeMeters = 18000
  for (const place of data.places) {
    const {coordinate,options} = destination(viewer,place)
    assert.deepEqual(coordinate,place.center)
    assert.equal(options.altitudeMode,'surface')
    assert.equal(options.surfaceTimeoutMs,700)
    assert.equal(options.path,'auto')
    assert.equal(options.nearDistanceMeters,20000)
    assert.equal(options.durationMs,undefined)
    assert.equal(options.rangeMeters,place.level===3 ? 76000 : place.name.endsWith('区') ? 18000 : 32000)
  }
})

test('the offline Tianditu tool requests one province without boundaries or token in output', async () => {
  const {fetchProvince} = require('../apps/site/showcase/places/tools/fetch_tianditu_province')
  const token = 'fixture-token'
  let calls = 0
  const response = await fetchProvince(data.province.gb,token,async (url,options)=>{
    ++calls
    assert.equal(url.origin+url.pathname,data.source.endpoint)
    assert.equal(url.searchParams.get('childLevel'),'2')
    assert.equal(url.searchParams.get('extensions'),'false')
    assert.equal(url.searchParams.get('tk'),token)
    assert.equal(options.redirect,'error')
    const root = {...data.province,center:{lng:116,lat:39},children:[]}
    return {ok:true,json:async()=>({status:200,data:{district:[root]}})}
  })
  assert.equal(calls,1)
  assert.equal(JSON.parse(response).data.district[0].gb,data.province.gb)
  assert(!response.includes(token))
})
