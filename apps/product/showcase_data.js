'use strict'

// A slug is also the permanent directory of the individual application.
const groups = {
  explore: ['地理探索','Geography'],
  history: ['历史人文','History'],
  heritage: ['文化遗产','Heritage'],
  travel: ['旅游户外','Outdoors'],
  terrain: ['地形分析','Terrain']
}

const cases = [
  {id:'skyline', group:'explore', title:['雪山观景台 · 远望贡嘎','Gongga Peak Lookout'],
    lead:['从高尔寺山辨认六座雪峰，再到雅哈垭口，看看贡嘎主峰与近处的雪峰谁显得更高。','Identify six peaks from Gaoersi Mountain. Switch to Yaha Pass and see how high Mount Gongga looks beside the nearer peaks.'],
    scene:['打开山脊轮廓，沿天际线查看峰名与海拔。转动视角，读出方位角，再点选山峰查看距离与视线剖面。','Trace the ridgeline and read the summit names and elevations. Pan to check the compass, then select a peak to see its distance and sight line.'],
    api:['camera.setView','camera.setVerticalFovRadians','camera.orbitBy','project']},
  {id:'places', group:'explore', title:['探索中国','Explore China'],
    lead:['从河北的 11 座城市出发，放大查看县区，或随机飞到下一站。','Explore 11 cities in Hebei. Zoom in for counties or fly to a random stop.'],
    scene:['在石家庄附近放大，观察县区名称如何避让。选「介绍」留在原地读正定，选「飞到」再移动镜头。','Zoom in near Shijiazhuang to see county labels spread out. Read about Zhengding in place or fly there.'],
    api:['project','sampleRenderedSurface','camera.flyTo']},
  {id:'taishan', group:'travel', title:['登泰山','Mount Tai'],
    lead:['从四条路线登上玉皇顶，点选剖面，从南天门回望十八盘。','Explore four ascents to Jade Emperor Peak and look back down the Eighteen Bends.'],
    scene:['从红门向山顶逐站浏览。点选十八盘区段，观察这一段的高差，再从南天门回看上山路线。','Follow the climb from Red Gate. Inspect the rise along the Eighteen Bends, then look back from South Heavenly Gate.'],
    api:['setRoute','project','pickGround','camera.playRoute']},
  {id:'passes', group:'history', title:['中国雄关图志 · 山海关','Mountain passes · Shanhai Pass'],
    lead:['从角山望向老龙头，看关城如何扼守山海之间的通道。','Look down from Mount Jiao to see how the pass guards the coastal plain.'],
    scene:['从东西两侧回望关城，点选剖面，比较角山、天下第一关和老龙头的地形高程。两段直线只用于观察地形。','View the pass from the east and west. Select points on the profile to compare elevations at Mount Jiao, the First Pass and Old Dragon’s Head. The two straight segments show terrain only.'],
    api:['camera.setView','camera.flyTo','project','sampleRenderedSurface']},
  {id:'gorge', group:'explore', title:['虎跳峡地形明信片','Tiger Leaping Gorge'],
    lead:['从谷底到山脊，换三个角度读懂一条峡谷。','Read the valley from three viewpoints, from river to ridge.'],
    scene:['从高空俯视江水转折，沿谷方向拉低视角，再围绕山脊观察两岸的相对高度。','Trace the bend from above, tilt down the valley and orbit a ridge to compare the two sides.'],
    api:['camera.flyTo','camera.startOrbit','camera.stopMotion']},
  {id:'historic-cities', group:'heritage', title:['历史文化名城','Historic cities'],
    lead:['走近正定，从城市格局读到历史街区。','Explore Zhengding from its setting down to its historic streets.'],
    scene:['先看古城与周围河流的空间关系，再选择街区和代表建筑。资料卡区分历史城区与今天的行政区。','Start with the rivers around the old city. Visit a district and its landmarks, distinguishing the historic core from modern boundaries.'],
    api:['setPois','camera.flyTo','project']},
  {id:'heritage-sites', group:'heritage', title:['文物保护单位','Protected sites'],
    lead:['从河北国保名录中选取 9 项、12 处地点，按年代和类别找古迹。','Explore 12 sites across nine selected national heritage listings in Hebei. Filter by era or type.'],
    scene:['从河北的全国重点文物保护单位样本开始，选中古建筑查看公布批次，只定位已核实的公开参观点。','Browse a Hebei sample, select a historic building and inspect its listing. Only verified public visitor locations are mapped.'],
    api:['setPois','pickPoi','project']},
  {id:'attractions', group:'travel', title:['4A 与 5A 景区','4A and 5A attractions'],
    lead:['浏览河北 14 家 5A 景区与石家庄 3 家 4A 景区，展开联合景区。','Explore 14 Hebei 5A attractions and three selected 4A sites in Shijiazhuang.'],
    scene:['以河北为例，切换 4A 和 5A 清单，展开一个联合景区，在公开入口与推荐观察位之间切换。','Filter Hebei attractions by rating, open a group of sites and switch between public entrances and viewpoints.'],
    api:['setPois','camera.flyTo']},
  {id:'ancient-trails', group:'history', title:['中国古道 · 徽杭古道','Ancient trails · Huihang Trail'],
    lead:['从绩溪翻岭向东，沿高程剖面找出山路的折返点和附近村镇。','Follow the climb east from Jixi. Find the switchbacks on the profile and explore nearby villages.'],
    scene:['从全程切换到入山、折返、翻岭和东下，对照地图与 GPX 高程剖面。调整地名范围，点选村镇查看它与山路的位置关系。','Explore the approach, switchbacks, ridge crossing and eastern descent. Compare the map with the GPX elevation profile, adjust the search area and select villages to see where they sit relative to the trail.'],
    api:['setRoute','project','camera.flyTo']},
  {id:'sichuan-drive', group:'travel', title:['川西自驾路书','Western Sichuan drive'],
    lead:['从康定经新都桥到雅江，分段回放规划山路，停在折多山口。','Replay the planned drive from Kangding through Xinduqiao to Yajiang, stopping at Zheduo Pass.'],
    scene:['选一段山路，在弯道前暂停，观察道路怎样沿山坡爬升，随后从停靠点继续。','Choose a leg, pause before a bend to see how the road climbs and resume at a stop.'],
    api:['camera.playRoute','camera.pauseMotion','camera.resumeMotion']},
  {id:'gpx', group:'travel', title:['我的 GPX 轨迹','My GPX track'],
    lead:['在浏览器中读取个人轨迹，对照记录海拔与地形。','Open a local track and compare recorded heights with terrain.'],
    scene:['在本机解析分段轨迹，保留记录缺口。地图请求可能反映浏览区域，文件本身仅在本地处理。','Parse track segments locally and preserve gaps. Map requests may reveal the area viewed, but the file stays on the device.'],
    api:['setRoute','getRouteView','queryTerrain']},
  {id:'transect', group:'terrain', title:['自选地形剖面','Terrain transect'],
    lead:['在两岸各选一点，量出谷底与山脊的相对高度。','Choose opposite banks and inspect the rise from floor to ridge.'],
    scene:['拖动断面端点，比较不同位置的谷宽与高差。采样缺失处断开曲线，保留实际采样间距。','Move the endpoints to compare widths and heights. Gaps stay visible alongside the sampling interval.'],
    api:['pickGround','queryTerrain']},
  {id:'cycling', group:'travel', title:['骑行爬坡挑战','Cycling climbs'],
    lead:['沿妙峰山驾车规划线估算地形坡度，比较等长路段的爬升。仅供地形观察。','Compare terrain gradients along a driving plan on Miaofeng Mountain. Cycling access is unverified.'],
    scene:['以天地图驾车规划线为参照，比较相同距离内的平均坡度。仅用于地形观察，无法判断实际骑行条件。','Compare terrain gradients along a Tianditu driving route. Ground elevations cannot establish cycling access or road conditions.'],
    api:['setRoute','camera.flyTo']},
  {id:'dem-study', group:'terrain', title:['同一座山的两份剖面','Two profiles, one peak'],
    lead:['从角山到老龙头，在 69 个相同位置比较两份高程数据。','Compare two elevation datasets at 69 points from Mount Jiao to Laolongtou.'],
    scene:['对齐 SRTM 与 GLO-90 的离线样本，逐点读差值和采样间距。三维地形保持 GLO-90，曲线差值不代表测量误差。','Inspect precomputed SRTM and GLO-90 samples at the same distance. The globe stays on GLO-90. Differences do not indicate accuracy.'],
    api:['project','pickGround','camera.flyTo']},
]

