# Showcase 共用数据工具

在 Demo 仓库根目录运行。准备 Python 3.10+ 和 Node.js 22.15+。区划读表、POI、索引和 GPX 处理使用标准库，不需要安装 Python Excel 依赖。徽杭古道测距另用 pyproj。SDK 采样需要带 GLO-90 数据的本机工作台。

工具、地名工作簿、采集批次与密钥均不进入静态站点。运行时只发布审核后的案例快照和[共用范围查询](../../apps/site/showcase/shared/kdtree.js)。新案例先准备一份查询配置，另行决定哪些数据可公开。

## 从地名生成地址表与索引

[山海关配置](examples/shanhaiguan.json)给出可运行的例子，[设计方案](../../docs/SHOWCASE_SHANHAIGUAN.md)记录了具体取舍。在有授权的工作站上，把 `GATEWAY_HOST` 设置为 SSH 别名，`GATEWAY_CONTAINER` 设置为已有代理容器名，`SHOWCASE_OUTPUT` 指向仓外输出父目录。每次运行使用新目录。

```bash
set -eu
plan=tools/showcase/examples/shanhaiguan.json
batch=$(mktemp -d "${SHOWCASE_OUTPUT:?}/shanhaiguan-XXXXXXXX")
node tools/showcase/collect.js "$plan" "$batch/live" --gateway
node tools/showcase/collect.js "$plan" "$batch/check" --replay "$batch/live"
cmp "$batch/live/indexed.json" "$batch/check/indexed.json"
```

- `--gateway` 通过 SSH 向现有容器的 Node 标准输入传入单文件查询程序。令牌只从容器环境中的 `TIANDITU_TOKEN` 读取。工作站无需密钥，远端不写文件。配置参数用 base64url 传输，以保留中文、空格和标点。
- `--local` 仅供已配置上述环境变量的授权服务端使用。不要把令牌放在 JSON、命令行、网页或输出文件中。
- `--replay DIR` 使用已采集的响应，按当前查询项核对地区、词项、范围与计数，无需网络。可仅改 `selection`，多次复核同一批结果。重新采集请另建目录。管线中断时保留已完成的文件供排查。

输出的 `points.json` 保存查询统计与选中记录，`indexed.json` 补充经纬度、外包框和 k-d 树，`addresses.csv` 是供 Excel 复核的 UTF-8 地址表。线上采集还会保存以每个查询名命名的字段白名单响应。行政中心、地点 POI 和地址编码的结果分开保存，后两类不要互相覆盖。

### 添加一个案例

从不带 `selection` 的配置开始，先查看候选。以下示例可以保存为任意仓外 JSON 文件。

```json
{
  "area": ["安徽省", "宣城市", "绩溪县"],
  "queries": {
    "district": ["admin", "2"],
    "villages": ["category", "260109", "260111", "260112", "260113"],
    "landmarks": ["name", "下雪堂", "上雪堂"]
  }
}
```

`area` 按从大到小的顺序匹配[探索中国工作簿](../../apps/site/showcase/places/tools/xzqh2020-03.xlsx)，区划同名时补全上级名称。工作簿来自 2020 年 3 月，应与当前服务结果交叉核对。`queries` 的键用小写字母开头，可含数字、下划线和连字符，避开 `points`、`indexed`。值是字符串数组。

