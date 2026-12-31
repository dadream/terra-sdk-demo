'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {runInNewContext} = require('node:vm')
const {create,fromGPX} = require('../apps/site/showcase/taishan/route')
const fixture = require('./fixtures/taishan.json')
const trails = require('../apps/site/showcase/taishan/trails.json')
const {coverageGate,load,redGateView,returnRange} = require('../apps/site/showcase/taishan/trails')

test('the Red Gate skyline frames the GPX trail with room for summit, route switcher and credits',()=>{
  const {trail} = load(trails)[0]
  // Canvas sizes include the compact row, open chart and landscape split.
  for (const [width,height,offset=-29] of [[1360,628,75],[844,334],[390,788],[360,584],
    [320,512],[320,352],[314,320],[320,840],[515,390]]) {
    const view = redGateView(trail,width,height,offset)
    const {target,rangeMeters,headingDegrees,tiltDegrees} = view
    assert.ok(tiltDegrees>80 && tiltDegrees<90 && headingDegrees<0 && headingDegrees>-25)
    const yaw = headingDegrees*Math.PI/180, tilt = tiltDegrees*Math.PI/180
    const points = trails.routes[0].points.map(([x,y,z])=>{
      const east = (x-target.longitudeDegrees)*89900, north = (y-target.latitudeDegrees)*111195
      const along = east*Math.sin(yaw)+north*Math.cos(yaw), up = z-target.heightMeters
      const depth = rangeMeters+along*Math.sin(tilt)-up*Math.cos(tilt)
      const scale = height/(2*Math.tan(Math.PI/12)*depth)
      return [width/2+scale*(east*Math.cos(yaw)-north*Math.sin(yaw)),
        height/2-scale*(along*Math.cos(tilt)+up*Math.sin(tilt))]
    })
    assert.ok(points.every(([x,y])=>x>20 && x<width-58 && y>40 && y<height-40),width+'x'+height)
    if (width<560) assert.ok(points.at(-1)[1]>=149)
  }
})

test('replay pulls back from a distant summit but goes directly from a nearby camera',()=>{
  const start = [117.1224,36.2087,228]
  const summit = {rangeMeters:3600,target:{longitudeDegrees:117.1031,latitudeDegrees:36.257,heightMeters:1504}}
  const range = returnRange(summit,start,1.6)
  assert.ok(range>19000 && range<22000)
  assert.equal(returnRange(summit,start,.5),range*2)
  assert.equal(returnRange({...summit,rangeMeters:range},start,1.6),null)
  assert.equal(returnRange(summit,[117.103,36.256,1490],1.6),null)
})

test('newly displayed terrain keeps a moving camera running even without an exact view match',()=>{
  const check = coverageGate(3600,.5)
  const frame = presented=>({coverage:{current:false,available:true},revisions:{presented}})
  const start = {...frame(5),coverage:{current:true,available:true},settled:true}
  assert.equal(check(start,0,0),'move')
  for (let i=1;i<=40;i++) assert.equal(check(frame(5+i),300*i,1800*i),'move')
  // New requests and prepared views alone cannot extend the last visible surface.
  const stale = {...frame(45),revisions:{desired:52,prepared:51,presented:45}}
  assert.equal(check(stale,12400,74400),'move')
  assert.equal(check(stale,12440,74640),'wait')
})

test('require a current local surface to start and to recover from lost coverage',()=>{
  for (const [presented,available] of [[-1,true],[null,true],[undefined,true],[8,false]]) {
    const check = coverageGate(3600,1.6)
    const lost = {coverage:{current:true,available},revisions:{presented},ready:true}
    const valid = {coverage:{current:true,available:true},revisions:{presented:6},ready:true}
    assert.equal(check(lost,0,0),'wait')
    assert.equal(check(valid,0,30),'move')
    assert.equal(check(lost,10,90),'wait')
    assert.equal(check({...valid,coverage:{current:false,available:true}},10,220),'wait')
    assert.equal(check(valid,10,230),'move')
  }
})

test('moving views reuse a confirmed surface only within a bounded distance',()=>{
  const check = coverageGate(3600,1.6)
  const moving = {coverage:{current:false,available:true},revisions:{presented:5}}
  const located = {...moving,coverage:{current:true,available:true}}
  assert.equal(check(moving,2000,0),'wait')
  assert.equal(check(located,2000,60),'wait')
  assert.equal(check(located,2000,105),'move')
  assert.equal(check(moving,2700,6000),'move')
  assert.equal(check(moving,2900,7000),'wait')
  assert.equal(check(moving,2900,7150),'wait')
  assert.equal(check(located,2900,7190),'move')
  assert.equal(check(moving,3500,9900),'move')
  assert.equal(check({...moving,revisions:{presented:-1}},3510,9910),'wait')
  assert.equal(check({...located,ready:true},3510,9920),'move')
})

