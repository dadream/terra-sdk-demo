# GLO-90 区域地形生产 Demo 方案

2026-12-29 · 区域生产试用版 · [部署、回滚与验收记录](../deploy/production/README.md) · [站点说明](../SITE.md)

## 决策

产品站导航已增加 **地形生产**，入口 `/demo/terrain/`。用户无需写脚本即可从官方目录选择 1–4 幅 GLO-90，取得本次生产输入，排队生成球面或平面地形，下载可独立部署的成果，并通过 SDK 查看自己生产的数据。

**Demo 仓库负责用户、任务和使用周期，Builder 仓库负责生成与读取数据，SDK 负责显示和查询。** 各仓可以独立部署和升级。Demo 以固定版本的镜像、数据文件和 Terra v1 HTTP 接口交接，不需要挂载其他仓库源码。

49 已部署区域生产。公网 HTTP 可浏览目录、选择分幅和下载输入。注册、登录和个人任务功能只接受已配置的 HTTPS 来源或通过 SSH 访问的回环入口。现有域名证书尚未签发成功。浏览器画面由用户人工验收。

本次复用已核准的 26,475 幅生产目录。历史 8 机全球球面 128 成果、时长及校验见 Builder 仓 `docs/GLO90_PRODUCTION_128.md`。本轮区域生产未重新生产全球库。后续网站已切换为 [GLO-90 与 Blue Marble](GLOBE_DATASETS.md)，球面个人预览复用 Globe。公共与个人服务现状见[架构评审](DATASET_SERVICES.md)。

### 已确认的产品约定

- **只在生产时读取文件头。** 地图使用分幅目录。执行器领取任务后，Builder 只为本次选中的分幅读取和更新文件头库。无全量预热，也无空闲预取。
- **注册后发布任务。** 用户名唯一，用户名和密码必填，邮箱和电话分别选填。Demo 后台生成稳定的用户 ID。所有用户共用一个生产队列，在“我的任务”中各自查看和管理自己的任务。

## 一次用户操作

1. **选区域。** 页面从站点同源加载目录版本和轻量格网。默认定位到北京样区，可按经纬度或分幅编号定位。导航使用 SDK 参考球面或底图，选区按经纬度 1° 网格绘制。支持点选、取消、框选、清空和北京四幅示例。无数据格不可选。对于超过 4 幅的框选，提示缩小范围并保留原选择，禁止静默截取。
2. **核对输入。** 选中高亮，右侧列出编号、范围、源字节和目录中的版本时间。显示实际轮廓，不能把离散块的外包矩形标为已覆盖。模式切换保留选择。用户可先下载 `tileList.txt`，也可下载包含 `sources.jsonl` 的输入包，无需先排队。
3. **选择球面或平面。** 球面默认 128，平面固定 64。明确显示将生成的库数、预览形式、有效范围及保留期限。可复用同一选区分别提交两种任务。除模式外，首版生产参数采用受控配置。
4. **注册并提交。** 首次点击“提交生产”时，如未登录，保留已选区域、目录版本和模式，提示注册或登录。登录后复核选区并由用户确认提交。返回任务号和前方等待数。
5. **我的任务。** 按提交时间倒序展示本人任务，可按状态筛选。每行显示任务号、分幅、模式、提交时间、当前阶段、排队位置或耗时、成果到期时间及可用操作。等待中的任务可取消。关闭页面或退出登录后任务继续，回来后从后台恢复列表。缺少可信进度时只报阶段和已耗时。
6. **交付。** 独立校验、打包成功后可下载并自动发布第一个分区。服务就绪后通过“查看地形”进行缩放、旋转、拾取和接缝检查。可撤销、重发或唤醒单个分区。发布失败仍可下载，重试发布不重新生产。

### 交互约定

