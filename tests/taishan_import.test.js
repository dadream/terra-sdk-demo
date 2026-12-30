'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawnSync} = require('node:child_process')
const script = path.resolve(__dirname,'../apps/site/showcase/taishan/tools/import_routes.py')
const ids = ['hongmen','dongyudao','tianwaicun','taohuayu']

function batch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'taishan-gpx-'))
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}))
  const output = path.join(dir,'trails.json')
  const xml = (lat,h)=>`<trkpt lat="${lat}" lon="117.11223344"><ele>${h}</ele><time>private</time></trkpt>`
  const first = xml(36.21,222.333)
  const points = first + first + xml(36.212,230) + first
  function write(id,body) {
    fs.writeFileSync(path.join(dir,'taishan-'+id+'-yuhuangding.gpx'),`<gpx xmlns="http://www.topografix.com/GPX/1/0">
      <wpt lat="0" lon="0"><name>private</name></wpt><trk><desc>private</desc>
      <trkseg>${body}</trkseg></trk></gpx>`)
  }
  for (const id of ids) write(id,points)
  return {write,points,output,run:()=>spawnSync('python3',['-B',script,dir,output],{
    encoding:'utf8',stdio:['ignore','pipe','pipe']
  })}
}

test('Taishan import preserves elevation, long edges and revisits, dropping only adjacent duplicates and metadata',t=>{
  const {output,run} = batch(t)
  const result = run()
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(result.stdout.trim().split('\n').map(line=>JSON.parse(line)),ids.map(id=>({
    id,inputPoints:4,points:3,duplicates:[2],distanceMeters:444.78,
    maxGapMeters:222.39,maxGapEnd:4,over100Meters:[3,4]
  })))
  const first = [117.11223344,36.21,222.333]
  assert.deepEqual(JSON.parse(fs.readFileSync(output)),{schema:'terra.taishan-trails.v1',
    routes:ids.map(id=>({id,points:[first,[117.11223344,36.212,230],first]}))})
  assert.notEqual(run().status,0,'do not overwrite an existing output')
})

test('Taishan import fails without partial output on split tracks and invalid measurements',t=>{
  const {points,write,run,output} = batch(t)
  for (const invalid of [points+'</trkseg><trkseg>'+points,points.replace('222.333','nan'),
    points.replace('<ele>222.333</ele>',''),points.replace('36.21','91'),points.replace('222.333','244'),
    points.replace('117.11223344','-181'),points.repeat(1025)]) {
    write('taohuayu',invalid)
    const result = run()
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/ValueError: taohuayu:/)
    assert.ok(!fs.existsSync(output))
  }
})