test('portrait playback refreshes sooner and stays stopped after a coverage timeout',()=>{
  const check = coverageGate(3600,.5)
  const located = {coverage:{current:true,available:true},revisions:{presented:10},settled:true}
  assert.equal(check(located,0,0),'move')
  const moving = {...located,coverage:{current:false,available:true}}
  assert.equal(check(moving,480,2900),'wait')
  assert.equal(check({...located,coverage:{current:true,available:false}},480,4000),'wait')
  assert.equal(check(moving,480,8900),'blocked')
  assert.equal(check(moving,480,10000),'wait')
  assert.equal(check(located,480,10020),'move')
})

function close(actual,expected,tolerance=1e-7) {
  assert.ok(Math.abs(actual-expected)<tolerance,actual+' != '+expected)
}

function walk(vertices,profile) {
  const length = vertices.at(-1)[2]
  const samples = (profile || [[0,0],[length,10]]).map(([s,h])=>({
    partId:'main',s,h,status:h===null?'unavailable':'ready',spacing:h===null?null:90
  }))
  return create({...fixture,parts:[{id:'main',vertices}],stations:[],sections:[],
    profile:{...fixture.profile,samples}})
}

test('the browser fixture is synthetic and map, profile and stops share the original distances',()=>{
  assert.equal(fixture.verified,false)
  assert.equal(fixture.profile.dataset,'synthetic')
  const window = {}
  runInNewContext(readFileSync(require.resolve('../apps/site/showcase/taishan/route'),'utf8'),{window})
  const {at,length,stats} = window.TerraTrail.create(fixture)
  const {stations,sections:[section],parts:[{vertices}]} = fixture
  let gain = 0
  for (const [i,stop] of stations.entries()) {
    const {s,coordinate,before,after} = at(stop.s)
    assert.equal(before,stop)
    assert.equal(after,stations[i+1])
    assert.equal(s,stop.s)
    assert.deepEqual(coordinate,vertices.find(v=>v[2]===s).slice(0,2))
    if (i) gain+=stats(stations[i-1].s,s).gain
  }
  close(gain,stats().gain)
  assert.equal(at(section.startS).before.id,'kaishan')
  assert.equal(at(section.endS).before.id,'nantianmen')
  assert.equal(at(-1).s,0)
  assert.equal(at(length+1).s,length)
  assert.throws(()=>at(NaN),/distance/)
  assert.throws(()=>stats(2,1),/interval/)
})

test('a profile is interpolated at interval boundaries and positive gain is additive',()=>{
  const trail = walk([[117,36,0],[117.001,36,100],[117.003,36,300]],
    [[0,100],[60,130],[120,70],[290,240],[300,230]])
  assert.deepEqual(trail.stats(),{gain:200,rise:130})
  assert.deepEqual(trail.stats(30,220),{gain:115,rise:55})
  assert.deepEqual(trail.stats(60,120),{gain:0,rise:-60})
  assert.deepEqual(trail.stats(290,290),{gain:0,rise:0})
  assert.equal(trail.at(220).h,170)
  close(trail.at(220).coordinate[0],117.0022)
  assert.deepEqual(trail.at(100).coordinate,[117.001,36])
  assert.equal(trail.at(300).h,230)
})

test('missing heights break interpolation and statistics on both sides of a gap only',()=>{
  const trail = walk([[117,36,0],[117.003,36,300]],
    [[0,0],[50,10],[120,null],[200,100],[300,200]])
  assert.equal(trail.at(0).h,0)
  for (const s of [51,120,199]) assert.equal(trail.at(s).h,null)
  assert.deepEqual(trail.stats(),{gain:null,rise:null})
  assert.deepEqual(trail.stats(50,120),{gain:null,rise:null})
  assert.deepEqual(trail.stats(0,50),{gain:10,rise:10})
  assert.deepEqual(trail.stats(200,250),{gain:50,rise:50})
})

