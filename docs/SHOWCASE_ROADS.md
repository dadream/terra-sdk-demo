# 川西自驾路书与骑行爬坡挑战

两案都使用天地图驾车路线规划及地名、固定修订 GLO-90 的离线高程，以及 Terra Globe 工作台的三维地形和 Bing Aerial 影像。运行时只读取当前案例的路线快照，不调用在线路线服务。原始采集结果和密钥留在仓外。

## 地图与剖面

两案与登泰山、GPX、徽杭古道复用[剖面开关](../apps/site/showcase/shared/road-panel.js)和[布局](../apps/site/showcase/shared/road-panel.css)。宽屏可同时阅读导览与剖面，窄屏或高度不足时保留底部里程条，剖面与导览切换显示。短横屏优先将曲线放在左侧，视图尺寸变化复用当前 Viewer。

川西回放中打开路书、数据说明、剖面或手动调整相机都会暂停。点击「继续」沿原路段从刚才的里程前进。骑行可用读数旁的左右键按所选窗口的净高差排行循环切换坡段，展开剖面可切换高程和坡度。

## 两份道路样本

| 案例 | 规划线 | 接口里程 | 折线长度 | 去重顶点 | 采集的有效高程样本 |
| --- | --- | ---: | ---: | ---: | ---: |
| [川西自驾路书](../apps/site/showcase/sichuan-drive/) | 康定汽车站 → 新都桥镇 → 雅江汽车站 | 141.66 km | 141.45 km | 1,430 | 355 |
| [骑行爬坡挑战](../apps/site/showcase/cycling/) | 担礼桥 → 妙峰山风景区 | 20.21 km | 20.54 km | 413 | 230 |

川西按两段规划线回放，折多山口为第一段沿线地标。选地标后从它的最近里程继续。暂停、恢复和退出分别调用相机运动接口。沿路切换取景时取消上次飞行及遮挡检测。两段交界仅保留一个相同坐标。相邻点最大间距约 2.71 km，画面用于阅读沿线起伏，不适合作道路测绘或通行依据。

妙峰山采用天地图规划的道路分析沿线地形。没有使用高德的骑行折线，也没有实骑高程。道路规划不证明自行车可通行。图表用地形净高差除以水平沿线距离，桥隧、急弯和地形分辨率都可能显著影响结果。图上点表示坡段中点，首尾不足半个窗口的区间留空。单击可在高程和坡度之间对照同一段。

- 末尾约 428 m 的直线接到景区地名参考点，实际走向存疑。保留完整规划线作为地图背景，高程曲线和坡度统计均仅使用接线前 225 个样点，截止里程 20,090.517 m。
- 在相邻样本间线性插值，给定窗口长度后分别将窗口两端移至每个地形样点。只要没有端点跨过样点，净高差随窗口起点线性变化，最高值必定落在这些候选点或区间端点。
- 按净高差排序，跳过与已选区间重叠的候选，最多展示三段。另行查找全窗口内各样点依次不下降且有正净升的区间。所选窗口没有连续上坡时禁用该项。
- 500 m 窗口净升最大区间约在 11.75 至 12.25 km，平均坡度约 13.0%。其中有局部下降。连续上坡的最大净升区间约在 10.26 至 10.76 km，平均坡度约 10.6%。当前 1 km 和 2 km 窗口均未查到逐样点不下降的地形段。

## 复查与更新

点位由[共用数据工具](../tools/showcase/README.md)按天地图来源 ID 和县码复核。当前点位清单为 UTF-8 CSV，含列名 `点位ID`、`地名`、`经度`、`纬度`、`来源`、`坐标系`。路线输入使用天地图 `drive` 命令输出的 JSON。规划时设置 `style=0`，坐标系为 EPSG:4490。图表统一按球面半径 6,371,000 m 累计水平距离。每次使用独立的仓外批次，保持原始输入只读。

```bash
mkdir "$batch/terrain-ride" "$batch/terrain-drive"
node tools/showcase/road_plan.js "$batch/terrain-ride/plan.json" "$GLO90_DATASET" 90 "$ride"
node tools/showcase/road_plan.js "$batch/terrain-drive/plan.json" "$GLO90_DATASET" 400 "$first" "$second"
```

分别将 `SHOWCASE_BATCH` 设为新建目录，使用[工作台采样驱动](../tools/showcase/sample.js)生成 `samples.json`。这批复查使用 `globe-9b03ea07f5f005f9`。道路取样点最大间距 90 m 或 400 m，SDK 返回的实际地形间距均约 153 m。两者分别表示沿路线的采样密度和地形数据自身的分辨率。

```bash
python3 -B tools/showcase/roads.py cycling "$places" "$batch/terrain-ride" "$batch/ride.json" "$ride"
python3 -B tools/showcase/roads.py sichuan-drive "$places" "$batch/terrain-drive" "$batch/drive.json" "$first" "$second"
node --test tests/roads.test.js
```

[快照生成器](../tools/showcase/roads.py)核对规划线及采样计划的 SHA-256、点位名称、来源、地名 ID 和样点完整性。地名、采集日及引用许可重新审核后再替换案例中的 `route.json`。这两份快照均按 2026-12-30 采集的样本制作。若重新采集请同步更新生成器日期、点位和测试基线。

[浏览器回归驱动](../tests/roads_driver.js)配合 `scripts/run_chromium_evidence.js`，从本机回环站点的 `/assets/release.json` 进入两案，检查分段、回放暂停和续播、坡段排行、图表定位、窄屏及退出资源回收。

使用同一运行器并把 `--input-driver` 换为 [路线播放可见性驱动](../tests/route_visibility_driver.js)，可在 360×640 浏览器触控模拟下复查登泰山、GPX 公开示例和川西自驾。驱动在播放中点击放大，检查暂停和继续，再打开临时空白标签并切回，核对页面收到的 `hidden` 与 `visible`、暂停里程以及单击继续后的进度。此项仍需在微信真机上复核系统切换与内存回收。
