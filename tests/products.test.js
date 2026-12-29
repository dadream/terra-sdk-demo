'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const {createHash} = require('node:crypto')
const {once} = require('node:events')
const {builderRelease,mirrorBuilder} = require('../scripts/downloads')
const catalog = require('../apps/site/datasets')
const globe = require('../apps/site/demo/globe')
const {createWorkstation} = require('../deploy/workstation/serve')
const pins={glo90:'globe-9b03ea07f5f005f9',srtm:'globe-57549e79cf5a5cc4',blueMarble:'img-0a77675444c17850c39d8593'}
const descriptor={
  schema:'terra.public-catalog.v1',
  terrain:['glo90','srtm'].map(sourceId=>({sourceId,revision:pins[sourceId],mode:'globe',
    patchDim:sourceId==='srtm'?64:128,manifestPath:'/terra/v1/datasets/'+pins[sourceId]+'/manifest'})),
  imagery:[{sourceId:'blue-marble',revision:pins.blueMarble},{sourceId:'tianditu-img-c'},{sourceId:'other'}]
}

test('public catalog filters hidden providers and unpinned revisions without accepting foreign URLs',()=>{
  const choices=catalog.select(pins,descriptor)
  assert.deepEqual(choices,{live:true,terrain:['glo90','srtm'],imagery:['none','blue-marble','tianditu-img-c']})
  const bad=structuredClone(descriptor)
  bad.terrain[0].manifestPath='https://example.invalid/user'
  bad.imagery[0].revision='old'
  const options=catalog.select(pins,bad)
  assert.deepEqual(options,{live:true,terrain:['srtm'],imagery:['none','tianditu-img-c']})
  const selection=globe.select(pins,new URLSearchParams('terrain=glo90&imagery=blue-marble'),options)
  assert.equal(selection.name,'srtm')
  assert.equal(selection.imagery,'none')
  assert.equal(selection.patchDim,64)
  assert.equal(globe.select(pins,new URLSearchParams('terrain=mine'),options).privateView,true)
  bad.terrain[1].revision='job-1'
  assert.throws(()=>catalog.select(pins,bad))
})

test('all public snippets construct a viewer with the selected pinned terrain, with no private links',async()=>{
  const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor
  for (const id of Object.keys(catalog.terrain)) for (const image of Object.keys(catalog.imagery)) {
    const source=catalog.example(pins,id,image)
    const app=new AsyncFunction('window','document','location','devicePixelRatio','fetch',source+'\nawait unmount()')
    let created,unbound=false,clean=false
    const sdk={
      viewer:{
        TerraViewer:{async create(options){created=options;return {destroy(){clean=true}}}},
        bindInteraction:()=>({destroy(){unbound=true}}),createXyzImagerySource:options=>options
      },
      imagery:{resolveImageryProfile:name=>({id:name,texture:{url_template:'/terra/v1/imagery/blue-marble/{z}'}})}
    }
    await app({TerraWebSdk:sdk},{querySelector:()=>({clientWidth:400,clientHeight:300})},
      {origin:'https://demo.invalid'},1,async()=>({ok:true,json:async()=>({kind:'xyz',options:{id:image}})}))
    assert.equal(created.manifestPath,descriptor.terrain.find(row=>row.sourceId===id).manifestPath)
    assert.equal(created.imagery===false?'none':created.imagery.id,image)
    assert.ok(unbound&&clean)
    if (image==='blue-marble') assert.ok(created.imagery.texture.url_template.includes(pins.blueMarble))
  }
  assert.throws(()=>catalog.example(pins,'mine','none'))
})

test('Builder download cards reject corrupted metadata, foreign archive paths and checksum drift',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'terra-releases-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const raw=file=>fs.readFileSync(path.join(__dirname,'../apps/releases/builder',file),'utf8')
  const manifest=JSON.parse(raw('manifest.json'))
  fs.writeFileSync(path.join(dir,'manifest.json'),raw('manifest.json'))
  fs.writeFileSync(path.join(dir,'SHA256SUMS'),raw('SHA256SUMS'))
  assert.equal(builderRelease(dir).assets.length,3)
  fs.appendFileSync(path.join(dir,'manifest.json'),' ')
  assert.throws(()=>builderRelease(dir))
  manifest.artifacts[0].file='../bad'
  const data=JSON.stringify(manifest)
  fs.writeFileSync(path.join(dir,'manifest.json'),data)
  const digest=createHash('sha256').update(data).digest('hex')
  fs.writeFileSync(path.join(dir,'SHA256SUMS'),raw('SHA256SUMS').replace(/^[a-f0-9]{64}  manifest.json/m,digest+'  manifest.json'))
  assert.throws(()=>builderRelease(dir),/Invalid Builder asset/)
})

test('workstation exposes only public selection with a local fixture and never forwards private calls',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'terra-catalog-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const stem='Copernicus_DSM_COG_30_N39_00_E116_00_DEM'
  fs.writeFileSync(path.join(root,'tileList.txt'),stem+'\n')
  fs.writeFileSync(path.join(root,'sources.jsonl'),JSON.stringify({key:stem+'/'+stem+'.tif',bytes:123,etag:'b'.repeat(32),last_modified:'2022-01-02'}))
  const {server,stop}=await createWorkstation({TERRA_UPSTREAM_ORIGIN:'http://127.0.0.1:1',TERRA_WORKSTATION_CATALOG:root})
  t.after(stop)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const read=(path)=>fetch('http://127.0.0.1:'+server.address().port+'/api/terrain/v1/'+path,
    {headers:{'X-Terra-Entry':'tunnel','Connection':'close'},signal:AbortSignal.timeout(3000)})
  const res=await (await read('catalog')).json()
  assert.equal(res.secure,false)
  assert.deepEqual(res.tiles,['N39E116'])
  const blocked=await read('jobs')
  assert.equal(blocked.status,403)
  await blocked.text()
})

test('Builder mirror pins the release, rejects corrupted files and excludes unlisted files',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'terra-mirror-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const group=builderRelease()
  const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../apps/releases/builder/manifest.json')))
  const pins=path.join(dir,'pins')
  fs.mkdirSync(pins)
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
  const write=(name,bytes)=>fs.writeFileSync(path.join(dir,name),bytes)
  for (const item of manifest.artifacts) {
    write(item.file,item.kind)
    item.bytes=item.kind.length
    item.sha256=sha(item.kind)
  }
  write('index.html','mirror')
  write('manifest.json',JSON.stringify(manifest))
  const names=['index.html','manifest.json',...group.assets.map(a=>a.file)]
  write('SHA256SUMS',names.map(name=>sha(fs.readFileSync(path.join(dir,name)))+'  '+name+'\n').join(''))
  for (const file of ['manifest.json','SHA256SUMS']) fs.copyFileSync(path.join(dir,file),path.join(pins,file))
  write('unlisted.tar.gz','not public')
  const run=()=>mirrorBuilder(builderRelease(pins),dir,path.join(dir,'public'),pins)
  const mirrored=run()
  assert.deepEqual(fs.readdirSync(path.join(dir,'public',mirrored.base)).sort(),[...names,'SHA256SUMS'].sort())
  assert.ok(mirrored.assets.every(a=>a.url==='/downloads/builder/'+group.tag+'/'+a.file))
  write(group.assets[0].file,'BROKEN!')
  assert.throws(run,/checksum mismatch/)
  write('manifest.json','{}')
  assert.throws(run,/Unpinned/)
})
