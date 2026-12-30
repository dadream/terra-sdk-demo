# Globe 公共演示和个人球面成果预览

> 后续已启用[多数据集服务和限时分享](MULTI_DATASETS.md)。公共组合和个人球面仍复用本查看器。个人数据不进入公开目录，获授权的分享接收者也能只读查看指定分区。

2026-12-29 · 实施记录 · Demo `439d22d`、Builder `fed83aa`

## 一个查看器，两组独立单选

使用 `/demo/globe/` 作为唯一的球面查看入口。公开访问无需注册，默认 **全球 GLO-90 × Blue Marble**。打开即可查看，图源切换与任务生产分开。地形生产页继续负责注册、选区、队列、发布和下载。用户只能在已登录上下文中进入自己的球面成果。

| 选项组 | 选项 | 首次选择 |
| --- | --- | --- |
| 地形 | 全国 SRTM、全球 GLO-90，进入个人任务时追加“我的地形 · 分幅” | 公共入口选 GLO-90，个人入口选当前任务 |
| 影像 | 无、Blue Marble、天地图经纬度、天地图墨卡托、Bing Aerial、Esri World Imagery | 公共入口选 Blue Marble，个人入口选无，方便检查接边和起伏 |

五个真实影像源加一个关闭状态。公共入口有 12 种组合，其中 10 种带纹理。每个个人球面成果另测 6 种。仅选一个地形和一个影像状态，切换一组保留另一组。界面提供重置视角、返回我的任务、来源署名和当前修订。主界面不放北京样区、压力测试和排障选项。保留既有北京 64/128 验收链接和离线网格入口。

| 示例入口 | 预期行为 |
| --- | --- |
| `/demo/globe/` | 全球 GLO-90 与自有全球合包 |
| `/demo/globe/?terrain=srtm&imagery=tianditu-img-c` | 全国 SRTM 与天地图经纬度 |
| `/demo/globe/?terrain=glo90&imagery=none` | 仅全球地形，不启动影像请求 |
| `/demo/globe/?terrain=mine&job=<jobId>&part=0&imagery=none` | 先校验会话、任务、球面类型与分区，再定位到选区 |
| 旧 `?terrain=1`、`?terrain=beijing`、`?terrain=beijing128` | 保留原行为，避免破坏既有核验链接 |

采用同一份来源注册表生成 UI、URL 解析、版本映射和测试用例。不允许 URL 携带上游地址、令牌、密码或任意 manifest。个人任务号是查询参数，访问凭据只走同源 Cookie。分享公共组合时去掉任务参数。只要切回公共数据，就清除个人图层和私有访问上下文。

## 查看器操作与视角链接

地球与平面共用查看器工作台。常用操作集中在左侧面板和右下角，点击地表可读取坐标与高程。右上角的「开发者」可展开运行时信息和诊断记录。公共双地形地球保留 `?debug=1` 验收入口，用于显示压力测试控件。

「分享视角」会生成新的公开链接。查询参数仅保留当前公开地形、影像或网格模式，片段 `#camera=x,y,h,r,heading,tilt` 依次保存目标点、目标高程、观察距离、朝向、倾角。地球目标点用经纬度，平面目标点用本地米制坐标。高程和距离单位为米，角度单位为度。链接可见目标位置，发送前请先核对。无效片段会回退到默认视角。

步行视角需先退出步行再分享。个人任务、限时预览和嵌入页面不生成公开视角链接，个人成果仍在「我的任务」创建和撤销限时分享。平面示例需要同源 PS 1k 服务。服务未接入时，可从错误提示打开搭建教程或网格地球。

## 地形与 SDK

| 地形 | 上线前状态 | 上线方式 |
| --- | --- | --- |
| 全国 SRTM | 当前在线为 `global_srtm_tol2`，内容修订 `globe-57549e79cf5a5cc4`，网格 64，741,992 条细节 | 保留旧 `globe` 兼容别名。新增显式选择，首次从独立入口打开可定位中国。用国内控制点检查实际覆盖，不额外承诺全国一致分辨率 |
| 全球 GLO-90 | 已交付 `globe-9b03ea07f5f005f9`，网格 128，1,904,631 条细节。当前公共入口尚未挂载该版本 | 使用既有成果新起独立只读服务和快照网关，保留索引与启动包，不重新生产地形 |
| 个人球面 | [生产后台](../production/api.js) 已提供私有 `job-<publicationId>` 数据集 | 根据本人任务查询结果取当前 manifest，动态发布和过期回收沿用现有机制 |

