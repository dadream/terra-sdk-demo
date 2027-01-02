# 惠灵顿、皇后镇平面数据服务

Web 使用同源的 `/terra/v1/planar/catalog`。目录列出城市、默认分块、有效面积、来源和各块的版本化 ID。两个入口分别为 `/demo/planar/?city=wellington` 和 `/demo/planar/?city=queenstown`。可附加 `&block=03-05` 等目录内编号。原有 `/demo/planar/` 保留 PS 1k。

## 部署数据

使用新的独立目录，复制本目录的部署文件。只在服务器上接收 Builder 的成品，保留私有归档与校验记录。禁止把签名链接、源数据或凭据放进站点。仅使用 01-wellington 和 02-queenstown 两批。

1. 在 `evidence/<批次>/` 保存本次生成的 dataset.json、report.json 和 overview。按 dataset.json 的 archives 逐文件核对 TAR 的 SHA-256，安全解包到 `data/<批次>/pair-XX-YY/`。核对包内 SHA256SUMS 与 georeference.json 的 id 后，将归档的 SHA-256 十六进制字符串写入分块目录的 .ok 文件，末尾无换行。
2. 运行 `python3 prepare.py`（Python 3.11 或更高）。脚本需要一个尚未建立 registry 的目录，校验批次、坐标与概览，生成 registry 和 catalog.json。将各批次的 overview/2 复制到 `previews/<英文城市名>/2`，保留原有行列路径。确保容器 UID 1000 可读。
3. 使用 Python 和 Pillow 运行 `python3 overview.py`，将各分块的根瓦片合成为城市 0 至 3 级概览。在部署目录的 .env 设置 TERRA_NZ_NATIVE 为已验收、支持 registry 的原生服务镜像摘要。确认边缘代理所在网络与 compose.yaml 的 edge 网络一致。执行以下命令。

```sh
docker compose -p terra-nz up -d
docker compose -p terra-nz exec -T nz-planar node - < verify.js
```

4. 将 Edge.fragment 合入站点的 Caddy 配置，置于通用 Terra 路由之前。校验后重载。执行 `SMOKE=1 node verify.js "$ORIGIN"` 检查两个默认块，去掉 SMOKE 可逐块验证全部 127 块。
5. 使用已锁定的 SDK 0.6.0，保留 Builder 和数据版本配置，设置 `TERRA_NZ_PLANAR=1` 与 `TERRA_DEMO_MODE=production`，按 [站点部署流程](../globe/README.md) 构建、测试并切换。后续重建须保留此开关。回退时先用 static_site.py rollback 恢复上一版 Web，再按需恢复边缘代理配置并停止专用容器。保留数据以便复验。

## 浏览范围与采样

使用 EPSG:2193，以目录中的城市 origin 为西南原点。SDK 的平面视图加载所有分块的根记录，按视口请求细节。点选概览、下拉框或全城范围会在当前视图移动相机。旧版链接保留分块局部坐标，带 `atlas=1` 的新链接使用城市局部坐标。

清单中的 `planar_atlas` 是稀疏 16×16 格网，范围宽 32768 m。地形根与细节端点以 k 表示清单中的分块序号，代理还原原始网格坐标后访问原生服务。影像 0 至 3 级来自概览，4 至 9 级按坐标映射到原合包 0 至 5 级。第 9 级的 256 像素覆盖 64 m，地面像元大小为 0.25 m。verify.js 逐块核对根记录和两个影像层级的返回字节。

地形源网格间距 1 m，渲染使用较粗的网格。点击有效地表时，先用 ≈ 标记渲染面估值，再查询第 10 级地形，并读取原分辨率航片细节。边缘补齐部分以覆盖掩膜为准。未核实垂直基准，不用于测量。
