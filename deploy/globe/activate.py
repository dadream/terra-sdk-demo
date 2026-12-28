"""Activate one previously built Globe stack and its regional preview on Lighthouse."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
import sqlite3
import time
from urllib.parse import urlsplit

from probe import client, probe, check

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lighthouse'))
import switch

API = 'terra-regional-api-1'
TUNNEL = 'terra-regional-tunnel-1'
BEGIN = '    # BEGIN terra-globe'
END = '    # END terra-globe'
FILES = ('api.js','store.js','schema.sql','worker.py')
WORKER = 'terra-regional-worker.service'


def tunnel_config(current, alias):
    check(re.fullmatch(r'tgw-[a-f0-9]{12}',alias), 'Unexpected alias')
    marker = '    handle {\n        reverse_proxy terra-edge-1:80'
    check(current.count(marker) == 1 and 'reverse_proxy td-api:8080' in current, 'Tunnel layout changed')
    check(current.count(BEGIN) == current.count(END) <= 1, 'Ambiguous tunnel marker')
    if BEGIN in current:
        current = re.sub(re.escape(BEGIN)+r'.*?'+re.escape(END)+'\n','',current,flags=re.S)
    block = f"""{BEGIN}
    @globe path /demo/globe/ /demo/globe/index.html /terra/v1/imagery/blue-marble/* /terra/v1/imagery/tianditu* /terra/v1/imagery/aerial/*
    handle @globe {{
        reverse_proxy {alias}:8080 {{
            header_up -Cookie
            header_up -Authorization
        }}
    }}
{END}
"""
    route = '    @production path /api/terrain/v1/* /terra/v1/datasets/job-*'
    full = route + ' /terra/v1/imagery/job-*'
    current = current.replace(route+'\n',full+'\n')
    check(current.count(full+'\n') == 1, 'Missing private imagery rule')
    return current.replace(marker,block+marker)


def details(name):
    return json.loads(switch.sudo('docker','inspect',name))[0]


def mounted(name, dest):
    matches = [Path(item['Source']) for item in details(name)['Mounts']
               if item['Destination'] == dest and not item['RW'] and item['Type'] == 'bind']
    check(len(matches) == 1 and matches[0].owner() == Path.home().owner(), 'Unexpected deployment mount')
    return matches[0]


def idle():
    # The worker reclaims an interrupted job on restart. Never cut over mid-build.
    state = Path(next(m['Source'] for m in details(API)['Mounts'] if m['Destination']=='/state'))
    db = sqlite3.connect((state/'jobs.sqlite').as_uri()+'?mode=ro', uri=True)
    try:
        check(not db.execute('SELECT 1 FROM jobs WHERE finished IS NULL LIMIT 1').fetchone(),
              'Wait for regional jobs to finish before switching')
    finally:
        db.close()


def apply(inputs, paths):
    # Close the submission window before the final idle check and worker replacement.
    switch.sudo('docker','stop',API)
    try:
        idle()
        replace_files(inputs,paths)
    finally:
        switch.sudo('docker','start',API)
    time.sleep(2)
    switch.sudo('systemctl','is-active','--quiet',WORKER)
    for name in [API,TUNNEL]:
        check(details(name)['State']['Running'], name+' failed to start')


def replace_files(inputs, paths):
    for name in FILES:
        new = paths[name].with_name(name + '.next')
        new.write_bytes((inputs/name).read_bytes())
        new.chmod(0o644)
        new.replace(paths[name])
    # Keep the bind-mounted tunnel inode. Caddy loads it only on restart.
    paths['Tunnel.Caddyfile'].write_bytes((inputs/'Tunnel.Caddyfile').read_bytes())
    switch.sudo('docker','restart',TUNNEL)
    switch.sudo('systemctl','restart',WORKER)


def release(action, folder, pack, service, providers):
    check(folder.parent == switch.GATEWAYS and re.fullmatch('tgw-[a-f0-9]{12}',folder.name),
          'Use an isolated gateway release directory')
    origin = switch.public_origin()
    if action in ('verify','activate'):
        demo = details(service)
        check(mounted(service,'/srv/site') == folder/'site', 'Unexpected site')
        net = demo['NetworkSettings']['Networks']['terra_default']
        check(folder.name in net['Aliases'], 'Wrong public alias')
        probe(net['IPAddress'],8080,origin,folder,pack,providers=providers)
    def public():
        probe('127.0.0.1',80,origin,folder,pack,edge=True)
        local = 'http://localhost:18769'
        probe('127.0.0.1',18769,local,folder,pack,edge=True)
        request = client('127.0.0.1',18769,local)
        request('/api/terrain/v1/jobs',status=401)
        request('/api/terrain/v1/shares/session',status=404)
        plain = client('127.0.0.1',80,origin)
        for kind in ('imagery','datasets'):
            plain('/terra/v1/'+kind+'/job-'+'a'*32+'/manifest',status=403)
        request('/terra/v1/imagery/job-'+'a'*32+'/manifest',status=401)
        request('/terra/v1/datasets/job-'+'a'*32+'/manifest',status=401)
    if action == 'public':
        return public()
    if action == 'verify':
        return
    api = mounted(API,'/app')
    idle()
    workdir = switch.sudo('systemctl','show','-p','WorkingDirectory','--value',WORKER).strip()
    check((Path(workdir)/'production').resolve() == api.resolve(), 'Unexpected worker code path')
    paths = {name:api/name for name in FILES}
    paths['Tunnel.Caddyfile'] = mounted(TUNNEL,'/etc/caddy/Caddyfile')
    backup = folder/'regional-before'
    new = folder/'regional'
    if action == 'rollback':
        check(all(paths[k].read_bytes() == (new/k).read_bytes() for k in paths),
              'Regional release changed since activation')
        switch.rollback(folder)
        return apply(backup,paths)
    check(action == 'activate' and not (folder/'rollback').exists(), 'Use a fresh candidate')
    config = new/'Tunnel.Caddyfile'
    config.write_text(tunnel_config(paths[config.name].read_text(),folder.name))
    switch.sudo('docker','run','--rm','--pull','never','--network','none',
                '-e','EDGE_HOST='+urlsplit(origin).hostname,
                '-v',str(config)+':/etc/caddy/Caddyfile:ro',details(TUNNEL)['Image'],
                'caddy','validate','--config','/etc/caddy/Caddyfile','--adapter','caddyfile')
    compile((new/'worker.py').read_bytes(),'worker.py','exec')
    for name in ('api.js','store.js'):
        switch.sudo('docker','run','--rm','--pull','never','--network','none',
                    '-v',str(new)+':/app:ro',details(API)['Image'],'node','--check','/app/'+name)
    backup.mkdir(mode=0o700)
    for name,target in paths.items():
        (backup/name).write_bytes(target.read_bytes())
    try:
        apply(new,paths)
        switch.switch(folder,origin,public)
    except BaseException:
        apply(backup,paths)
        raise


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['verify','activate','public','rollback'])
    parser.add_argument('folder',type=Path)
    parser.add_argument('pack',type=Path)
    parser.add_argument('--demo',default='terra-globe-demo-1')
    parser.add_argument('--providers',action='store_true')
    args = parser.parse_args()
    release(args.action,args.folder,args.pack,args.demo,args.providers)