- 两个公共服务内部可以都使用 `dataset_id=globe`。Demo 的 [terrain_relay.js](../gateway/terrain_relay.js) 和 [terrain_cache.js](../gateway/terrain_cache.js) 已从单上游扩展为受控修订映射。分别将 `/terra/v1/datasets/globe-<revision>/` 的 manifest、availability、bootstrap、roots 和 patches 绑定到匹配的实例。未知修订拒绝访问。部署时核对实际打开的数据文件摘要、清单修订、网格和代表性记录，防止同名错挂。旧 Globe 路由只接了一套公共库。
- [build_site.js](../scripts/build_site.js) 将完整 128 运行时从北京专用条件中解开。SRTM 使用已验收的 64 运行时，全球 GLO-90 和个人球面使用 128 运行时。按完整的 JS、Worker、Wasm 清单校验，禁止混装。后续经双网格实测后再决定是否统一运行时。
- [app.js](../apps/site/demo/app.js) 将地形与影像状态分开。只换影像时使用 `viewer.imagery.setSource`，保留地形与相机。换地形时保存经纬度、观察距离、朝向、俯仰及步行状态，终止在途请求，销毁旧 Viewer，按新运行时恢复原视口。个人首次打开时才按选区定位，离散分幅可逐幅跳转。切换失败保留可恢复的原选择并给出具体原因。
- SDK 维持通用显示与查询职责。来源目录、任务、认证和组件组合由 Demo 管理。只在双网格、不同投影或独立缓存策略出现实际 SDK 阻塞时修改 SDK。

## 影像服务与代理

| 页面参数 | 读取方式 |
| --- | --- |
| `none` | `imagery: false`，保留地形光照和拾取 |
| `blue-marble` | Builder 合包，EPSG:4326 双根 L0–7，固定 `img-*` 修订 |
| `tianditu-img-c` | 天地图经纬度矩阵，EPSG:4490 |
| `tianditu-img-w` | 天地图墨卡托矩阵，EPSG:3857 |
| `bing-aerial` | 现有 Bing Aerial 代理，保留服务端代次或元数据配置 |
| `esri-world-imagery` | 现有 Esri World Imagery 代理 |

1. **分开自有源和代理。** 旧 [Lighthouse 编排](../deploy/lighthouse/edge.yaml) 将 Blue Marble 与天地图 C 都指向旧影像服务，PS 1k 也有单独的旧路由。将 `TERRA_IMAGERY_ORIGIN` 指向独立的 Builder 合包实例，独立配置天地图 C。PS 1k 使用新合包后才退役旧服务。天地图 W、Bing 和 Esri 继续由 Demo 代理处理。未配置或临时不可用的图源明确提示并允许重试，不静默替换。
2. **版本贯穿单片和批流。** [imagery.js](../gateway/imagery.js) 与 [imagery_stream.js](../apps/site/demo/imagery_stream.js) 增加 `/terra/v1/imagery/blue-marble/revisions/img-<24hex>/` 下的 manifest、瓦片和 batch 支持。单个批次只含同一修订。保留旧页面和选区底图使用的未带版本别名，解析至当前版后再缓存。部署时设置 `TERRA_BLUE_MARBLE_REVISION`，由网关绑定 `TERRA_IMAGERY_REVISION_BLUE_MARBLE`，按修订隔离客户端、内存与批流缓存，`TERRA_IMAGERY_DISK_MIB_BLUE_MARBLE=0`，防止重新落地逐片缓存。沿用 GET，Blue Marble 和天地图 C 使用 v1 批流，天地图 W、Bing 和 Esri 使用 v2。
3. **修复可信入口。** 上线前在 49 带对应 Host、Origin、Referer 和 `Sec-Fetch-Site: same-origin` 实测。公网 HTTP 的 Blue Marble manifest、0/0/0.jpg 和单片 v1 batch 均为 200，回环入口三项均为 403。原 [隧道反代](../deploy/production/Tunnel.Caddyfile) 改写 Host，影像网关仍只接受一个公网来源。先按实际入口校验 Host、Origin、Referer、请求方法及来源，再向上游传递受控的内部来源。外部传入的转发标识须由可信反代覆盖，不能放开任意跨站来源。清单返回同源可用的 URL。继续剥离发往公共图源的 Cookie 与 Authorization。
4. **保护私有地形。** 私有地形逐条鉴权且 `private, no-store`，不可进入共享地形缓存。公共影像使用独立缓存策略，避免整个 Viewer 统一 `no-store` 导致现有批流自动停用。用户预览与公共预览使用同一影像注册表。第三方访问仍遵循已有的凭据、配额和署名限制。

