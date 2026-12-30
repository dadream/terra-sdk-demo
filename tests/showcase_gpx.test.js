'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const path = require('node:path')

const root = path.resolve(__dirname,'..')
const point = (lat,z)=>`<trkpt lon="118.8" lat="${lat}"><ele>${z}</ele><time>private</time></trkpt>`
const a=point(30.1,42), b=point(30.101,45)
const xml = body=>`<gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="0" lon="0"/>
  <trk><name>private</name><trkseg>${body}</trkseg></trk></gpx>`

function run(script,body) {
  const result = spawnSync('python3',['-B','-c',script,xml(body)],{
    cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']
  })
  assert.ifError(result.error)
  return result
}

test('shared GPX reader retains original one-based indices, reversals and elevations only',()=>{
  const script = [
    'import io, json, sys',
    'from tools.showcase.gpx import read_track',
    'track = read_track(io.StringIO(sys.argv[1]))',
    'print(json.dumps([track.points, track.source_indices, track.duplicates]))'
  ].join('\n')
  const result = run(script,a+a+b+b+b+a)
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(JSON.parse(result.stdout),[
    [[118.8,30.1,42],[118.8,30.101,45],[118.8,30.1,42]], [1,3,6], [2,4,5]
  ])
  for (const bad of [a+b+'</trkseg></trk><trk><trkseg>'+a+b,a+a,a+point(30.1,43),
    a+b.replace('lon="118.8"',''),a+point('nan',45),a+point(30.101,'inf')]) {
    const rejected = run(script,bad)
    assert.notEqual(rejected.status,0)
    assert.match(rejected.stderr,/ValueError: .*GPX/)
  }
})

test('Huihang adds unrounded WGS84 distances before rounding mileage and rejects gaps over 300 m',t=>{
  const script = [
    'import io, json, runpy, sys',
    'from pyproj import Geod',
    'track = runpy.run_path("apps/site/showcase/ancient-trails/tools/import_huihang.py")["track"]',
    'print(json.dumps(track(io.StringIO(sys.argv[1]), Geod(ellps="WGS84"))))'
  ].join('\n')
  const result = run(script,a+a+b+a)
  if (result.stderr.includes("No module named 'pyproj'")) return t.skip('Huihang import requires pyproj')
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(JSON.parse(result.stdout),[
    [118.8,30.1,42,0],[118.8,30.101,45,110.85],[118.8,30.1,42,221.71]
  ])
  const gap = run(script,a+point(30.104,48))
  assert.notEqual(gap.status,0)
  assert.match(gap.stderr,/GPX gap/)
})
