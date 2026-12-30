# 山地路线卡顿排查与优化

[徽杭古道](SHOWCASE_HUIHANG.md)与[泰山](SHOWCASE_TAISHAN.md)曾在飞行和拖动时出现相同的停顿。2026-12-30 在本机用徽杭古道的「全程 → 翻岭」复现。旧页面飞行期间仅采到 1 帧，随后约 1.15 秒才收到下一次动画回调。改用泰山的分帧遮挡检查后，同一操作采到 67 个飞行帧。

## 判断原因

1. 打开古道，等地形与影像达到目标精度，从全程切到翻岭。观察相机运动与路线、地名、剖面光标的更新节奏。检查 SDK 场景状态，区分影像限流、地形覆盖未就绪和页面主线程停顿。
2. 旧版在重绘时遍历 674 个 GPX 顶点。每个可见点先用 `project` 转为屏幕坐标，再调用一至两次 `pickGround` 检查山体遮挡。地名、剖面光标也做地面拾取。一次动画帧内累积了上千次拾取。
3. `project` 在 CPU 上计算投影。对已渲染地表调用 `pickGround` 会同步读回 WebGL 数据，JS 要等待 GPU 完成相关工作。相机停止后，地形细化和影像更新还会引起重绘，旧版随之反复检查整条路线。
4. 用[浏览器驱动](../tests/ancient_trails_perf_driver.js)包装同一 Viewer 的三个调用，只计数并原样转发。各次均加载真实 GLO-90 和 Bing 航拍影像，飞行前后均达到就绪状态，无影像降级。新版仍持续投影路线，飞行期间没有地面读回，停顿随之消失。

## 共享的处理方式

- [原生路线与地图叠加层](../apps/site/showcase/ancient-trails/map.js)保留 GPX 原始高程和全部顶点。SDK 负责原生路线的深度测试。SVG 用于加宽描边、标出当前章节和光标。相机及场景事件合并到动画帧，投影依赖视角、画布尺寸和已呈现的地形状态。章节变化只需重组高亮路径。
- [泰山与古道共用的描边逻辑](../apps/site/showcase/taishan/stroke.js)在运动中仅投影。地形覆盖有效、相机停稳且倾角大于 5° 时，等待 180 ms 后开始检查。沿可见路径按约 32 个 CSS 像素分组，站点和章节端点单独取样。路线与可见标注共用队列，每帧最多一次 `pickGround`。俯视时跳过这组检查。
- 每次读回前重新检查相机、覆盖和地形版本，防止旧任务抢在新画面前执行。按下指针或切到后台暂停检查。视角和地形不变时恢复进度，视角、尺寸或地形版本改变时丢弃旧结果。筛选掉的地名退出待测队列，重新出现时可以补测。
- 古道按地名和地形模型缓存地表高程。运动中沿用已有值，停下后再补缺失值。暂时无高程时，先在下一帧重试，此后间隔逐步增加至 32 个合并后的更新帧，并在更新中断时补查。页面销毁时取消定时器和回调。
- 剖面预览只插值和投影，隐藏边上的光标不再穿过断线。用户点击地图时先在可见线段内查找最近里程，点击与路线相距小于 11 个屏幕像素才单独拾取一次，确认命中地表。该交互与后台遮挡检查的预算分开统计。
- 古道与泰山采用相同的渲染设置。设备像素比上限 1.5，地形与影像的屏幕误差目标分别为 1.5 和 2 像素。

**显示局限**　运动中及检查完成前，SVG 辅助线或地名可能短暂越过山脊。短于采样间距的局部遮挡也可能漏检。原生路线始终参与深度测试，统计与剖面使用原始 GPX。需要更精细的遮挡时，可对疑似遮挡边继续分帧细分，保持每帧读回上限。

## 同机实测

SDK 0.3.0，Chromium，Intel RKL GT1，ANGLE Vulkan，1280 × 900，DPR 1。每次使用独立浏览器配置、本机同源网关、默认 2 km 外扩范围、1.1 秒章节飞行。使用正常影像，未注入故障。

| 全程切到翻岭 | 旧版 | 优化后 |
| --- | ---: | ---: |
| 相机处于飞行状态的采样帧 | 1 | 67 |
| 切换至首个静止帧的最长动画回调间隔 | 1,150 ms | 16.8 ms |
| 飞行期 `pickGround` 总调用 | 1,217 | 0 |
| 飞行期 `sampleRenderedSurface` 总调用 | 20 | 0 |
| 静止期单帧最多 `pickGround` 调用 | 432 | 1 |

动画回调间隔按相邻 `requestAnimationFrame` 时间戳计算，包含最后一个飞行帧到首个静止帧之间的等待，避免遗漏最慢的一帧。静止期含到达后地形与影像细化的时间，直至地形持续稳定至少 1.5 秒且场景就绪。两次静止期的长度不同，比较单帧上限。优化后再跑一次，表中五项指标与首测一致。页面布局、镜头取景、渲染参数也有变化，不能把耗时差全部归于单项改动，或据此保证其他设备的帧率。

## 回归步骤

先按[站点流程](../SITE.md)构建 Globe 站点，再按[浏览器回归说明](SDK_SHOWCASES.md#河北飞行回归)准备支持 WebGL 的 Chromium、本机网关和获授权的影像图层。在 Demo 工作树根目录执行，浏览器驱动串行运行。

```bash
node --test tests/taishan_stroke.test.js tests/ancient_trails_map.test.js
HUIHANG_PERF_ASSERT=1 python3 - <<'PY'
import os, subprocess, tempfile
with tempfile.TemporaryDirectory() as profile:
    subprocess.run([
        'node', 'scripts/run_chromium_evidence.js',
        '--browser', os.environ['WEB_SDK_BROWSER_BIN'], '--profile', profile,
        '--url', 'http://127.0.0.1:18766/assets/release.json', '--local-fixture', '1',
        '--width', '1280', '--height', '900', '--timeout', '230',
        '--input-driver', 'tests/ancient_trails_perf_driver.js',
        '--dom-output', os.devnull, '--log-output', os.devnull
    ], check=True)
PY
```

- 旧版采样时去掉 `HUIHANG_PERF_ASSERT=1`。查看 JSON 的 `flightGaps.max`、`motion.pickGround.total` 与 `rest.pickGround.max`。新版开启断言，要求飞行时零拾取、静止时每帧最多一次，并检查真实镜头变化和离页资源回收。
- 用 `tests/ancient_trails_driver.js` 检查导览、折返、剖面、点位、手机视口与资源释放。用 `tests/taishan_driver.js` 检查共用描边后的换线、景点和播放。模拟细节影像中断时给古道驱动设置 `HUIHANG_IMAGE_OUTAGE=1`，与正常影像结果分开记录。
