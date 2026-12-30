# 登泰山 · 数据准备

配合[采集与复核方案](../../../../../docs/SHOWCASE_TAISHAN.md)使用。依赖 Python 3 标准库和站点已有的 Node.js 工具。全程在 Demo 仓库根目录操作。输入和运行输出留在仓外独立批次目录。当前站点使用四条 GPX 的 `trails.json`，转换流程见下。单条红门线的地形复核工具仅供离线评估。

区划与地名查询、GPX 读入和地形采样使用 [Showcase 共用工具](../../../../../tools/showcase/README.md)。本目录维护泰山的地标名单、筛选范围、测距与审核规则。查询计划只包含公开的检索参数，代理容器从标准输入读取共用程序。

## 四条已有 GPX 的本地预览

`import_routes.py` 用于已有红门、东御道、天外村和桃花峪四条 GPX 的地形预览。该流程只保留轨迹内的经度、纬度和 GPX 文件高程，不做地形查询、审核或正式发布。输入目录含 `taishan-{hongmen,dongyudao,tianwaicun,taohuayu}-yuhuangding.gpx` 四个文件。

在 Demo 仓库根目录设置输入目录 `TAISHAN_INPUT` 和输出父目录 `TAISHAN_OUTPUT` 后，可重建并与当前快照核对。

```bash
app=apps/site/showcase/taishan
batch=$(mktemp -d "${TAISHAN_OUTPUT:?}/trails-XXXXXXXX")
python3 -B "$app/tools/import_routes.py" "${TAISHAN_INPUT:?}" "$batch/trails.json"
cmp "$batch/trails.json" "$app/trails.json"
node --test tests/taishan_import.test.js
```

脚本逐条打印水平距离、连续重复点、最长点间距和超过 100 米的间隔。各点号从原始轨迹的 1 开始计，间隔以终点号表示。保留折返、原始精度和较长间隔，不插入猜测的路径点。连续同一经纬度若高程不一致则报错，多段、缺高程、坐标越界或清理后点数超出 SDK 限制也会停止。当前东御道去掉 9 个连续重复点，7 处间距超过 100 米，最长约 259 米，局部线形需复核。

## 景点目录与位置核验

在仓外生成与当前网页对应的 UTF-8 CSV。各条 GPX 分别给出到最近线段的水平直距（米）和该点从起点算起的轨迹里程（千米）。保留四组值，重合段无需指定唯一归属。GIS 导入时将经纬度设为 EPSG:4490，地点 ID 按文本读取。

```bash
app=apps/site/showcase/taishan
tools="$app/tools"
folder=$(mktemp -d "${TAISHAN_OUTPUT:?}/poi-XXXXXXXX")
node "$tools/landmark_table.js" "$app/landmarks.json" "$folder/泰山景点.csv"
```

CSV 的末三列包含中文介绍、英文介绍和参考资料。更新[景点评审表](landmark_review.json)时，`intro` 按中文、英文顺序填写。优先参考景区官方资料，`reference` 记录对应网页。仅能确认位置时只描述可复核的空间关系。地图和回放使用同一份文字。

刷新快照时沿用[探索中国的网关环境与区划对照表](../../places/tools/README.md)。区划中心点只能定位行政区域。用泰安市 `156370900` 补查官网景点名称，用泰山区 `156370902` 和岱岳区 `156370911` 查询风景名胜等分类。只在代理容器内使用服务端令牌，剔除联系方式等字段。以下命令分别采集分类、名称、长地址和短地址结果。用同一批结果生成偏移报告，勿覆盖旧批次。

```bash
set -eu
for mode in category names compare short; do
  plan=$(node "$tools/fetch_landmarks.js" --plan "$mode")
  ssh -o BatchMode=yes "${GATEWAY_HOST:?}" sudo -n docker exec -i "${GATEWAY_CONTAINER:?}" node - batch "$plan" \
    < tools/showcase/tianditu.js > "$folder/$mode.json"
done
node "$tools/audit_landmarks.js" "$folder" "$folder/audit.json"
```

对照官网全景图、地名类别和空间位置复核 [landmark_review.json](landmark_review.json)。以 `hotPointID` 关联原坐标，名称、区县、类型、范围或坐标唯一性检查不通过时暂停导入。分区、类别、英文名和标注顺序为页面编排。可选字段 `stop` 只抑制与沿线站点重叠的标注，不能据此认定控制点。查看报告中的同名、同坐标、控制点排除原因和留出误差。此流程保持原坐标，不自动校正。

```bash
export TAISHAN_BATCH="$folder"
node "$tools/import_landmarks.js" "$folder" plan "${GLO90_DATASET:?}"
```

沿用下文「在同源工作台取样」的环境和浏览器命令，从创建 `attempt` 开始执行。跳过该节的 `TAISHAN_BATCH` 赋值和 GPX 规划器，确保输入为刚生成的景点计划。每个景点只查一次高程。填写本批坐标实际采集日 `ACQUIRED`（YYYY-MM-DD）并执行下列步骤。

```bash
node "$tools/import_landmarks.js" "$folder" export "${ACQUIRED:?}"
node "$tools/landmark_table.js" "$folder/landmarks.json" "$folder/泰山景点复核.csv"
node --test tests/taishan_audit.test.js tests/taishan_landmarks.test.js
```

