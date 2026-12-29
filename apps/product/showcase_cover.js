'use strict'

// Small deterministic illustrations, independent of any map service or DEM.
const palettes = {
  explore:['#0e3136','#47c5b1','#fff2a5'],
  travel:['#1c314b','#779de4','#ffe19e'],
  history:['#422b28','#de8563','#ffdf93'],
  heritage:['#342b45','#b797d7','#ffe2af'],
  terrain:['#193631','#9cbd61','#e5ffb0']
}

module.exports = function cover({group,id}) {
  const [base,rock,light] = palettes[group]
  const seed = Array.from(id).reduce((sum,c)=>sum+c.charCodeAt(0),0)
  const valley = ['gorge','passes','transect','three-gorges'].includes(id)
  const layers = []
  // Several receding mountain silhouettes, each with a family of contour lines.
  for (let i=0; i<4; ++i) {
    const points = []
    for (let x=0; x<=480; x+=4) {
      const wave = x/41+seed+i*2
      const terrain = 15*Math.sin(wave)+7*Math.sin(wave*2.37)+3*Math.cos(wave*6.8)
      const peak = Math.exp(-(((x-255-45*Math.cos(i+seed))/82)**2))
      const y = 90+29*i+terrain+(valley?68*peak-35:-46*peak)*(1-i/4)
      points.push(x+','+Math.round(y))
    }
    const line = 'M'+points.join(' ')
    layers.push(`<path d="${line}V212H0Z" fill="${base}"/>
      <path d="${line}V212H0Z" fill="${rock}" opacity="${.48-i*.15}"/>
      <path id="r${i}" d="${line}" fill="none" stroke="${light}" opacity=".48"/>`)
    for(let j=1; j<10; ++j)
      layers.push(`<use href="#r${i}" y="${j*5}" opacity=".38"/>`)
  }
  const points = Array.from({length:5},(_,n)=>[50+94*n,Math.round(142-n*16+Math.sin(seed+n*2)*22)])
  const route = ['places','skyline','historic-cities','heritage-sites','attractions'].includes(id)
    ? '' : `<polyline points="${points.join(' ')}" fill="none" stroke="${light}" stroke-width="2" stroke-dasharray="6 4"/>`
  const marks = points.map(([x,y],n)=>`<circle cx="${x}" cy="${y}" r="4" fill="${base}" stroke="${light}" stroke-width="2"/>
    ${n===2?`<circle cx="${x}" cy="${y}" r="11" fill="none" stroke="${light}"/>`:''}`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 208">
    <defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
    <path d="M0 32V0H32" fill="none" stroke="${rock}" opacity=".32"/></pattern></defs>
    <rect width="480" height="208" fill="${base}"/><rect width="480" height="208" fill="url(#grid)"/>
    <circle cx="${seed%2?86:384}" cy="54" r="26" fill="${light}"/>
    ${layers.join('')}${route}${marks}</svg>`
}
