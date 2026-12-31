'use strict'

function posterButton() {
  return `<button id="make-poster" type="button" hidden aria-haspopup="dialog" aria-label="制作海报 / Make a poster">
      <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="2" width="18" height="20" rx="3"/><circle cx="15.5" cy="8" r="1.7"/><path d="m3 16 6-7 5 6 3-3 4 5M7 18h6"/></svg>
      <span data-en="Poster">海报</span>
    </button>`
}

// The case-specific reset action stays on its original button. Everything
// that moves the camera is handled by the shared input controller.
module.exports = function cameraControls(kind) {
  const demo=kind==='globe'||kind==='planar'
  const short=['places','trail','transect'].includes(kind)
  const resetId=demo?'reset-view':['places','trail'].includes(kind)?'home':'reset'
  const plus=demo?'zoom-in':short?'in':'plus', minus=demo?'zoom-out':short?'out':'minus'
  const icon=(body,turn=0)=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+
    (turn?'<g transform="rotate('+turn+' 12 12)">'+body+'</g>':body)+'</svg>'
  const point=(x,y)=>'<circle class="pivot" cx="'+x+'" cy="'+y+'" r="1.65"/>'
  const north=icon('<path fill="currentColor" stroke="none" d="M12 1 5 14l7-3 7 3Z"/><path fill="currentColor" opacity=".45" stroke="none" d="M12 23 5 14l7 3 7-3Z"/>')
  const reset=icon('<path d="M4 10a8.2 8.2 0 1 1 .55 6M3.5 4.5 4 10l5.3-.58"/><path d="m8.5 14 3-5 4 5z"/>')
  const expand=icon('<path d="M2.5 9V5.5a2 2 0 0 1 2-2H9m6 0h4.5a2 2 0 0 1 2 2V9m0 6v3.5a2 2 0 0 1-2 2H15m-6 0H4.5a2 2 0 0 1-2-2V15"/><circle cx="12" cy="12" r="4"/>'+point(12,12))
  const fold=icon('<path d="m5 9 7 7 7-7"/>')
  const orbit='<path d="M20 10a8.25 8.25 0 1 0 .14 3.8M20.35 4.6 20 10l-5.22-.92"/>'+point(12,12)
  const pitch='<path stroke-dasharray="2.4 3.3" opacity=".68" d="M3.5 17.5H19"/><path d="M4 17.5 15 6.5M15 12V6.5H9.5"/><path class="accent" d="M20 16a15 15 0 0 0-1.95-6"/>'+point(4,17.5)
  const zoom='<path class="accent" opacity=".72" d="M3 7V4a1 1 0 0 1 1-1h3M17 3h3a1 1 0 0 1 1 1v3M21 17v3a1 1 0 0 1-1 1h-3M7 21H4a1 1 0 0 1-1-1v-3"/><path d="M7 12h10"/>'
  const move='<path d="M4.5 12h14m-5.7-5.8 5.8 5.8-5.8 5.8"/><path class="accent" d="M4 9.65v4.7"/>'
  // Desktop reuses the same button nodes and event targets. Only the
  // icon/label treatment differs from the compact controls.
  const desktopFace={
    up:icon('<path d="M2 19h20M2 19 21 5M13 19a11 11 0 0 0-2-6"/>')+'<span>0°</span>',
    cw:icon('<path d="M20 10a8.5 8.5 0 1 0 .2 4M20 4v6h-6"/>')+
       icon('<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>')+'<span>旋转</span>',
    in:'+',out:'−'
  }
  const face=action=>desktopFace[action]?`<span class="desktop-face">${desktopFace[action]}</span>`:''
  const key=(id,action,zh,en,glyph)=>`<button id="${id}" type="button" data-action="${action}" aria-label="${zh} / ${en}">${glyph}${face(action)}</button>`
  const reading=(name,zh,en)=>`<div class="camera-reading"><span data-en="${en}">${zh}</span><b data-reading="${name}">—</b></div>`
  return `<div id="tools" class="camera-tools" data-camera="${kind}" role="group" aria-label="地图视角 / Map view" hidden>
    <div class="camera-scene">
      <button id="${resetId}" type="button" data-restore aria-label="恢复预设视角 / Reset view">${reset}<span data-en="Reset">复位</span>${demo?'<span class="desktop-face"></span>':''}</button>
      ${kind==='planar'?'':posterButton()}
      <button id="north" type="button" aria-label="正北向上 / North up">${north}<span data-en="North">正北</span></button>
    </div>
    ${demo?'':`<div class="camera-direction" role="group" aria-label="方向和倾角 / Orientation" hidden></div>
    <div class="camera-scale" role="group" aria-label="缩放和复位 / Zoom and reset" hidden>
      ${kind==='skyline'?'<button type="button" id="left" aria-label="向左转 / Turn left">‹</button><button type="button" id="right" aria-label="向右转 / Turn right">›</button>':''}
    </div>`}
    <button id="camera-toggle" type="button" aria-expanded="false" aria-controls="camera-angle">${expand}${fold}<span data-en="View">视角</span></button>
    <div id="camera-angle" class="camera-angle" role="group" aria-label="视角控制 / Camera controls" hidden>
      <div class="camera-pair">
        ${key('spin-back','ccw','逆时针旋转','Counterclockwise',icon('<g transform="translate(24 0) scale(-1 1)">'+orbit+'</g>'))}
        ${reading('heading','旋转','Heading')}
        ${key(kind==='gorge'?'orbit':'spin','cw','顺时针旋转','Clockwise',icon(orbit))}
      </div>
      <div class="camera-pair">
        ${key('tilt-down','down','俯仰 · 下俯','Pitch down',icon('<g transform="translate(0 24) scale(1 -1)">'+pitch+'</g>'))}
        ${reading('pitch','俯仰','Pitch')}
        ${key('tilt','up','俯仰 · 上仰','Pitch up',icon(pitch))}
      </div>
      <div class="camera-pair">
        ${key(minus,'out','缩小','Zoom out',icon(zoom))}
        ${reading('range','缩放','Zoom')}
        ${key(plus,'in','放大','Zoom in',icon(zoom+'<path d="M12 7v10"/>'))}
      </div>
      <div class="camera-pan" role="group" aria-label="平移 / Pan">
        ${key('camera-west','left','向左移动视角','Look left',icon(move,180))}
        ${key('camera-forward','forward','向前移动视角','Look forward',icon(move,-90))}
        ${key('camera-back','back','向后移动视角','Look back',icon(move,90))}
        ${key('camera-east','right','向右移动视角','Look right',icon(move))}
      </div>
    </div>
  </div>`
}
