# 49 区域地形生产

> 49 已接入[合包版 Globe](../globe/README.md)。原地同步站点及单独覆盖隧道配置可能使双地形版本或影像来源校验失效。更新共用站点、区域 API 和隧道时使用同一候选版本。

2026-12-29 既有部署记录。网页、任务 API 和单队列执行器由 Demo 维护。Builder 提供镜像和数据契约。当时 SDK 预览复用北京 128 的完整 Web 运行时。下文公网配置供新版本部署，尚未启用。详见[产品说明](../../docs/GLO90_TERRAIN_DEMO.md)。

## 试用入口

- 公网 HTTP 的 `/demo/terrain/` 允许浏览格网、选择 1–4 幅和导出输入。未提供有效 HTTPS 时，页面不创建登录表单。服务端对明文入口拒绝注册、登录、任务及成果请求。
- 在可登录 49 的工作站执行下列命令并保留该终端，打开 [生产页](http://localhost:18769/demo/terrain/)。结束后按 Ctrl+C 关闭转发。任务在 49 持续运行。使用 `localhost` 访问，端口与受信任来源配置保持一致。

```bash
ssh -o ExitOnForwardFailure=yes -N -L 127.0.0.1:18769:127.0.0.1:18769 cloud-bj
```

首次注册提供唯一用户名和 12–128 字符的密码，邮箱和电话可留空。登录后可提交任务、退出、再次登录查看任务。请保管密码，试用版没有密码重置。选择“北京四幅”可对比球面与平面，依次提交。下载包可独立校验。查看地形使用同源私有服务。任务链接和数据集链接不能替代会话。限时分享可用专用链接换取只读会话，接收方也需要同一安全入口。详见[个人分享和部署记录](../../docs/MULTI_DATASETS.md)。

截至部署时，原站域名 ACME 验证未通过，公网登录尚未开放。HTTPS 可用后，复核证书链、主机名、`PUBLIC_ORIGIN`、登录 Cookie 及任务隔离，再对外发布正式入口。不得将公网反代指向回环端口或信任请求方自行提供的协议头。

## 构建与验证

在 Demo 仓运行。提供包含 Web、npm、Skills 产物与校验文件的同版 SDK 发行目录。地形预览和网站共用同一套浏览器脚本、Worker 与 Wasm。保留北京双入口时，沿用 [Lighthouse](../lighthouse/README.md) 的两个版本环境变量。双地形数据修订应与公共网关完全一致。

```bash
export TERRA_DEMO_MODE=production TERRA_TERRAIN_DEMO=1
export TERRA_SITE_DIR=/absolute/staging/site
export TERRA_BEIJING_REVISION=07af3004cabdf400
export TERRA_BEIJING_128_REVISION=f1d21af6e7a4e647
export TERRA_GLO90_REVISION=9b03ea07f5f005f9
export TERRA_SRTM_REVISION=57549e79cf5a5cc4
export TERRA_BLUE_MARBLE_REVISION=img-0a77675444c17850c39d8593
node scripts/build_site.js /absolute/sdk/release
npm test
python3 -B -m unittest discover -s production -p 'test*.py' -v
```

## 公网 HTTPS 候选配置

以下操作保留 HTTP 浏览、原有数据路由和回环隧道。先确认正式域名的 DNS、80 与 443 端口、Caddy 证书卷和站点目录。仅允许可信边缘访问 API 和网关，禁止直接对外映射它们的容器端口。公网同源操作使用标准 HTTPS 端口。

1. 将环境变量 `PUBLIC_ORIGIN` 设置为同一完整 HTTPS 来源，写入区域系统的 `edge.env` 和联合发布使用的 `runtime.env`。只填协议和小写域名，例如 `https://maps.example.org`，末尾无斜杠。保留 `TERRA_IMAGERY_PUBLIC_ORIGIN` 和 `TERRA_PUBLIC_ORIGIN` 的既有 HTTP 地址。隧道仍使用 `http://localhost:18769`。
2. 在独立目录生成候选配置。下面两条 Python 命令只在本地运行。既有 Caddyfile 应包含 `terra_routes` 和网关标记。脚本复用已存在的同名简单站点，或添加单独的 HTTPS 虚拟主机。遇到自定义同名站点或停用自动证书时先人工复核。使用当前边缘镜像离线验证候选，命令中的 `EDGE_HOST` 沿用部署配置。

```bash
set -euo pipefail
umask 077
python3 -B -m unittest discover -s deploy/production -p 'test*.py' -v
candidate=$(mktemp -d)
python3 -B deploy/production/install_edge.py /opt/terra/deploy/Caddyfile \
  --public-origin "${PUBLIC_ORIGIN:?}" > "$candidate/Caddyfile"
sudo -n docker run --rm --pull never --network none \
  -v "$candidate/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -e "TERRA_LIGHTHOUSE_IP=${EDGE_HOST:?}" caddy:2.10.2-alpine \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

3. 按[联合切换流程](../globe/README.md)创建候选项目，在公共 Compose 命令中追加 `-f deploy/production/public-gateway.yaml`，保留旧修订时同时使用 `previous.yaml`。该覆盖只用于公共 Demo 网关。默认每 IP 每秒 160 片、最多 2 个并发批流，每个批次按片数扣减。访问账户的接口与图源限速相互独立。查看[可调参数](../../gateway/README.md)。
4. 在队列空闲时备份旧 Caddyfile、站点指针、容器参数和数据库。先启用通过验证的边缘配置，保留原挂载文件并重启或按部署环境重建边缘服务。确认 Caddy 已使用 `{scheme}` 和 `{remote_host}` 覆盖两个跳转头，再激活信任这些头的候选网关。更新 `edge.env` 后通过区域 Compose 重新创建 API 容器使变量生效。按联合流程切换应用和数据路由，检查证书链与域名。切换失败时按相反顺序恢复原网关、API 配置和边缘文件，保留账户、数据与队列。
5. 以下命令只在授权的部署验收阶段运行。HTTPS 探针验证系统信任的证书、公开目录、Blue Marble 清单、匿名任务拒绝以及可选的旧 HTTP 限制。它不注册用户、不访问第三方图源，最多执行五个无重定向请求，每个连接均显式关闭。之后使用控制面复核服务和流量状态。

```bash
python3 -B deploy/production/verify_https.py "$PUBLIC_ORIGIN" --http-ip "$EDGE_HOST"
```

使用两名独立测试用户复核同源注册、会话注销、其他账户禁止下载、任务幂等与排队、分区预览、撤销分享和过期。禁止在日志或命令历史记录密码和分享令牌。每 IP 每小时最多 8 次注册尝试、10 分钟内最多 24 次身份验证。私有访问仅接受可信 TLS 入口或回环隧道。工作站 `publicOnly` API 无账户库和任务执行器，只允许选区、格网读取与 TXT/ZIP 输入导出。

## 区域系统基础安装

下列 `activate_site.sh` 为初装单站流程。现行 49 只使用[联合切换](../globe/README.md)，避免覆盖 Globe 路由。

当前根目录为 `/home/ubuntu/terra-production/demo`。每次准备独立的发行目录，包含本站 `production/`、`deploy/production/` 和生成的 `site/`。49 的服务以 UID 1000 运行，API 使用 Node 22.19.0 自带 SQLite，执行器使用宿主 Python 3.12，调用固定容器镜像。服务单元适用于当前主机的 ubuntu 用户，该用户已有非交互 Docker 管理权限。保护用户、应用目录和 systemd 配置。禁止将 Docker socket 或管理权限交给 HTTP 进程。

| 相对路径 | 用途 |
| --- | --- |
| `current` | 已部署的发行目录软链接 |
| `state/jobs.sqlite` | 用户、派生密码、会话摘要、冻结选区、任务、分区与发布状态。备份用 SQLite 在线备份或停写后连同 WAL 完整备份 |
| `metadata/` | Builder 管理的版本目录及按版本导出的只读快照，API 只挂载当前导出 |
| `cache/headers.sqlite` | 入队后实际生产时才更新，由 Builder 独占管理 |
| `artifacts/<job>/` | 每次任务的输入、各分区完整生产目录和 ZIP。API 和个人地形服务只读挂载，个人服务仅装载已登记的分区 |
| `registry/terrain/`、`registry/imagery/` | 执行器原子更新，两个只读服务分别挂载 |
| `imagery/` | 由维护者导入的私有只读合包，按任务和分区关联 |
| `logs/` | 内部构建与校验日志，保留 7 天 |
| `backups/` | 站点及边缘配置的切换前副本 |

运行配置放在上述根目录，权限 0600，不进入站点目录或 Git。创建 `state`、`cache`、`metadata`、`artifacts`、`logs`、`backups` 等 0700 持久目录。

- `runtime.conf` 设置 `TERRAIN_ROOT`、`BUILDER_IMAGE`。生产镜像取自 Builder 的 builder 目标，使用 `docker image inspect --format '{{.Id}}'` 获取完整 `sha256:` 镜像 ID。此次沿用 49 已核验的 128 原生二进制，离线叠加 Builder 生产脚本、profiles 与清单核验脚本。多库读服务使用[独立编排](private.yaml)，按[公私服务手册](../globe/README.md)启用。
- `edge.env` 设置 `TERRAIN_ROOT`、`CATALOG_PATH`、`PUBLIC_ORIGIN` 和 `EDGE_HOST`。目录使用绝对路径。公网来源填写完整 HTTPS Origin，回环代理的 `EDGE_HOST` 使用旧站 HTTP 虚拟主机名称。只对外提供 Caddy 既有的 80 与 443 端口。内部网络和别名是受信任的部署边界，不允许不受信任的容器接入。
- 在 Builder 容器执行 `terrain catalog refresh --catalog /metadata --input /inventory` 导入已通过核验的官方 TXT、JSONL 及 report.json。首次导入自动激活。后续更新审核增删改后，用 `terrain catalog activate --catalog /metadata --version <版本>` 和 `terrain catalog export --catalog /metadata --output /metadata/export-<版本>` 导出全新快照。修改 `CATALOG_PATH` 后重建 API。此操作不预热文件头，不改已入队清单。源发生漂移需刷新并重新选区。
- 更新前查队列，等待生产结束后再切换执行器。中断的运行任务会在重启后回收原容器并标记失败，允许手动重试。已排队的继续按序运行。账户、任务、成果和缓存独立于前端发布。

```bash
set -euo pipefail
root=/home/ubuntu/terra-production/demo
cd "$root/current"
set -a
source "$root/edge.env"
set +a
sudo -n docker compose --env-file "$root/edge.env" -f deploy/production/compose.yaml up -d --pull never
sudo -n install -m 0644 deploy/production/terrain-worker.service /etc/systemd/system/terra-regional-worker.service
sudo -n systemctl daemon-reload
sudo -n systemctl enable terra-regional-worker.service
sudo -n systemctl restart terra-regional-worker.service
bash deploy/production/activate_site.sh "$PWD/site"
```

`activate_site.sh` 检查现有挂载和 SDK 下载校验表，保存原配置和站点，先离线验证 Caddy 配置。生产路由插入独立标记，保留网关和其他虚拟主机。原站关闭热加载管理接口，首次切换配置会短暂重启边缘容器。站点内容通过校验后更新。脚本失败时恢复旧配置和已有文件。若需人工回退，使用输出的快照将原文件复制回同一站点挂载目录，恢复快照中的 Caddyfile 并重新加载入口。核对新增页面是否应继续保留。回退后端时切回原版本目录和镜像配置，保留数据卷。

## 运行边界

每人同时最多 1 个排队或运行任务，每小时最多 12 个，全站等待队列上限 20。每次使用 1 个 Builder 进程，1.5 CPU、1400 MiB，30 分钟超时，磁盘剩余空间低于 4 GiB 时停止接续生产。校验时容器断网。个人地形、影像各一实例，无公网监听。最多分别驻留 5 个地形库和 4 个合包，地形空闲 10 分钟关闭句柄。24 小时后拒绝新的成果访问并回收文件。历史任务仍在个人列表。

```bash
sudo -n systemctl show terra-regional-worker.service -p ActiveState -p NRestarts
sudo -n docker ps --filter label=io.terra.regional --format '{{.Names}} {{.Status}}'
sudo -n docker compose --env-file "$root/edge.env" -f deploy/production/compose.yaml ps
```

## 本次验收

- 全球核准清单为 26,475 幅，版本 `af49924954d8e893034e858c853299c1efe02298d8cfe6c070bc088af328112a`。Builder 导出与全球生产的两个原文件逐字节一致。生产库只缓存北京选中 4 幅。本地离线实测首次、同版重启、修改一幅分别显式读头 4、0、1 次，源版本不符停止交付。缓存命中仍会核验对象身份并读取所需像素。
- 49 上以两个独立临时用户依次提交北京四幅球面 128 和平面 64。第二个任务前方 1 个。热缓存这一轮球面 12 秒、2,998,273 字节，平面 17 秒、4,831,303 字节，均命中 4 幅。记录来自任务时间戳，包含校验和打包，不含排队和预览启动。单轮结果不用于估算全球耗时。
- 核对密码必填、错误密码、规范化重名、登录退出、会话失效、幂等和所有者隔离。另一用户无法查看任务、取消、发布、撤销或访问下载及地形记录，覆盖 HEAD、Range 和条件请求。校验两个 ZIP 摘要、输入和原生服务的 manifest、根、细节以及平面纹理。
- 49 追加三幅 L 形任务，实测分别取消运行中与等待中的任务，重试后得到两个独立平面分区。验证两路 manifest、跨账户拒绝、模拟空闲时间到期、唤醒后发布路径与修订一致，以及两份晕渲图均在 ZIP 内。最终 Builder 来自本地提交 `0f490a0`，部署镜像 `sha256:cf8280c3e4c41c86a0cfa13df1104646b80dac2b8958d0fd72e876602e96f02d`，服务镜像 `sha256:152d5af5fe897edda208466d3715574b2a9db8e04d932b51217a610a6e03b177`。
- 通过 SSH 转发实测新页面、目录、北京底图及匿名访问拒绝。公网 HTTP 拒绝提交凭据，原 Globe、平面、北京 64/128 清单均可读。测试账号、会话、成果、临时预览和 SSH 转发已回收，正式服务保留。
- 生产站点和 Node 测试 28 项通过，Python 队列测试 3 项通过，包括 10 条等待任务竞争领取、取消和过期。Builder 端另有目录、头库、平面和 PS 回归。尚未进行浏览器画面验收、全量压力及主机断电测试。
