# 观景台辨山 · 泰山

在 [观景台辨山](../apps/site/showcase/skyline/index.html) 选择瞻鲁台，依次把模拟视高从 90 米调低到 60 米、45 米和 30 米。对比玉皇顶、日观峰和丈人峰，观察哪条视线先被地形样点挡住。选「最小净空」可查看最接近遮挡或遮挡最深的位置。模拟视高指视点离地的高度，地面以观景位置的地形样点为准。

低空影像会先显示较粗的瓦片，细化期间仍能转动视角、选择山峰和查看剖面。地形和影像的细化进度不影响预采样读数。近地相机可能因地形保护被抬高，因此页面使用 30、45、60、90 米四档模拟视高。

## 数据和读数

[地名](../apps/site/showcase/taishan/landmarks.json)沿用泰山案例核对过的天地图地名搜索 V2 结果。保留 6 个地点的原始 ID、名称和 CGCS2000 经纬度（EPSG:4490），不平移坐标。目标是峰名对应点的地形表面。地点坐标可能偏离实际最高点，采样高程也可能与山峰公布海拔有差异。

[站点快照](../apps/site/showcase/skyline/tai.json)使用 Terra 工作台的 GLO-90 数据集 `globe-9b03ea07f5f005f9`。9 条视线复用 6 个端点，合计 283 个不同坐标。沿线采样步长约 72 至 90 米。SDK 请求间距为 90 米，每处都返回了高程，同时标记 `limited` 和 `source-level`，实际数据间距约 **152.87 米**，垂直精度未知。

下表为最小净空，单位为米。负数表示至少一个中间地形样点高于视线，正数表示各中间样点均低于视线。保留两位小数便于回归核对。

| 观察位 → 目标 | 方位角 | 地表距离（米） | 视高 30 米 | 视高 45 米 | 视高 60 米 | 视高 90 米 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 瞻鲁台 → 玉皇顶 | 329.31° | 298.68 | −4.50 | +0.79 | +4.54 | +12.04 |
| 瞻鲁台 → 日观峰 | 347.72° | 215.08 | −5.22 | −0.22 | +4.78 | +14.78 |
| 瞻鲁台 → 丈人峰 | 320.29° | 481.35 | −10.35 | −6.15 | −3.65 | +1.35 |
| 中天门 → 玉皇顶 | 347.40° | 2072.41 | −43.08 | −41.83 | −40.58 | −38.08 |
| 中天门 → 日观峰 | 350.09° | 2005.76 | −41.49 | −40.18 | −38.88 | −36.27 |
| 中天门 → 丈人峰 | 344.14° | 2220.54 | −45.50 | −43.70 | −42.36 | −39.96 |
| 王母池 → 玉皇顶 | 340.58° | 5949.55 | −29.29 | −28.84 | −28.39 | −27.50 |
| 王母池 → 日观峰 | 341.41° | 5870.63 | −24.42 | −24.19 | −23.96 | −23.51 |
| 王母池 → 丈人峰 | 339.56° | 6109.08 | −31.52 | −31.07 | −30.63 | −29.75 |

**这些读数只适合比较地形趋势。** 例如瞻鲁台至日观峰仅有两个中间样点。加密取点不能增加原始地形细节，山脊可能被平滑，采样点之间也可能有遮挡。几米的净空变化尤其容易受数据误差影响。未单独模拟建筑、植被、天气和大气折射，不能据此认定实地能见度。

## 计算方法

[视线模型](../apps/site/showcase/skyline/model.js)使用半径 `R = 6371000 m` 的球体，与[自选地形剖面](../apps/site/showcase/transect/profile.js)的采样方法一致。方位角取观景位置处沿短大圆弧的初始方向，从正北起顺时针计算。两端地心夹角为 θ，地表距离为 Rθ。令 a 为 R 加观景位置地形高程和模拟视高，b 为 R 加目标地形高程。高差为 b − a。

视线取两端的空间直线，仰角按观景位置的局部水平面计算。在距起点地心角为 φ 的中间样点，视线与该点地心径向相交。以下公式的角度均为弧度。

```text
仰角 = atan2(b cos θ − a, b sin θ)
视线高度 = ab sin θ / [b sin(θ − φ) + a sin φ] − R
净空 = 视线高度 − 地形高程
```

只对中间样点求最小净空，排除观察点和目标点，避免目标处的固定零值影响判断。升降视点时直接重算视线，沿用同一批地形样点，无需再次请求高程。

## 复核与再采样

在 Demo 仓库根目录执行 `node --test tests/skyline_model.test.js` 可离线复核地名、剖面几何、视线、净空和导入校验。

重新采样需要在本机运行含相同数据集的 Globe 工作台，将 `SHOWCASE_OUTPUT` 指向仓外输出目录，`WEB_SDK_BROWSER_BIN` 指向可运行的 Chromium。使用[共享采样驱动](../tools/showcase/README.md#按锚点生成地形观测剖面)，在新批次执行以下命令。

```bash
set -eu
SHOWCASE_BATCH=$(mktemp -d "${SHOWCASE_OUTPUT:?}/skyline-XXXXXXXX")
export SHOWCASE_BATCH
node tools/showcase/skyline.js plan "$SHOWCASE_BATCH"
attempt=$(mktemp -d "$SHOWCASE_BATCH/browser-XXXXXXXX")
mkdir "$attempt/profile"
node scripts/run_chromium_evidence.js --browser "${WEB_SDK_BROWSER_BIN:?}" \
  --url 'http://127.0.0.1:18766/demo/globe/?terrain=glo90&imagery=none' \
  --local-fixture 1 --profile "$attempt/profile" --timeout 400 \
  --input-driver tools/showcase/sample.js --dom-output "$attempt/dom.html" --log-output "$attempt/browser.log"
node tools/showcase/skyline.js snapshot "$SHOWCASE_BATCH" "$SHOWCASE_BATCH/tai.json"
cmp "$SHOWCASE_BATCH/tai.json" apps/site/showcase/skyline/tai.json
```

[批处理工具](../tools/showcase/skyline.js)重新生成查询计划并核对采样批次的摘要，检查各点的可用状态和数据间距。中断时沿用原批次中的 `plan.json`，另建浏览器运行目录后从采样步骤继续。计划有变时新建批次，复核差异后再更新站点快照。