| 模式 | 后续参数 | 作用 |
| --- | --- | --- |
| `admin` | 向下层数，默认 2 | [行政区划 V2](http://lbs.tianditu.gov.cn/server/administrative2.html)使用工作簿的九位 gb 作为 keyword，固定 extensions=false。省查县、县查村均可先用 childLevel=2，检查实际返回的 children |
| `category` | 一个或多个六位分类码 | [地名搜索 V2](http://lbs.tianditu.gov.cn/server/search2.html)按区划分类查找，queryType=13 |
| `name` | 一个或多个名称 | 在指定区划按名称查找，queryType=12。结果可能包含同名地点、入口、商户和配套设施 |
| `view` | 西南东北经纬度串、地图级别、关键词 | 如 `["view","119.746,40.002,119.762,40.014","16","山海关"]`，queryType=2，按闭区间再次过滤 |
| `geocode` | 一条地址 | 获取匹配等级、分数和经纬度，单独用于核对门址 |

区县下查只返回自身时，按乡镇 260109、行政村 260111、自然村 260112、村屯级地名 260113 补查。地名搜索每页最多 300 条，按收到的记录数翻页，合并前检查接口总数，单个词项或分类上限为 1,500 条、50 页。范围过宽时拆分类型、缩小地图框或改用更具体的词。超限、计数变动和空缺页均报错。

按区县查询会核对 `countyCode`。按省市查询时，视野模式只按坐标筛选，跨区边缘需要核实归属。用 `hotPointID` 去重，同 ID 的名称、位置、区县、类型或地址冲突时报错。同名异址和同址异名保留到复核。可在配置顶层添加 `selection` 数组，每项形如 `{"id":"F4791B0A7AFCD59A","name":"山海关景区天下第一关","group":"关城"}`。按明确 ID、原名和目录顺序生成子集，名称变化或漏项会中断。采集完成后先核对署名和数据分发授权。

## 查询天地图驾车规划线

在持有 `TIANDITU_TOKEN` 的服务端，传入两组经度、纬度。使用天地图坐标。下例为康定汽车站至新都桥镇的规划样本。

```bash
node tools/showcase/tianditu.js drive '101.9783,30.05716' '101.49139,30.04785'
```

也可在 Node 中调用 `require('./tools/showcase/common').gateway('tianditu', ['drive', origin, destination])`。这是单独的路线命令，不放入 `collect.js` 的点位查询列表。请求使用 `style=0`，仅返回来源、坐标系、类型、`distanceKm` 和 `coordinates`。上游 XML 可能回显凭据，请勿记录响应正文。接入前核对端点、连续重复点、稀疏段和桥隧。不得用现代驾车规划线推断徒步、骑行或历史路线。

## 用高德单独核验数据覆盖

[正定配置](examples/zhengding.json)共用同一个 `area`。其中 `queries` 和 `selection` 供天地图采集，`amap` 下的每个键对应一次独立核验。两个工具互不自动调用。覆盖情况和发布前提见[数据可行性报告](../../docs/SHOWCASE_DATA_READINESS.md)。

```bash
plan=tools/showcase/examples/zhengding.json
node tools/showcase/amap.js "$plan" temple --check
node tools/showcase/amap.js "$plan" district --local
node tools/showcase/amap.js "$plan" walk --gateway
node tools/showcase/amap.js tools/showcase/examples/miaofeng.json ride --local
```

`--check` 仅查 Excel 和校验参数，不用密钥。联网核验须在相应授权范围内运行，`--local` 从当前服务端环境读取 `AMAP_KEY`，`--gateway` 从目标容器环境读取同名变量，SSH 设置与天地图相同。不要把 Key 放进案例配置、浏览器、命令行或输出。每次只运行指定的检查项，联网时会先用九位 gb 去掉 156 后的六位码查高德行政区划，名称或编码不一致就停止。高德类别码需按高德分类表另选。

| `amap` 中的命令 | 参数 | 统计范围 |
| --- | --- | --- |
| `admin` | `"0"` 至 `"3"` | [行政区划 V3](https://lbs.amap.com/api/webservice/guide/api/district) 使用 `extensions=base`，含根节点，按层级统计，乡镇街道可共用上级 adcode |
| `name`、`category` | 单个名称或六位分类码 | [POI V5](https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch) 只读第一页，最多 25 条。检查区域、名称和坐标后统计地址数，名称模式另报同名数 |
| `geocode` | 完整公开地址 | [地理编码 V3](https://lbs.amap.com/api/webservice/guide/api/georegeo) 分别统计返回数、区域内有坐标数、街道和门牌吻合数 |
| `route` | 出行方式、起终点名称 | [路径规划 V5](https://lbs.amap.com/api/webservice/guide/api/newroute) 要求两端在同一区划内各有唯一同名候选，任一首屏已满则停止 |
| `route-address` | 出行方式、区划内两条带门牌号的公开地址 | 每个地址须唯一匹配至门址，街道和门牌号须相符。可用于重名、热门地点等名称难以确认的场景 |
| `route-village` | 出行方式、两条以村名结尾的完整地址 | 村级匹配须唯一，地址与返回的完整地址须一致，拒绝退回到乡镇中心。参见[妙峰山配置](examples/miaofeng.json) |

出行方式为 `walking`、`driving` 或 `bicycling`。两端仅使用同一服务返回的 GCJ-02 坐标。每条路线返回步数、有效分步折线的顶点数之和及 `complete` 标志。该标志只检查每一步是否有至少两个不同且合法的坐标，不能证明路线连通或可通行。工具不导出高德 POI、坐标或路线，也不生成高德离线索引。

## 单独查区划或建索引

```bash
python3 -B tools/showcase/divisions.py 河北省 秦皇岛市 山海关区
python3 -B tools/showcase/kdtree.py "$batch/live/admin.json" "$batch/admin-index.json" --group-by level
python3 -B tools/showcase/kdtree.py "$batch/live/points.json" "$batch/by-group.json" --group-by group
```

行政区划 V2 响应可直接建索引。工具递归读取实际返回的各级中心点，按 `level` 分组。山海关区本次只返回了区中心，因此行政索引只有一个点。村镇点位需另用地名搜索补查。普通 POI 可按自定义字段分组，省略 `--group-by` 则构建一棵树。

单独查询时在已有令牌的服务端运行 `node tools/showcase/tianditu.js admin 156130303 2` 或 `node tools/showcase/tianditu.js name 156130303 天下第一关`。程序也支持通过 `node -` 读取同一个 JS 文件。Node 脚本可直接调用 `require('./tools/showcase/tianditu').run(['category', gb, '180400'], process.env.TIANDITU_TOKEN)`，更细的批量筛选见[泰山查询配置](../../apps/site/showcase/taishan/tools/fetch_landmarks.js)。

```python
from tools.showcase.divisions import lookup
from tools.showcase.kdtree import indexed, spatial_index
from tools.showcase.gpx import read_track

gb = lookup('河北省', '秦皇岛市', '山海关区')
data = indexed({'points': [{'lon': 119.75, 'lat': 40.01, 'group': '关城'}]})
trees = spatial_index(data['points'], group_by='group')
```

- `indexed` 接受 `center: [lon, lat]`、`lonlat` 字符串或数字字段 `lon` 和 `lat`。多种表示同时出现时须一致。平衡 k-d 树交替按经度、纬度划分，中位下标为根，索引保留原数组下标。调整点位顺序、位置或分组后需要重建。空数组的 bounds 为 null。
- `read_track(path)` 只读一段连续 GPX，返回 `points`、`source_indices`、`duplicates`。保留原 XYZ 和折返，原始序号从 1 开始，不引入时间和活动元数据。各案例自行处理里程、最长间距和测距基准。

```js
const {query} = require('./apps/site/showcase/shared/kdtree')
const data = require(process.env.INDEXED_JSON)
const points = query(data.points, data.index, 119.74, 40.00, 119.76, 40.02)
```

设置 `INDEXED_JSON` 为索引文件的绝对路径。单棵树传 `data.index`，分组树传 `data.index['关城']`。查询包含四边，返回原点记录。浏览器在案例脚本前引入 `/showcase/shared/kdtree.js?rev=REVISION`，调用 `ShowcaseKdTree.query`。原始点数组可在末尾传入 `p => [p.lon,p.lat]` 自定义取坐标。

## 按锚点生成地形观测剖面

`GLO90_DATASET` 使用本机工作台当前清单中的完整数据集名。以下三个 ID 依次对应角山景区、天下第一关、老龙头。每段沿短大圆弧采样，共享端点只保留一次。观测线不推断遗迹或道路走向。

```bash
export SHOWCASE_BATCH="$batch/terrain"
mkdir "$SHOWCASE_BATCH"
node tools/showcase/section.js "$batch/live/indexed.json" "$SHOWCASE_BATCH/plan.json" \
  "${GLO90_DATASET:?}" 0536A8D06ADA4000 F4791B0A7AFCD59A 01D9265FFCB95660 --step 150
attempt=$(mktemp -d "$batch/browser-XXXXXXXX")
mkdir "$attempt/profile"
node scripts/run_chromium_evidence.js --browser "${WEB_SDK_BROWSER_BIN:?}" \
  --url 'http://127.0.0.1:18766/demo/globe/?terrain=glo90&imagery=none' \
  --local-fixture 1 --profile "$attempt/profile" --timeout 300 \
  --input-driver tools/showcase/sample.js --dom-output "$attempt/dom.html" --log-output "$attempt/browser.log"
```

[采样驱动](sample.js)也接受自备的 `plan.json`，包含 `dataset` 与 1 至 501 个 `samples`，每个样本以 `coordinate` 存放经纬度。驱动请求 90 米地形间距，记录实际返回的间距和限制。使用同一份计划可续跑，改变计划需要新批次。检查 `samples.json` 中的 `available`、`heightMeters` 和 `sampleSpacingMeters`，缺测留空。

比较两份 DEM 时，另建批次，复用同一组 `samples` 和顺序，将第二份计划设为 `"terrain": "srtm"`，`dataset` 改成对应的 SRTM 数据集名，工作台 URL 改用 `?terrain=srtm&imagery=none`。第一份省略 `terrain` 时默认 `glo90`。两组均核对数据集和实际间距，按序逐点核对坐标并仅在双方均有值时计算差值。公开案例的三维地形仍使用 GLO-90。

山海关两组结果分别放在 `$batch/glo90` 和 `$batch/srtm`，均包含 `plan.json` 与 `samples.json`。运行下列命令生成新的对照文件，审核后再替换[站点快照](../../apps/site/showcase/dem-study/profiles.json)。

```bash
node tools/showcase/compare.js "$batch/glo90" "$batch/srtm" "$batch/profiles.json"
```

合并时对照计划摘要、点序、源文件摘要、坐标和里程，保留两份数据集名和实际间距。缺测位置写入 `null`。请求失败先续跑，避免将网络故障标成缺测。沿规划道路的采样另见[川西与妙峰山数据制作](../../docs/SHOWCASE_ROADS.md#复查与更新)，使用 `road_plan.js` 沿折线量距，确保弯道和相接路段的里程连续。

## 从 GLO-90 分幅提取山脊和剖面

[雪山观景台](../../docs/SHOWCASE_SKYLINE.md)用 [skyline.py](skyline.py) 离线生成两处观景点的整圈山脊与九条视线。每个方位沿地表取样，比较不同模拟视高下的最大仰角，保存对应的距离和地形高程。输入分幅、坐标来源、参考海拔及复算命令见[贡嘎数据说明](../../docs/GONGGA_DATA.md#离线复算)。

## 离线回归

可运行 `node --test tests/showcase_*.test.js tests/places.test.js tests/taishan_*.test.js tests/ancient_trails*.test.js tests/hebei*.test.js tests/gpx_page.test.js tests/roads.test.js tests/skyline_*.test.js`。所有密钥和原始采集结果留在服务端或仓外目录中。
