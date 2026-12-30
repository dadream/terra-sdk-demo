# 中国古道 · 徽杭古道

Globe 站点从「应用案例 → 徒步路线 → 徽杭古道」进入 `/showcase/ancient-trails/`。默认显示全线，添加 `?section=climb` 可直达翻岭段。[固定底图](SDK_SHOWCASES.md#固定地形与影像)使用全球 GLO-90 和 Bing Maps 航拍影像（`bing-aerial`，EPSG:3857）。影像署名由 SDK 动态显示。未配置 Globe 的构建保留双语预览。

## 从绩溪到临安

页面沿一条现代徒步轨迹展开。参考[徒步地理](https://tubudili.com/zh/huihang-trail/)的走向说明，按本机 GPX 的形状与高程分章。绩溪县[景区介绍](https://www.cnjx.gov.cn/Content/show/1121214.html)约 25 公里，[文保资料](https://www.cnjx.gov.cn/OpennessContent/show/2726792.html)从岩口亭算至永来村约 15 公里。两者与这条 GPX 范围不同，不补画历史线位。

| 章节 | 轨迹里程 | 观察位置 |
| --- | --- | --- |
| 入山 | 0–7.31 km | 江南村、岩口亭与黄茅培村附近，古道如何沿谷进入山地 |
| 折返 | 7.31–8.18 km | 比较 7.31 与 8.08 km 两处，沿线相隔约 767 m，水平直线仅约 43 m |
| 翻岭 | 8.18–11.00 km | 下雪堂、上雪堂附近至轨迹最高点，净升约 434 m |
| 东下 | 11.00–15.57 km | 从高点向永来村、浙基田方向下降，净降约 423 m |

- 顶部分段按钮显示各段长度，选章节会调整镜头，点「全程」复位。导览卡列出地标和它们最近的轨迹里程。打开地名卡可查看原坐标、位置说明和距线距离。手机上按需打开导览或地名。
- 底部「看折返」可在折返特写与全程之间切换。悬停剖面预览，点击剖面或地图上的可见折线定位。剖面站点与地名共用里程，位置精度取决于原始数据。
- 地名定位使用天地图原始经纬度（CGCS2000，EPSG:4490）。选择「查看轨迹最近点」可观察地名与 GPX 轨迹的偏离。调整外扩范围只改变地名候选，地图随视角隐藏被山体或其他标签挡住的点。
- 轨迹没有中间航点。最高记录 1,087 m 不直接命名为南天凹。GPX 原始高程与渲染地形有差异。所有地名均为参考，本页不提供导航或通行建议。

## 绘制性能

古道与泰山共享路线描边和高程剖面。相机运动时只投影，停稳后分帧检查地形遮挡，原生路线保持深度测试。辅助线在运动中或短遮挡处可能暂时越过山脊。详见[山地路线卡顿排查、同机实测与回归步骤](SHOWCASE_TRAIL_PERFORMANCE.md)。

## 数据复核

使用[共用工具](../tools/showcase/README.md)读取[探索中国工作簿](../apps/site/showcase/places/tools/README.md)  `xzqh2020-03.xlsx`，确定绩溪县 156341824、临安区 156330112。2026-12-30 实测，[行政区划 V2](http://lbs.tianditu.gov.cn/server/administrative2.html)对两县区均返回区县自身，`keyword` 为区县码，`childLevel=2`，`extensions=false`。未请求边界。点位取自国家地理信息公共服务平台·[天地图地名搜索 V2](http://lbs.tianditu.gov.cn/server/search2.html)。

1. 按区县码设置 `specify`，用 `queryType=13` 分类查乡镇 260109、行政村 260111、自然村 260112 和村屯级地名 260113。按县码和类型复核，以 `hotPointID` 去重。分页不足时使用视野与行政区地名检索补充。令牌仅留在网关。请求不进入浏览器。
2. 绩溪县 942 条覆盖上述四类，行政村 75 个。临安区用分类、视野和专名检索核对路线附近候选，未枚举全区的自然村。在外扩 3 km 的框内，绩溪 73 条、临安 17 条。复核后暂缓展示临安侧同名永来村、浙川简称和重复的浪广自然村点。保留安徽侧永来村、浙江侧浙川村和浪广行政村。[清凉峰镇资料](https://qlf.lanews.com.cn/contenet/2012-05/10/content_5012877.htm)明确浙基田属于浙川村。浙基田点距线约 109 m，单独显示其原坐标，剖面终点保持 GPX 末点。
3. 对经纬度外包框的每一边分别外扩 0、1、2、3 km，东西按中间纬度计算，南北沿子午线。四档依次有 21、36、63、87 个地名。默认 2 km 框内绩溪 49 个、临安 14 个。距线 100 m 以内的 11 个地名列在前面。
4. 原始 GPX 仅含一个连续段。去除 25 个连续重复点后保留 674 个，最长采样间距约 154 m。使用 WGS84 椭球计算相邻点水平距离，累计得 15,568.05 m。地名坐标使用原始经纬度，在以路线中心为原点的等距方位投影中求最近线段，再插值得到里程。

### 重建快照

在 Demo 工作树根目录执行。准备 Python 3 和 pyproj，将 `GPX` 和 `REVIEWED` 分别指向轨迹原件与仓外核验后的地名输入。输入 JSON 包含 `source`、`acquired` 和 `places`，每条记录保留 `id,name,county,town,kind,lon,lat`。输出到新的文件，再与当前版本比较。

```bash
app=apps/site/showcase/ancient-trails
python3 -B "$app/tools/import_huihang.py" "$GPX" "$REVIEWED" "$OUTPUT/huihang.json"
cmp "$app/huihang.json" "$OUTPUT/huihang.json"
node --test tests/ancient_trails.test.js tests/ancient_trails_map.test.js tests/showcase_globe.test.js
```

更新轨迹须复查分段端点、地名、讲解与许可。启动站点只需导出的快照。构建会校验路线与点位，并排除导入工具和原始资料。对外发布前需要确认 GPX 与地名数据的再分发授权和署名要求。

按[站点流程](../SITE.md)构建并执行 `npm test`。在已启用 Bing Maps 航拍影像的本机授权测试站使用[浏览器回归命令](SDK_SHOWCASES.md#河北飞行回归)，将输入驱动改为 `tests/ancient_trails_driver.js`。首次加载可能需要较长时间，建议单独运行并设 `--timeout 260`。核对同源 `bing-aerial` 图层发现、单片或 v2 批流取片与影像署名，检查相机、地名、剖面、窄屏和离开时的资源清理。

正常回归要求场景达到目标精度。另设 `HUIHANG_IMAGE_OUTAGE=1` 可单独检查影像异常时的交互。驱动在浏览器内对高于基础层的影像请求模拟 HTTP 429，仍然要求真实地形覆盖、地形精度和降级提示。此项只能验证降级行为，高清影像需另行验收。页面在图源恢复后可以手动重试，保留当前选点和剖面。
