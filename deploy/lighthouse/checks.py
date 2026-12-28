"""Offline release checks and bounded local canaries for the existing Caddy host."""
import hashlib
import http.client
import ipaddress
import json
from pathlib import Path
import re
import struct
from urllib.parse import urlsplit

# Pinned existing Globe release. A different repository needs new acceptance fixtures.
REVISION = 'globe-57549e79cf5a5cc4'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def sha_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def preview_assets(info, html, load):
    original, larger = info.get('beijingDataset'), info.get('beijing128Dataset')
    runtime = info.get('beijing128Runtime')
    if original:
        require(re.fullmatch('bj-glo90-[a-f0-9]{16}', original) and
                f'data-beijing="{original}"' in html, 'Invalid Beijing preview')
    if not larger:
        require(not runtime, 'Orphaned Beijing preview runtime')
        return
    require(original and original != larger and re.fullmatch('bj-glo90-[a-f0-9]{16}', larger)
            and f'data-beijing128="{larger}"' in html and isinstance(runtime, dict),
            'Invalid Beijing 128 preview')
    base, files = runtime.get('base'), runtime.get('files')
    require(isinstance(base, str) and re.fullmatch('/assets/preview-[a-f0-9]{16}/', base)
            and f'data-beijing-sdk="{base}"' in html and isinstance(files, dict),
            'Invalid Beijing 128 runtime')
    for name in ('terra_browser_bundle.js', 'terra_worker.js', 'terra_sdk.wasm'):
        require(files.get(name) == sha(load(base + name)), 'Preview runtime mismatch: ' + name)


def production(site):
    info = json.loads((site / 'assets/release.json').read_bytes())
    html = (site / 'demo/globe/index.html').read_text()
    require(info.get('deployment') == 'production' and 'data-deployment="production"' in html,
            'Build the production site before packaging')
    preview_assets(info, html, lambda url: (site / url[1:]).read_bytes())
    inventory = json.loads((site / 'downloads/release_manifest.json').read_bytes())
    require(inventory['web_release_id'] == info['runtime']['id'] and
            inventory['sdk_version'] == info['version'] and inventory['targets'] == ['web','npm','source'],
            'SDK release mismatch')
    for name in inventory['targets']:
        path = inventory[name + '_archive']
        require(re.fullmatch(r'terra-sdk-[0-9.]+-(?:npm\.tgz|(?:source|web)\.tar\.gz)', path)
                and info[name] == '/downloads/' + path and info[name + 'Sha256'] ==
                inventory[name + '_sha256'] == sha_file(site / 'downloads' / path),
                'Archive mismatch: ' + name)
    return info


def fetch(host, port, origin, route, status=200, etag=None, stream=None):
    require(ipaddress.ip_address(host).is_private, 'Local canary host required')
    headers = {'Host':urlsplit(origin).netloc, 'Accept-Encoding':'identity', 'Connection':'close'}
    body = None
    if etag:
        headers['If-None-Match'] = etag
    if stream:
        version, z = stream
        body = struct.pack('<III', z, 0, 0)
        headers.update({'Origin':origin, 'Content-Type':f'application/vnd.terra.tiles-v{version}'})
    conn = http.client.HTTPConnection(host, port, timeout=15)
    try:
        conn.request('POST' if stream else 'GET', route, body=body, headers=headers)
        with conn.getresponse() as response:
            payload = response.read(8 * 1024 * 1024 + 1)
            require(response.status == status and len(payload) <= 8*1024*1024,
                    f'Unexpected response to {route}: {response.status}')
            return payload, {k.lower():v for k,v in response.getheaders()}
    finally:
        conn.close()


def terrain(read, snapshot):
    base = '/terra/v1/datasets/globe/'
    raw, headers = read(base+'manifest')
    read(base+'manifest', status=304, etag=headers['etag'])
    manifest = json.loads(raw)
    require(manifest['content_revision'] == REVISION and manifest['dataset_id'] == 'globe' and
            manifest['textures'][0]['url_template'] == '/terra/v1/imagery/blue-marble/{z}/{x}/{y}.jpg',
            'Wrong canonical dataset')
    path = '/terra/v1/datasets/' + REVISION + '/'
    require(manifest['bootstrap']['url'] == path+'bootstrap.bin' and
            manifest['availability']['url'] == path+'availability.bin', 'Snapshot route mismatch')
    pack = read(path+'bootstrap.bin')[0]
    index = read(path+'availability.bin')[0]
    require(pack == (snapshot/'globe.bootstrap.bin').read_bytes() and pack[:4] == b'TBT1'
            and index == (snapshot/'globe.availability.json').read_bytes(), 'Snapshot byte mismatch')
    summary = json.loads(index)
    require(summary['prefix_closed'] and summary['max_reconstructable_level'] == 21 and
            summary['detail_patch_count'] == 741992, 'Unexpected terrain coverage')
    check_records(read, path, pack)
    require(len(read(path+'patches/-134217728/109182976/-54394880')[0]) == 107, 'L20 detail mismatch')