// Each member retains its permanent map URL. The collection owns the directory
// and curated entry points, while the map validates queries against its data.
const collections = [
  {id:'passes', group:'history', title:['中国雄关图志','Mountain passes'],
    lead:['山海关 · 从角山到渤海之滨','Shanhai Pass · Mount Jiao to the Bohai Sea'],
    scope:['1 座雄关 · 3 个场景','1 pass · 3 scenes'],
    members:[
      {id:'passes', name:['山海关','Shanhai Pass'], region:['河北 · 秦皇岛','Qinhuangdao · Hebei'],
        param:'scene', stops:{mountain:['角山','Mount Jiao'],town:['关城','Walled town'],sea:['老龙头','Laolongtou']}}
    ]},
  {id:'cities', group:'heritage', title:['历史文化名城','Historic cities'],
    lead:['正定古城 · 城门、街巷与寺塔','Zhengding · Gates, streets and pagodas'],
    scope:['1 座古城 · 5 个直达地标','1 city · 5 shortcuts'],
    members:[
      {id:'historic-cities', name:['正定古城','Old Zhengding'], region:['河北 · 石家庄','Shijiazhuang · Hebei'],
        param:'place', stops:{changle:['长乐门','Changle Gate'],guanghui:['广惠寺','Guanghui Temple'],
          kaiyuan:['开元寺','Kaiyuan Temple'],longxing:['隆兴寺','Longxing Temple'],rongguo:['荣国府','Rongguo Mansion']}}
    ]},
  {id:'hiking', group:'travel', title:['徒步路线','Hiking trails'],
    lead:['泰山四条登山线 · 徽杭古道','Four ascents of Mount Tai · Huihang Trail'],
    scope:['2 个目的地 · 5 条路线','2 destinations · 5 trails'],
    members:[
      {id:'taishan', name:['登泰山','Mount Tai'], region:['山东 · 泰安','Tai’an · Shandong'],
        param:'route', stops:{hongmen:['红门','Red Gate'],dongyudao:['东御道','East Imperial'],
          tianwaicun:['天外村','Tianwaicun'],taohuayu:['桃花峪','Taohuayu']}},
      {id:'ancient-trails', name:['徽杭古道','Huihang Trail'], region:['安徽绩溪 → 浙江临安','Jixi, Anhui → Lin’an, Zhejiang'],
        param:'section', stops:{valley:['入山','Valley'],turn:['折返','Switchbacks'],climb:['翻岭','Ascent'],descent:['东下','Descent']}}
    ]}
]

module.exports = {groups,cases,collections}
