#!/usr/bin/env python3
"""Create, stage and explicitly activate a pinned Lighthouse candidate."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import tempfile
import time

from checks import REVISION, fetch, production, require, sha, sha_file, verify
from switch import ENV, GATEWAYS, ROOT, public_origin, rollback, sudo, switch

DATABASE = Path('/srv/terra/data/datasets/globe/v1/terrain')
INPUT = '/db/global_srtm_tol2'
SOURCES = ('checks.py','release.py','switch.py','compose.yaml','edge.yaml','database.sha256')
IMAGES = dict(builder='terra-builder', server='terra-terrain-server',
              gateway='terra-terrain-gateway', demo='terra-sdk-demo')


def site_files(site):
    require(site.is_dir() and not site.is_symlink(), 'Site directory required')
    result = []
    for path in sorted(site.rglob('*')):
        require(not path.is_symlink() and re.fullmatch('[A-Za-z0-9][A-Za-z0-9_.-]*', path.name),
                'Unexpected site path ' + path.name)
        if path.is_dir():
            continue
        require(path.is_file() and (path.name in ('LICENSE','SHA256SUMS') or path.suffix in
                ('.html','.js','.css','.json','.md','.wasm','.tgz','.gz','.png','.jpg','.svg','.woff2')),
                'Unexpected site asset ' + path.name)
        result.append(path)
    return result


def inventory(folder):
    paths = [folder/name for name in (*SOURCES, 'images.json')]
    if (folder/'images.tar').exists():
        paths.append(folder/'images.tar')
    paths.extend(site_files(folder/'site'))
    require(all(p.is_file() and not p.is_symlink() for p in paths), 'Invalid package file')
    return ''.join(sha_file(p) + '  ' + str(p.relative_to(folder)) + '\n' for p in paths)


def check(folder):
    manifest = inventory(folder)
    require(folder.name == 'tgw-' + sha(manifest.encode())[:12]
            and (folder/'files.sha256').read_text() == manifest, 'Changed candidate')
    production(folder/'site')
    images = json.loads((folder/'images.json').read_text())
    require(images.keys() == IMAGES.keys() and all(re.fullmatch('sha256:[a-f0-9]{64}', ref)
            for ref in images.values()), 'Expected four pinned image IDs')
    return images


def pack(args):
    site = args.site.resolve()
    site_files(site)
    production(site)
    out = args.out.resolve()
    require(out != site and site not in out.parents, 'Output must be outside site')
    images = {}
    for name in IMAGES:
        ref = getattr(args, name + '_image')
        require(not ref.startswith('-'), 'Invalid image name')
        images[name] = subprocess.check_output(['docker','image','inspect','--format','{{.Id}}',ref],
                                               timeout=30, text=True).strip()
    out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        folder = Path(temp)/'package'
        folder.mkdir()
        shutil.copytree(site, folder/'site', symlinks=True)
        for name in SOURCES:
            shutil.copyfile(Path(__file__).parent/name, folder/name)
        (folder/'images.json').write_text(json.dumps(images, sort_keys=True)+'\n')
        if args.bundle_images:
            subprocess.run(['docker','image','save','--output',folder/'images.tar', *images.values()],
                           timeout=3600, check=True)
        manifest = inventory(folder)
        (folder/'files.sha256').write_text(manifest)
        digest = sha(manifest.encode())
        target = out/('tgw-' + digest[:12])
        require(not target.exists(), 'Use a new output directory')
        folder.rename(target)
    check(target)
    print(target, 'manifest SHA-256', digest)
    return target


def compose(folder, live, *args):
    flags = ['--project-name',folder.name]
    if live:
        flags += ['--env-file',ENV]
        optional = ROOT/'gateway.env'
        if sudo('find',ROOT,'-maxdepth','1','-name',optional.name,'-type','f','-print').strip():
            flags += ['--env-file',optional]
    flags += ['--env-file',folder/'runtime.env','-f',folder/'compose.yaml']
    if live:
        flags += ['-f',folder/'edge.yaml']
    return sudo('docker','compose',*flags,*args).strip()


def runtime(folder, images):
    for ref in images.values():
        require(sudo('docker','image','inspect','--format','{{.Id}}',ref).strip() == ref,
                'Missing pinned image')
    values = dict(DATABASE_DIR=DATABASE, GATEWAY_ALIAS=folder.name,
                  RUN_UID=os.getuid(), RUN_GID=os.getgid())
    values.update({k.upper()+'_IMAGE':v for k,v in images.items()})
    return ''.join(f'{key}={value}\n' for key,value in values.items())


def snapshot(folder, images, prepare):
    action = (['prepare','--input',INPUT,'--output','/snapshot','--checksums','/expected.sha256']
              if prepare else ['validate','--input','/snapshot','--database',INPUT])
    sudo('docker','run','--rm','--pull','never','--network','none','--cpus','1','--memory','600m',
         '--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
         '--user',f'{os.getuid()}:{os.getgid()}','--tmpfs','/tmp:rw,size=64m',
         '-v',str(DATABASE)+':/db:ro','-v',str(folder/'database.sha256')+':/expected.sha256:ro',
         '-v',str(folder/'snapshot')+':/snapshot:'+('rw' if prepare else 'ro'),images['builder'],
         *action, timeout=3600)
    report = json.loads((folder/'snapshot/report.json').read_text())
    require(report['storage'] == 'external' and report['content_revision'] == REVISION and
            (folder/'snapshot/database.sha256').read_bytes() == (folder/'database.sha256').read_bytes(),
            'Wrong snapshot')


def endpoint(folder, live, name, origin):
    container = compose(folder, live, 'ps','-q',name)
    require(re.fullmatch('[a-f0-9]{12,64}', container), 'Expected one running ' + name)
    expression = '{{(index .NetworkSettings.Networks "' + folder.name + '_backend").IPAddress}}'
    host = sudo('docker','inspect','--format',expression,container).strip()
    # The terrain gateway streams and hashes the entire DB before listening.
    deadline = time.monotonic()+900
    while True:
        try:
            result = json.loads(fetch(host,8080,origin,'/healthz')[0])
            require(result['status'] == 'ok' and
                    (name == 'demo' or result['revision'] == REVISION), 'Unexpected gateway')
            return container, host
        except OSError:
            if time.monotonic() >= deadline or sudo('docker','inspect','--format',
                    '{{.State.Running}}',container).strip() != 'true':
                raise
            time.sleep(2)


def quiet(container):
    script = """fetch('http://127.0.0.1:8080/__local/imagery/status',
        {signal:AbortSignal.timeout(3000)}).then(r=>r.json()).then(v=>console.log(JSON.stringify(v)))"""
    def status():
        return json.loads(sudo('docker','exec',container,'node','-e',script,timeout=10))
    for _ in range(10):
        state = status()
        if not (state['activeRequests'] or state['activeUpstreamRequests'] or state['openSockets']
                or state['terrain']['pending'] or any(state['imagery'][k]
                for k in ('active','batches','pending'))):
            time.sleep(3)
            require(state == status(), 'Gateway traffic has not stopped')
            return
        time.sleep(1)
    raise RuntimeError('Gateway has active requests')


def candidate(folder, live, origin, providers):
    compose(folder,live,'up','-d','--pull','never','--no-build')
    endpoint(folder,live,'terrain-gateway',origin)
    container, host = endpoint(folder,live,'demo',origin)
    try:
        verify(folder,host,8080,origin,public=live,providers=providers)
    finally:
        quiet(container)
    return container


def stage(folder):
    images = check(folder)
    require(DATABASE.is_dir() and not (folder/'runtime.env').exists(), 'Missing DB or used candidate')
    require(not sudo('docker','ps','-aq','--filter','label=com.docker.compose.project='+folder.name).strip(),
            'Existing project')
    if (folder/'images.tar').exists():
        sudo('docker','image','load','--input',folder/'images.tar',timeout=3600)
    with (folder/'runtime.env').open('x') as output:
        output.write(runtime(folder,images))
    (folder/'cache').mkdir()
    (folder/'snapshot').mkdir()
    snapshot(folder, images, True)
    try:
        candidate(folder,False,'http://localhost',False)
        (folder/'candidate.ok').write_text(folder.name + '\n')
    except BaseException:
        compose(folder,False,'down','--timeout','8')
        raise


def activate(folder, providers):
    images = check(folder)
    require((folder/'candidate.ok').read_text().strip() == folder.name and
            not (folder/'rollback').exists() and (folder/'runtime.env').read_text() == runtime(folder,images),
            'Stage a fresh candidate with this account before activation')
    snapshot(folder,images,False)
    origin = public_origin()
    try:
        container = candidate(folder,True,origin,providers)
        def public_checks():
            try:
                verify(folder,'127.0.0.1',80,origin,public=True,activated=True)
            finally:
                quiet(container)
        switch(folder,origin,public_checks)
    except BaseException:
        # Leave the stack running if we cannot establish which edge is live.
        if not (folder/'rollback/pending.json').exists() or (folder/'rollback/restored.ok').exists():
            compose(folder,True,'down','--timeout','8')
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest='action',required=True)
    bundle = actions.add_parser('pack')
    bundle.add_argument('--site',type=Path,required=True)
    bundle.add_argument('--out',type=Path,required=True)
    for name, tag in IMAGES.items():
        bundle.add_argument('--'+name+'-image',default=tag+':local')
    bundle.add_argument('--bundle-images',action='store_true')
    actions.add_parser('stage')
    actions.add_parser('activate').add_argument('--probe-providers',action='store_true')
    actions.add_parser('rollback')
    args = parser.parse_args()
    if args.action == 'pack':
        pack(args)
        return
    folder = Path.cwd()
    require(folder.parent == GATEWAYS and re.fullmatch('tgw-[0-9a-f]{12}',folder.name)
            and folder == Path(__file__).resolve().parent, 'Run inside installed candidate')
    def interrupted(*_):
        raise KeyboardInterrupt()
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGHUP, interrupted)
    os.umask(0o077)
    lock = os.open(folder.parent,os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == 'stage':
            stage(folder)
        elif args.action == 'activate':
            activate(folder,args.probe_providers)
        else:
            rollback(folder)
        print(args.action,folder.name,'verified')
    finally:
        os.close(lock)


if __name__ == '__main__':
    main()
