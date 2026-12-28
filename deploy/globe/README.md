# 双地形与合包影像上线

此编排接入现有 Lighthouse 边缘代理和区域生产系统。仅边缘代理接收公网请求。服务使用 `terra_default` 和隔离数据网络，未新增对外端口。工作卷、原图、BDB、宿主机 Docker socket 和任何生产凭据都不进入站点。两个全球地形服务和两套影像服务只挂载各自的只读产物。

## 49 的恢复下限

2026-12-29 已删除旧散片。`/srv/terra/gateways/tgw-b1e020040829/packed-baseline.json` 为当前最早可恢复的合包现场，该目录原有 `rollback/pending.json` 已归档为 `rollback/retired-loose-tiles.json`。禁止将其还原为待执行回滚或单独启动旧散片容器作为恢复方案。若仅当前版需要恢复，使用当前合包、已记录的镜像、站点和路由重建，避免回到依赖旧散片的版本。SRTM 的 `SRTM_SNAPSHOT` 仍在 `/srv/terra/gateways/tgw-ed57c87ad22d/snapshot`，清理历史部署前需先迁移并复核这一依赖。详见[现场与改造计划](../../docs/DATASET_SERVICES.md)。

## 发布准备

1. 分别构建 Builder 的 `server` 目标、Builder 的 `gateway/` 和 Demo 的 `gateway/`，保留每个镜像的 ID。根据 [SITE.md](../../SITE.md) 构建生产站点，设置相同的三项修订、两套北京验收修订、128 运行时及 `TERRA_TERRAIN_DEMO=1`。在 `/srv/terra/gateways/tgw-<12hex>/` 准备 `site/` 和 `regional/`。后者只放本版 `production/api.js`、`production/store.js`。升级前核对现有区域系统的数据库、目录挂载、鉴权配置和其余依赖兼容。
2. 在仓库外准备权限 0600 的 `runtime.env`。不要输出带凭据的 Compose 展开配置。三个镜像使用 `TERRAIN_IMAGE`、`PACK_GATEWAY_IMAGE`、`DEMO_GATEWAY_IMAGE`。环境变量 `GATEWAY_ALIAS` 等于版本目录名，`SITE_DIR` 指向上述 site 的绝对路径。改用不同部署项目名时，给 activate.py 传 `--demo <实际容器名>`。
3. 指定 `SRTM_DIR`（含 global_srtm_tol2 的 xml、root、data）、`SRTM_SNAPSHOT`（已有同源快照）、`GLO90_DIR`（完整自含发布目录）、`PS_PACK` 和 `BLUE_PACK`（各六个发布文件）。提供 `TERRA_SRTM_REVISION`、`TERRA_GLO90_REVISION`、`TERRA_BLUE_MARBLE_REVISION`。先运行 Builder 的合包验证和原图抽检。每次换版均新建只读路径和独立项目，保留旧版以供回滚。
4. 设置 `TERRA_IMAGERY_PUBLIC_ORIGIN`、`TIANDITU_TOKEN`、`TERRA_ESRI_MAPSERVER`，以及 Bing 代次或私钥，详见[网关配置](../../gateway/README.md)。天地图两个矩阵均使用 Demo 的 WMTS 代理。此编排不挂载散片缓存。私有成果须通过安全入口，现有 [SSH 隧道](../production/README.md) 保留原 Host，路径限定代理到目标 Demo 实例。

## 验收、切换与恢复

在 Demo 仓库的部署副本根目录执行。下例中 `FOLDER` 和 `BLUE_PACK` 均为宿主机绝对路径。宿主机需已配置 Lighthouse 的 `/opt/terra/.env`、Caddy 和 `terra-regional` 系统。操作员需能以 sudo 管理对应 Docker 服务。

```bash
sudo docker compose --env-file runtime.env -f deploy/globe/compose.yaml up -d --pull never
python3 -B deploy/globe/activate.py verify "$FOLDER" "$BLUE_PACK" --providers
python3 -B deploy/globe/activate.py activate "$FOLDER" "$BLUE_PACK"
```

启动时快照网关校验数据库，合包网关逐片核验。待网关的启动日志确认就绪再执行 verify。探针只访问指定服务，检查固定的两套全球库、启动包和记录、旧别名、极区、原缺片位置、修订和批流。可选的 `--providers` 对四个第三方图源各做一次清单、单片与批流核对。变更数据集时同时更新探针中预期的覆盖数量。

activate 先核验候选、两份 API 文件和隧道配置，再备份并更新 API 与隧道，切换边缘网关和站点挂载，最后检查公网路由、隧道、私人请求拒绝及 PS。保留现有北京测试链接、独立应用路径与生产任务状态。边缘服务重建时连接可能中断。校验失败按原配置回退。使用 `public` 子命令可单次复查，未来合包版之间切换时，先核实目标合包、地形快照、站点与 API 均可用，再用新候选目录的 `rollback` 恢复上一份合包版。恢复后用目标目录和对应影像包执行 `public` 验收。不要在线修改已打开的合包。

测试用 `python3 -B -m unittest discover -s deploy/globe`，并在 `deploy/lighthouse/` 执行 `python3 -B -m unittest discover`。
