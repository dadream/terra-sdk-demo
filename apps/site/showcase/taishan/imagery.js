'use strict'

// Coherence is reported for the final imagery plan. During a slow initial
// refinement the renderer may already be drawing usable tiles for this view.
function createTrailStartup() {
  let nextCheck = 0
  return (viewer,scene,recoverable,now,expired=false)=>{
    if (!scene.coverage.current || !scene.coverage.available) return false
    if (scene.ready || scene.settled || recoverable || scene.imagery.coherence?.maximumLevel>=11) return true
    if (!expired && now<nextCheck) return false
    nextCheck = now+250
    const level = viewer.diagnostics.snapshot().imagery.maximumBoundLevel
    return level>=11 || (expired && level>0)
  }
}

// Leave the displayed cut and camera intact while the SDK refines missing tiles.
function createTrailImagery({viewer,notice,button,signal,schedule}) {
  const page = button.ownerDocument
  const delays = [3000,9000]
  let attempts = 0, timer, cooldown

  function missing(scene) {
    return !!scene.limitationReasons?.some(reason=>
      reason==='image-failure' || reason==='imagery-source-data')
  }
  function stable(scene) {
    // A failed root image leaves the initial frame without coverage, so it
    // cannot become settled until retryFailed() restarts the request.
    return scene.status!=='inactive' && (!scene.camera || scene.camera.mode==='idle' || scene.camera.paused) &&
      (scene.settled || scene.status==='failed' || scene.coverage?.available===false)
  }
  function cancel() {
    if (timer===undefined) return
    clearTimeout(timer)
    timer = undefined
  }
  function pause() {
    cancel()
    clearTimeout(cooldown)
    button.disabled = false
  }
  function retry(automatic) {
    if (signal.aborted || page.hidden || button.disabled) return
    const {scene} = viewer.getStatus()
    if (!missing(scene)) return update(scene)
    if (scene.status==='inactive' || automatic && !stable(scene)) return
    cancel()
    attempts++
    button.disabled = true
    cooldown = setTimeout(()=>{
      button.disabled = false
      schedule()
    },1500)
    viewer.retryFailed()
    schedule()
  }
  function update(scene) {
    if (signal.aborted) return false
    const show = missing(scene)
    if (notice.hidden===show) notice.hidden = !show
    // Limit retries per Viewer, including across transient good frames or
    // route switches. A new camera pose must not reset the rate-limit budget.
    if (!show || page.hidden || !stable(scene)) cancel()
    else if (timer===undefined && attempts<delays.length) {
      timer = setTimeout(()=>{
        timer = undefined
        retry(true)
      },delays[attempts])
    }
    return show
  }
  button.addEventListener('click',()=>retry(false),{signal})
  page.addEventListener('visibilitychange',()=>{
    if (page.hidden) pause()
    else schedule()
  },{signal})
  signal.addEventListener('abort',()=>{
    pause()
    notice.hidden = true
  },{once:true})
  return update
}

if (typeof module!=='undefined') module.exports = {createTrailImagery,createTrailStartup}
