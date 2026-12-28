"""Bounded CLI checks for the two public terrain datasets and five image sources."""
import hashlib
import http.client
import json
from pathlib import Path
import struct
from urllib.parse import urlsplit


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def inspect_terrain(read, name, dim, details):
    root = '/terra/v1/datasets/' + name + '/'
    meta = json.loads(read(root + 'manifest')[0])
    check(meta['dataset_id'] == 'globe' and meta['content_revision'] == name and
          meta['patch_dim'] == dim and meta['availability']['detail_patch_count'] == details and
          meta['availability']['url'] == root + 'availability.bin' and
          meta['bootstrap']['url'] == root + 'bootstrap.bin', 'Unexpected terrain: ' + name)
    index = json.loads(read(meta['availability']['url'])[0])
    check(index['detail_patch_count'] == details and index['prefix_closed'], 'Unexpected availability')
    pack = read(meta['bootstrap']['url'])[0]
    check(len(pack) == meta['bootstrap']['bytes'] and pack[:4] == b'TBT1', 'Bad bootstrap')
    start, seen = 8, set()
    for _ in range(struct.unpack_from('<I', pack, 4)[0]):
        kind, level, i, j, k, count = struct.unpack_from('<BBiiiI', pack, start)
        start += 18
        if kind not in seen and count:
            route = root + ('roots' if kind == 1 else 'patches') + f'/{i}/{j}/{k}'
            data, headers = read(route)
            check(data == pack[start:start+count], 'Bootstrap mismatch for ' + route)
            read(route, status=304, etag=headers['etag'])
            seen.add(kind)
        start += count
    check(start == len(pack) and seen == {1, 2}, 'Missing bootstrap witness')
    print(name, dim, details, 'manifest, availability, bootstrap, root and detail OK', flush=True)


def client(host, port, origin):
    def read(path, *, method='GET', batch=None, status=200, etag=None, request_origin=None):
        headers = {'Host':urlsplit(origin).netloc, 'Origin':request_origin or origin,
                   'Referer':origin + '/demo/globe/', 'Sec-Fetch-Site':'same-origin'}
        if etag:
            headers['If-None-Match'] = etag
        body = None
        if batch:
            method = 'POST'
            version, tiles = batch
            headers['Content-Type'] = f'application/vnd.terra.tiles-v{version}'
            body = b''.join(struct.pack('<III', *xyz) for xyz in tiles)
        conn = http.client.HTTPConnection(host, port, timeout=22)
        try:
            conn.request(method, path, body, headers)
            resp = conn.getresponse()
            data = resp.read(8*1024*1024)
            check(resp.status == status, f'{method} {path} expected {status} got {resp.status}')
            return data, {k.lower():v for k,v in resp.getheaders()}
        finally:
            conn.close()
    return read


def compare_stream(read, prefix, version, samples):
    body, h = read(prefix+'batch', batch=(version, list(samples)))
    check(h['content-type'] == f'application/vnd.terra.tiles-v{version}', 'Bad stream')
    offset, seen = 0, set()
    expected = list(samples.values())
    while offset < len(body):
        i, status, size = struct.unpack_from('<HHI',body,offset)
        offset += 16 if version == 1 else 20
        check(i not in seen and status == 200 and body[offset:offset+size] == expected[i],
              f'{prefix} batch record {i} HTTP {status}, {size} bytes')
        seen.add(i)
        offset += size
    check(len(seen) == len(samples) and offset == len(body), 'Incomplete batch: '+prefix)
    print(prefix, 'GET = batch v'+str(version), len(seen), flush=True)


