'use strict'
const assert = require('node:assert/strict')
const origin = process.argv[2] || 'http://127.0.0.1:8080'
const get = async path=>{
  const r = await fetch(origin+'/terra/v1/'+path,{signal:AbortSignal.timeout(20000)})
  assert.equal(r.status,200,path+' '+r.status)
  return Buffer.from(await r.arrayBuffer())
}
async function run() {
  const {cities} = JSON.parse(await get('planar/catalog'))
  for (const [city,n] of [['wellington',69],['queenstown',58]]) {
    const c = cities[city]
    assert.equal(c.parts.length,n)
    const cityBase='datasets/'+c.dataset+'/'
    const atlas=JSON.parse(await get(cityBase+'manifest'))
    assert.equal(atlas.content_revision,c.dataset)
    assert.equal(atlas.planar_atlas.cells.length,n)
    assert.equal(atlas.textures[0].maximum_level,9)
    assert.equal((await get('imagery/'+c.dataset+'/0/0/0.jpg')).readUInt16BE(),0xffd8)
    for (const [index,{id,block,bounds}] of c.parts.entries()) {
      if (process.env.SMOKE && c.home!==block) continue
      const base='datasets/'+id+'/'
      const manifest=JSON.parse(await get(base+'manifest'))
      assert.equal(manifest.content_revision,id)
      assert.deepEqual(manifest.georeference.bounds,bounds)
      assert.equal(manifest.textures[0].maximum_level,5)
      assert.equal(manifest.levels.maximum,10)
      const pack=await get(base+'bootstrap.bin')
      const root=await get(base+'roots/'+[10,14,18].map(i=>pack.readInt32LE(i)).join('/'))
      assert.ok(root.length && pack.includes(root))
      assert.deepEqual(await get(cityBase+'roots/0/0/'+index),root)
      const [x,y]=atlas.planar_atlas.cells[index]
      assert.deepEqual([x*2048+c.origin[0],(15-y)*2048+c.origin[1]],bounds.slice(0,2))
      assert.ok((await get(base+'availability.bin')).length)
      for(const image of ['0/0/0.jpg','5/16/16.jpg']) {
        const b=await get('imagery/'+id+'/'+image)
        assert.equal(b.readUInt16BE(),0xffd8)
        const [z,u,v]=image.slice(0,-4).split('/').map(Number)
        const mapped=[z+4,x*2**z+u,y*2**z+v].join('/')+'.jpg'
        assert.deepEqual(await get('imagery/'+c.dataset+'/'+mapped),b)
      }
      if (block===c.home) console.log(city,id,pack.length,root.length)
    }
    console.log(city,process.env.SMOKE?'home':n,'OK')
  }
}
run().catch(e=>{ console.error(e);process.exitCode=1 })