- “一块”是官方一个 1° × 1° DEM 分幅，和 CBDAM patch、影像瓦片无关。1–4 幅是公共 Demo 的作业额度，前端和后端都校验。Builder 的 TXT、目录、通配符和多机生产继续支持全量。
- 以西南角整数坐标确定分幅，按半开区间取整。负经纬度向下取整。经度环绕，E179 与 W180 相邻，框选取实际跨线范围。纬度不环绕，北极点按最后一行处理。选框只触及边界时不多选一行或一列。按目录实际存在性决定可选格。
- 页面只接收版本号、可用格网 ID 和安全入口状态，点选后按需加载 1–4 幅摘要。地图平移不读远程高程文件头。
- 首版仅任务所有者可以查看成果。复制服务地址不授予他人访问权限。只含地形的下载不附带第三方在线影像或密钥。

## 系统和仓库边界

```mermaid
flowchart LR
  UI["选区、注册与我的任务"] --> API["Demo 会话与任务 API"]
  API --> J[("用户、任务与发布记录")]
  API --> C["只读目录快照"]
  W["Demo 单执行器"] --> J
  W --> B["Builder 镜像"]
  B <-->|只读写选中分幅的元数据| H[("持久化文件头库")]
  B -->|导出分幅索引| C
  B --> F["校验后的不可变成果"]
  F --> DL["Demo 下载入口"]
  F --> S["Builder 只读地形服务"]
  W --> S
  UI --> DL
  UI --> V["SDK 预览"]
  V --> P["Demo 同源授权路由"]
  P --> S
```

| 仓库 | 负责 | 交付边界 |
| --- | --- | --- |
| `terra-sdk-demo` | `apps/site/demo/terrain/`、`scripts/build_site.js` 的页面入口与本地化，独立 `production/` 下的注册与会话、任务 API、队列执行器、下载、授权、运行实例管理、过期回收，`deploy/` 编排 | 使用发行版 SDK 和固定摘要镜像。记录资源配额与作业结果，不解析 BDB、不实现地形算法 |
| `terra-builder` | `builder/` 的源目录与文件头管理、清单导出、球面和平面构建、校验和交付格式，`services/terrain/` C++ 服务及 `gateway/` 快照网关 | 交付 `terra-builder`、`terra-terrain-server`、按需使用的 `terra-terrain-gateway`。CLI 在没有网站、任务数据库和登录系统的环境也可工作 |
| `terra-sdk` | 球面和平面 Viewer、相机、拾取、高程查询、通用显示能力 | 用同一版本 JS、Worker、Wasm。业务任务 ID、选区额度、队列与删除策略留在 Demo |

部署责任按代码归属划分。Demo 负责按任务启动、停止固定镜像，镜像内部的 CLI、构建逻辑、地形协议和服务修复均回到 Builder。Demo 的影像代理维持原职责。首版单机单执行器，任务数据库与头缓存分别存放，两者不共用表或依赖私有数据库结构。

## 1. Builder 持久化源目录与文件头

已导入全球生产核准的两份清单及校验报告。`builder/glo90_list.py` 的 `inspect` 离线复核版本。启用 `--header-cache` 后，`prepare` 利用 `builder/glo90_cache.py` 查询和更新所选分幅的栅格头，在库中读回结果，逐幅生成本次 VRT。全球对象清单和栅格头缓存有独立生命周期。

### 数据模型与接口

Builder 负责持久化目录和头库，Demo 从已激活的只读导出目录加载映射，按规范顺序提取原始清单行。选择上限只在 Web 和 Demo API 执行，独立 CLI 支持原有目录、通配符、TXT 和 MPI。

| 对象 | 记录与入口 |
| --- | --- |
| 官方分幅目录 | `terrain catalog refresh` 核验原文和全桶主带清单，第一次导入自动激活。运维复核后续变化后用 `activate --version` 切换版本，`export` 导出完整目录或指定分幅 |
| 栅格文件头 | `raster_header` 按桶、对象键、ETag、字节数、修改时间和规则版本索引。保存已验证的元数据、摘要和检查时间。版本变化后按任务追加记录 |
| 输入 | Demo 即时导出 TXT，或将 TXT 和 JSONL 两个文件装入 ZIP。Builder 的 CLI 选区导出另有 `selection.json`。入队所用的规范行存入 Demo 数据库 |

### 更新与运行时规则

