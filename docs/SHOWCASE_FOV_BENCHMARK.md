# 观景台视场角对比

用同一台机器、浏览器和数据服务分别加载两版站点。旧版用创建 Viewer 时指定的垂直视场角，拉高画布并居中裁切。新版在固定机位调用 `camera.setVerticalFovRadians()`，用 `camera.getVerticalFovRadians()` 读取当前值。两版都通过页面按钮切换镜头，驱动只读取视场角。先确认构图一致，再比较渲染开销。

## 运行

在 Demo 仓库根目录执行。先启动启用地形和授权影像的同源站点，按[工作站说明](../deploy/workstation/README.md)设置 `WEB_SDK_BROWSER_BIN`，将 `SHOWCASE_OUTPUT` 指向已有的测试输出父目录。每轮用独立目录和空浏览器配置，保留共享网关缓存。切换站点版本后重新执行整段命令。

```bash
export SKYLINE_FOV_OUTPUT="$(mktemp -d "${SHOWCASE_OUTPUT:?}/skyline-fov-XXXXXXXX")"
mkdir "${SKYLINE_FOV_OUTPUT:?}/profile"
node scripts/run_chromium_evidence.js \
  --browser "${WEB_SDK_BROWSER_BIN:?}" --profile "$SKYLINE_FOV_OUTPUT/profile" \
  --url http://127.0.0.1:18766/assets/release.json --local-fixture 1 \
  --width 1360 --height 860 --timeout 140 \
  --input-driver tests/skyline_fov_driver.js \
  --dom-output "$SKYLINE_FOV_OUTPUT/dom.html" --log-output "$SKYLINE_FOV_OUTPUT/browser.log"
```

[驱动](../tests/skyline_fov_driver.js)固定视口 1360 × 860、DPR 1，预期场景为 1360 × 628。进入高尔寺山，选择贡嘎，参数为 `eye=60&photo=0&panel=1`，关闭叠图并展开分析。启动提示消失后再等 2.5 秒记录 `initial`，随后依次点击 `wide`、`group`、`detail`。每档先测切换后 3 秒，再测旋转与恢复共 3 秒。旋转用公开的 `camera.orbitBy()` 按时间驱动，前 2 秒水平往返两次，幅度 ±3°，随后回正并观察 1 秒。地形和影像可以继续细化，采样不等待 `ready`。

## 读数

`summary.json` 每阶段写入一次。每档结束后保存全视口原图和缩略图，如 `group.jpg`、`group-small.jpg`。先对照缩略图，必要时检查原图局部。

| 字段 | 含义 |
| --- | --- |
| `native`、`creates`、`view` | 是否提供 setter、Viewer 创建次数、阶段结束时的相机姿态。核对机位和朝向，确认同一 Viewer 切换镜头。 |
| `verticalFovRadians`、`horizontalDegrees` | 垂直角取 getter 或旧版创建值。水平角按实际绘制缓冲区的宽高比换算，旧版裁切使用画布 CSS 宽高比。三档约为 44°、20.26°、12°。旧的 26.46° 远眺基线仅与同一取景的结果对照。 |
| `sceneCSS`、`canvasCSS`、`buffer`、`visibleBufferHeight` | 场景和画布的 CSS 尺寸、实际画布像素尺寸、按裁切比例估算的可见像素高度。比较 `buffer` 宽高乘积可量化绘制面积变化。 |
| `peaks` | 六峰按 `id` 对照。`anchor` 为山峰圆点在场景内的坐标，`label` 为标签相对浏览器视口的左、上、宽、高。各自为 `null` 表示对应元素隐藏。 |
| `raf`、`sdkIntervals` | 浏览器动画回调间隔统计包括切换期 3 秒或旋转期 2 秒，记录样本数、中位数、P95、最大值和超过 50 毫秒的次数。SDK 诊断每阶段清零，统计整个 3 秒窗口内连续提交帧的间隔。两者均不能直接代表显示器实际呈现帧率。 |
| `requestsDelta`、`requests` | 阶段新增和页面累计的主线程 `fetch` 调用数。地形、影像包含元数据请求，`imageryTiles` 单列逻辑瓦片数，合包按每项 12 字节计。未统计 Worker 内部请求或真实网络传输量。 |
| `status`、`ready`、`current`、`physicalInFlight`、`gpuBytes` | 阶段结束时的场景状态、就绪标记、当前覆盖、在途请求和 SDK 记录的 GPU 资源字节数。单次快照不能说明整个阶段都已稳定。 |

建议交替测试两版各三轮，按同一镜头、同一阶段分别比较各轮 P95 的中位数、慢帧次数和请求数。若构图、数据版本或覆盖状态有差异，单独说明。驱动检查六个峰标签节点、页面异常和场景失败，构图及性能差异由读数和截图判断。

## 汇总与压力测试

将各轮的输出目录传给[对比脚本](../tests/skyline_fov_compare.js)。脚本按浏览器实际检测到的接口区分版本，检查 Viewer 数、机位、视场、峰顶与标签可见性，要求共同可见的标记偏差小于 1 个 CSS 像素。两组样本数须一致。

```bash
node tests/skyline_fov_compare.js \
  "$crop1" "$crop2" "$crop3" "$native1" "$native2" "$native3" > comparison.json
```

额外验证时设置环境变量 `SKYLINE_FOV_STRESS=1` 并使用新的输出目录。驱动会在三档常规测试后连续切换 24 次镜头，轮询最后一次切换后的覆盖状态与地形版本，最长 30 秒。随后以 DPR 2 在 390 × 844 和 1360 × 860 窗口检查画布及视场。查看 `burst`、`recovery`、`highDpr` 三项。用 `current` 确认已展示当前视角，另看 `ready` 判断是否完成细化。未就绪时保留最后一次观测状态，不将截止时间当作就绪耗时。实测数据见[观景台视场角报告](SHOWCASE_FOV.md)。