def check_records(read, path, pack):
    require(pack[:4] == b'TBT1', 'Invalid terrain bootstrap')
    offset, first, detail, missing = 8, None, None, None
    for _ in range(struct.unpack_from('<I', pack, 4)[0]):
        kind, level, i, j, k, size = struct.unpack_from('<BBiiiI', pack, offset)
        offset += 18
        if kind == 1 and not first:
            first = ('roots/%d/%d/%d' % (i,j,k), pack[offset:offset+size])
        if kind == 2 and size and not detail:
            detail = ('patches/%d/%d/%d' % (i,j,k), pack[offset:offset+size])
        if kind == 2 and not size and not missing:
            missing = 'patches/%d/%d/%d' % (i,j,k)
        offset += size
    require(offset == len(pack) and first and detail and missing, 'Incomplete bootstrap')
    root, h = read(path+first[0])
    require(root == first[1], 'Root mismatch')
    read(path+first[0], status=304, etag=h['etag'])
    missing_body, h = read(path+missing, status=404)
    require(h.get('x-terra-no-descendants') == '1' and
            json.loads(missing_body)['error']['descendants'] == 'none', 'Missing detail proof')
    require(read(path+detail[0])[0] == detail[1], 'Detail mismatch')


def beijing_terrain(read, dataset, dimension=64):
    require(re.fullmatch('bj-glo90-[a-f0-9]{16}', dataset), 'Invalid preview dataset')
    prefix = '/terra/v1/datasets/' + dataset + '/'
    manifest = json.loads(read(prefix + 'manifest')[0])
    data = manifest['availability']
    require(manifest['dataset_id'] == dataset and manifest.get('patch_dim') == dimension
            and not manifest['textures'] and
            manifest['endpoints']['root'] == prefix + 'roots/{i}/{j}/{k}' and
            manifest['endpoints']['detail'] == prefix + 'patches/{i}/{j}/{k}' and
            data['prefix_closed'] and data['root_patch_count'] == 8 and data['detail_patch_count'] > 0,
            'Invalid Beijing terrain')
    revision = dataset.rsplit('-', 1)[1]
    folder = Path('/srv/terra/data/datasets/bj-glo90') / revision
    report = json.loads((folder/'report.json').read_bytes())
    require(report['content_revision'] == 'globe-' + revision and
            all(data[key] == report['availability'][key] for key in
                ('max_reconstructable_level', 'detail_patch_count', 'root_patch_count')),
            'Beijing revision or coverage mismatch')
    check_records(read, prefix, (folder/'globe.bootstrap.bin').read_bytes())


def verify(folder, host, port, origin, public=False, activated=False, providers=False):
    def read(route, **opts):
        return fetch(host, port, origin, route, **opts)
    site = folder/'site'
    info = production(site)
    for asset in ('assets/release.json', 'assets/terra_sdk.wasm', 'assets/terra_worker.js',
                  'assets/terra_browser_bundle.js', 'site.js', 'demo/app.js', 'demo/imagery_stream.js',
                  'demo/viewer_status.js', 'downloads/release_manifest.json', 'downloads/SHA256SUMS',
                  'downloads/terra-sdk-' + info['version'] + '.spdx.json'):
        require(read('/'+asset)[0] == (site/asset).read_bytes(), 'Static asset mismatch: ' + asset)
    for key in ('web', 'source', 'npm'):
        require(sha(read(info[key])[0]) == info[key+'Sha256'], 'Download mismatch')
    for doc in ('QUICKSTART', 'API_REFERENCE', 'DATA_AND_IMAGERY', 'ARCHITECTURE', 'RELEASE_NOTES'):
        name = 'docs/public/' + doc + '.md'
        require(read('/'+name)[0] == (site/name).read_bytes(), 'Documentation mismatch')
    html = read('/demo/globe/')[0]
    require(b'data-deployment="production"' in html, 'Offline demo on production site')
    read('/__local/imagery/status', status=404)
    preview_assets(info, html.decode('utf-8'), lambda url: read(url)[0])
    if activated and info.get('beijingDataset'):
        beijing_terrain(read, info['beijingDataset'])
        if info.get('beijing128Dataset'):
            beijing_terrain(read, info['beijing128Dataset'], dimension=128)
    terrain(read, folder/'snapshot')
    if not public:
        return
    require(b'esri-world-imagery' in html, 'Missing provider injection')
    if activated:
        require(json.loads(read('/terra/v1/datasets/ps-1k/manifest')[0])['dataset_id'] == 'ps-1k',
                'Planar service unavailable')
        read('/terra/v1/imagery/ps-1k/0/0/0.jpg')
    base = '/terra/v1/imagery/'
    def probe(path, z, version, address):
        image, fields = read(base+path+'/'+address)
        require(image.startswith((b'\xff\xd8', b'\x89PNG')) and
                fields['x-terra-imagery-stream'] == str(version), 'Bad tile: '+path)
        result, fields = read(base+path+'/batch', stream=(version,z))
        require(fields['content-type'] == f'application/vnd.terra.tiles-v{version}'
                and struct.unpack_from('<HHI', result) == (0, 200, len(image))
                and result[16 if version == 1 else 20:] == image, 'Bad batch: '+path)
    probe('blue-marble', 0, 1, '0/0/0.jpg')
    for grid, epsg in [('c',4490), ('w',3857)]:
        value = json.loads(read(base+'tianditu-img-'+grid+'/manifest')[0])
        require(value['srs'] == f'EPSG:{epsg}' and value['url_template'] ==
                origin + base + 'tianditu/img-' + grid + '/{z}/{x}/{y}.jpg', 'WMTS profile mismatch')
    if providers:
        probe('tianditu/img-c', 0, 1, '0/0/0.jpg')
        probe('tianditu/img-w', 1, 2, '1/0/0.jpg')
        for name in ('bing-aerial','esri-world-imagery'):
            if name.encode() in html:
                descriptor = json.loads(read(base+'aerial/'+name)[0])
                require(descriptor['options']['id'] == name, 'Wrong aerial provider')
                probe('aerial/'+name, 1, 2, '0' if descriptor['kind']=='metadata' else '1/0/0')
