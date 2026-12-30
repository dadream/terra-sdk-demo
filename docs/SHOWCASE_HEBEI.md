# 河北三案 · 从正定古城读到省内名录

2026-12-30 核验。三案共使用 45 个独立、可公开辨认的地名点。地图保留天地图位置，名单、空间位置和观察镜头分别管理。从「应用案例 → 历史文化名城 → 正定古城」选择隆兴寺，或直接打开 `/showcase/historic-cities/?place=longxing`，可从名城进入国保和景区资料页，继续观察同一处院落。

| 案例 | 已收录 | 入口与交互 |
| --- | --- | --- |
| [历史文化名城](../apps/site/showcase/historic-cities/atlas.json) | 正定 5 章、9 个点 | `/showcase/historic-cities/` 先看滹沱河与南城门，再看燕赵南大街和两处历史文化街区 |
| [文物保护单位](../apps/site/showcase/heritage-sites/atlas.json) | 河北全国重点文物保护单位样本 9 项、12 个点 | `/showcase/heritage-sites/` 按类别、年代、原公布批次组合筛选。展开宣化古城，分别观察清远楼和镇朔楼 |
| [4A 与 5A 景区](../apps/site/showcase/attractions/atlas.json) | 河北 5A 景区 14 家、4A 样本 3 家，共 38 个点 | `/showcase/attractions/` 按评级和地区筛选。南湖·开滦同时列出两片景区、南门和龙山观景位 |

## 名录依据和时间

- [正定县政府](https://www.zd.gov.cn/columns/be11c62c-05fc-4f65-acd6-3ac012550667/202005/07/e6ed02bd-ec00-4577-99b0-66170cb78c24.html)和[中国雄安官网](https://www.xiongan.gov.cn/2024-03/20/c_1212343595.htm)均记载正定于 1994 年成为第三批国家历史文化名城。[河北省文旅厅](https://whly.hebei.gov.cn/c/2026-08-10/585993.html)列明开元寺、隆兴寺两处历史文化街区。其余章节为观察地标。历史城区、街区、县级行政区分别描述，地图不推绘边界。
- 国保按[河北省文物局第一至八批汇总表](https://wenwu.hebei.gov.cn/system/2023/10/16/030257946.shtml)的名称、类别和年代收录。开元寺的年代为唐至清。按[同局沿革记录](https://wenwu.hebei.gov.cn/system/2023/10/16/030257953.shtml)处理并项。清远楼于 1988 年入选，镇朔楼于 1996 年并入，2006 年再并入城墙。开元寺钟楼于 1988 年入选，2006 年并入须弥塔。以上两项在筛选中均归原第三批。具体可参阅[遗存简介](https://wenwu.hebei.gov.cn/system/2023/10/16/030257948.shtml)。
- [文旅部 5A 查询](https://sjfw.mct.gov.cn/site/dataservice/rural?type=10)的河北部分列有 13 家。另据[省文旅厅 12 月 15 日公告消息](https://whly.hebei.gov.cn/c/2026-12-15/587359.html)补入正定古城旅游区，并与[12 月 28 日全省统计](https://whly.hebei.gov.cn/c/2026-12-28/587453.html)核对至 14 家。山海关显示文旅部列出的 2007、2018 两个年份。按[山海关景区资料](https://sjfw.mct.gov.cn/site/dataservice/culdetails?curId=10&id=34799)区分古城和老龙头。按[省文旅厅关于南湖·开滦的说明](https://whly.hebei.gov.cn/c/2024-02-16/575341.html)把两片景区归在一个项目下。
- 4A 采用[石家庄市文旅局 2026 年 1 月 19 日名录](https://wglj.sjz.gov.cn/columns/78ae016a-9b7c-4e84-9855-358e950c4b6b/201909/29/e180a7a4-1769-4748-b305-ad6cea23d762.html)中隆兴寺、荣国府、赵州桥三条记录。4A 的年份标记名录快照时间。该快照早于正定古城获评 5A，不能据此断言单体景区年末评级或经营状态。评级只赋给景区主体。参考门址和推荐视角不提供实时通行信息。

## 从候选地名到观察点

1. 按[共用工具](../tools/showcase/README.md)从探索中国 Excel 解析河北省及区县的九位 gb，并与[河北省行政区划快照](../apps/site/showcase/places/hebei.json)核对。该快照使用天地图 V2 行政区划服务，`keyword=156130000`、`childLevel=2`、`extensions=false`。区县用于限制地名归属。
2. 复用已复核的正定、山海关、宣化、唐山点。按县码和下表词项通过天地图地名搜索 V2 追加查询，`queryType=12`。核对总数、县码、地物类型和地址，按 `hotPointID` 确认结果。保留正式名称、原门址和经纬度。针对地标仅以附近景区定位的情况，在卡片标明参考点，例如广惠寺华塔采用广惠寺的寺院位置。
3. 通过[采样驱动](../tools/showcase/sample.js)在本机工作台对 45 个独立位置各执行一次 `queryTerrain`。GLO-90 数据集为 `globe-9b03ea07f5f005f9`，请求间距 90 米，45 个样点有效。快照中 `h` 表示地面参考高程。变更输入点或采样版本时需重采。页面不在相机运动时请求逐点高程。
4. 三份 `atlas.json` 独立发布。通过 `?place=longxing` 这类本地公开地点 ID 恢复选中项和近景。仅接受快照已收录的 ID，未知值回到默认视角。每个地点保留地名来源 ID 和县级编码，适配静态索引、镜头和资料跳转。原始服务响应、Excel 和采样批次留在仓外。

| 区县 | 追加词项 | 区县 | 追加词项 |
| --- | --- | --- | --- |
| 正定县 | 荣国府 | 赵县 | 赵州桥 |
| 双桥区 | 避暑山庄、普宁寺 | 平山县 | 西柏坡纪念馆 |
| 桃城区 | 衡水湖景区 | 滦平县 | 金山岭长城 |
| 易县 | 清西陵 | 涞源县 | 白石山景区 |
| 永年区 | 广府古城 | 涉县 | 娲皇宫 |
| 遵化市 | 清东陵 | 涞水县 | 百里峡景区 |
| 安新县 | 白洋淀景区 | | |

## 验证

在 Demo 工作树运行 `node --test tests/hebei.test.js` 核验名单和点位关系、跨案重复使用、分组、筛选、快照错误、镜头与主题。三案使用同一[渲染入口](../apps/site/showcase/shared/hebei.js)、[数据校验](../apps/site/showcase/shared/hebei_model.js)、[地图控制](../apps/site/showcase/shared/hebei_map.js)和[面板主题](../apps/site/showcase/shared/hebei.css)。手动检查时可在国保页同时选择古墓葬和第三批，确认空结果提示及清除筛选。返回全部后选择宣化古城，观察双楼之间的镜头切换。
