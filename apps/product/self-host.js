'use strict'

const {t,link,snippet,title} = require('./ui')

// The guide starts from published artifacts. Keep checksums and names in sync
// with the selected releases and independent of either source checkout.
function install(packages) {
  const {prefix,assets} = packages.builder
  const web = packages.sdk.assets.find(a=>a.kind==='web')
  const sums = [...assets,web].map(a=>a.sha256+'  '+(a===web?'sdk/':'containers/')+a.file)
  return `set -euo pipefail
sha256sum --check --strict <<'SUMS'
${sums.join('\n')}
SUMS
base="$PWD"
job="$(mktemp -d "$base/terra-trial.XXXXXXXX")"
echo "$job"
mkdir "$job"/{input,work,out,web}
tar -xzf "sdk/${web.file}" -C "$job/web"
tar -xzf "containers/${prefix}-tools.tar.gz" -C "$job"
docker image load --input "containers/${prefix}-builder.tar.gz"
docker image load --input "containers/${prefix}-services.tar.gz"
cd "$job/${prefix}"
source ./images.env
origin=http://127.0.0.1:18081
terra_builder() {
  docker run --rm --pull never --network none --user "$(id -u):$(id -g)" \\
    -v "$job/input:/input:ro" -v "$job/work:/work" -v "$job/out:/out" \\
    "$TERRA_BUILDER_IMAGE" "$@"
}`
}

const inputs = String.raw`docker run --rm -i --pull never --network none --user "$(id -u):$(id -g)" \
  -v "$job/input:/input" --entrypoint python3 "$TERRA_BUILDER_IMAGE" -B - <<'PY'
from array import array
from osgeo import gdal
gdal.UseExceptions()
ds = gdal.GetDriverByName("MEM").Create("", 1025, 1025, 1, gdal.GDT_UInt16)
for y in range(1025):
    row = array("H", ((x*31 + y*17 + (x ^ y)*13) % 12000 for x in range(1025)))
    ds.GetRasterBand(1).WriteRaster(0, y, 1025, 1, row.tobytes(), buf_type=gdal.GDT_UInt16)
gdal.GetDriverByName("PNG").CreateCopy("/input/height.png", ds)
PY
docker run --rm --pull never --network none --user "$(id -u):$(id -g)" \
  -v "$job/input:/input" "$TERRA_BUILDER_IMAGE" imagery sample --output /input/rgb.png
printf '%s\n' rgb.png > "$job/input/tileList.txt"`

const build = String.raw`terra_builder terrain inspect --profile planar --id ps-1k \
  --input /input/height.png --height-scale 0.00625
terra_builder terrain build --profile planar --id ps-1k \
  --input /input/height.png --height-scale 0.00625 \
  --patch-dim 64 --workers 1 --output /out/terrain
terra_builder terrain validate --input /out/terrain

terra_builder imagery inspect --profile planar --input /input/tileList.txt --output /work/input-v1
terra_builder imagery build --profile planar --input /input/tileList.txt \
  --inventory /work/input-v1/sources.jsonl --id ps-1k --output /out/imagery
terra_builder imagery validate --input /out/imagery

terra_builder dataset assemble --terrain /out/terrain --imagery /out/imagery --output /out/product
terra_builder dataset validate --terrain /out/terrain --imagery /out/imagery --input /out/product`

const host = String.raw`export TERRA_PORT=18081 TERRA_TERRAIN_ID=ps-1k
export TERRA_DATA_DIR="$job/out/terrain" TERRA_IMAGERY_DIR="$job/out/imagery"
project="terra-ps-$$-$RANDOM"
terra_stack() { docker compose -p "$project" -f compose.ps.yaml "$@"; }
trap 'terra_stack down' EXIT
terra_stack up -d --pull never --no-build
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 --max-time 5 \
  --retry-max-time 40 "$origin/readyz"
python3 -B scripts/check_ps_http.py --id ps-1k --origin "$origin" \
  --terrain "$TERRA_DATA_DIR" --imagery "$TERRA_IMAGERY_DIR"
printf '%s\n' '{"id":"ps-1k","mode":"planar"}' > "$job/web/view.json"`

