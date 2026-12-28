# Demo 站点与影像网关

这里维护静态产品页的同源入口和可选影像服务。地形清单、索引与浅层包由独立的地形服务提供。本进程只转发固定的地形路径，既不挂载地形库，也不编译 SDK。

双地形模式通过 `GET /api/datasets/v1/catalog` 提供公共球面来源和图源配置，不包含个人任务。可选上一版修订和多库部署参见[部署手册](../deploy/globe/README.md)。私有地形及影像请求由边缘在通用影像匹配之前转给区域 API，不能直接映射到公共网关。

## 本地运行

先从仓库根目录构建静态站点，再进入本目录运行。需要 Node.js 22.15 或更新版本，无需安装 npm 依赖。

```sh
SITE_ROOT="$PWD/../dist/site" HOST=127.0.0.1 PORT=8090 \
  TERRA_TERRAIN_ORIGIN=http://127.0.0.1:8081 \
  node server.js
```

打开 `http://127.0.0.1:8090/` 查看产品页。未配置任何第三方凭据时，可以使用默认离线示例。连接地形服务后，打开 `/demo/globe/?imagery=none` 查看纯地形。

也可用 `docker build -t terra-demo-gateway .` 构建。容器使用 UID/GID 1000。将构建输出以只读目录挂载并设置 `SITE_ROOT`。不要将仓库根、密钥、数据目录或日志目录用作站点根。

## 工作站单上游模式

先在环境中将 `TERRA_UPSTREAM_ORIGIN` 设为受信任的 Terra 网关 HTTP origin，再启动宿主机进程。不要包含路径、凭据、查询串或尾斜杠。此变量为空时保留独立部署模式，默认不启用任何第三方图源。

```sh
SITE_ROOT="$PWD/../dist/site" HOST=127.0.0.1 PORT=18766 \
  TERRA_UPSTREAM_ORIGIN="${TERRA_UPSTREAM_ORIGIN:?missing HTTP origin}" \
  node server.js
```

中继模式供本机浏览器同源访问，影像要求回环连接和匹配的 Host。所有地形、平面参考数据、Blue Marble、天地图 C/W、Bing 与 Esri 都仅请求指定网关。其他直连图源、地形地址和本地凭据均被忽略。静态站点默认展示内容由构建站点时的配置决定。

- 全球地形转发保留版本化 URL、ETag、缓存有效期与经校验的缺失提示。同一记录的并发读取共享请求，取消最后一个订阅时释放上游。
- Blue Marble、img_c、img_w 按需从同一上游取片，在本机按图源独立缓存，按 v1 或 v2 输出批流。
- Bing、Esri 向上游请求公开图层描述。航拍批流原样转发并校验每帧，私有响应只保留浏览器授权的缓存期限。若整次请求收到 HTTP 409，先重新发现图层，仅在描述未变化时重试一次。

## 环境