def inspect_images(read, origin, pin, release, providers):
    base = '/terra/v1/imagery/'
    alias = base + 'blue-marble/'
    prefix = alias + 'revisions/' + pin + '/'
    for route in (alias, prefix):
        data, h = read(route+'manifest')
        meta = json.loads(data)
        check(meta['revision'] == pin and meta['url_template'] == origin+prefix+'{z}/{x}/{y}.jpg',
              'Wrong imagery origin or revision')
        read(route+'manifest', status=304, etag=h['etag'])
    read(alias+'revisions/img-'+'0'*24+'/manifest', status=404)
    read(prefix+'batch', batch=(1,[(0,0,0)]), request_origin='https://other.invalid', status=403)
    hashes = {}
    for line in (release/'tiles.index').read_text().splitlines():
        z,x,y,length,digest = line.split()
        hashes[int(z),int(x),int(y)] = (int(length),digest)
    check(len(hashes) == 43690, 'Bad release index')
    samples = {}
    for z,x,y in [(0,0,0),(0,1,0)]+[(7,x,6) for x in range(97,103)]+[(7,0,127),(7,255,127)]:
        route = prefix + f'{z}/{x}/{y}.jpg'
        data, h = read(route)
        check((len(data),hashlib.sha256(data).hexdigest()) == hashes[z,x,y], 'Wrong image: '+route)
        check(not read(route,method='HEAD')[0], 'HEAD returned bytes')
        read(route,status=304,etag=h['etag'])
        samples[z,x,y] = data
    compare_stream(read, prefix, 1, samples)
    check(read(alias+'0/0/0.jpg')[0] == samples[0,0,0], 'Stale alias')
    compare_stream(read, alias, 1, {(0,0,0):samples[0,0,0]})
    if providers:
        inspect_providers(read)


def inspect_providers(read):
    base = '/terra/v1/imagery/'
    for layer,z,version in [('tianditu/img-c',0,1),('tianditu/img-w',1,2),
                            ('aerial/bing-aerial',1,2),('aerial/esri-world-imagery',1,2)]:
        uri = base+layer
        if layer.startswith('tianditu'):
            meta = json.loads(read(base+layer.replace('/','-')+'/manifest')[0])
            check(meta['srs'] == ('EPSG:4490' if version == 1 else 'EPSG:3857'), 'WMTS matrix')
            addr = str(z)+'/0/0.jpg'
        else:
            meta = json.loads(read(uri)[0])
            check(meta['options']['id'] == layer.split('/')[1], 'Wrong aerial ID')
            addr = '0' if meta['kind'] == 'metadata' else '1/0/0'
        data = read(uri+'/'+addr)[0]
        check(data.startswith((b'\xff\xd8', b'\x89PNG')), 'Bad image: '+layer)
        compare_stream(read, uri+'/', version, {(z,0,0):data})


def probe(host, port, origin, folder, release, *, providers=False, edge=False):
    read = client(host, port, origin)
    local = (Path(folder)/'site/assets/release.json').read_bytes()
    info = json.loads(local)['globeDatasets']
    catalog = json.loads(read('/api/datasets/v1/catalog')[0])
    check([t['revision'] for t in catalog['terrain']] == [info['srtm'],info['glo90']]
          and catalog['imagery'][0]['revision'] == info['blueMarble']
          and 'job-' not in json.dumps(catalog), 'Wrong public registry')
    html = read('/demo/globe/')[0]
    check(all(value.encode() in html for value in info.values()) and b'bing-aerial' in html and
          b'esri-world-imagery' in html, 'Wrong Globe release or providers')
    if edge:
        check(read('/assets/release.json')[0] == local, 'Wrong edge mount')
        read('/demo/globe.js')
        read('/demo/terrain/')
        read('/terra/v1/imagery/ps-1k/0/0/0.jpg')
        read('/terra/v1/datasets/ps-1k/manifest')
        read('/__local/imagery/status', status=404)
    inspect_terrain(read, info['srtm'],64,741992)
    inspect_terrain(read, info['glo90'],128,1904631)
    check(json.loads(read('/terra/v1/datasets/globe/manifest')[0])['content_revision'] == info['srtm'],
          'Compatibility alias changed')
    read('/terra/v1/datasets/globe-0000000000000000/manifest',status=404)
    inspect_images(read, origin, info['blueMarble'], Path(release), providers)
