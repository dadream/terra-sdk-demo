# Lighthouse 候选发布

> 本文保留历史单地形发布流程。49 自 2026-12-29 起已退役 `imagery:8080` 散片数据，不能再按本页激活或恢复旧栈。现行入口参见[双地形与合包部署](../globe/README.md)。

适用于已运行 Terra Compose、Caddy、全球 SRTM、PS 1k 和内网影像服务的 Linux 主机。全新主机可先用仓库根目录的 Compose 部署独立 Demo。本目录沿用已有主机的路径、HTTP origin 和虚拟主机，不申请证书、创建 DNS 或更改防火墙。

## 1. 在工作站离线打包

本仓提供站点和影像网关镜像。另由 Terra Builder 提供构建器、C++ 服务和地形网关三个同版镜像。使用已验证的 SDK 发行目录，在 Demo 仓根运行以下命令。打包只读本机镜像，不联网、不改服务器。

```bash
TERRA_DEMO_MODE=production npm run build -- /path/to/release
python3 -B deploy/lighthouse/release.py pack --site dist/site --out /path/to/candidates
```

| 参数 | 默认镜像 |
|---|---|
| `--builder-image` | `terra-builder:local` |
| `--server-image` | `terra-terrain-server:local` |
| `--gateway-image` | `terra-terrain-gateway:local` |
| `--demo-image` | `terra-sdk-demo:local` |

打包前核验 `site/demo/globe/index.html` 中的 `data-deployment="production"`、`assets/release.json` 中的 `deployment`、版本及三份下载包摘要。输出目录名为 `tgw-<12 位摘要>`，内含站点、发布脚本、Compose、固定库校验值和四个完整的镜像 ID。默认目标机需已加载相同镜像。跨主机离线转运时，在上述 pack 命令末尾添加 `--bundle-images`，预留足够空间容纳 `images.tar` 和目标机镜像层。候选不含地形原库、缓存及线上凭据。

## 2. 在目标机验证候选

仅在获得目标机发布授权后，使用可信渠道传输候选目录和单独记录的完整清单摘要。以下步骤要求 Python 3.8+、Docker Compose v2、可访问 Docker 内部桥接网络的主机、已有的非交互式 sudo 权限及同一个部署账号。在目标机新建独立的 `/srv/terra/gateways/tgw-<摘要>` 目录并完整放入本次产物，禁止覆盖旧目录。执行脚本前比较 pack 输出的 64 位摘要，并核验所有文件。只使用受信任的包，校验和无法证明来源。

```bash
cd "/srv/terra/gateways/tgw-<摘要>"
sha256sum files.sha256
sha256sum -c files.sha256
python3 -B release.py stage
```

将上面的目录占位符替换为实际名称。`stage` 仅加载随包镜像或核对本机已有镜像 ID，不拉取镜像，不挂载生产密钥，不发布端口，不连接现有前端网络。它在独立项目的内部网络启动 terrain、terrain-gateway、demo，保留已通过验证的候选供激活。

- 原库路径固定为 `/srv/terra/data/datasets/globe/v1/terrain/global_srtm_tol2.{xml,root,data}`。三件套始终只读，Builder 使用 `prepare` 和 `database.sha256` 导出本次独立快照。需完整读取数据库多次。
- 本机直接访问候选容器的私网 IP，校验静态资源、五份文档、三份下载、地形版本 `globe-57549e79cf5a5cc4`、浅层包和可用性索引、ETag、根记录、无后代证明及 L20 样本。更换数据库时需同步更新预期摘要、版本、覆盖范围和抽样记录。
- 最后在容器回环地址读取两次控制面，间隔三秒，确认无在途请求且计数不变。通过后生成 `candidate.ok`。失败的候选保留诊断文件，重试使用干净的候选目录。

## 3. 显式切换

在维护窗口执行。预先确认旧版本仍在运行并保留其容器、目录和数据，确保主机有同时运行两套服务的余量。保留 `/opt/terra/deploy/compose.yaml`、`/opt/terra/deploy/Caddyfile` 和 `terra_default` 网络。主机 `/opt/terra/.env` 应已配置 `TERRA_SITE_DIR`、现有 `TERRA_PUBLIC_ORIGIN`、`TIANDITU_TOKEN` 与原项目所需变量。可选的 `/opt/terra/gateway.env` 提供 Bing 凭据或固定航拍版本及 Esri 令牌。避免将含凭据的 Compose 展开结果写入日志。

```bash
python3 -B release.py activate
```

激活再次验证快照和原库，再加入 `edge.yaml`。先在私网验证 Blue Marble 单片及批流、天地图双矩阵清单和影像元数据注入。天地图 C 和 Blue Marble 复用 `imagery:8080`，天地图 W 和授权的航拍源由新网关直连。只有需要真实第三方瓦片探测且获授权时，才改用 `activate --probe-providers`。这一选项会在切换前实际调用天地图和已启用的航拍图源并检查批流。