| 变量 | 用途 |
|---|---|
| `HOST`、`PORT` | 默认监听 `0.0.0.0:8080` |
| `TERRA_UPSTREAM_ORIGIN` | 工作站单上游模式，仅供本机 HTTP 回环访问。与下列直连图源独立 |
| `SITE_ROOT` | 可选的静态站点目录，留空时只提供 API |
| `TERRA_TERRAIN_ORIGIN` | 地形网关或基础服务的 HTTP origin，默认 `http://terrain-gateway:8080` |
| `TERRA_SRTM_REVISION`、`TERRA_GLO90_REVISION`、`TERRA_GLO90_ORIGIN` | 双地形部署时三项一起填写。多库服务可复用同一上游，内容修订必须不同。两个不同的 16 位小写十六进制修订，SRTM 使用原地形上游和 `globe` 别名，GLO-90 使用另一只读快照服务。分别校验 64、128 网格和实际修订，拒绝未知版本 |
| `TERRA_BLUE_MARBLE_REVISION` | 全球合包修订 `img-<24hex>`。清单、GET 和批流按同一版本取片，兼容无版本别名。固定版本时关闭该图层的逐片磁盘缓存 |
| `TERRA_IMAGERY_TUNNEL_ORIGIN` | 可选的同机 SSH 隧道入口，仅允许 `http://localhost:<端口>`。必须配置保留实际 Host 的隧道代理，来源头与该入口逐一匹配 |
| `TERRA_PLANAR_ORIGIN` | 可选的内网 HTTP 服务，提供 ps-1k 地形记录和同源 L0 至 L2 纹理瓦片 |
| `TERRA_IMAGERY_PUBLIC_ORIGIN` | 直连图源模式启用影像时必填，为浏览器地址栏的精确 origin，例如 `http://127.0.0.1:8090`，无路径或尾斜杠 |
| `TERRA_IMAGERY_ORIGIN` | 可选的内网 HTTP 影像服务，需提供 `/terra/v1/imagery/blue-marble/{z}/{x}/{y}.jpg` |
| `TIANDITU_TOKEN` | 默认由服务端直接向 WMTS 请求天地图 img_c 与 img_w |
| `TERRA_TIANDITU_C_ORIGIN` | 可选的独立 HTTP 服务，配置后 img_c 使用该上游，img_w 继续使用服务端密钥 |
| `BING_MAPS_KEY` | 通过元数据发现 Bing 图源，可同时设置 `TERRA_BING_LABELS=1` |
| `TERRA_BING_AERIAL_GENERATION` | 可选的固定航拍版本号，只有在未配置 Bing 密钥时才生效 |
| `TERRA_ESRI_MAPSERVER`、`TERRA_ESRI_TOKEN` | ArcGIS 域名下的 HTTPS MapServer 地址及可选服务端令牌 |
| `TERRA_TERRAIN_CONCURRENCY`、`TERRA_IMAGERY_CONCURRENCY` | 地形默认 12，直连影像默认 24，工作站影像默认 32，范围 1 至 64 |
| `TERRA_TERRAIN_MEMORY_MIB` | 全球地形内存缓存，默认 16 MiB，范围 0 至 256 |
| `TERRA_IMAGERY_CACHE_DIR` | 可选的独占可写缓存目录，要求绝对路径，留空关闭磁盘缓存 |
| `TERRA_IMAGERY_MEMORY_MIB`、`TERRA_IMAGERY_DISK_MIB`、`TERRA_IMAGERY_TTL_SECONDS` | 每个图源的缓存上限，默认 16 MiB、128 MiB 和 86400 秒。仅在上游允许时缓存 |

按需启用获得授权的图源。只向服务进程注入凭据，不在前端、Git 或构建镜像中存放。反向代理应保留浏览器的 Host 与 Origin，转发批流时关闭响应缓冲。启用 Bing 或 Esri 后，服务在发送球面 Demo 页面时注入可用图层名称和同源 URL 前缀。

GET 与批流 POST 仅接受固定图层和受限坐标。Blue Marble 与 img_c 使用 v1，img_w 和航拍使用 v2。单批最多 512 条，同时最多 4 个批次。不要将同源检查作为身份认证。对外提供服务时，请在入口层根据站点需求配置 HTTPS、访问授权和流量配额。

`GET /healthz` 仅返回网关进程状态，不探测图源。切勿用浏览器循环打开站点来探测服务。

## 本机控制面

`GET /__local/imagery/status` 只接受本进程所在网络命名空间的回环访问与匹配的本机 Host。容器中应在容器内部读取。边缘层禁止转发 `/__local/`，服务也会拒绝含 Forwarded、X-Forwarded-* 或 X-Real-IP 的控制请求。

此接口不会触发任何数据请求。退出自动化和所有浏览器后，在控制面确认 `activeRequests`、`activeUpstreamRequests`、`openSockets`、`terrain.pending` 和 `imagery` 中的 `active`、`pending`、`batches` 全部归零。间隔至少 3 秒读取两次，核对同一 `pid`、`started` 及完整计数快照未变化。

- `apiRequests` 计数数据 API 请求，`upstreamRequests` 计数实际发出的上游请求，含重试。
- `dataRequests` 沿用地形及普通影像的逻辑请求口径。航拍发现与瓦片另计入 `perSource`，`enabled` 与 `modes` 表示可发现的航拍入口。
- `terrain`、`imagery.perSource` 分别记录地形与影像的缓存命中、合并和在途工作。

## 验证与来源

```sh
node --test tests/*.test.js
```

测试仅使用回环端口、合成 PNG 与模拟图源，覆盖静态站点、路径边界、无凭据地形转发、两套 WMTS 矩阵、内存与磁盘缓存、批流、重发现、请求取消、同源校验与控制面静默。

`lib/` 是从 MIT 许可的 Terra SDK 0.2.0 导入的图像检查、元数据读取、瓦片坐标和相关辅助模块。它们固定在本仓中，网关启动不需要安装或挂载 SDK。
