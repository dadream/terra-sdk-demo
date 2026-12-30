'use strict'

const {scenes, motifs} = require('./showcase_scenes')
const ink='#0b2c2e', light='#ffe1a2'
const gradient=(id,a,b)=>`<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`
const hatch=(id,color,angle,gap,alpha)=>`<pattern id="${id}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse" patternTransform="rotate(${angle})"><path stroke="${color}" opacity="${alpha}" d="M0 0V${gap}"/></pattern>`

module.exports = function cover({id}) {
  if (!Object.hasOwn(scenes,id)) throw new Error('Missing showcase cover for '+id)
  const {sky,art}=scenes[id]()
  // Include only the reusable symbols stamped into this print.
  const defs=Object.entries(motifs).filter(([key])=>art.includes('#'+key+'"'))
    .map(([key,d])=>`<g id="${key}">${d}</g>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 480 240" stroke-linejoin="round" stroke-linecap="round">
    <defs>${gradient('sky',...sky)}
      ${gradient('water','#82bfa4','#20585a')}
      ${hatch('etch',ink,32,3.5,.42)}
      ${hatch('grain',light,-28,4,.38)}
      ${hatch('paper',light,87,3,.11)}
      ${defs}</defs>
    <rect width="480" height="240" fill="url(#sky)"/>
    ${art}
    <rect width="480" height="240" fill="url(#paper)"/>
  </svg>`
}