1. **更新源目录。** 初次导入或维护时，核对官方 TXT 与实际主带。候选快照完整生成后比较增、删、修改和异常项。生产基线校验严格保留。正常版本更新单独生成候选，差异经确认后原子切换活动指针。网络中断和缺页时继续提供上一版。删除的分幅不供新选区使用，已引用快照保留至关联任务清理。
2. **领取任务后按需入库。** 浏览地图、点选、导出、注册、入队和排队期间取消均不触发远程读头或头库写入。执行器领取任务进入 `preparing` 后，按冻结清单核对所选对象身份，仅查询这 1–4 幅的版本记录。命中直接复用。缺失、损坏或规则升级时只读取对应幅的远程头。校验通过后按版本原子写入，失败不写有效记录，不沿用旧头。源目录更新本身不重读任何文件头。
3. **从库中构建。** 准备完成后按同一冻结版本从库中读回全部选中记录，检查完整性和几何参数，再逐幅生成本任务 VRT、`TERRA_GLO90` 标记和临时 `If-Match` 文件。库中不存临时路径或凭据。相同源版本可跨用户、跨球面和平面任务复用，缓存不包含用户或任务资料。保留 1,200 行和各纬带真实列宽。GDAL 读取高程时仍可能读取 TIFF 结构。
4. **防止版本漂移。** 生产前后仅复核已选对象的身份和长度，实际读取保留条件请求。遇到 412、删除或身份不匹配，任务以 `SOURCE_CHANGED` 结束，提示按新快照重提。冻结清单只能证明本次选择，不能保证源站永久保留旧像元。区域任务不重复做全桶核对。
5. **观测。** `headers_checked` 继续表示确认有效的幅数，等于 `header_cache_hits + headers_fetched`。另报缓存查找、读头、VRT、构建、校验耗时及失败原因。分开记录准备阶段显式读头和 GDAL 内部读源。旧报告继续验证，新增字段按 schema 版本校验。

以北京四幅为例，下表给出准备阶段显式读取 GeoTIFF 文件头的预期次数。

| 操作 | 远程读头 | 数据库行为 |
| --- | ---: | --- |
| 首次导入目录、选择四幅、下载 TXT、提交排队 | 0 | 文件头库仍为空 |
| 首次开始生产四幅 | 4 | 校验写入四条，读回四条用于构建 |
| 另一用户用同版四幅生产平面库 | 0 | 复用四条，任务归属分开 |
| 目录发布新版本，其中一幅有变化 | 0 | 保留旧记录，不主动读取变化幅 |
| 使用新版本再次生产四幅 | 1 | 新增变化幅的版本记录，复用另外三条 |

### 北京四幅的交接示例

应用传入 `N39E115`、`N39E116`、`N40E115`、`N40E116`。服务端按完整对象键排序，TXT 使用官方 stem、UTF-8 和 LF，不带路径和扩展名。逐幅清单从同版快照选取对应原始记录，数量、顺序必须一致。

```text
Copernicus_DSM_COG_30_N39_00_E115_00_DEM
Copernicus_DSM_COG_30_N39_00_E116_00_DEM
Copernicus_DSM_COG_30_N40_00_E115_00_DEM
Copernicus_DSM_COG_30_N40_00_E116_00_DEM
```

Builder 仓 `docs/examples/glo90-beijing/` 提供两份实际文件。在本次生产快照中共 22,185,306 字节。离线 `terrain inspect` 已验证北京 1、2、3、4 幅，跨日界线 `N65E179/N65W180` 和跨列宽 `N49W116/N50W116`。四幅 TXT 配三行版本清单被拒绝。这些结果只覆盖输入契约。

## 2. Demo 后台和单任务队列

### 部署

Node.js API 容器运行 [api.js](../production/api.js)，Python 执行器 [worker.py](../production/worker.py) 独立运行在 49，由 systemd 管理。共用单机 SQLite WAL 与 [schema.sql](../production/schema.sql)。API 没有 Docker socket，成果卷只读。执行器以固定镜像 ID、挂载目录和参数启动受限容器，客户端不能传入命令、路径、端口和源地址。