核对点数、分区、位置和受限地形结果后，再更新站点的 `landmarks.json` 并重跑测试。原始响应、取样计划、CSV 与偏移报告留在批次内。网站只读取静态景点数据，不在线调用地名服务。Bing 航拍底图由所有案例共用的同源影像服务加载。

## 独立复核红门上行线（可选）

### 1. 检查轨迹与航点

将 `TAISHAN_INPUT` 设为本次输入目录，`TAISHAN_OUTPUT` 设为输出父目录。保留只读原件、采集信息、授权和编辑日志。将工作副本 `walk.gpx` 裁到红门出发标志至玉皇顶步行终点，只保留一条连续步行线。按[采集表](../../../../../docs/taishan_checkpoints.csv)复制并填写 `checkpoints.csv`，保留 ID 和 UTF-8 编码。先填批次、证据编号、`source_crs`、经纬度，状态保持 `pending`。输入均应已核准为 WGS84，表中使用 `EPSG:4326`。

```bash
set -eu
tools=apps/site/showcase/taishan/tools
batch=$(mktemp -d "${TAISHAN_OUTPUT:?}/taishan-XXXXXXXX")
gpx="${TAISHAN_INPUT:?}/walk.gpx"
csv="$TAISHAN_INPUT/checkpoints.csv"
python3 -B "$tools/prepare.py" "$gpx" "$csv" "$batch/inspect"
```

查看 `inspect/review.json` 中的原件摘要、去重索引、长停顿以及每站的候选里程和横向偏差。`alternate` 是里程相差超过 50 米的次近位置，可辅助辨认折返。逐站结合时间、地标、第二份记录和固定影像复核，选定并填写 `distance_m`、`offset_m` 和 `part_id=main`，确认后改为 `verified`。两端固定在轨迹首尾。未确认的辅助点保留待核状态，六个核心点缺一不可。

当前首版工具只自动去掉相邻重复坐标。时间须带时区且递增，超过 60 秒的间隔列入人工检查。遇到多段、相邻间距大于 100 米、全长超过 25 千米或核心点偏差超过 30 米会停止。这些值仅用于发现可疑输入。发现丢点、飘移或行程混入时先复核或补采，保留修改前后里程和理由，禁止跨缺口补直线。

### 2. 在同源工作台取样

把 `GLO90_DATASET` 设为运行中站点 `/assets/release.json` 的 `globeDatasets.glo90`，格式为 `globe-` 后跟 16 位小写十六进制。规划器在原始水平里程上每 50 米累计采样，补最后一个点。另按站分段，以 2 米容差简化显示线，保留各站和原始里程。将 `CHROMIUM` 设为本机可用的 Chromium 可执行文件或已有的硬件浏览器启动器。

```bash
export TAISHAN_BATCH="$batch/work"
python3 -B "$tools/prepare.py" "$gpx" "$csv" "$TAISHAN_BATCH" --dataset "${GLO90_DATASET:?}"
attempt=$(mktemp -d "$batch/browser-XXXXXXXX")
mkdir "$attempt/profile"
node scripts/run_chromium_evidence.js --browser "${CHROMIUM:?}" \
  --url 'http://127.0.0.1:18766/demo/globe/?terrain=glo90&imagery=none' \
  --local-fixture 1 --profile "$attempt/profile" --timeout 300 \
  --dom-output "$attempt/result.html" --log-output "$attempt/chromium.log" \
  --input-driver "$tools/sample.js"
```

驱动只在回环地址的 Globe 工作台离线制备数据。它校验配置修订及实际清单请求，经当前发行版 Viewer 串行调用 `queryTerrain`，请求水平间距 90 米，最多 501 次查询，每次超时 10 秒。实际采样间距由地形返回，不能推断垂直精度。每点结果写入 `work/samples.json`。时间耗尽或请求中断后，保留同一个 `TAISHAN_BATCH`，从新建 `attempt` 开始重跑即可。计划更改后应新建批次。

### 3. 复算与签核

```bash
node "$tools/export.js" "$TAISHAN_BATCH" > "$batch/profile-review.json"
```

对 50 米和 100 米两组序列分别做三点中值平滑，保留连续有效段端点，再按全线、十八盘及相邻站复算。报告的 `issues` 列出受限和缺测点。参考球与不可用点均留空，不参与平滑或跨缺口累计。若 `unstable` 为真，不作爬升集中度解读。复核原始查询原因、轨迹线位、数据来源与公开再发布许可后，在 `work/approval.json` 记录审核决定。摘要取自本批复算报告，版本号与署名会公开。

```json
{
  "planSHA256": "",
  "samplesSHA256": "",
  "version": "",
  "credits": "",
  "rights": false,
  "alignment": false,
  "profile": false
}
```

分别确认再发布权、轨迹与地标对齐、剖面复核后，将对应字段改为 `true`。脚本核对摘要和审批值，无法代替人工审核。缺测时不生成正式文件。不得对合成轨迹签核上线。

```bash
node "$tools/export.js" "$TAISHAN_BATCH" --release
node --test tests/taishan_tools.test.js
```

结果在 `work/route.json`。此文件供对照查询，不参与四线案例的构建。原始时间、设备高程、证据、签核文件和处理报告不随应用发布。
