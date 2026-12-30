# 山海关快照

在 Demo 仓库根目录按照[共用工具说明](../../../../../tools/showcase/README.md)完成地名采集和两段地形观测。使用[山海关配置](../../../../../tools/showcase/examples/shanhaiguan.json)和 150 米目标步长，保留采集批次目录 `$batch`。将下面的日期改为实际采集日期。

```bash
case_dir=apps/site/showcase/passes
node "$case_dir/tools/import.js" "$batch/live/indexed.json" "$batch/terrain" \
  2026-12-30 "$batch/shanhaiguan.json"
diff "$case_dir/shanhaiguan.json" "$batch/shanhaiguan.json"
node --test tests/passes_model.test.js
```

输出必须是新文件。若采样计划来自早于最终选点的分类查询，如首批数据，需在命令末尾另传该计划使用的原始文件 `"$batch/sights.json"`。导入器核对原文件与计划、计划与采样结果的 SHA-256，并用最终选点重建两段大圆弧，逐一核对坐标和距离。

快照保留天地图原名、地址和坐标，只有角山景区、天下第一关和老龙头绑定剖面。采样行依次存放累计水平距离（米）、经度、纬度和地形高程（米），米数保留两位小数用于复核。无数据的高程为 `null`，请求失败需补采。当前批次的间距受源数据级别限制，垂直精度未知。数据集、精度、点位或展示文字变化时，先按[案例说明](../../../../../docs/SHOWCASE_SHANHAIGUAN.md)复核，再更新页面快照和相关测试。原始响应、查询及导入工具均不发布。
