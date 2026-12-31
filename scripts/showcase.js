'use strict'

const implementation=require('../apps/product/showcase_guide')
const cameraControls=require('../apps/product/camera_controls')

const assets = {
  skyline:['model.js','map.js','skyline.js','skyline.css','gongga.json','gaoersi.jpg'],
  places:['spatial.js','places.js','places.css','hebei.json'],
  passes:['model.js','map.js','profile.js','passes.js','passes.css','shanhaiguan.json'],
  gorge:['gorge.js','gorge.css'],
  'historic-cities':['atlas.json'],
  'heritage-sites':['atlas.json'],
  attractions:['atlas.json'],
  'ancient-trails':['model.js','map.js','huihang.js','huihang.css','huihang.json'],
  'sichuan-drive':['route.json'],
  cycling:['route.json'],
  gpx:['model.js','gpx.js','gpx.css','sample.json'],
  'dem-study':['model.js','study.js','study.css','profiles.json'],
  transect:['profile.js','transect.js','transect.css'],
  taishan:['route.js','profile.js','stroke.js','imagery.js','taishan.js','taishan.css','trails.js','trails.json',
    'landmarks.js','landmarks.json']
}

const shared=['panels.css','camera.css','camera.js','startup.js','scenes.js','globe.js','kdtree.js','road-model.js','road-map.js','road.js','road.css',
  'road-panel.js','road-panel.css','section-panel.js','hebei_model.js','hebei_map.js','hebei.js','hebei.css']

// Register only the cases whose assets are included in the Globe build.
function applications(dataset) {
  return new Set(dataset ? Object.keys(assets) : [])
}

function template(html,suffix,{globeDatasets,version,runtime}) {
  return html.replace(/<!-- sdk:([a-z-]+) -->/,(_,id)=>implementation(id,true))
    .replace(/<!-- camera:([a-z-]+) -->/,(_,kind)=>cameraControls(kind)+'\n    '+cameraControls.posterButton())
    .replace('</head>', '  <link rel="stylesheet" href="/showcase/shared/camera.css?rev=REVISION">\n  <link rel="stylesheet" href="/demo/poster.css?rev=REVISION">\n</head>')
    .replace('width=device-width, initial-scale=1"', 'width=device-width, initial-scale=1, viewport-fit=cover"')
    .replace('<script src="/site.js', '<script src="/showcase/shared/startup.js?rev=REVISION"></script>\n<script src="/showcase/shared/camera.js?rev=REVISION"></script>\n<script src="/demo/poster.js?rev=REVISION"></script>\n<script src="/site.js')
    .replaceAll('REVISION',suffix)
    .replace('data-glo90="TERRAIN"', 'data-glo90="'+globeDatasets.glo90+
      '" data-sdk-version="'+version+'" data-sdk-release="'+runtime.id+'"')
}

module.exports = {assets,shared,applications,template}
