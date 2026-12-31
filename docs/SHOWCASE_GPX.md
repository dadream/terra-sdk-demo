# 我的 GPX 轨迹

[案例页面](../apps/site/showcase/gpx/index.html)支持拖入单个 GPX 或从文件选择器打开。在 Globe 站点访问 `/showcase/gpx/`。初始显示[徽杭古道](SHOWCASE_HUIHANG.md)的两个独立节选。地图上的 A 和 B 分别是当前段的起点和终点。切换轨迹段、回放、在剖面上移动指针或用方向键预览，点击或按回车键可飞到该取样点。选择图例可隐藏一条曲线。

窄屏下先显示当前段、回放和进度条。点击「剖面」打开海拔对照，短横屏优先将曲线移到左侧。清除轨迹会收起剖面，保留「选择文件」和「看示例」。桌面和手机都可用前后切换键或下拉列表直接选段。

播放时打开剖面、查看说明、切到后台或手动取景都会暂停。相机手势中断了 SDK 的路线运动后，[回放模型](../apps/site/showcase/gpx/model.js)记住原始里程，在展示折线上插入对应的续播起点。续播沿本段剩余路径行进，遇到缺测点不补造高程。切换分段或复位会结束本段回放。

## 输入和隐私

- [读取器](../apps/site/showcase/gpx/model.js)只接受 UTF-8 GPX，文件上限 10 MiB，最多 50,000 个轨迹点。解析前拒绝 DTD、实体声明和样式表指令。仅使用 GPX 的 `trk/trkseg/trkpt` 坐标与直属 `ele` 海拔，不显示描述、时间或扩展字段。
- 文件在浏览器内解析，文件名只用于本地文本显示，不写入 URL、持久存储、上传表单或地图请求。GLO-90、影像和地形采样请求可能反映浏览区域。切换文件或段时取消上一批查询，清除时丢弃轨迹，离开时销毁 Viewer。无效文件不替换上一份有效结果。
- 示例仅从已展示的徽杭古道坐标和高程中取两个片段。按从零起算的数组下标，第一段为 283 至 473，第二段为 490 至 624，中间一段未收录。更新样本时重新核对授予的展示权和署名条件。

## 距离和高度

- 对每个原始段分别累计球面水平距离，半径 6,371 km。连续同位置保留第一点，不足 1 米的段略过并提示。段之间不连线、不累计空隙、不跨段播放。展示折线最多保留 1,024 个点，剖面仍使用完整段的记录海拔。
- 沿段选最多 129 个原始位置，复用[自选剖面采样](../apps/site/showcase/transect/profile.js)的 `queryTerrain` 队列。一次最多 3 路，请求地形间距为 90 米，每次 8 秒、整批 45 秒超时。切换至后台暂停查询，重新显示后仅续查缺测点。页面显示返回间距的最大值。图例可控制记录与地形曲线，差值为同一位置的记录减去地形高度，缺测不插值。垂直基准、测量精度与地形分辨率均可能影响结果。
- 复用[泰山描边](../apps/site/showcase/taishan/stroke.js)的遮挡检查。SDK 的路线贴地，地图加宽线优先投影 GPX 高程。记录缺测时，地形采样完成后才用有效地形点描边。只将有连续采样支撑的位置用于这条辅助线。相机播放按展示折线距离匀速推进，将进度映射回原始里程。回放不依赖原文件的时间戳。

## 回归测试

在 Demo Showcase 工作树运行 `node --test tests/gpx_page.test.js`，覆盖脱敏样本、断点、重复点、缺测、超大轨迹及伪造 XML 字段。使用[浏览器测试驱动](../tests/gpx_page_driver.js)时按[工作台说明](../SITE.md)准备 Globe 服务和支持 WebGL 的 Chromium。本机回环地址从发行说明进入，驱动只使用合成文件。

```bash
attempt=$(mktemp -d)
mkdir "$attempt/profile"
node scripts/run_chromium_evidence.js --browser "${WEB_SDK_BROWSER_BIN:?}" \
  --url http://127.0.0.1:18766/assets/release.json --local-fixture 1 \
  --profile "$attempt/profile" --input-driver tests/gpx_page_driver.js --timeout 190 \
  --dom-output "$attempt/page.html" --log-output "$attempt/browser.log"
```