test('playback inverts simplified spherical distance and clips both ends of a section',()=>{
  // In the display geometry the first edge is only half as long as the second.
  // The original walked distances of both edges are identical.
  const trail = walk([[0,0,0],[.001,0,250],[.003,0,500]])
  const full = trail.playback()
  assert.equal(full.at(0),0)
  close(full.at(1/3),250)
  close(full.at(.5),312.5)
  assert.equal(full.at(1),500)
  const piece = trail.playback(125,375)
  assert.deepEqual(piece.coordinates,[[.0005,0,2.5],[.001,0,5],[.002,0,7.5]])
  assert.equal(piece.at(-1),125)
  close(piece.at(1/3),250)
  assert.equal(piece.at(2),375)
  assert.equal(trail.playback(10,100).coordinates.length,2)
  assert.throws(()=>trail.playback(50,50),/playback/)
  assert.throws(()=>trail.playback(0,501),/playback/)
  // Longitude distances shrink at high latitudes.
  const polar = walk([[0,60,0],[.002,60,125],[.002,60.001,275]])
  close(polar.playback().at(.5),125)
})

test('picks must be close on screen and in meters, with at most one hit per straight run',()=>{
  const trail = walk([[117,36,0],[117.0001,36,10],[117.0002,36,20],[117.0003,36,30]])
  const point = {x:100,y:100}
  const miss = project=>trail.match([117.0001,36],{point,project})
  assert.deepEqual(miss(()=>null),[])
  assert.deepEqual(miss(()=>({...point,visible:false})),[])
  assert.deepEqual(miss(()=>({x:113,y:100})),[])
  assert.deepEqual(miss(()=>point),[10])
  const pick = coordinate=>trail.match(coordinate,{point,project:()=>point})
  assert.deepEqual(pick([117.001,36]),[])
  assert.deepEqual(pick([117,36]),[0])
  assert.deepEqual(pick([117.0003,36]),[30])
  const middle = pick([117.00015,36.00005])
  assert.equal(middle.length,1)
  close(middle[0],15)
})

test('hairpins and overlapping paths retain ambiguous options unless the current leg resolves them',()=>{
  const trail = walk([[117,36,0],[117.001,36,100],[117.001,36.0001,110],[117,36.0001,210]])
  const point = {x:1,y:2}
  const pick = currentS=>trail.match([117.0005,36],{point,project:()=>point,currentS})
  assert.equal(pick().length,2)
  close(pick()[0],50)
  close(pick()[1],160)
  assert.equal(pick(165).length,1)
  close(pick(165)[0],160)
  assert.equal(pick(105).length,2)
  const back = walk([[117,36,0],[117.001,36,100],[117,36,200]])
  assert.equal(back.match([117.0002,36],{point,project:()=>point}).length,2)
  assert.equal(back.match([117.001,36],{point,project:()=>point}).length,1)
})

test('rejects discontinuities, invalid measurements and unpublishable verified walks',()=>{
  function reject(change,reason) {
    const data = structuredClone(fixture)
    change(data)
    assert.throws(()=>create(data),reason)
  }
  reject(d=>d.parts.push(d.parts[0]),/parts/)
  reject(d=>d.parts[0].vertices[1][2]=0,/vertex/)
  reject(d=>d.parts[0].vertices[0][0]=Infinity,/vertex/)
  reject(d=>d.parts[0].vertices.length=2049,/vertex count/)
  reject(d=>d.stations[1].id=d.stations[0].id,/anchor/)
  reject(d=>d.sections[0].endS=d.sections[0].startS,/section/)
  reject(d=>d.profile.samples.pop(),/bounds/)
  reject(d=>d.profile.samples[2].partId='other',/sample/)
  reject(d=>d.profile.samples[1].h=NaN,/measurement/)
  reject(d=>d.profile.samples[1].status='reference-sphere',/measurement/)
  reject(d=>d.verified=true,/provenance/)
  function approved(change,reason) {
    reject(d=>{
      d.verified=true
      d.profile.dataset='globe-0123456789abcdef'
      change(d)
    },reason)
  }
  approved(d=>d.credits=' ',/provenance/)
  approved(d=>d.stations.splice(1,1),/checkpoints/)
  approved(d=>d.sections[0].startS++,/Eighteen Bends/)
  approved(d=>d.profile.samples.splice(2,1),/profile gap/)
  approved(d=>Object.assign(d.profile.samples[1],{h:null,spacing:null,status:'unavailable'}),/measurement/)
})

