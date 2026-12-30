'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')

function python(script,...args) {
  return execFileSync('python3',['-B',path.join(__dirname,script),...args],
    {encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim()
}

// Keep the original nine digits. Provider-specific codes are derived only
// at the corresponding adapter, never inside the workbook parser.
function lookup(area) {
  if (!Array.isArray(area) || !area.length || !area.every(n=>typeof n==='string' && n.trim()))
    throw Error('Expected division names')
  return python('divisions.py','--',...area)
}

function gateway(provider,args) {
  if (!['tianditu','amap'].includes(provider)) throw Error('Unknown query provider')
  const {GATEWAY_HOST:host, GATEWAY_CONTAINER:container}=process.env
  if (![host,container].every(s=>s && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(s)))
    throw Error('Set GATEWAY_HOST (SSH alias) and GATEWAY_CONTAINER')
  // SSH joins remote arguments in a shell. Send only a base64url JSON value.
  const payload=Buffer.from(JSON.stringify(args)).toString('base64url')
  return JSON.parse(execFileSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=10',host,
    'sudo','-n','docker','exec','-i',container,'node','-','encoded',payload],{
    input:fs.readFileSync(path.join(__dirname,provider+'.js')),maxBuffer:32*1024*1024,stdio:['pipe','pipe','inherit']}))
}

module.exports={python,lookup,gateway}