## 个人预览与交付顺序

[我的任务](../apps/site/demo/terrain/jobs.js) 对球面成果跳转到同一 Globe 页。通过 `GET /api/terrain/v1/jobs/{id}` 取回本人任务，核对 `mode=globe`、成功状态、分区和有效期。就绪后才创建 Viewer。休眠时按原分区唤醒并有界等待。未登录提示登录，已撤销时由本人主动重发，已过期、越权或发布失败显示原因和返回入口。不可静默加载公共地形代替失败的个人成果。退出、切号或页面关闭时取消所有请求和轮询，销毁 Viewer 并清空私有状态。平面保留 [原有局部预览](../apps/site/demo/terrain/preview.js) 和派生晕渲纹理。

## 上线结果

2026-12-29 已在 49 部署 [双地形编排](../deploy/globe/README.md)。公开默认入口为 [全球 GLO-90 × Blue Marble](http://49.233.185.96/demo/globe/)。标准 SDK 0.2.0 仍负责 64 网格，已验证的补充运行时负责 128 网格。站点包 SHA-256 为 `7f3bdc7f688334f25ecdc272e91537c226299fa1f6bc137a3fc56b630704e28b`。两套运行时、两个北京样区及离线入口均保留。

| 挂载或访问项 | 实际结果 |
| --- | --- |
| SRTM | `globe-57549e79cf5a5cc4`，64 网格，741,992 条细节，保留 globe 兼容地址 |
| GLO-90 | `globe-9b03ea07f5f005f9`，128 网格，1,904,631 条细节 |
| Blue Marble | `img-0a77675444c17850c39d8593`，43,690 片，原始配色，零缺口 |
| PS 1k | `img-4eaa813333d898030a9292b4`，独立合包 |
| 代理 | 天地图 C、W、Bing、Esri 分别在线核对单片与对应 v1 或 v2 批流，单片和批流内容一致 |

- 正式站点测试通过 42 项，包含 12 个公共组合和 6 个个人组合的离线模拟。使用两套实际 SDK 校验清单与切换影像，渲染运行时使用测试替身。另通过 14 项部署脚本测试。未运行浏览器，真实画面、操控手感及拾取留给人工验收。
- 公网及本机隧道均通过固定修订与未带版本地址验收。根和细节与启动包一致，影像 GET、HEAD、ETag 304、错误来源拒绝、两个根、原六处缺片和极区样本均通过。工作站从公网复核了发布清单、JS、生产页和影像摘要。保留北京 64/128 验收链接。
- 个人预览由已有安全入口进入。在 49 使用两名临时用户和一幅 N39E116 完成球面任务，验证本人下载、分段下载、清单、根、细节、跨用户拒绝、撤销和过期唤醒请求拒绝。当前接口可选 `expectedPublicationId`，唤醒请求在事务内校验原发布号，不能把已撤销的发布重新上线。临时账号与成果已清理。公网明文入口继续禁止登录及私有成果访问，安全入口用法见[生产系统部署](../deploy/production/README.md)。
- 本次目录为 `/srv/terra/gateways/tgw-b1e020040829`，站点、API、隧道与边缘配置的备份按[操作手册](../deploy/globe/README.md)保存。Compose 项目 `terra-globe` 由 `/home/ubuntu/terra-production/blue-marble-200408` 管理。该目录中的 `release/candidate` 已正式上线，不可覆盖。旧散片服务已停用。2026-12-29 05:02 已删除原 Blue Marble、PS 1k 散片并归档失效的回滚指针。当前合包版为最低恢复基线。详见[删除记录和后续服务设计](DATASET_SERVICES.md)。
