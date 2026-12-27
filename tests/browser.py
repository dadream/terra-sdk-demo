"""Render the static site's own globe and the downloaded example over loopback."""
import argparse
import functools
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import signal
import subprocess
import tempfile
import threading


PAGE = b"""<!doctype html><meta charset="utf-8"><title>Terra smoke test</title>
<iframe width="960" height="600"></iframe>
<script>
const frame = document.querySelector('iframe')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function exercise(path, demo) {
  await new Promise(resolve => { frame.onload = resolve; frame.src = path })
  const win = frame.contentWindow
  let instance
  try {
    if (!demo) instance = await win.eval('mapReady')
    const end = performance.now() + 20000
    let status
    while (performance.now() < end) {
      if (demo) instance = win.__terraProductDemo
      const message = win.document.querySelector('#error-message,#message')?.textContent
      if (message) throw Error(path + ' ' + message)
      status = instance?.viewer.getStatus()
      if (status?.scene.error) throw Error(status.scene.error)
      if (status?.scene.ready && status.renderer.draws.submitted > 0) {
        if (status.imageryId !== 'grid') throw Error('Expected generated grid')
        const range = status.view.rangeMeters
        if (demo) win.document.querySelector('#zoom-in').click()
        else instance.viewer.camera.zoomBy(.78)
        await delay(300)
        if (instance.viewer.camera.getView().rangeMeters >= range) throw Error('Zoom failed')
        return {path, draws: status.renderer.draws.submitted, layer: status.imageryId}
      }
      await delay(100)
    }
    throw Error(path + ' not ready: ' + JSON.stringify(status?.scene))
  } finally {
    if (instance) await instance.destroy()
    frame.src = 'about:blank'
  }
}
async function run() {
  const demo = await exercise('/demo/globe/', true)
  const example = await exercise('/assets/example.html?sample=grid&execution=direct', false)
  return {demo, example}
}
run().catch(error => ({error: String(error)})).then(result =>
  fetch('/result', {method: 'POST', body: JSON.stringify(result)}))
</script>"""


def run(args):
    done = threading.Event()
    paths, result = [], {}

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            paths.append(self.path)
            if self.path == '/check':
                self.send_response(200)
                self.send_header('Content-Type', 'text/html')
                self.end_headers()
                self.wfile.write(PAGE)
            else:
                super().do_GET()

        def do_POST(self):
            if self.path != '/result':
                self.send_error(404)
                return
            result.update(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            self.send_response(204)
            self.end_headers()
            done.set()

    site = Path(__file__).resolve().parents[1] / 'dist/site'
    handler = functools.partial(Handler, directory=str(site))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, tempfile.TemporaryDirectory() as tmp:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            command = [args.chromium, '--disable-dev-shm-usage',
                       '--no-first-run', '--disable-background-networking', '--disable-default-apps',
                       '--disable-extensions', '--disable-sync', '--use-gl=angle', '--user-data-dir=' + tmp,
                       '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
            if args.display:
                command.extend(['--use-angle=gl', '--ignore-gpu-blocklist'])
            else:
                command.extend(['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
            if args.isolated_container:
                command.append('--no-sandbox')
            command.append('http://127.0.0.1:%d/check' % server.server_port)
            with subprocess.Popen(command, start_new_session=True) as browser:
                try:
                    if not done.wait(55):
                        raise TimeoutError('No result from Chromium: ' + str(paths))
                finally:
                    if browser.poll() is None:
                        os.killpg(browser.pid, signal.SIGTERM)
                        try:
                            browser.wait(5)
                        except subprocess.TimeoutExpired:
                            os.killpg(browser.pid, signal.SIGKILL)
                            browser.wait(5)
        finally:
            server.shutdown()
            thread.join()
    if 'error' in result or 'demo' not in result or 'example' not in result:
        raise RuntimeError(str(result))
    if any(path.startswith(('/terra/', '/grid/')) for path in paths):
        raise RuntimeError('Unexpected data requests: ' + str(paths))
    if not any(path.startswith('/assets/terra_worker.js') for path in paths):
        raise RuntimeError('Missing Worker load')
    print(json.dumps(result))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', default='chromium')
    parser.add_argument('--display', action='store_true', help='Use a local or virtual X11 display')
    parser.add_argument('--isolated-container', action='store_true',
                        help='Disable the Chromium sandbox only inside an isolated offline test container')
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    run(parser.parse_args())