test('the four GPX profiles preserve every original height and use spherical mileage',()=>{
  assert.equal(trails.schema,'terra.taishan-trails.v1')
  assert.deepEqual(trails.routes.map(r=>r.id),['hongmen','dongyudao','tianwaicun','taohuayu'])
  const lengths = [7113.72,8326.61,7971.78,13003.62], gains = [1352.198,1422.117,1368.682,1344.461]
  for (const [i,route] of trails.routes.entries()) {
    const data = fromGPX(route,[{id:route.id,index:0},{id:'yuhuangding',index:route.points.length-1}])
    const {profile} = data, trail = create(data)
    assert.equal(data.id,route.id)
    assert.equal(data.verified,false)
    assert.deepEqual(data.sections,[])
    assert.equal(profile.dataset,'gpx')
    assert.equal(profile.smoothing,'none')
    assert.equal(profile.stepMeters,null)
    assert.equal(profile.coarse,route.id==='dongyudao')
    if (profile.coarse) close(profile.maxGapMeters,259.13,.01)
    assert.ok(profile.samples.every(p=>p.spacing===null))
    assert.deepEqual(profile.samples.map(p=>p.h),route.points.map(p=>p[2]))
    assert.deepEqual(trail.playback().coordinates,route.points)
    close(trail.length,lengths[i],.01)
    close(trail.stats().gain,gains[i])
  }
})

test('only the two walks passing Kaishan use the Eighteen Bends comparison',()=>{
  const walks = load(trails)
  for (const {id,data,trail} of walks) {
    const section = data.sections[0]
    const {startS,endS} = section
    assert.equal(data.stations[0].id,id)
    assert.equal(data.stations.at(-1).id,'yuhuangding')
    if (id==='hongmen' || id==='dongyudao') {
      assert.equal(section.id,'shibapan')
      assert.equal(trail.at(startS).before.id,'kaishan')
      assert.equal(trail.at(endS).before.id,'nantianmen')
    } else {
      assert.equal(section.id,'climb')
      close(endS-startS,1000)
      const {rise} = trail.stats(startS,endS)
      for (let s=0;s+1000<=trail.length;s+=10)
        assert.ok(trail.at(s+1000).h-trail.at(s).h<=rise+1e-7)
    }
  }
  assert.throws(()=>load({...trails,routes:trails.routes.slice(1)}),/four/)
  const changed = structuredClone(trails)
  for (const p of changed.routes[0].points) p[0]+=.1
  assert.throws(()=>load(changed),/misses/)
})

test('GPX anchors address deduplicated positions, including both ends of the optional section',()=>{
  const points = [[117,36,1],[117,36.0001,25],[117,36.0001,25],[117,36.0003,10],[117,36.0004,40]]
  const route = {id:'hongmen',points}
  const anchors = ['hongmen','kaishan','nantianmen','yuhuangding'].map((id,index)=>({id,index}))
  const data = fromGPX(route,anchors)
  const {startS,endS} = data.sections[0]
  assert.equal(data.sections[0].id,'shibapan')
  assert.equal(startS,data.stations[1].s)
  assert.equal(endS,data.stations[2].s)
  assert.equal(data.profile.samples.length,4)
  assert.deepEqual(create(data).stats(startS,endS),{gain:0,rise:-15})
  assert.deepEqual(create(data).stats(),{gain:54,rise:39})
  assert.deepEqual(fromGPX(route,anchors.filter(p=>p.id!=='kaishan')).sections,[])
  assert.throws(()=>create({...data,verified:true}),/GPX profile/)
  assert.throws(()=>fromGPX(route,anchors.slice(1)),/endpoints/)
  assert.throws(()=>fromGPX(route,anchors.slice(0,-1)),/endpoints/)
  assert.throws(()=>fromGPX(route,[anchors[0],{id:'x',index:2.5},anchors[3]]),/anchor/)
  assert.throws(()=>fromGPX(route,[anchors[0],anchors[2],anchors[1],anchors[3]]),/station/)
  assert.throws(()=>fromGPX(route,[anchors[0],anchors[1],anchors[1],anchors[3]]),/anchor/)
})

test('GPX imports reject nested segments, discontinuities and invalid coordinates',()=>{
  const anchors = [{id:'hongmen',index:0},{id:'yuhuangding',index:1}]
  const start = [117,36,267], end = [117.001,36,289]
  const read = (points,extra={})=>fromGPX({id:'hongmen',points,...extra},anchors)
  assert.throws(()=>read([start,end],{segments:[[start,end],[start,end]]}),/track/)
  assert.throws(()=>read([[start,end],[start,end]]),/point/)
  assert.throws(()=>read([start,[117.01,36,289]]),/gap/)
  assert.throws(()=>read([start,start]),/vertex count/)
  assert.throws(()=>read([start,[117,36,266]]),/conflicting/)
  for (const invalid of [[181,36,1],[117,91,1],[117,36,null],[117,36,Infinity],[117,36],null])
    assert.throws(()=>read([start,invalid]),/point/)
})
