"""Bounded HTTP verification of the published downloads against a trusted site build."""
import argparse
import hashlib
import http.client
import json
from pathlib import Path
from urllib.parse import urlsplit


def read(host, authority, path, expected, limit, offset=None):
    headers = {'Host': authority, 'Connection': 'close', 'Accept-Encoding': 'identity'}
    if offset is not None:
        headers['Range'] = f'bytes={offset}-{offset + limit - 1}'
    conn = http.client.HTTPConnection(host, timeout=20)
    try:
        conn.request('GET', path, headers=headers)
        with conn.getresponse() as res:
            body = res.read(limit + 1)
            if res.status != expected or len(body) > limit:
                raise ValueError(f'Unexpected response {res.status} for {path}')
            return body, res.getheader('Content-Range')
    finally:
        conn.close()


def verify(site, origin, loopback):
    target = urlsplit(origin)
    if target.scheme != 'http' or target.username or not target.hostname or target.netloc != origin[7:]:
        raise ValueError('Expected the HTTP origin without a trailing slash')
    host = '127.0.0.1' if loopback else target.netloc

    def same(name):
        expected = (site/name).read_bytes()
        url = '/' + (name[:-10] if name.endswith('index.html') else name)
        body, _ = read(host, target.netloc, url, 200, len(expected))
        if body != expected:
            raise ValueError('Unexpected published file ' + url)

    for file in ['index.html','downloads/index.html','skills/index.html','docs/self-host/index.html',
                 'assets/release.json','downloads/index.json','downloads/release_manifest.json','downloads/SHA256SUMS']:
        same(file)
    groups = json.loads((site/'downloads/index.json').read_bytes())
    same('downloads/terra-sdk-' + groups['sdk']['tag'][1:] + '.spdx.json')
    for file in ['manifest.json','SHA256SUMS','index.html']:
        same(groups['builder']['base'].lstrip('/') + file)
    for group in ['sdk','builder']:
        for asset in groups[group]['assets']:
            path, size = asset['url'], asset['bytes']
            if not path.startswith('/downloads/') or '..' in path:
                raise ValueError('Expected a local download')
            if loopback or size < 2**20:
                body, _ = read(host, target.netloc, path, 200, size)
                if len(body) != size or hashlib.sha256(body).hexdigest() != asset['sha256']:
                    raise ValueError('Wrong bytes for ' + path)
                print('SHA256 OK', path, size, flush=True)
                del body
            if size >= 2**20:
                with (site/path[1:]).open('rb') as src:
                    for start in [0,size-4096]:
                        src.seek(start)
                        block, header = read(host,target.netloc,path,206,4096,start)
                        if block != src.read(4096) or header != f'bytes {start}-{start+4095}/{size}':
                            raise ValueError('HTTP range mismatch: ' + path)
                print('Range OK', path, size, flush=True)
    read(host, target.netloc, '/downloads/terra-sdk-0.2.0-source.tar.gz', 404, 65536)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('site', type=Path)
    parser.add_argument('origin')
    parser.add_argument('--loopback', action='store_true')
    args = parser.parse_args()
    verify(args.site, args.origin, args.loopback)