const personal = String.raw`python3 -m zipfile -e "$base/terrain.zip" "$job/region"
part=01
data="$job/region/parts/$part/release"
(cd "$data" && sha256sum --check --strict SHA256SUMS)
docker run --rm --pull never --network none -v "$data:/data:ro" \
  "$TERRA_BUILDER_IMAGE" terrain validate --input /data
mkdir "$job/registry"
python3 - "$job" "$part" <<'PY'
import json, re, sys
from pathlib import Path
job, part = Path(sys.argv[1]), int(sys.argv[2])
region = json.loads((job / "region/dataset.json").read_text())
if region["schema"] != "terra.regional.v1" or not 1 <= part <= len(region["parts"]):
    raise ValueError("Invalid partition")
mode = region["mode"]
name, texture = {"globe": ("globe", "none"), "planar": ("glo90-planar", "relief")}[mode]
item = region["parts"][part-1]
rev = item["revision"]
if not re.fullmatch(name + "-[a-f0-9]{16}", rev):
    raise ValueError("Invalid revision")
(job / "registry" / (rev + ".conf")).write_text(
    f"terrain=/data/terrain\nsnapshot=/data/{name}\nrevision={rev}\ntexture={texture}\n")
view = dict(mode=mode, id=rev)
if mode == "globe":
    tile = item["tileIds"][0]
    lat = int(tile[1:3]) * (1 if tile[0]=="N" else -1)
    lon = int(tile[4:7]) * (1 if tile[3]=="E" else -1)
    view["target"] = dict(longitudeDegrees=lon+0.5, latitudeDegrees=lat+0.5, heightMeters=0)
(job / "web/view.json").write_text(json.dumps(view))
PY
cid=$(docker run -d --rm --read-only --pull never --cap-drop ALL \
  -p 127.0.0.1:18081:8080 -v "$data:/data:ro" -v "$job/registry:/registry:ro" \
  "$TERRA_SERVER_IMAGE" --registry /registry --preload --max-open 1 --workers 2 \
  --bind 0.0.0.0 --port 8080)
trap 'docker stop "$cid"' EXIT
revision=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$job/web/view.json")
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 --max-time 5 \
  --retry-max-time 40 "$origin/terra/v1/datasets/$revision/manifest"`

const firstFrame = String.raw`cat > "$job/web/index.html" <<'HTML'
<!doctype html>
<meta charset="utf-8">
<title>Terra local</title>
<div style="position:relative;height:85vh">
  <canvas style="display:block;width:100%;height:100%;touch-action:none"></canvas>
</div>
<output>Loading…</output>
<script type="module">
import {TerraViewer, bindInteraction} from './terra.mjs'
const canvas = document.querySelector('canvas')
const label = document.querySelector('output')
const viewport = () => ({width:canvas.clientWidth,height:canvas.clientHeight,devicePixelRatio})
let viewer, inputs, resize, closed = false
async function close() {
  closed = true
  resize?.disconnect()
  inputs?.destroy()
  await viewer?.destroy()
}
addEventListener('pagehide', close, {once:true})
try {
  const {mode,id,target} = await (await fetch('./view.json',{cache:'no-store'})).json()
  const globe = mode === 'globe'
  viewer = await TerraViewer.create({
    canvas, mode, viewport:viewport(), serviceOrigin:location.origin,
    manifestPath:'/terra/v1/datasets/'+id+'/manifest',
    workerUrl:'/terra_worker.js', wasmUrl:'/terra_sdk.wasm',
    ...(globe ? {imagery:false, initialView:{schema:'terra.view-state.v2', mode, target,
      rangeMeters:190000, headingDegrees:0, tiltDegrees:20}} : {})
  })
  if (closed) await viewer.destroy()
  else {
    inputs = bindInteraction(viewer, canvas)
    resize = new ResizeObserver(() => {
      if (canvas.clientWidth && canvas.clientHeight) viewer.resize(viewport())
    })
    resize.observe(canvas)
    const report = () => {
      const scene = viewer.getSceneState()
      label.textContent = id+' / '+scene.status+(scene.coverage.available ? ' / visible' : '')
    }
    viewer.on('statechange',report)
    report()
  }
} catch (error) {
  label.textContent = error.message
  await close()
}
</script>
HTML`

