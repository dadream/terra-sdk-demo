'use strict'

// Backwards-compatible Node entry point. The gateway receives the shared
// tools/showcase/tianditu.js directly, with arguments "admin GB 2".
const {client,safeJSON} = require('../../../../../tools/showcase/tianditu')

async function fetchProvince(gb, token, request = fetch) {
  if (!/^156[1-9]\d0000$/.test(gb)) throw Error('Missing province')
  const result=await client(token,request).administrative(gb,2)
  const [province]=result.data.district
  if (province.level!==4 || province.children.some(city=>city.level!==3 ||
      city.children.some(county=>county.level!==2))) throw Error('Unexpected province')
  return safeJSON(result,token)
}

if (require.main===module) {
  fetchProvince(process.argv[2],process.env.TIANDITU_TOKEN).then(output=>console.log(output),()=>{
    console.error('Tianditu province query failed. Check the GB code and gateway configuration.')
    process.exitCode=1
  })
}
module.exports={fetchProvince}
