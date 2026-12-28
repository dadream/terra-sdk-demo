# 双地形与多合包部署

49 当前部署目录为 `/home/ubuntu/terra-production/multi-290722`，公共项目名 `terra-multi29`，个人项目名 `terra-private`。站点和恢复指针位于 `/srv/terra/gateways/tgw-a91dd2ea1c29`。公共数据由 [compose.yaml](compose.yaml) 提供，个人服务使用 [private.yaml](../production/private.yaml)。登录、授权、排队、校验和任务由 [区域系统](../production/README.md) 管理。功能、隔离边界和实测见[多数据集说明](../../docs/MULTI_DATASETS.md)。

## 准备独立候选

1. 构建 Builder 的 `server` 目标、Builder 的 `gateway/` 和 Demo 的 `gateway/`。在宿主机以 UID 1000 操作。镜像不含源码仓、用户文件、BDB 生产工作卷或运行凭据。按 [SITE.md](../../SITE.md) 生成生产站点，使用双网格、两套北京修订、`TERRA_TERRAIN_DEMO=1` 及与运行配置相同的两套地形和 Blue Marble 修订。
2. 在 `/srv/terra/gateways/tgw-<12hex>/` 准备 `site/` 以及 `regional/` 下的 `api.js`、`store.js`、`schema.sql` 和 `worker.py`。使用新的目录、网关别名和 Compose 项目名。检查 `terra-regional-api-1` 的 `/app` 挂载与 systemd 执行器的 production 目录相同，`catalog.js` 等其他依赖兼容。先备份 SQLite，保留原有用户、队列和挂载。切换前队列须空闲。
3. 在仓库外准备权限 0600 的可信 `runtime.env`。`TERRAIN_IMAGE`、`PACK_GATEWAY_IMAGE`、`DEMO_GATEWAY_IMAGE` 使用已核验镜像 ID。`GATEWAY_ALIAS` 为版本目录名，`SITE_DIR` 为 site 的绝对路径，`PUBLIC_REGISTRY` 为本版尚不存在的注册表目录，`TERRAIN_ROOT` 为区域系统运行根目录。禁止输出或提交展开的凭据配置。
4. 指定 `SRTM_DIR`（含 global_srtm_tol2 三件套）、`SRTM_SNAPSHOT`（独立导出的只读快照）、`GLO90_DIR`（完整发布目录）、`PS_PACK` 和 `BLUE_PACK`（各六个发布文件）。提供 `TERRA_SRTM_REVISION`、`TERRA_GLO90_REVISION` 的 16 位后缀和完整 `TERRA_BLUE_MARBLE_REVISION`。另设 `TERRA_IMAGERY_PUBLIC_ORIGIN`、`TIANDITU_TOKEN`、`TERRA_ESRI_MAPSERVER`、Bing 代次或密钥，详见[网关配置](../../gateway/README.md)。
5. 保留旧修订时为相应来源提供 `TERRA_SRTM_PREVIOUS_REVISION`、`TERRA_GLO90_PREVIOUS_REVISION`、`TERRA_BLUE_MARBLE_PREVIOUS_REVISION`，配置 `PREVIOUS_ROOT`，公共 Compose 额外指定 `-f deploy/globe/previous.yaml`。其下 `srtm/` 同时包含外置三件套和对应快照，`glo90/` 为嵌入式成果，`blue/` 为旧合包。当前别名只指向当前修订。验收旧固定 URL 与在途读取后才切换。

## 启动、验证和切换

下例要求已有 `terra_regional` 内部网络、`terra_default`、现行边缘与区域系统。部署副本在本机可信位置，配置文件由部署者维护并兼容 Bash。首次生成注册表后，重启旧版不得重新生成。个人项目是单独的常驻服务。镜像变化时在合适的维护窗口更新，并保留其上版运行配置。

```bash
set -euo pipefail
umask 077
set -a
source ./runtime.env
set +a
FOLDER=$(dirname "$SITE_DIR")
PROJECT="public-$GATEWAY_ALIAS"
mkdir -p "$TERRAIN_ROOT"/registry/{terrain,imagery} "$TERRAIN_ROOT/imagery"
index="$TERRAIN_ROOT/registry/imagery/datasets.json"
if ! test -e "$index"; then printf '%s\n' '{"imagery":[]}' > "$index"; fi
python3 -B deploy/globe/registry.py
sudo -n docker compose --env-file runtime.env -f deploy/production/private.yaml up -d --pull never
sudo -n docker compose --env-file runtime.env -p "$PROJECT" -f deploy/globe/compose.yaml up -d --pull never
```

等候原生服务校验三件套并预加载，网关也会校验完整合包。对两个私有服务和候选公共网关在内部做一次 `/readyz` 检查。根据 [probe.py](probe.py) 对应更新下一版预期覆盖数。额外传入 `--providers` 会发出真实第三方请求，常规存活检查不要启用。

```bash
python3 -B deploy/globe/activate.py verify "$FOLDER" "$BLUE_PACK" --demo "$PROJECT-demo-1"
python3 -B deploy/globe/activate.py activate "$FOLDER" "$BLUE_PACK" --demo "$PROJECT-demo-1"
```

`activate` 在备份应用和路由后暂停接单，复核空闲，更新 API、worker、隧道和边缘。切换时连接可能短暂中断。验收覆盖两套地形、原缺口、批流、PS、匿名拒绝及私有路由。`public` 子命令可复核。旧版待无流量后停用，保留已验证的只读挂载。

## 49 恢复边界

现版先前的 `terra-globe` 七个容器已停止。回退前先在 `/home/ubuntu/terra-production/blue-marble-200408` 使用该目录原始 runtime.env 和编排执行 `docker compose --env-file runtime.env -f deploy/globe/compose.yaml start`，确认其 SRTM、GLO-90、Blue Marble 和 PS 读取正常。旧版仍依赖 `/srv/terra/gateways/tgw-ed57c87ad22d/snapshot`。本版使用 `multi-290722/srtm-snapshot`，无需该历史目录。

回到旧版会失去多库和分享能力。先确认没有在途任务、有效分享或仍在使用的个人预览，备份 SQLite。用本版 `activate.py rollback` 和本版站点目录恢复边缘、应用与隧道，随后用目标版本的 `public` 探针验收。私有 Compose 项目与站点独立，若需切回旧多库服务，使用该目标版的镜像及运行配置单独恢复。不得覆盖账户和任务库。

最早可恢复基线 `/srv/terra/gateways/tgw-b1e020040829/packed-baseline.json`。旧散片已经删除，归档的 `rollback/retired-loose-tiles.json` 不可恢复为待执行指针。
