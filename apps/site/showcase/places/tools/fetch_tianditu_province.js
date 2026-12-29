// Run via stdin inside the imagery gateway. Never log a request URL or raw error.
async function fetchProvince(gb, token, request = fetch) {
  if (!/^156[1-9]\d0000$/.test(gb) || !token) throw new Error('Missing province or token')
  const url = new URL('https://api.tianditu.gov.cn/v2/administrative')
  url.search = new URLSearchParams({keyword: gb, childLevel: '2', extensions: 'false', tk: token})
  const response = await request(url, {redirect: 'error', signal: AbortSignal.timeout(18000)})
  if (!response.ok) throw new Error('HTTP error')
  const result = await response.json()
  const roots = result.data?.district
  if (result.status !== 200 || roots?.length !== 1 || roots[0].gb !== gb) {
    throw new Error('Unexpected province')
  }
  // Only emit the fields used for the offline comparison. Never export geometry.
  function point({gb, pgb, name, level, center, children, boundary}, expected) {
    if (level !== expected || boundary || (level === 2 && children?.length)) {
      throw new Error('Unexpected geometry or depth')
    }
    const row = {gb, pgb, name, center: {lng: center.lng, lat: center.lat}, level}
    if (level > 2) row.children = children.map(child => point(child, level - 1))
    return row
  }
  const output = JSON.stringify({status: 200, data: {district: [point(roots[0], 4)]}})
  if (output.includes(token) || output.includes('tk=')) throw new Error('Unsafe output')
  return output
}

if (require.main === module || process.argv[1] === '-') {
  fetchProvince(process.argv[2], process.env.TIANDITU_TOKEN).then(
    output => console.log(output),
    () => {
      console.error('Tianditu province query failed. Check the GB code and gateway configuration.')
      process.exitCode = 1
    }
  )
}

module.exports = {fetchProvince}