生产按账户排队，全球生产仍由管理员单独发起。容器配额、凭据边界及维护步骤见[运行手册](../deploy/production/README.md)。

### 简化注册与身份识别

注册和登录均要求用户名、密码。邮箱、电话只在注册时显示，均可留空。

| 字段 | 必填 | 保存与校验 |
| --- | --- | --- |
| 用户名 `username` | 是 | NFKC 规范化并去首尾空白，1–40 个汉字、拉丁字母、数字、点、下划线或短横线。以小写形式作为全站唯一键，重名返回 409 |
| 密码 `password` | 是 | 12–128 个字符，不能全为空白。服务端逐用户生成随机盐，以 scrypt 派生 32 字节，核验使用恒定时间比较 |
| 邮箱 `email` | 否 | 未提交或留空存为 NULL，填写才校验格式 |
| 电话 `phone` | 否 | 与邮箱独立选填，未提交或留空存为 NULL，按文本保存 |

注册成功后签发稳定的用户 ID 和可撤销会话。换设备或退出后使用用户名和密码登录。用户名、邮箱或电话单独均无法登录。首版未提供找回或重置密码功能，不发送邮件或短信。

- 密码派生参数为 `N=32768, r=8, p=3`。限流按入口 IP 及规范用户名执行。账号不存在和密码错误返回相同提示。参考 [OWASP 密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。
- 随机会话有效期 7 天，数据库只存会话摘要。Cookie 使用 `Path=/`、`HttpOnly`、`SameSite=Strict`。HTTPS 另用 `__Host-` 前缀和 `Secure`，回环入口使用独立 Cookie。退出撤销当前会话。参考 [OWASP 会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)。
- 用户名、联系方式、密码和会话不进入 Builder 参数、分幅文件、下载包和预览地址。前端不把凭据写入浏览器存储。
- 所有个人接口从服务端会话取得 `user_id`。列表按该 ID 查询，详情、取消、重试、发布、下载和地形记录逐请求核对任务所有者，含 HEAD、Range 和条件请求。先鉴权再命中缓存。其他用户只能影响前方等待数量，不能看到对方的身份、区域或任务。参考 [OWASP 对象授权检查](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#validate-the-permissions-on-every-request)。

### 入队和恢复

- `selections` 保存目录版本、分区和冻结清单行。复合外键将选区和任务绑定到同一用户。API 先校验归属、额度和版本。同一用户以相同幂等键重复提交相同内容时取回原任务，内容不同返回 409。
- `jobs.seq` 决定 FIFO 顺序。执行器持有主机文件锁，使用 `BEGIN IMMEDIATE` 领取最早的等待任务。数据库部分唯一索引保证活动生产槽只有一个。多分区在同一任务内依次生产。下载和预览独立于生产槽。
- 排队取消立即出队，运行取消先停止该任务的构建容器，再释放槽位。重启时先核对并停止带本执行器标签的遗留容器，将中断尝试标为失败或已取消，保留队列。用户可手动重试，生成新任务并保留旧记录。源版本改变时需重新选择。

| 对象 | 状态流转 | 关键条件 |
| --- | --- | --- |
| 任务 | `queued → preparing → building → validating → packaging → succeeded` | 校验与打包均成功后才可下载。异常进入 `failed`，取消经过 `cancelling → cancelled` |
| 成果 | `staging → ready → expired` | 独立校验、生成包和外层摘要后原子登记。过期先停止新访问，等待活动传输结束 |
| 发布 | `unpublished → starting → ready → sleeping` | 空闲可休眠，再次打开按原修订唤醒。独立支持 `failed` 重试、`revoked` 和 `expired` |

### 同源接口

同源前缀 `/api/terrain/v1`。访客可浏览目录、选择区域并即时导出公开清单。持久化选区、提交和管理任务须登录。写操作使用 JSON 和 `X-Terra-Request: 1`，服务端检查来源并限流。未登录访问个人接口返回 401，不能由请求指定任务所有者。

| 方法与相对路径 | 输入或响应 |
| --- | --- |
| `POST /users` | `username`、`password` 必填，`email`、`phone` 可选。注册成功建立会话，返回 201 及用户 ID 和显示名 |
| `GET /me`、`DELETE /session` | 查询当前用户或退出登录，退出不取消已发布的生产任务 |
| `POST /session` | 用户名、密码登录，返回本人 ID 和显示名。凭据错误返回 401 |
| `GET /catalog`、`GET /tiles?ids=…&version=…` | 目录版本、全部分幅 ID、入口安全状态，或选区摘要和矩形分区。目录支持 ETag |
| `POST /selections/export` | 从指定目录版本即时导出 TXT 或配套清单，不保存个人选区，不读远程头 |
| `POST /selections` | `catalogVersion` 和 1–4 个 `tileIds`，返回选区 ID、分区方案、字节数、两个摘要及下载地址 |
| `GET /selections/{id}/tileList.txt`、`GET /selections/{id}/inputs.zip` | 按已冻结版本获取纯 TXT 或成套输入。入队后文件与生产使用的字节一致 |
| `POST /jobs` | `selectionId`、`mode`、`Idempotency-Key` 请求头，返回 202 与任务号。只接受 `globe` 或 `planar` |
| `GET /jobs`、`GET /jobs/{id}` | 本人分页、按状态筛选和任务详情，含前方数量、阶段、分区、摘要、到期时间及脱敏错误 |
| `POST /jobs/{id}/cancel`、`POST /jobs/{id}/retry` | 取消或对同版可恢复错误创建新尝试，保留历史。源变化需重新选择 |
| `GET /jobs/{id}/download` | 校验归属后流式下载，支持 HEAD、Range、ETag 和包 SHA-256 |
| `POST /jobs/{id}/publications`、`DELETE /publications/{id}` | 按已校验成果发布、唤醒或撤销。返回 `publicationId`、`datasetId`、`manifestPath`、修订和有效期 |

北京四幅可用以下请求体创建选区。示例中的版本用服务端返回的值替换。选择时只传短编号，最终生产输入仍是官方 TXT 与版本清单。

```json
{
  "catalogVersion": "<GET /catalog 返回的版本>",
  "tileIds": ["N39E115", "N39E116", "N40E115", "N40E116"]
}
```

相同的选区可分别创建球面任务和一个平面任务。下例省略请求头。切换模式创建新任务时需使用新幂等键。

```json
{"selectionId": "<选区 ID>", "mode": "globe"}
```

版本冲突返回 409，成果过期返回 410，选区或模式无效返回 422，超限返回 429。已登录用户访问其他用户的对象统一返回 404。每人最多一个排队或运行任务、每小时 12 个任务，全站最多等待 20 个。成果保留 24 小时。最多 2 个预览实例，空闲 10 分钟休眠。

## 3. 两种生产模式

| 项目 | 球面 `globe` | 平面 `planar` |
| --- | --- | --- |
| 输出 | 同一选区生成一套 8 根球面库。使用 128、3″ 和容差 2 米 | GLO-90 区域平面配置，每个完整矩形一套单根库，固定 64。独立记录米制分辨率和高程参数 |
| 覆盖处理 | 支持任意 1–4 个有效分幅。区域外可能按 0 米表现，显示选区范围，范围外查询提示无源数据 | 跨日界线时先展开经度。完整矩形合并，L 形或离散选区按确定顺序拆为多个完整矩形，同一任务顺序完成并整体交付 |
| 可视化 | `imagery: false` 仅地形 | Builder 生成覆盖同一范围的晕渲 PNG，经 `planar-single` 展示，注明是地形派生图。分区可切换 |

### 球面复用路径

以下为现有 Builder 容器内命令，输入目录只读，输出使用本次尝试的独立空目录。新版启用元数据缓存时另外挂载持久卷。不要依赖 CLI 默认的 64。

```bash
set -euo pipefail
python3 -B /app/cli.py terrain inspect --input /input/tileList.txt --inventory /input/sources.jsonl
python3 -B /app/cli.py terrain build --input /input/tileList.txt --inventory /input/sources.jsonl \
  --workers 1 --patch-dim 128 --tolerance 2 --header-cache /cache/headers.sqlite --output /output/release
python3 -B /app/cli.py terrain validate --input /output/release
```

### 平面新增路径

使用 `terrain build --profile glo90-planar --patch-dim 64`。CLI 接收一个完整邻接矩形。Demo 先展开日界线经度，逐行合并相邻分幅，再纵向合并同宽、同起点的行。球面始终生成一个库，平面按分区逐个生成单根库。纬度超出 ±85° 的分幅只允许球面。

平面按实际有效样点构造局部等距圆柱坐标，西南角为米制原点。处理不同纬带列宽并保留负高程。每个库的 `georeference.json` 记录正逆变换、配准和边界。预览使用单张 256 × 256 地形晕渲纹理，拾取显示局部 X、Y 和高程。控制点误差与使用限制见 Builder 的 `docs/GLO90_PLANAR.md`。

## 4. 下载与可视化发布

### 可移交的成果包

执行器用冻结输入生产，在断网容器内运行 `terrain validate`，复核输入摘要和网格后打包并原子改名，最后在事务中登记成功。包的字节数和 SHA-256 随任务返回。下载 ZIP 的结构如下。

```text
inputs/{tileList.txt,sources.jsonl}
parts/01/inputs/{tileList.txt,sources.jsonl}
parts/01/release/
  terrain.xml, terrain.root, terrain.data
  *.availability.json, *.bootstrap.bin
  database.sha256, report.json, SHA256SUMS
  georeference.json, relief.png          仅平面
dataset.json                             源版本、构建镜像、模式、分幅、修订和输入摘要
README.txt                               数据来源和校验说明
```

平面多分区从 `01` 顺序编号。下载包不含原始 TIFF、任务日志或服务凭据。解压后对每个分区执行 `terrain validate --input parts/01/release`，无需业务数据库。

### 服务如何发布

1. **首版复用 Builder 原生服务。** 为每个可展示的版本分配唯一、不复用的 `job-<随机发布标识>`，限制为安全的字母、数字、短横线或下划线，总长不超过 64。用 `terra-terrain-server` 以该 `--dataset-id` 和只读 `--terrain /data/terrain` 启动，`--max-level` 与校验结果匹配，按小库预算启用 `--prefix-closed`。内部容器只挂载本修订，禁止客户端选择容器地址。平面分区各自独立注册，可按需切换。
2. **同源路径固定，注册表动态。** 在 [Caddy 生产路由](../deploy/production/Edge.Caddyfile) 中一次增加受控的任务路由，所有后续站点发布都保留该规则。`/terra/v1/datasets/job-<id>/manifest`、`roots/{i}/{j}/{k}`、`patches/{i}/{j}/{k}` 和 `textures/relief` 均经 Demo 校验授权、有效期与登记映射。只允许规定的 GET 和 HEAD。限制路径及记录大小，正确传递 ETag、校验头和缺失语义。个人响应使用 `Cache-Control: private, no-store`，切换账号后销毁旧 Viewer 和内存缓存。无需每次生成页面或重载 Caddy，原有 Globe、PS 和北京地址保持不变。
3. **接通 SDK。** 在生产页预览对话框用 `mode`、同源 `serviceOrigin` 和 `manifestPath` 创建 Viewer，按模式取对应运行时。使用 HTTPS 或回环开发地址。球面使用支持 128 的整套发行物，不能混用 [北京预览与默认版](../scripts/build_site.js) 的 Worker 和 Wasm。平面设置 `--texture-id relief --texture-kind planar-single --texture-level-offset 0 --texture-max-level 0`，配上本地 `--texture-file` 与 `--texture-template /terra/v1/datasets/job-<id>/textures/relief`。以 `datasetId` 隔离缓存，平台另存成果修订、发布 ID、分区与容器映射。
4. **标记就绪。** 核对包摘要、各分区修订及文件摘要，读取真实 manifest，将根及代表性细节响应与启动包逐字节比对。平面另核对边界和 PNG。失败保留下载。撤销或过期立即拒绝新访问，后台回收实例。
5. **后续快照优化。** 现有 [Demo 转发](../gateway/terrain_relay.js) 及 [缓存](../gateway/terrain_cache.js) 只识别固定 PS 与 Globe 路线。Builder 的 `gateway/terrain_gateway.js` 也限制了 ID、平面范围和 SRS。原生直连可读清单与记录，不提供在线 bootstrap 文件端点。首版下载包保留首屏包。若需加速在线预览，由 Builder 扩展快照网关并验证动态 ID、修订 URL、平面变换、启动包和缺块提示，Demo 只做授权和映射。

达到 2 个实例时，按最近使用时间保留预览。休眠保留成果，用户可按原修订唤醒。过期后须重新生产。

## 5. 验收清单

以下列出目标验收场景。已执行项目及未覆盖项见[实测记录](../deploy/production/README.md)。

| 阶段 | 主责 | 交付与放行条件 |
| --- | --- | --- |
| P0.1 文件头与版本 | Builder | 导入、刷新目录、选区、导出和排队取消均应零读头、零写头库。四幅首次执行显式读头 4 次，同版热启动 0 次，模拟一幅变化只重读 1 幅。旧快照遇 412 必须失败。冷热逻辑记录、索引和启动包一致 |
| P0.2 选区、输入与注册 | Demo + Builder | 用户名与密码同时必填，空密码、错误密码和只报用户名均不得取得任务，两项联系方式可分别填写或都留空。并发重名仅成功一次。1、2、3、4 幅可选、可撤、可下 TXT 和配套清单。验证第 5 幅、重复、缺幅、南半球、E179/W180、跨列宽、过期目录和错误清单。区域限制不影响全量 CLI |
| P0.3 我的任务、生产与下载 | Demo + Builder | 北京球面 128 从点击到 ZIP。关闭页面再返回或恢复会话后仍能查看本人任务。10 个用户并发提交，实测活动生产数始终 ≤1，按入队顺序开始。测试幂等、取消、进程重启、超时、磁盘不足与下载续传。解压后独立复验 |
| P0.4 球面预览 | Demo + Builder | 预览与下载绑定同一修订。两份不同成果可分别打开，跨账号访问详情、下载、预览、取消与发布均被拒绝，含切换账号后的缓存命中。原站和北京入口不受影响。验证失败重启、休眠唤醒、撤销和过期 |
| P0.5 平面生产及预览 | Builder + Demo | 同一选区可独立生产两种模式。完整矩形、L 形、负高程、跨纬带、日界线与极区边界均有确定行为。检验四角、交界和内点的地理坐标往返、采样高程及纹理方向，记录误差，不用容差代替实测。PS 1k 与 16k 回归通过 |
| P0.6 对外试用 | Demo 牵头 | 完成访问和资源限额、日志脱敏、来源与署名说明、保留期及回收演练。在 49 隔离验证，记录排队、读头、构建、下载、首帧及原站影响。人工验收后单独决定开放范围 |

自动化使用小区域和本机回放，不触发全球生产。页面视觉效果、拾取和真实设备交互留给人工验收。

## 开发时的代码定位

| 变更 | 当前入口 |
| --- | --- |
| 生产页与预览 | [站点生成器](../scripts/build_site.js)、[生产页面](../apps/site/demo/terrain/)、[任务 API](../production/api.js)、[执行器](../production/worker.py) |
| 动态同源授权 | [生产路由](../deploy/production/Edge.Caddyfile)、[隧道入口](../deploy/production/Tunnel.Caddyfile) |
| 头缓存与选区导出 | Builder 仓 `builder/glo90_list.py`、`builder/cog_pilot.py`、`scripts/verify_glo90_inventory.py`、`scripts/verify_glo90_list.py` |
| 平面与发布 | Builder 仓 `builder/terrain.py`、`builder/dataset.py`、`services/terrain/src/main.cpp`、`services/terrain/src/terrain_service.cpp`、`gateway/terrain_gateway.js` |
| 预览兼容性 | SDK 仓 `sdk/js/runtime/lightweight_viewer.js`、`sdk/js/core/viewer_common.js`、`sdk/src/frame/terrain_model.cpp`。优先复用已发行的通用能力 |
