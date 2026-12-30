# 贡嘎群峰的观景点、峰高与山脊

[雪山观景台](SHOWCASE_SKYLINE.md)读取[贡嘎数据集](../apps/site/showcase/skyline/gongga.json)。高尔寺山可以同时对照六座雪峰。前往雅哈垭口后，勒多曼因、达多曼因和贡嘎主峰占据更大的视角。两处都能以地形剖面比较远近。

## 位置与海拔

坐标按经度、纬度排列，保留各来源的经纬度原值。高尔寺山取[贡嘎山·雅拉观景点](https://www.openstreetmap.org/node/8276681118)，位于高尔寺山垭口东侧约 3.2 千米。[《中国国家地理》](https://www.dili360.com/cng/article/p5350c3d7e155837.htm)也记录了从高尔寺山东南望贡嘎群峰的方向。雅哈垭口采用[天地图地名搜索 V2](https://lbs.tianditu.gov.cn/server/search2.html)的 CGCS2000 坐标。在甘孜州范围查询「雅哈垭口」，按康定市区划代码 `156513301` 核验归属，保留 `hotPointID` 为 `0F1E782857B29F91` 的记录。

| 观景点 | 经度 E | 纬度 N | GLO-90 地面高程（米） | SDK 地面高程（米） |
| --- | ---: | ---: | ---: | ---: |
| 高尔寺山 | 101.4091037 | 30.0447737 | 4406.67 | 4402.541 |
| 雅哈垭口 | 101.723012 | 29.742338 | 4572.89 | 4574.414 |

| 峰名及位置来源 | 经度 E | 纬度 N | 参考海拔（米） | 从高尔寺山看过去的方位 | 地表距离（千米） |
| --- | ---: | ---: | ---: | ---: | ---: |
| [嘉子峰](https://www.peakwiki.org/peak.php?pid=161) | 101.886900 | 29.775750 | 6540 | 122.89° | 54.91 |
| [爱德嘉峰](https://www.peakwiki.org/peak.php?pid=163) | 101.912650 | 29.733520 | 6618 | 125.36° | 59.62 |
| [勒多曼因](https://www.peakwiki.org/peak.php?pid=164) | 101.837120 | 29.732750 | 6112 | 129.95° | 53.91 |
| [中山峰](https://www.peakbagger.com/peak.aspx?pid=36898) | 101.922936 | 29.637789 | 6886 | 132.27° | 67.11 |
| [达多曼因](https://www.peakwiki.org/peak.php?pid=165) | 101.844410 | 29.674090 | 6380 | 134.37° | 58.83 |
| [贡嘎主峰](https://www.peakbagger.com/peak.aspx?pid=10600) | 101.879042 | 29.594780 | **7508.9** | 137.70° | 67.52 |

贡嘎主峰使用[自然资源部、国家林草局公告](https://www.forestry.gov.cn/c/www/lcdt/529413.jhtml)公布的海拔。其他山峰取表中资料的参考值。不同资料库可能存在差异，勒多曼因采用 PeakWiki 的 6112 米，中山峰采用 Peakbagger 的 6886 米，中山峰和爱德嘉峰的海拔也可与[康定市人民政府的记录](https://www.kangding.gov.cn/kdsrmzf/c100547/201907/62b3d9f8f29e4c5a93363e6618f7e0bf.shtml)交叉核对。

## 数据字段

- `altitude` 为山峰标签显示的参考海拔。`sourceUrl` 指向地名或坐标出处，`altitudeUrl` 指向海拔出处。
- `sdkHeight` 为坐标处在 Terra 全球地形版本 `globe-9b03ea07f5f005f9` 的查询结果，用于相机离地高度和标记投影。SDK 请求 90 米间距，实际返回约 153 米。更新 SDK 地形版本时，需使用受审点位重新查询并核对投影。
- `h` 为原始 [Copernicus DEM GLO-90](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) 双线性插值得到的地表高程，用于剖面和山脊计算。原始格网为 3 角秒，南北间距约 92.66 米。峰顶可能位于格网之间，插值和不同层级的地形细化都会影响结果。例如贡嘎峰的 `h` 为 7420.74 米，`sdkHeight` 为 7402.321 米。把不同精度的地形读数拼接在同一条剖面上，可能在终点附近产生虚假的遮挡。
- `paths` 包含 9 条沿短大圆弧等距采样的视线，共 4561 个样本，含各线端点。步长不超过 90 米。观察点与峰顶使用和中间样本相同的插值方法。
- `ridges` 为每个机位按正北起顺时针排列的 7200 个方位，间隔 0.05°。每个方位沿大圆弧以 45 米步长采样至 78 千米以内，计入地球曲率。对 30、45、60、90 米四档模拟视高分别找出仰角最大的样本，按距离升序保存去重后的距离、高程数对。相机转动时仅需投影当前可见范围内的轮廓。切换视高时，[地形模型](../apps/site/showcase/skyline/model.js)从每个方位保留的样本中重新选择最高仰角点。

山脊线随方位可能在不同距离的山体间切换。例如在高尔寺山看达多曼因，134.35° 方向的最高仰角点位于约 67 千米外的后山，134.40° 方向则落在约 59 千米外的达多曼因一带。曲线只表示模型里的山脊轮廓。地表采样没有考虑天气和大气折射，也无法确认实地通视。

## 离线复算

使用 Python 3、NumPy、SciPy 和 GDAL。准备 [GLO-90 公共数据集](https://registry.opendata.aws/copernicus-dem/)的六张 GeoTIFF，纬度取 N29、N30，经度取 E100、E101、E102，使用三乘二的完整组合。可保留形如 `Copernicus_DSM_COG_30_N29_00_E101_00_DEM.tif` 的原文件名，也可使用 `29_101.tif`。将所在目录指定为 `GLO90_TILES`。

[生成工具](../tools/showcase/skyline.py)核对每个输入文件的 SHA-256 摘要和网格位置，先拼接后插值。点位名称、坐标、参考海拔及 SDK 高程均在脚本顶部列出。演示站点只需要生成的 JSON。以下命令在 Demo 仓库根目录执行。

```sh
set -eu
batch=$(mktemp -d "${TMPDIR:-/tmp}/gongga-XXXXXXXX")
python3 -B tools/showcase/skyline.py "$GLO90_TILES" "$batch/gongga.json"
cmp "$batch/gongga.json" apps/site/showcase/skyline/gongga.json
node --test tests/skyline_model.test.js
```

高尔寺山观景点 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。地形数据署名随生成的 JSON 一并提供，详情见 [Copernicus DEM 授权说明](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)。
