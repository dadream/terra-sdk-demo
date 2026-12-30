# 探索中国 · 地名数据处理工具

此目录只用于采集、核对和生成地名数据。页面读取 [hebei.json](../hebei.json)，构建和浏览均不需要工作簿、Python 或行政区划服务密钥。构建脚本按清单发布运行时文件，整个 `tools/` 目录留在站点之外。

通用查询、Excel 查码和索引构建已移到 [Showcase 共用数据工具](../../../../../tools/showcase/README.md)。这里保留一份原始工作簿、河北对照与导出逻辑。其他案例可以直接按地名、分类或视野范围准备 POI。

## 数据来源与处理方案

数据来源为[国家地理信息公共服务平台·天地图（行政区划服务 V2）](http://lbs.tianditu.gov.cn/server/administrative2.html)。点位文件保存署名、接口参数、响应摘要和快照时间。页面在底图署名旁提供区划数据来源链接。

1. 本目录随代码保存天地图提供的[省市县行政区划名称及编码对照表（2020 年 3 月版）](xzqh2020-03.xlsx)。首表有 2,897 条数据行，使用省、市、县名称及九位 `gb` 字符串。原表用于确定省级查询编码和对照历史区划。
2. [天地图查询脚本](../../../../../tools/showcase/tianditu.js)在服务端按省发送一次 `GET https://api.tianditu.gov.cn/v2/administrative`。河北使用 `keyword=156130000&childLevel=2&extensions=false`，`tk` 取自代理容器的 `TIANDITU_TOKEN`。脚本禁用重定向，超时 18 秒，校验业务状态和根区划。只保留到县级的 `gb`、`pgb`、`name`、`level`、`center` 和父子结构，不请求乡镇和边界。
3. [Python 处理脚本](tianditu_places.py)使用标准库校验层级、编码唯一性、父子引用和坐标范围，按编码对照名称、上级和层级。生成点位时沿用服务的原始次序、名称与编码，历史差异记录在报告中。省级点只用于分组，市县点按层级分别生成平衡 k-d 树，索引保存点数组下标。
4. 天地图中心点采用 CGCS2000（EPSG:4490）。`center` 保存十进制度数组 `[center.lng, center.lat]`，供投影、飞行和距离估算共用。Bing 航拍影像使用 EPSG:3857 瓦片，中心点保留原经纬度。它表示行政区划中心点，无法据此推断政府办公地点。脚本目前只验证河北采用的省、市、县三级结构，扩展前应核查直辖市、省直辖县级地区等例外。

## 离线复核

在 Demo 工作树根目录执行。将 `PLACES_DATA` 设为站点和源码目录外的采集输出父目录，已有快照相对路径为 `hebei/hebei-v2.json`。保留原始响应文件的修改时间，生成器用它记录快照时间。每次复核都写入新目录。

```bash
set -eu
app=apps/site/showcase/places
tools="$app/tools"
book="$tools/xzqh2020-03.xlsx"
echo "e43a9347ad36ae28334b3aaadd94133f76400f81f645c6dd4ad48d807e0da235  $book" | sha256sum --check
response="${PLACES_DATA:?}/hebei/hebei-v2.json"
folder=$(mktemp -d "$PLACES_DATA/check-XXXXXXXX")
TZ=Asia/Shanghai python3 -B "$tools/tianditu_places.py" "$book" "$response" "$folder" \
  --site-data "$folder/hebei.json"
cmp "$folder/hebei.json" "$app/hebei.json"
node --test tests/places.test.js
```

`156130000-comparison.json` 记录两个输入文件的 SHA-256、层级计数和逐码差异。`156130000-places.json` 保存来源、坐标系、省记录、点位和索引。`--site-data` 另写一份紧凑的站点文件。测试用 1,072 个分层窗口与全量扫描比对，覆盖窗口边界、单点和空范围。

## 刷新河北快照

沿用上面的 `app`、`tools`、`book` 和 `PLACES_DATA`。在有权限的工作站将 `GATEWAY_HOST` 和 `GATEWAY_CONTAINER` 设为代理的 SSH 别名与容器名。只在需要刷新时运行，保留旧快照。密钥留在代理容器内，禁止记录带密钥的 URL。

```bash
set -eu
folder=$(mktemp -d "${PLACES_DATA:?}/hebei-XXXXXXXX")
response="$folder/hebei-v2.json"
gb=$(python3 -B tools/showcase/divisions.py 河北省)
ssh -o BatchMode=yes "${GATEWAY_HOST:?}" sudo -n docker exec -i "${GATEWAY_CONTAINER:?}" node - admin "$gb" 2 \
  < tools/showcase/tianditu.js > "$response"
TZ=Asia/Shanghai python3 -B "$tools/tianditu_places.py" "$book" "$response" "$folder"
```

核查新目录的对照报告与点位，确认差异后再更新应用。采集响应和报告留在输出目录。

```bash
TZ=Asia/Shanghai python3 -B "$tools/tianditu_places.py" "$book" "$response" "$folder" \
  --site-data "$app/hebei.json"
node --test tests/places.test.js
```

## 河北单省验证 · 2026-12-29

通过现有天地图代理容器的服务端环境查询一次，HTTP 请求成功，业务状态码 200。未获取边界或乡镇。测试检查编码唯一性、父子引用、层级、经纬度及顺序，保留官方数据。178 个市县中心点均有坐标且互不重合。粗略范围检查通过，未做边界包含测试。

| 层级 | Excel | V2 接口 | 编码、名称和上级均一致 |
| --- | ---: | ---: | ---: |
| 省（level 4） | 1 | 1 | 1 |
| 市（level 3） | 11 | 11 | 11 |
| 县级（level 2） | 168 | 167 | 163 |

差异全部在邢台市，与[2020 年邢台市行政区划调整](https://xinwen.bjd.com.cn/content/s5ef16bd3e4b01e723d2c5755.html)一致。邢台县撤销，桥东区、桥西区同码更名为襄都区、信都区，任县、南和县撤县设区后使用任泽区、南和区的新码。报告按编码列出 2 条更名、3 个仅在表中的旧码和 2 个仅在接口中的新码。

| 市县抽样 | gb | 接口原始中心点（经度、纬度） |
| --- | --- | --- |
| 石家庄市 | 156130100 | 114.508748, 38.041707 |
| 正定县 | 156130123 | 114.565135, 38.145693 |
| 井陉县 | 156130121 | 114.138873, 38.031438 |
| 井陉矿区 | 156130107 | 114.055700, 38.064190 |
