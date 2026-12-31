# 从桌面 SDK 发行物构建产品站

静态站点包含产品首页、双语演示、下载页、接入指南、许可页以及五份可检索的中文 SDK 手册和 Markdown 原文。构建需要 Node.js 22.15 以上、GNU tar 和 gzip，无需安装 npm 依赖、C++ 工具链或访问 SDK 源码。

## 应用案例

产品导航和首页入口指向 `/showcase/`。目录首页有 **3 个合集和 10 个单独应用**。中国雄关图志收录山海关，历史文化名城收录正定古城，徒步路线收录泰山四条上山路线和徽杭古道。其余应用可直接打开，如[雪山观景台](docs/SHOWCASE_SKYLINE.md)、[川西与妙峰山](docs/SHOWCASE_ROADS.md)和[本地 GPX 导入](docs/SHOWCASE_GPX.md)。

配置 Globe 后可访问 [14 张交互地图](docs/SDK_SHOWCASES.md#目录与地图入口)。每张地图保留原有 `/showcase/<id>/` 地址，合集位于 `/showcase/collections/<id>/`。未配置 Globe 时保留双语预览。目录、合集与预览都不请求地图。原工作台继续支持切换图源。

交互案例[固定使用全球 GLO-90 和 Bing Maps 航拍影像](docs/SDK_SHOWCASES.md#固定地形与影像)（`bing-aerial`，EPSG:3857）。请在[同源网关](gateway/README.md)启用已获授权的 Bing 图层。页面从 `/terra/v1/imagery/aerial/bing-aerial` 获取图层描述，在同一路径下请求单片或使用 v2 批流，SDK 动态显示影像署名。天地图地名保留原始经纬度（EPSG:4490），GPX 轨迹与高程保持原样。构建后可按[案例回归流程](docs/SDK_SHOWCASES.md#河北飞行回归)核验影像加载。

## 联系作者

产品导航、页脚和案例目录提供双语的 `/contact/` 入口。每个案例的说明链接只传公开编号 `?case=<id>`，自托管指南用 `?topic=integration` 预选部署。页面根据目录生成参考案例和沟通提纲。公开邮箱在 [联系页模板](apps/product/contact.js) 中配置。访客可复制邮箱或提纲，通过 `mailto:` 在自己的客户端确认发送，无需服务端收集表单。无脚本时保留可直接使用的邮箱链接。

[联系页浏览器检查](tests/contact_driver.js)覆盖中英文、移动和桌面宽度、邮箱链接、复制及手动选择。测试在本机检查收件地址和正文，不会打开邮件客户端。

## Web 版本发布

Web 版本独立于 SDK 和 Builder，使用 `package.json` 的 `version`。推送 `main` 时 GitHub Actions 构建并测试便携站点。推送与当前版本匹配的 `vX.Y.Z` 标签后会重新构建、校验并发布 [GitHub Release](https://github.com/dadream/terra-sdk-demo/releases)。49 生产站的镜像下载和在线服务配置单独部署，见 [仅更新网站和版本产物](deploy/globe/README.md#仅更新网站和版本产物)。

在 Git 检出目录执行 `npm run release -- /path/to/sdk-release`，使用同一版 SDK 的六份本地发行文件。SDK 标签和附件已在 GitHub 发布时，也可执行 `npm run release` 自动下载。两种方式都先根据 `apps/releases/sdk/v*.sha256` 校验全部输入，再构建和测试，需要 Linux、Git、Node.js、Python 3、GNU tar、gzip、diff 和 sha256sum。

本地联调升级 SDK 时，核对完整发行目录后替换唯一的 SDK 校验文件。公开发布前再核对 GitHub Release 的六项摘要，其中 SPDX 清单包含构建时间。若发布时使用了不同的 `SOURCE_DATE_EPOCH`，需按实际附件核实并更新校验文件。

`dist/web-release/` 生成静态站点包、`manifest.json` 和 `SHA256SUMS`。清单记录 Web 版本、源码提交、SDK 与 Builder 标签、文件字节数和摘要。归档只包含许可证和离线模式的 `site/`，无需服务凭据或数据卷。使用方式见 [直接使用网站发行包](README.md#直接使用网站发行包)。

## 构建输入

从 SDK 构建输出的 `dist/release/` 或可信发布渠道取得同一版的六个文件，放入一个目录。以下以交互案例使用的 SDK 0.5.0 为例。

| 文件 | 用途 |
| --- | --- |
| `release_manifest.json` | 版本、归档名、摘要、Wasm ABI 与 Worker 协议 |
| `SHA256SUMS` | 三份下载文件的 SHA-256 |
| `terra-sdk-0.5.0.spdx.json` | 软件物料清单 |
| `terra-sdk-0.5.0-web.tar.gz` | 演示运行时、最小示例、许可和 Web 下载 |
| `terra-sdk-0.5.0-npm.tgz` | 可本地安装的 npm 包 |
| `terra-sdk-0.5.0-skills.tar.gz` | 三项 SDK 开发 Skills、五份公开文档与许可 |

在 Demo 仓根目录执行构建和静态检查。省略输入目录时从本仓 `dist/release/` 读取。

```sh
node scripts/build_site.js /path/to/release
node tests/site.js
node --test tests/imagery_stream.js
```

输出为 `dist/site/`。入口从同一份 Web 归档提取浏览器脚本、Worker 和 Wasm。检查会验证下载摘要、页面链接、本地化字段、脚本语法和归档与站点的运行时一致性。仅托管生成的站点目录，按站点根路径提供文件。Wasm 的 MIME 类型应为 `application/wasm`。

## 开发者文档和演示

首页精选六个案例。通过「开发者」进入 `/docs/`，从 `/docs/quickstart/` 运行网格示例，或在 `/docs/api/` 搜索方法名（如 `flyTo`），按回车定位首个匹配章节。页面从同版 Skills 包的五份手册生成，另外四份位于 `/docs/manual/` 的 `quickstart/`、`data-and-imagery/`、`architecture/` 和 `release-notes/`。原文保存在 `/docs/public/`。搜索在浏览器本地完成，关闭脚本仍可使用目录和锚点。

公共地球工作台可以复制当前视角链接，重新打开时恢复地形、影像和相机。个人成果和嵌入预览不提供此入口。地形生产开启时，导航可直达选区和「我的任务」，其中登录、提交和下载需要配置对应的服务。

## 产品和下载

`/products/` 提供 Builder、Server 和 SDK 的独立入口。`/services/` 根据同源 `/api/datasets/v1/catalog` 筛选已经固定版本的公开图层，保留可复现链接、示例和来源修订。目录不可用时使用构建时的配置。`/docs/self-host/` 覆盖从 PS 1k 样例和个人成果 ZIP 到生产、自托管与 SDK 接入的步骤。`/skills/` 可直接复制七项技能的调用示例。

下载页、Skills 和 `/downloads/index.json` 共用发布清单。SDK 只分发 Web、npm、Skills 三份归档及配套元数据。SDK 与 Builder 的 GitHub Release 各自独立，打标签后 49 继续提供上次核准的版本。更新任一产品时都要重新生成和部署静态站点。

构建时默认将 Builder、Server、Tools 下载链接指向 GitHub Release。49 使用站内下载，设置 `TERRA_BUILDER_RELEASE_DIR` 指向同一版的三份 Linux amd64 归档及原版 `index.html`、`manifest.json` 和 `SHA256SUMS`。从 GitHub Release 的附件中选择文件，不需要源码归档或仓库。升级 Builder 时把核对过的后两个文件一起更新到 `apps/releases/builder/`。构建会对照仓库中的固定清单检查平台、包名、大小和摘要，只复制清单列出的文件。任何一项不符都会停止发布。

```sh
export TERRA_BUILDER_RELEASE_DIR=/path/to/builder-release
node scripts/build_site.js /path/to/sdk-release
npm test
```

生产站还需保持相同的部署模式、地形生产开关与数据集修订。详见 [49 静态站点发布](deploy/globe/README.md#仅更新网站和版本产物)。

构建使用新目录校验文件并在完成后替换输出目录。历史目录在输出目录同层以 `.previous-` 后缀保留，不对外提供下载。请只挂载指定的成品目录。升级 SDK 前保留原站全套文件和对应的发布脚本，回退时按整站恢复。

## 本地查看

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist/site
```

打开[首页](http://127.0.0.1:8000/)、[球面工作台](http://127.0.0.1:8000/demo/globe/)或[最小示例](http://127.0.0.1:8000/assets/example.html?sample=grid)。这些入口使用浏览器本地生成的编号网格和零高程参考球面。关闭页面后按 Ctrl+C 停止临时服务器。

要查看真实数据，请使用[同源网关](gateway/README.md)或将站点的 `/terra/v1/` 映射至自有服务。凭据仅由服务器持有。

| 页面 | 数据条件 |
| --- | --- |
| `/demo/globe/?terrain=1` | 需要 `/terra/v1/datasets/globe/manifest` 及其指向的地形记录，无影像请求 |
| `/demo/globe/?imagery=blue-marble` | 同源地形和 Blue Marble |
| `/demo/globe/?imagery=tianditu-img-c`、`?imagery=tianditu-img-w` | 同源地形和已授权的天地图服务 |
| `/demo/planar/` | 同源 `ps-1k` 地形和匹配的平面影像 |

球面演示按同源网关返回的能力启用影像批流，追加 `&transport=get` 可使用单片请求。带授权的航拍图层由网关在请求页面时声明。未接入数据服务时，请保持默认离线入口。

## 浏览器检查

```sh
python3 tests/browser.py --chromium chromium
```

测试创建临时本机 HTTP 服务，分别检查球面工作台的 Worker 模式和最小示例的 Direct 模式。两者都需要实际绘制、缩放和销毁。测试会核实无地形或影像瓦片请求，并在 55 秒超时后关闭浏览器。需要软件渲染的 Linux 环境可使用 `LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a python3 tests/browser.py --display`。若测试专用的断网容器无法启用 Chromium 沙箱，可仅在该隔离容器内追加 `--isolated-container`。

## 上线模式

默认 `TERRA_DEMO_MODE=offline`。将其设为 `production` 后，首页点击预览才加载地球。球面工作台默认加载同源 Globe 地形和 Blue Marble，平面入口连接 PS 1k，快速开始与服务页同步更新中英文内容。保留 `?offline=1`、`?terrain=1` 和 `?imagery=none`。Bing 与 Esri 的选项取决于网关实际能力。模式随构建结果写入 `assets/release.json`。

```bash
export TERRA_DEMO_MODE=production
export TERRA_SITE_DIR="$PWD/dist/production"
node scripts/build_site.js /path/to/release
node tests/site.js
```

每个模式使用独立输出目录。`TERRA_SITE_DIR` 只放构建产物，避免混入其他可下载文件。部署时传给 Compose 相同的 `TERRA_SITE_DIR`。普通服务器可接独立地形服务和图源，工作站可配置单一数据上游，见[网关说明](gateway/README.md)。

## 双地形与个人球面预览

在生产模式中同时设置以下变量即可构建双地形站点，三项修订缺一会退出。影像修订取自已发布的 Blue Marble 合包，格式为 `img-` 加 24 位小写十六进制字符。64 和 128 网格都使用同一份 SDK Web 包。主脚本、Worker 和 Wasm 均从 `/assets/` 加载。

```bash
export TERRA_DEMO_MODE=production TERRA_TERRAIN_DEMO=1
export TERRA_GLO90_REVISION=9b03ea07f5f005f9
export TERRA_SRTM_REVISION=57549e79cf5a5cc4
export TERRA_BLUE_MARBLE_REVISION="${TERRA_IMAGERY_REVISION_BLUE_MARBLE:?}"
node scripts/build_site.js /path/to/release
node tests/site.js
node --test tests/imagery_stream.js tests/terrain_switch.js tests/terrain_demo.js production/api.test.js
```

| 页面参数 | 行为 |
| --- | --- |
| 省略参数 | 全球 GLO-90 与 Blue Marble |
| `?terrain=srtm&imagery=none` 或 `?terrain=1` | 全国 SRTM，仅地形 |
| `?terrain=glo90&imagery=tianditu-img-c` | 全球 GLO-90 与天地图经纬度纹理 |
| `?terrain=mine&job=<jobId>&part=0&imagery=none` | 核对本人已发布的任务后定位至选区，默认关闭纹理 |
| `?offline=1` | 本地网格和零高程球面 |

两组单选可分别切换。排障时可在 URL 追加参数 `debug=1` 显示调试按钮。影像支持 `none`、`blue-marble`、`tianditu-img-c`、`tianditu-img-w`、`bing-aerial`、`esri-world-imagery`。图源未配置时页面会提示，切换影像时沿用当前查看器，切换地形时保留完整视角。合包的单片和批流均使用 `/terra/v1/imagery/blue-marble/revisions/<img-revision>/`。页面从构建产物读取固定修订，公开访问无需登录。

启用 `TERRA_TERRAIN_DEMO=1` 时，球面任务从“我的任务”跳转到同一页，平面任务保留原弹窗。私有地形使用同源会话且禁用缓存，公共影像仍可使用批流。休眠预览按原发布编号唤醒，最长等待 60 秒。撤销后须回到任务列表手动重新发布。部署时同步更新生产 API 和存储层，并重启 `deploy/production/compose.yaml` 中的 `api` 服务，以便在事务内校验唤醒请求的 `expectedPublicationId`。无需改动数据库结构。

## 北京测试地形

在有北京 GLO-90 独立数据服务的生产站构建时设置 `TERRA_BEIJING_REVISION`，填入已通过 Builder 校验的 `content_revision` 去掉 `globe-` 后的 16 位小写十六进制后缀。未设置时页面保持原有选项。部署方法见 [Lighthouse 说明](deploy/lighthouse/README.md#北京测试地形)。

双地形站点仅在北京验收链接中保留原下拉菜单。以下组合仍可直接访问。

| 入口 | 直达路径 |
|---|---|
| 北京 GLO-90 · 64 · 无影像 | `/demo/globe/?terrain=beijing` |
| 北京 GLO-90 · 128 · 无影像 | `/demo/globe/?terrain=beijing128` |
| 北京 128 · 天地图 EPSG:4490 | `/demo/globe/?terrain=beijing128&imagery=tianditu-img-c` |

两个 128 入口使用同一地形库和正式 SDK。切换纹理时保留查看器、地形缓存和当前视角，地址栏同步更新。天地图纹理通过站点的同源 `/terra/v1/imagery/tianditu/img-c/` 代理加载，凭据留在服务端。原有独立的“天地图 img_c · EPSG:4490”和“无（仅地形）”仍使用全球地形。跨库切换时通过页面历史记录传递完整相机参数，并隔离地形缓存。步行模式也会保留眼位和退出步行时的返回视角。

- 直接打开北京链接时默认定位北京西山。从下拉框切入时保持原视角，若当前位置在测试范围外，点击“山区”返回北京西山。拖动可平移，滚轮缩放，按住 Shift 拖动可倾斜和旋转。点击地表读取坐标和绘制表面的高程。
- 从左侧选择“四幅交界”并点击“飞往目的地”，检查东经 116°、北纬 40° 附近的接边。选择“覆盖范围”可俯视四图，右侧“山区”按钮恢复初始斜视。
- 输入范围为东经 115–117°、北纬 39–41°。范围外使用零高程，外围截断不属于分幅间接缝。实际源为北京周边四张 Copernicus DEM GLO-90，不用于全球覆盖判断。
