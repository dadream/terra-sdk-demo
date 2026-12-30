(function() {
  'use strict'

  // Each tree contains offsets into the original rows. For grouped indexes
  // pass just one group's array. Bounds include points on all four edges.
  const center = row => row.center
  function query(rows, ids, west, south, east, north, coordinates = center) {
    const matches = []
    function visit(start, end, axis) {
      if (end <= start) return
      // The median of [start, end) splits first on longitude, then latitude.
      const mid = Math.floor((start + end) / 2)
      const row = rows[ids[mid]], [x, y] = coordinates(row)
      if (west <= x && x <= east && south <= y && y <= north) matches.push(row)
      const split = axis ? y : x
      if ((axis ? south : west) <= split) visit(start, mid, 1-axis)
      if ((axis ? north : east) >= split) visit(mid+1, end, 1-axis)
    }
    visit(0, ids.length, 0)
    return matches
  }

  if (typeof module !== 'undefined') module.exports = {query}
  else window.ShowcaseKdTree = {query}
})()
