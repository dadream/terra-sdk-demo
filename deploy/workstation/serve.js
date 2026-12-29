'use strict'

const {createGateway} = require('../../gateway/server')

// The workstation can offer selection and export from the verified inventory.
// Account sessions and jobs never cross the public relay. No local job store
// or worker is started here.
async function createWorkstation(env) {
  const options={}
  if (env.TERRA_WORKSTATION_CATALOG) {
    if (!env.TERRA_UPSTREAM_ORIGIN) throw Error('Expected workstation relay')
    const {catalog}=require('../../production/catalog')
    const {server}=require('../../production/api')
    const selection=server({publicOnly:true,inventory:catalog(env.TERRA_WORKSTATION_CATALOG)})
    options.selection=(req,res)=>selection.emit('request',req,res)
  }
  return createGateway(env,options)
}

if (require.main===module) createWorkstation(process.env).then(({server,stop})=>{
  process.once('SIGTERM',stop)
  process.once('SIGINT',stop)
  server.once('error',error=>{
    process.exitCode=1
    console.error(error.message)
    stop()
  })
  server.listen(Number(process.env.PORT||18766),process.env.HOST||'0.0.0.0')
}).catch(error=>{
  console.error(error.message)
  process.exitCode=1
})
module.exports={createWorkstation}
