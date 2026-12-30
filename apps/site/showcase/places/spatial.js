'use strict'

const PlaceIndex = (() => {
  const tree = typeof module !== 'undefined' ? require('../shared/kdtree') : window.ShowcaseKdTree
  function query({places, index}, level, west, south, east, north) {
    return tree.query(places, index[level], west, south, east, north)
  }
  // Bound the diagonal of a 30° vertical camera, padded for terrain and curvature.
  // At grazing angles use the full level and let SDK projection reject the far side.
  function candidates(data, view, aspect, counties) {
    const {target, rangeMeters, tiltDegrees} = view
    const x = target.longitudeDegrees, y = target.latitudeDegrees
    const tangent = Math.tan(Math.PI/12) * Math.hypot(1, aspect)
    const tilt = tiltDegrees * Math.PI/180
    const divisor = Math.cos(tilt) - tangent * Math.sin(tilt)
    const dy = divisor < .25 || rangeMeters > 2200000 ? 180 :
      (rangeMeters + 4000) * tangent * 1.5 / (divisor * 110000)
    const dx = Math.abs(y)+dy >= 90 ? 360 : dy / Math.cos((Math.abs(y)+dy)*Math.PI/180)
    const bounds = [x-dx, y-dy, x+dx, y+dy]
    const cities = query(data, 3, ...bounds)
    return counties ? cities.concat(query(data, 2, ...bounds)) : cities
  }

  function project(viewer,point,heights) {
    const center = point.center
    const previous = heights.get(point)
    let screen = viewer.project(previous === undefined ? center : [...center,previous])
    if (!screen.visible) return
    // The SDK can return unavailable while a new terrain cut is being prepared.
    // Keep the last valid height so a tilt never pulls the pin down to sea level.
    const {heightMeters} = viewer.sampleRenderedSurface(center)
    if (Number.isFinite(heightMeters) && heightMeters !== previous) {
      heights.set(point,heightMeters)
      screen = viewer.project([...center,heightMeters])
    }
    if (screen.visible) return screen
  }

  function destination(viewer,point) {
    const coordinate = point.center
    const rangeMeters = point.level===3 ? 76000 : point.name.endsWith('区') ? 18000 : 32000
    // When already above the region, use the entire flight to zoom in.
    // Otherwise the SDK chooses the trajectory and duration by surface distance.
    const zoom = viewer.camera.getView().rangeMeters > 5*rangeMeters && viewer.project(coordinate).visible
    const options = {rangeMeters,headingDegrees:0,tiltDegrees:15,altitudeMode:'surface',surfaceTimeoutMs:700,
      ...(zoom ? {path:'direct',durationMs:3200} : {path:'auto',nearDistanceMeters:20000})}
    return {coordinate,options}
  }

  return {query, candidates, project, destination}
})()
if (typeof module !== 'undefined') module.exports = PlaceIndex
