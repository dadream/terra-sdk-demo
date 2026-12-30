# Terra 产品网站与演示

从首页的精选案例进入三维地图，或从「开发者」打开快速接入教程和可检索的 SDK 手册。应用案例包含 3 个合集和 10 个独立应用，共 14 张地图。便携站点提供双语案例预览和网格地球。

[产品、下载与构建](SITE.md) · [工作站运行](deploy/workstation/README.md) · [HTTPS 与任务访问](deploy/production/README.md) · [Showcase 栏目与接入方案](docs/SDK_SHOWCASES.md)

这是 Terra 产品网站、在线演示和影像代理的独立仓库。Web 0.3.0 通过 SDK 0.4.0 的 Web、npm、Skills 和三份元数据生成文档与演示，按已验证的发布清单列出 Builder、Server 与工具包。地形服务由 Terra Builder 提供，本站通过 HTTP 获取数据。无需挂载任何相邻仓库的源码。

| 仓库 | 维护内容 | 交接方式 |
|---|---|---|
| terra-sdk | Web SDK、Worker、Wasm、类型、文档及最小示例 | 完整的同版发行目录 |
| terra-builder | GeoTIFF 构建、只读地形服务、版本化快照 | Terra v1 HTTP，或两个镜像和数据目录 |
| terra-sdk-demo | 产品页、Demo、同源入口、可选影像批流与代理 | 静态站点和 Node.js 服务 |

[GLO-90 区域地形生产 Demo 方案](docs/GLO90_TERRAIN_DEMO.md)已实现按需文件头缓存、1–4 幅选区、用户名与密码登录、个人任务、球面与平面生产、下载和私有预览。启用方式、访问限制和实测结果见[生产部署说明](deploy/production/README.md)。

## 直接使用网站发行包

从 [Web Releases](https://github.com/dadream/terra-sdk-demo/releases) 下载同一版本的站点包、`manifest.json` 和 `SHA256SUMS`，在空目录中校验并解压。以下以 Web 0.3.0 为例。

```bash
sha256sum --check --strict SHA256SUMS
tar -xzf terra-sdk-demo-0.3.0-site.tar.gz
python3 -m http.server 18768 --bind 127.0.0.1 --directory site
```

打开 [本地首页](http://127.0.0.1:18768/)，按 Ctrl+C 停止。正式托管时将 `site/` 设为站点根目录，确保服务器能以 `application/wasm` 提供 Wasm 文件。离线演示使用本地网格。SDK 包在站内提供，下载 Builder、Server 和 Tools 需要连接 GitHub。接入在线地图和个人任务请参考 [生产站点与回归](#生产站点与回归)。

## 构建与查看

需要 Node.js 22.15 以上、GNU tar、gzip 及 Docker Compose。将已经验证的 SDK 发行目录路径传给构建脚本。无需安装 npm 库。

```bash
npm run build -- /path/to/release
npm test
docker compose up -d --build
```

打开[产品页](http://127.0.0.1:18768/)或[离线地球](http://127.0.0.1:18768/demo/globe/)。离线示例使用本机生成的网格，无需地形库和图源密钥。可用 `DEMO_PORT` 调整回环端口。仅需静态网站时可直接托管 `dist/site/`，见 [SITE.md](SITE.md)。结束后运行 `docker compose down`。

## 生产站点与回归

[Globe 双地形与个人预览方案](docs/GLOBE_DATASETS.md)记录公共组合、任务预览复用、影像代理与切换验收。[多数据集服务和私有预览](docs/MULTI_DATASETS.md)说明如何隔离公共目录和个人成果，以及如何下载、预览和撤销限时分享。

设置 `TERRA_DEMO_MODE=production` 后重新构建，默认入口即使用真实地形和 Blue Marble。`?offline=1` 始终可打开网格。详见[站点模式](SITE.md)、[18766 安装与有界浏览器回归](deploy/workstation/README.md)和[双地形与合包部署](deploy/globe/README.md)。SDK 通过发行文件交接，已有全球库可由 Builder 原地生成快照。发布包不包含数据库或服务凭据。

## 连接自建地形

部署已有服务时，配置容器可达的 `TERRA_TERRAIN_ORIGIN` 后启动 Demo。也可以用下面的命令，在同一个 Compose 项目内启动 Terra Builder 产生的两个镜像及 Demo。需要本地已有 `terra-terrain-server:local`、`terra-terrain-gateway:local` 和完整数据目录。镜像名称可通过 `TERRA_SERVER_IMAGE`、`TERRA_GATEWAY_IMAGE` 覆盖。

```bash
export TERRA_DATA_DIR=/absolute/path/to/demo-data/data
docker compose -f compose.yaml -f compose.terrain.yaml up -d --build
npm run test:terrain
```

等待地形快照校验完成后运行验收。该检查只访问本机回环地址，核对三份下载、清单、浅层包、实际根记录和 ETag。打开[仅地形模式](http://127.0.0.1:18768/demo/globe/?terrain=1)查看。合成 DEM 样本仅用于流程验证。平面演示需要单独的 ps-1k 服务和纹理。

```bash
docker compose -f compose.yaml -f compose.terrain.yaml down
```

## 影像与发布

影像凭据和图源地址由部署环境按需注入。未配置时默认不启用外部图源。见[网关说明](gateway/README.md)。生产站点将域名、TLS、访问限制及凭据交给宿主环境，保留同源请求头和批流响应。只发布生成的站点目录，不对外提供代码目录或数据卷。替换站点时同时更新静态资源和下载清单，保留上一版以便回退。

本仓使用 [MIT](LICENSE)。第三方地图服务和数据的授权由接入方另行管理。
