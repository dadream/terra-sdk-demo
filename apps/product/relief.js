'use strict'

// Synthetic elevation field for the static cover. Each scan line occludes
// the rows behind it so the illustration also works without WebGL.
function relief() {
  const peak = (x,y,w,h) => Math.exp(-x*x/w-y*y/h)
  const rows = []
  for (let i = 0; i <= 62; i++) {
    const points = []
    const y = i / 31 - 1
    for (let j=0;j<=124;j++) {
      const x = j/62-1
      const h = 1.08*peak(x-.06,y+.14,.091,.24)+.52*peak(x+.39,y-.02,.065,.17)
        +.41*peak(x-.53,y-.24,.065,.12)+.68*peak(x-.42,y+.57,.09,.1)
      const ridge = .84 + .085*Math.cos(12*x+5*y)+.046*Math.sin(24*x-16*y)
        + .035*Math.cos(37*x+20*y)+.018*Math.sin(67*x-31*y)
      const height = h*ridge + .048*Math.sin(x*10+y*5)*Math.cos(y*8)
      points.push([Math.round(375 + 271*x-91*y),Math.round(313+50*x+104*y-235*height)])
    }
    const edge = points.map(p=>p.join(',')).join(' ')
    rows.push(`<polygon points="${edge} ${points.at(-1)[0]},510 ${points[0][0]},510" fill="#0c1b19"/><polyline points="${edge}" fill="none" stroke="url(#line)" stroke-width="${i%6 ? .95 : 1.8}"/>`)
  }
  return `<svg viewBox="0 0 750 510" class="relief" aria-hidden="true"><defs>
  <linearGradient id="line"><stop stop-color="#20544c"/><stop offset=".26" stop-color="#49ba95"/><stop offset=".59" stop-color="#d4fbb3"/><stop offset=".85" stop-color="#6ad5b6"/><stop offset="1" stop-color="#214943"/></linearGradient>
  <pattern id="grid" width="42" height="42" patternUnits="userSpaceOnUse"><path d="M0 0h42v42" fill="none" stroke="#84ceb9" stroke-opacity=".16"/></pattern>
  </defs><rect width="750" height="510" fill="url(#grid)"/>
  ${rows.join('')}
  <g fill="none" stroke="#ceec7a"><path d="M410 92v-49h83" stroke-dasharray="3 4"/><circle cx="410" cy="92" r="6"/><circle cx="410" cy="92" r="2" fill="#ceec7a"/></g>
  <text x="502" y="48" fill="#ceec7a" font-size="14" font-family="monospace">Z / 1.00</text></svg>`
}
module.exports = relief
