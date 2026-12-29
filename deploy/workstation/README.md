# 工作站同源站点

此安装器管理已有的 Linux 用户服务 `terra-sdk-web-local.service`，保留原服务的监听地址、自启动设置和重启策略。需要 Python 3.10 以上、systemd 用户实例、Node.js 22.15 以上、GNU tar 和 gzip。Demo 仓位于可读的数据盘挂载点下。SDK 输入是 0.2.2 或兼容的 Web、npm、Skills 三个包和三份校验及发行元数据。上游为已获授权的单个 HTTP 网关，工作站无需配置任何图源令牌。

在 Demo 仓执行以下命令。先确认没有用户正在操作或运行测试，切换和回退会短暂重启 18766。

```bash
python3 -B deploy/workstation/service.py install \
  --mount /mnt/1t --release /mnt/1t/terra-sdk-public/terra-sdk/dist/release \
  --upstream "$TERRA_UPSTREAM_ORIGIN"
systemctl --user show terra-sdk-web-local.service -p ActiveState -p WorkingDirectory -p MainPID
```

可在 install 命令末尾追加 `--glo90-catalog /absolute/path/to/catalog`。此目录只需要配套的 `tileList.txt` 与 `sources.jsonl`。该选项启用现有 49 上游的 GLO-90、SRTM 和 Blue Marble 固定修订、五图源目录以及本地只读选区导出。启动时解析本地清单，不会提交生产任务。用户和任务操作在此模式均被拒绝，个人功能由已启用的 HTTPS 生产服务提供。

### 局域网手动测试

当前工作站使用 `--lan-address 192.168.1.2`。重新安装时将它和原有 `--glo90-catalog` 一起传入上述命令。通过 [局域网地球](http://192.168.1.2:18766/demo/globe/) 验证，或直接打开 [天地图经纬度组合](http://192.168.1.2:18766/demo/globe/?terrain=glo90&imagery=tianditu-img-c)。省略该参数重新安装即可恢复仅回环访问影像。

该参数仅对工作站的公共影像中继有效。服务从实际连接读取目标地址和对端地址，要求目标为指定私网 IPv4，客户端在同一 /24 网段，Host 与服务地址、端口精确匹配。拒绝转发头和跨来源请求。该网段内的设备无需登录就可以使用公共影像并消耗上游配额，仅在可信局域网启用。其他网卡地址不随之开放，控制面仍只允许回环，个人数据和生产操作保持禁用。

安装器先构建并验证产品站，再原子写入 `zz-three-repos.conf`，启动后从回环控制面检查 PID 和工作目录。失败会恢复之前的配置并启动原服务。服务启动时从指定发行目录重新构建 `dist/workstation/site`，影像缓存位于 `dist/workstation/imagery-cache`。更新 SDK 后先单独构建发行目录，确认摘要，再重启用户服务。更换图源版本时按[网关说明](../../gateway/README.md)隔离缓存。

回退时执行 `python3 -B deploy/workstation/service.py rollback`，仅撤销本安装器写入的配置。回退依赖原服务及其工作目录，正常运行只需要独立 Demo 仓和 SDK 发行物。新机器没有旧服务时，可按仓库根目录的 Compose 说明启动。

## 浏览器验收

使用已安装的桌面硬件 Chromium 和可写报告目录。测试会访问真实图源，选定已获准的场景后单独运行。默认会验证桌面硬件 WebGL，软件渲染不计通过。`--fixture-port` 仅用于本地隔离的模拟服务。

```bash
export TERRA_VERIFY_OUTPUT=/path/to/existing/reports
export WEB_SDK_BROWSER_BIN=/path/to/chromium
python3 -B scripts/verify_gateway_demo.py --live-18766 --source blue-marble \
  --scenario tour --transport batch --bootstrap required --limit 1100 --seconds 45
```

在有 Intel 渲染节点的工作站上，也可将 `WEB_SDK_BROWSER_BIN` 设为 `$PWD/scripts/chromium_vulkan.sh`。指定 `TERRA_CHROME_DIR` 为含 `chrome` 的完整浏览器发行目录，`TERRA_CHROME_IMAGE` 为本机已有、含 Xvfb、Mesa Vulkan 和浏览器动态库的测试镜像。容器只挂载浏览器目录和单次配置目录。此选项使用宿主网络连接回环服务，容器内禁用浏览器沙箱，仅限受信任的本机站点。

| 图源 | 场景 | 验证内容 |
| --- | --- | --- |
| `blue-marble` | `repeat`、`tour` | 生产站默认地球、回访、五源与无影像连续切换 |
| `tianditu-img-c`、`tianditu-img-w` | `all`、`revisit`、`switch` | 缩近、拉平、回访、双矩阵切换，统计批流版本、请求和重复片 |
| `bing-aerial`、`esri-world-imagery` | `initial` | 当前服务授权下的发现、首屏和 v2 批流 |
| `none` | `initial` | 仅地形，使用 `--transport get` |
| `grid` | `initial` | 明确离线，必须零数据请求、零上游请求，使用默认 bootstrap 和传输参数 |
| `ps-1k` | `initial` | 平面场景，默认 bootstrap 和传输参数，最高层 4 × 4 瓦片完整覆盖单独记录 |

可用 `--execution direct`、`--transport get` 和 `--bootstrap off` 验证无 Worker、单片和无启动包路径。一次只执行一个检查。每个视角有独立请求和时限预算。使用 `--expect-release` 可指定 `assets/release.json` 中的 `runtime.id`。

每次的 `summary.json` 保留渲染状态、逻辑请求数、缓存、首末片、耗时及清理证据。退出后只查控制面和服务进程套接字。浏览器进程退出、配置清除、在途归零和连续 3 秒完整计数无变化均为必需条件。报告中的 `passed` 代表功能、资源和清理检查，耗时需另行与对应设备和缓存条件的目标比较。PS 1k 达到源上限时记 `sourceLevelMs`，不能当作达到球面 1.25 像素目标的 `readyMs`。

本轮详细结果与性能差距见[三仓交接验收](ACCEPTANCE.md)。