脚本保留其它虚拟主机和 PS 1k 服务，按标记替换网关路由，禁止转发 `/__local/*`。它先离线校验 Caddy 配置，记录回滚信息，再原子替换单个配置文件、更新站点挂载，并只重建 edge。两项变更通过同一次 edge 重建生效，重建可能短暂中断。随后通过回环地址与原 Host 验证站点、地形、影像和 PS 1k，再核对控制面。期间其它访问会使静默检查失败，建议避开有并发用户的时间段。

## 4. 回滚与演练

切换后检查失败或收到中断信号时，脚本尝试恢复旧路由和站点，重新创建 edge 并对比前版站点的发布描述。断电、进程被强制终止或需要手工回退时，在同一候选目录执行以下命令。

```bash
python3 -B release.py rollback
```

`rollback/pending.json` 记录切换前后的配置摘要和旧站点路径，`rollback/restored.ok` 表示恢复成功。若 Caddy 或站点指针出现其它改动，脚本拒绝覆盖，应人工核对。手动回滚保留新候选容器，确认当前路由和旧版服务正常后再按项目名回收。不要清除仍有回滚依赖的版本。全程不自动删除数据库。

在本目录运行 `python3 -B -m unittest -v test_release.py` 可使用合成发行包和模拟主机演练成功切换、异常回退、配置冲突、生产标识与产物篡改检查，不使用 Docker 或网络。

## 北京测试地形

本项可选。独立数据服务使用 Builder 的 C++ 只读服务镜像。内网 DNS 别名、URL 和数据目录都带版本，未复用全球线上缓存。以北京四幅 GLO-90 的 `globe-07af3004cabdf400` 为例，取 `07af3004cabdf400`。上线前核实 `report.json` 中的源和覆盖范围，执行 `sha256sum -c SHA256SUMS` 和同版 Builder 的 `terrain validate`。将这一版发布目录的全部文件复制至 `/srv/terra/data/datasets/bj-glo90/07af3004cabdf400/`，再校验一次。每版使用新的目录。

1. 在目标机单独建立 `/srv/terra/gateways/bj-glo90-07af3004cabdf400/`，放入本目录的 `beijing.yaml` 和 `preview.env`。环境文件每行一个变量，包含 `TERRA_BEIJING_REVISION=07af3004cabdf400` 和 `SERVER_IMAGE=<本机已加载的只读服务镜像 ID>`。在该目录运行 `sudo docker compose --env-file preview.env -f beijing.yaml up -d --pull never`。服务仅加入现有内部网络，挂载只读数据，启动时扫描整库，未对宿主发布端口。
2. 在 Docker 内网检查 `http://bj-glo90-07af3004cabdf400:8080/terra/v1/datasets/bj-glo90-07af3004cabdf400/manifest`。确认 ID、空影像列表、8 条根记录、2,031 条细节和 L21 重建上限。Web 端直接使用原生服务的可用性信息和根、细节接口。
3. 在第 1 节的生产构建命令前设置 `export TERRA_BEIJING_REVISION=07af3004cabdf400`，再按第 1 至 3 节发布。只有启用此选项时，激活脚本才添加严格匹配该版本的 Caddy 路由并在切换后核对清单及构建报告，抽查根块、细节块、ETag 与无后代证明。移除时取消变量，重新构建并发布。旧版回退仍需的实例及数据应继续保留。

### 并排保留 64 和 128 两个版本

`/demo/globe/?terrain=beijing` 使用原 64 版。需要检查 128 版时，同时保留原始 64 版服务、数据和站点入口。128 单独使用同版 Builder 导出的数据和与其匹配的服务及 SDK，访问 `/demo/globe/?terrain=beijing128`。

1. 按上面的校验步骤准备第二个只读数据目录 `/srv/terra/data/datasets/bj-glo90/f1d21af6e7a4e647/`。在新目录 `/srv/terra/gateways/bj-glo90-f1d21af6e7a4e647/` 复用 `beijing.yaml`。为这个 Compose 项目单独写 `preview.env`，其中 `TERRA_BEIJING_REVISION=f1d21af6e7a4e647`，`SERVER_IMAGE` 指向支持 128 的镜像 ID。进入此目录执行上述 Compose 命令，使用新目录名作为项目名。核对两个内网清单的 `patch_dim` 分别为 64 和 128。
2. 回到工作站 Demo 仓根，构建双预览站点。下列三个变量只应用于站点构建。

```bash
TERRA_DEMO_MODE=production \
TERRA_BEIJING_REVISION=07af3004cabdf400 \
TERRA_BEIJING_128_REVISION=f1d21af6e7a4e647 \
TERRA_BEIJING_RUNTIME=/path/to/staged/web \
npm run build -- /path/to/release
```

3. 按第 1 至 3 节打包、验证并切换。站点清单以 `beijingDataset`、`beijing128Dataset` 标识两套数据，`beijing128Runtime.base` 指定独立的 `/assets/preview-<16 位十六进制摘要>/`。打包和上线检查都会核对页面的版本标识，以及该目录下 `terra_browser_bundle.js`、`terra_worker.js`、`terra_sdk.wasm` 的 SHA-256。切换后按各自版本的路由、分块尺寸和构建报告验收两个服务。
4. 若仅保留 64 版，构建时只设置 `TERRA_BEIJING_REVISION` 和生产模式。关闭全部北京预览时只设置生产模式。先保留旧文件和容器供回退。
