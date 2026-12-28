# 从桌面 SDK 发行物构建产品站

静态站点包含产品首页、双语演示、下载页、接入指南、许可页以及五份中文 Markdown 文档。构建需要 Node.js 22.15 以上、GNU tar 和 gzip，无需安装 npm 依赖、C++ 工具链或访问 SDK 源码。

## 构建输入

从 SDK 构建输出的 `dist/release/` 或可信发布渠道取得同一版的六个文件，放入一个目录。以 0.2.0 为例，所需文件如下。

| 文件 | 用途 |
| --- | --- |
| `release_manifest.json` | 版本、归档名、摘要、Wasm ABI 与 Worker 协议 |
| `SHA256SUMS` | 三份下载文件的 SHA-256 |
| `terra-sdk-0.2.0.spdx.json` | 软件物料清单 |
| `terra-sdk-0.2.0-web.tar.gz` | 演示运行时、最小示例、许可和 Web 下载 |
| `terra-sdk-0.2.0-npm.tgz` | 可本地安装的 npm 包 |
| `terra-sdk-0.2.0-source.tar.gz` | 公开文档和可复建的 SDK 源码 |

在 Demo 仓根目录执行构建和静态检查。省略输入目录时从本仓 `dist/release/` 读取。

```sh
node scripts/build_site.js /path/to/release
node tests/site.js
node --test tests/imagery_stream.js
```

输出为 `dist/site/`。入口从同一份 Web 归档提取浏览器脚本、Worker 和 Wasm。检查会验证下载摘要、页面链接、本地化字段、脚本语法和归档与站点的运行时一致性。仅托管生成的站点目录，按站点根路径提供文件。Wasm 的 MIME 类型应为 `application/wasm`。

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

默认 `TERRA_DEMO_MODE=offline`。将其设为 `production` 后，首页及球面工作台默认加载同源 Globe 地形和 Blue Marble，平面入口连接 PS 1k，快速开始与服务页同步更新中英文内容。保留 `?offline=1`、`?terrain=1` 和 `?imagery=none`。Bing 与 Esri 的选项取决于网关实际能力。模式随构建结果写入 `assets/release.json`。

```bash
export TERRA_DEMO_MODE=production
export TERRA_SITE_DIR="$PWD/dist/production"
node scripts/build_site.js /path/to/release
node tests/site.js
```

每个模式使用独立输出目录。`TERRA_SITE_DIR` 只放构建产物，避免混入其他可下载文件。部署时传给 Compose 相同的 `TERRA_SITE_DIR`。普通服务器可接独立地形服务和图源，工作站可配置单一数据上游，见[网关说明](gateway/README.md)。

## 北京测试地形

在有北京 GLO-90 独立数据服务的生产站构建时设置 `TERRA_BEIJING_REVISION`，填入已通过 Builder 校验的 `content_revision` 去掉 `globe-` 后的 16 位小写十六进制后缀。未设置时页面保持原有选项。部署方法见 [Lighthouse 说明](deploy/lighthouse/README.md#北京测试地形)。

启用双版本预览后，可从球面工作台的影像下拉框选择以下组合。

| 入口 | 直达路径 |
|---|---|
| 北京 GLO-90 · 64 · 无影像 | `/demo/globe/?terrain=beijing` |
| 北京 GLO-90 · 128 · 无影像 | `/demo/globe/?terrain=beijing128` |
| 北京 128 · 天地图 EPSG:4490 | `/demo/globe/?terrain=beijing128&imagery=tianditu-img-c` |

两个 128 入口使用同一地形库和预览 SDK。切换纹理时保留查看器、地形缓存和当前视角，地址栏同步更新。天地图纹理通过站点的同源 `/terra/v1/imagery/tianditu/img-c/` 代理加载，凭据留在服务端。原有独立的“天地图 img_c · EPSG:4490”和“无（仅地形）”仍使用全球地形。跨库切换时通过页面历史记录传递完整相机参数，并隔离地形缓存。步行模式也会保留眼位和退出步行时的返回视角。

- 直接打开北京链接时默认定位北京西山。从下拉框切入时保持原视角，若当前位置在测试范围外，点击“山区”返回北京西山。拖动可平移，滚轮缩放，按住 Shift 拖动可倾斜和旋转。点击地表读取坐标和绘制表面的高程。
- 从左侧选择“四幅交界”并点击“飞往目的地”，检查东经 116°、北纬 40° 附近的接边。选择“覆盖范围”可俯视四图，右侧“山区”按钮恢复初始斜视。
- 输入范围为东经 115–117°、北纬 39–41°。范围外使用零高程，外围截断不属于分幅间接缝。实际源为北京周边四张 Copernicus DEM GLO-90，不用于全球覆盖判断。