const serve = String.raw`python3 - "$job/web" <<'PY'
import os, sys
os.chdir(sys.argv[1])
from http.client import HTTPConnection
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
class Local(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".wasm":"application/wasm", ".mjs":"text/javascript"}
    def do_GET(self):
        if self.headers.get("Host") != "127.0.0.1:18082":
            return self.send_error(403)
        if not self.path.startswith("/terra/v1/"):
            return super().do_GET()
        conn = HTTPConnection("127.0.0.1", 18081, timeout=15)
        try:
            conn.request("GET", self.path, headers={"Accept-Encoding":"identity"})
            with conn.getresponse() as reply:
                self.send_response(reply.status)
                for field in ("Content-Type","Content-Length","X-Terra-Checksum","X-Terra-No-Descendants"):
                    if reply.getheader(field):
                        self.send_header(field, reply.getheader(field))
                self.send_header("Cache-Control","no-store")
                self.end_headers()
                self.copyfile(reply,self.wfile)
        finally:
            conn.close()
with ThreadingHTTPServer(("127.0.0.1",18082), Local) as server:
    print("http://127.0.0.1:18082/")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
PY`

module.exports = function selfHost({packages,info}) {
  return `<main class="wrap guide">
    ${title('SELF-HOST / PS 1K',['在本机运行第一张地图','Host your first map locally'],
      ['用合成的 PS 1k 高程和影像验证完整流程。已有个人地形成果时，完成第一步后直接选择 ZIP 路线。',
        'Build a synthetic PS 1k terrain and imagery pair. If you already have a personal terrain ZIP, take the ZIP path after step 1.'])}
    <div class="resource-bar">${link('/downloads/','下载四个包','Get the four packages')}${link('#ps','生成 PS 1k','Build PS 1k')}${link('#personal','个人成果 ZIP','Personal ZIP')}${link('#viewer','显示地图','Display the map')}</div>
    <section><small>01 &nbsp; / &nbsp; ${packages.builder.platform} · ${packages.builder.tag} · SDK ${info.tag}</small>
      <h2>${t('校验并导入','Verify and import')}</h2>
      <p>${t('在 Linux amd64 上准备 Docker、Compose 插件、Python 3.9+、curl 7.71+ 和 GNU 工具。使用普通用户、新开的 Bash 和本地可写空目录，确保 18081、18082 空闲。将 Builder、Server、Tools 下载到 containers/，将 SDK Web 包放在 sdk/。请先确认镜像标签没有冲突。',
        'Use Linux amd64, Docker with Compose, Python 3.9+, curl 7.71+ and GNU utilities. Start a fresh Bash session as a regular user in an empty local directory. Reserve ports 18081 and 18082. Put Builder, Server and Tools in containers/ and SDK Web in sdk/. Check for existing image tags first.')}</p>
      <p>${t('以下命令在同一个 Bash 会话中运行。四个文件都应显示 OK。记下输出的作业目录。命令出错时当前会话会退出。',
        'Run all blocks in the same dedicated Bash session. Expect four OK results and note the printed job directory. An error will end this shell.')}</p>
      ${snippet(install(packages))}
    </section>
    <section id="ps"><small>02 A &nbsp; / &nbsp; PS 1K</small>
      <h2>${t('生成一组离线样本','Generate an offline sample')}</h2>
      <p>${t('用镜像内置的 GDAL 创建 1025 × 1025 的 16 位高度图，再生成 RGB 样本。tileList.txt 每行登记一幅相对路径。全程无需访问地图服务。',
        'Generate a 1025 × 1025 UInt16 heightmap with GDAL inside the image and a matching RGB sample. Each line of tileList.txt is a relative image path. No external map service is needed.')}</p>
      ${snippet(inputs)}
      <h3>${t('构建、组合并校验数据','Build, assemble and validate')}</h3>
      <p>${t('0.00625 是这份合成样本的高度比例。地形每边 64 段，使用一个工作进程。影像为单次生产，临时 BDB 转为合包。检查组合报告的 verified_terrain 和 verified_imagery 均为 true。',
        'The height scale 0.00625 is specific to this sample. Build terrain with 64 segments per side and one worker. One-off imagery production converts temporary BDB data into a pack. Check that verified_terrain and verified_imagery are both true.')}</p>
      ${snippet(build)}
      <h3>${t('启动服务并实读 21 张瓦片','Start the services and read all 21 tiles')}</h3>
      <p>${t('地形目录和影像合包以只读方式挂载，容器内的 UID 1000 需要读取权限。检查 passed 为 true、tiles_verified 为 21。成功后跳到第 3 步。',
        'The terrain and imagery mounts are read-only. UID 1000 in the containers needs read access. Expect passed=true and tiles_verified=21. Continue to step 3.')}</p>
      ${snippet(host)}
    </section>
    <section id="personal"><small>02 B &nbsp; / &nbsp; GLO-90</small>
      <h2>${t('直接使用我的成果 ZIP','Use my terrain ZIP instead')}</h2>
      <p>${t('本路线替代 02 A。在第一步的下载目录中放入本人下载、已核对任务 SHA-256 的 terrain.zip。示例读取分区 01，其他分区请在全新试用目录中更换编号。保留平面分区的 georeference.json 与晕渲纹理。球面模式定位首幅中心并关闭影像。',
        'Skip 02 A. Put your downloaded terrain.zip in the original download directory after comparing its SHA-256 with the task. To view a different partition, change 01 and use a fresh trial. Keep georeference.json and relief for planar partitions. A globe opens on the first tile with imagery disabled.')}</p>
      <p>${t('原生服务只映射到本机回环地址，确认返回清单的 content_revision 与分区一致。此示例供可信单用户电脑使用，服务没有登录保护，不能开放到公网或转发个人预览会话。',
        'The native service maps only to loopback. Check that content_revision matches your partition. Use this on a trusted single-user machine. There is no authentication here. Keep it off the public internet and never forward personal preview sessions.')}</p>
      ${snippet(personal)}
    </section>
    <section id="viewer"><small>03 &nbsp; / &nbsp; DESKTOP WEB</small>
      <h2>${t('显示第一帧','Display the first frame')}</h2>
      <p>${t('在 SDK Web 目录生成页面。同一份清单决定平面影像模板或晕渲纹理。脚本、Worker 和 Wasm 来自同一版本。',
        'Create the page in the SDK Web directory. The manifest provides the planar imagery template or relief texture. Use scripts, Worker and Wasm from the same release.')}</p>
      ${snippet(firstFrame)}
      <h3>${t('通过同源地址访问','Use a single origin')}</h3>
      <p>${t('本地 Python 服务只从 Web 目录提供静态资源，将 /terra/v1/ 的 GET 请求转给固定的本地端口。打开 http://127.0.0.1:18082/。看到 visible 后可以拖动和缩放。若没有画面，先检查 manifest、Worker 和 Wasm 的响应与类型。',
        'This local Python server serves the Web directory and forwards /terra/v1/ GET requests to the fixed local port. Open http://127.0.0.1:18082/. Drag or zoom when visible appears. If the view is empty, check the manifest, Worker and Wasm responses and MIME types.')}</p>
      ${snippet(serve)}
      <p>${t('结束试用时关闭标签页，在终端按 Ctrl+C，然后执行 exit 退出专用 Bash。退出钩子会停止本次容器并保留作业目录。正式部署请在自己的 HTTPS 网关转发 /terra/v1/，分别配置公共与私有访问策略。',
        'To finish, close the tab, press Ctrl+C in the terminal and run exit to leave the dedicated shell. The exit trap stops the trial containers and keeps the job directory. For production, route /terra/v1/ through your own HTTPS gateway with separate public and private access controls.')}</p>
    </section>
    <div class="resource-bar">${link('/skills/','构建与托管 Skills','Build and hosting skills')}${link('/docs/quickstart/','SDK 接入','SDK quick start')}${link('/docs/#faq','常见问题','Troubleshooting')}
      ${link('/contact/?topic=integration','联系作者评估部署 →','Discuss deployment →')}</div>
  </main>`
}
