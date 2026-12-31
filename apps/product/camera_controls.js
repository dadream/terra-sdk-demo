'use strict'

function posterButton(globe=false) {
  return `<button id="make-poster" type="button" ${globe?'class="nav-button" ':''}hidden aria-haspopup="dialog" aria-label="制作海报 / Make a poster">
      <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="2" width="18" height="20" rx="3"/><circle cx="15.5" cy="8" r="1.7"/><path d="m3 16 6-7 5 6 3-3 4 5M7 18h6"/></svg>
      <span data-en="Poster">海报</span>
    </button>`
}

// Generate the same accessible controls for every full-screen map. Keep the
// existing IDs that receive case-specific actions and update shareable state.
module.exports = function cameraControls(kind) {
  const shortIds=['places','trail','transect'].includes(kind)
  const home=['places','trail'].includes(kind)
  const fixed=kind==='skyline'
  const postcard=kind==='gorge'
  const icon=body=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+body+'</svg>'
  const reset=icon('<path d="M3 10a9 9 0 1 1 2.7 8.5M3 4v6h6"/><circle cx="12" cy="12" r="2"/>')
  const north=icon('<path fill="currentColor" stroke="none" d="M12 1 5 14l7-3 7 3Z"/><path fill="currentColor" opacity=".45" stroke="none" d="M12 23 5 14l7 3 7-3Z"/>')
  const tilt=icon('<path d="M2 19h20M2 19 21 5M13 19a11 11 0 0 0-2-6"/>')
  const turn=icon('<path d="M20 10a8.5 8.5 0 1 0 .2 4M20 4v6h-6"/>')
  const stop=icon('<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>')
  return `<div id="tools" class="camera-tools" data-camera="${kind}" role="group" aria-label="地图视角 / Map view" hidden>
      <div class="camera-angle" role="group" aria-label="方向和倾角 / Orientation"${fixed?' hidden':''}>
        <button id="north" aria-label="正北向上 / North up">${north}<span data-en="North">正北</span></button>
        <button id="tilt" aria-label="调整倾角 / Change tilt">${tilt}<span>0°</span></button>
        <button id="${postcard?'orbit':'spin'}" aria-label="顺时针旋转 / Rotate clockwise" aria-pressed="false"${postcard?' data-state="idle" disabled':''}>${turn}${stop}<span>旋转</span></button>
      </div>
      <div class="camera-scale" role="group" aria-label="缩放和复位 / Zoom and reset">
        ${fixed?'<button id="left" aria-label="向左转 / Turn left">‹</button><button id="right" aria-label="向右转 / Turn right">›</button>':''}
        <button id="${shortIds?'in':'plus'}" aria-label="放大 / Zoom in"${fixed?' hidden':''}>+</button>
        <button id="${shortIds?'out':'minus'}" aria-label="缩小 / Zoom out"${fixed?' hidden':''}>−</button>
        <button id="${home?'home':'reset'}" aria-label="恢复预设视角 / Reset view">${reset}<span data-en="Reset">复位</span></button>
      </div>
    </div>`
}

module.exports.posterButton=posterButton
