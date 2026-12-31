// Pixel sizes are independent of the browser preview and the map's DPR.
export const designs=[
  ['山川明信片','Postcard','4∶5',1440,1800],
  ['全景横幅','Panorama','16∶9',1920,1080],
  ['取景档案','Field notes','1∶1',1440,1440],
  ['竖屏故事','Story','9∶16',1080,1920],
  ['地貌图解','Landforms','3∶4',1440,1920]
]

const topics={
  taishan:['沿山谷登高，哪里最陡？','从山脚向上找出折返最密集的路段，看看路线是沿着沟谷走，还是绕上了山脊。','Where does the climb steepen?','Follow the bends uphill. See where the trail leaves a valley for a ridge.'],
  skyline:['哪道山脊离你最近？','沿轮廓找到相互遮挡的山峰。画面上更高的山尖，海拔也一定更高吗？','Which ridge is closest?','Trace the overlapping peaks. Is the highest point in the frame also the highest above sea level?'],
  gorge:['峡谷在哪里收窄？','沿金沙江找出两岸最靠近的位置，比较山谷两侧的坡度。','Where does the gorge narrow?','Follow the Jinsha River between the closest walls and compare the slopes on either side.'],
  route:['路线如何穿过山地？','沿线寻找山脊、鞍部和河谷，看看哪些地形让道路改变了方向。','How does the route cross the hills?','Look for ridges, saddles and valleys. Which landforms steer the route?'],
  places:['人们为什么选在这里？','看看周围的山地、河流与平原，想一想哪些地方便于通行，哪些地方更适合聚居。','Why here?','Look for mountains, rivers and plains. Which places favour travel, and which favour settlement?'],
  globe:['从高处能看出什么？','沿亮部和阴影追踪地势起伏。换个方向，再观察山地与平原如何相接。','What can you see from above?','Follow the changes in light and shade. Turn the view to see where high ground meets the plains.']
}

export function fit(width,height,x,y,w,h) {
  const scale=Math.min(w/width,h/height)
  return [x+(w-width*scale)/2,y+(h-height*scale)/2,width*scale,height*scale]
}

// Ink, finder centre, paper, trim, outside stroke, module rounding and eye radius.
const stamps=[
  ['#153b32','#a33c28','#fffaf0','#ba5037','#f6e6c8',.30,1.65],
  ['#073e3a','#09685e','#effbf1','#88d4b0','#115750',.47,2.35],
  ['#102f42','#345d72','#f0f7f5','#f2c478','#325667',.09,.45],
  ['#124337','#09604c','#f5f9e9','#e6bd78','#225c4c',.48,2.7],
  ['#4a261e','#a5371e','#fff9eb','#aa432d','#f8dfb5',.15,1.15]
]

// The full-size QR viewer and the poster use exactly the same artwork. Paint
// in modules and composite at 1:1. The frame sits beyond the four clear cells.
export function qrStamp(qr,style,unit) {
  const [ink,eye,paper,trim,edge,radius,eyeRadius]=stamps[style]
  const size=qr.length,side=size+14
  // Keep the finder geometry distinct after downsampling dense camera URLs.
  const corner=size>=41?Math.min(eyeRadius,1.1):eyeRadius
  const stamp=document.createElement('canvas')
  stamp.width=stamp.height=side*unit
  const ctx=stamp.getContext('2d',{alpha:false})
  ctx.scale(unit,unit)
  ctx.fillStyle=edge
  ctx.fillRect(0,0,side,side)
  function tile(x,y,width,r,color) {
    ctx.beginPath()
    if (ctx.roundRect) ctx.roundRect(x,y,width,width,r)
    else ctx.rect(x,y,width,width)
    ctx.fillStyle=color
    ctx.fill()
  }
  tile(2,2,side-4,style===3?3.6:1.3,paper)
  ctx.strokeStyle=trim
  ctx.save()
  ctx.lineWidth=.38
  if (style===0) {
    // Perforated postcard edge.
    ctx.setLineDash([1.1,.72])
    ctx.strokeRect(1,1,side-2,side-2)
  } else if (style===3) {
    // Continuous contours on the story frame.
    for (const d of [.55,1.36]) {
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(d,d,side-2*d,side-2*d,5-d)
      else ctx.rect(d,d,side-2*d,side-2*d)
      ctx.stroke()
    }
  } else {
    for (let i=0;i<4;i++) {
      ctx.beginPath()
      ctx.moveTo(.9,7)
      ctx.lineTo(.9,.9)
      ctx.lineTo(7,.9)
      ctx.lineWidth=style===4 ? .85 : .52
      ctx.stroke()
      if (style===2) {
        for (let n=-4;n<=4;n++) ctx.fillRect(side/2+n*1.8-.15,.35,.3,n%4===0?1.25:.65)
      } else if (style===1) {
        ctx.beginPath()
        ctx.moveTo(8.5,1)
        ctx.lineTo(side-8.5,1)
        ctx.lineWidth=.16
        ctx.stroke()
      }
      ctx.translate(side,0)
      ctx.rotate(Math.PI/2)
    }
  }
  ctx.restore()
  ctx.translate(7,7)
  // Only soften exposed corners. Neighbouring modules remain connected
  // and a small / dense code keeps square data cells for JPEG downsampling.
  const r=unit<5?0:size>=41?Math.min(radius,.2):radius
  for (let row=0;row<size;row++) for (let col=0;col<size;col++) {
    if (!qr[row][col] || row<7 && (col<7 || col>=size-7) || col<7 && row>=size-7) continue
    const left=qr[row][col-1],right=qr[row][col+1],up=qr[row-1]?.[col],down=qr[row+1]?.[col]
    tile(col,row,1,r?[up||left?0:r,up||right?0:r,down||right?0:r,down||left?0:r]:0,ink)
  }
  for (const [x,y] of [[0,0],[size-7,0],[0,size-7]]) {
    tile(x,y,7,corner,ink)
    tile(x+1,y+1,5,corner*.7,paper)
    tile(x+2,y+2,3,corner*.48,eye)
  }
  return stamp
}

// Let dense camera links use more footer space in the panorama and story.
// After sharing at 720 px, aim for at least 2.5 pixels per module without
// shrinking the map for short showcase links.
export function qrModuleSize(style,modules) {
  const width=designs[style][3]
  const cells=modules+8
  const normal=Math.floor(237*Math.min(1,width/1320)/cells)
  if (style===3 && modules>=41) return Math.max(normal,Math.min(4,Math.floor(244/cells)))
  if (style!==1) return normal
  const target=modules>=41?7:6
  return Math.max(normal,Math.min(target,Math.floor(455/cells)))
}

export function compose({image,view,credit,terrain,title,style,english,id,qr}) {
  const [,,,W,H]=designs[style]
  const c=document.createElement('canvas')
  c.width=W
  c.height=H
  const ctx=c.getContext('2d',{alpha:false})
  ctx.imageSmoothingQuality='high'
  const tr=(zh,en)=>english?en:zh
  const dark=style!==0 && style!==4
  const paper=['#efe9d6','#092c2c','#102932','#0c302e','#f0ecdf'][style]
  const ink=dark?'#f5efdc':'#0b302d',muted=dark?'#b0cfc4':'#465f58'
  const accent=dark?'#ffd18c':'#aa462e',fine=dark?'#9bdcbd':'#235e52'
  const serif='"Noto Serif CJK SC","Songti SC","STSong",serif'
  const sans='system-ui,"PingFang SC","Microsoft YaHei",sans-serif'
  const position=view.target || view.position
  const degrees=(n,pos,neg)=>Math.abs(n).toFixed(3)+'° '+(n<0?neg:pos)
  const coordinate=degrees(position.latitudeDegrees,'N','S')+'    '+degrees(position.longitudeDegrees,'E','W')
  const heading=tr('朝向','Heading')+'  '+Math.round((view.headingDegrees+360)%360)%360+'°'
  const angle=view.target?tr('倾角','Tilt')+'  '+Math.round(view.tiltDegrees)+'°':
    tr('俯仰','Pitch')+'  '+view.pitchDegrees.toFixed(1)+'°'
  const range=view.target?tr('视距','Range')+'  '+(view.rangeMeters/1000).toFixed(2)+' km':
    tr('视点海拔','Altitude')+'  '+Math.round(position.heightMeters)+' m'
  const pose=[heading,angle,range].join('      /      ')
  const gap=style===3?44:56,footer=H-(style===3?264:310)
  const m=Math.min(1,W/1320)
  const module=qrModuleSize(style,qr.length)
  const side=(qr.length+8)*module
  const x=W-gap-side,y=H-gap-side
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
  function text(str,x,y,size,color=ink,weight=500,max=W-x,align='left',family=sans) {
    ctx.fillStyle=color
    ctx.font=weight+' '+size+'px '+family
    const measured=ctx.measureText(str).width
    if (measured>max) ctx.font=weight+' '+Math.max(22,Math.floor(size*max/measured))+'px '+family
    ctx.textAlign=align
    ctx.textBaseline='alphabetic'
    ctx.fillText(str,x,y,max)
  }
  const headline=(x,y,size,w)=>text(title,x,y,size,ink,720,w,'left',serif)
  function waves(x,y,w,h) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x,y,w,h)
    ctx.clip()
    ctx.strokeStyle=dark?'#2c554f':'#d0ccb7'
    ctx.lineWidth=2
    for (let row=-5;row<29;row++) {
      ctx.beginPath()
      for (let a=0;a<=w;a+=5) {
        const d=h*(row/24+.065*Math.sin(a/96+row*.07)+.073*Math.cos(a/64+row*.1)+.03*Math.sin(a/40))
        ctx.lineTo(x+a,y+d)
      }
      ctx.stroke()
    }
    ctx.restore()
  }
  function map(x,y,w,h) {
    const box=fit(image.width,image.height,x,y,w,h)
    waves(x,y,w,h)
    ctx.drawImage(image,...box)
  }
  rect(0,0,W,H,paper)
  if (style===0) {
    text(tr('山  川  手  记     /     01','LANDSCAPES     /     01'),62,87,33,fine,650)
    text(coordinate,1378,87,33,muted,560,650,'right')
    rect(62,116,1316,3,ink)
    headline(60,245,111,1320)
    map(60,291,1320,1061)
    text(pose,63,1420,38,ink,560,1310)
  } else if (style===1) {
    const height=Math.min(702,y-74)
    const frame=fit(image.width,image.height,610,46,1254,height)
    const left=1864-frame[2],w=left-135
    waves(60,445,w,193)
    text(tr('地  形  全  景     /     02','PANORAMA     /     02'),65,107,33,fine,650)
    headline(60,304,114,w)
    text(coordinate,65,394,36,accent,600,w)
    text(pose,65,734,34,ink,550,w)
    map(left,46,frame[2],height)
  } else if (style===2) {
    text(tr('03   /   取景档案','03   /   FIELD NOTES'),56,79,39,fine,650)
    text(title,1384,79,48,ink,680,850,'right')
    map(118,125,1204,881)
    for(let i=0;i<=30;i++) {
      const len=i%5===0?35:16
      rect(97-len,125+i*29.3,len,3,i%5===0?accent:muted)
      rect(1343,125+i*29.3,len,3,i%5===0?accent:muted)
    }
    text(heading,60,1091,40,ink,600,355)
    text(angle,492,1091,40,ink,600,343)
    text(range,1380,1091,40,ink,600,485,'right')
  } else if (style===3) {
    text(tr('04    /    山 河 一 刻','04    /    A MOMENT'),52,79,31,fine,650)
    text(coordinate,1028,79,31,fine,560,535,'right')
    headline(47,219,114,981)
    map(0,276,1080,1248)
    text(pose,52,1600,34,accent,580,976)
  } else {
    const key=['gpx','cycling','sichuan-drive','ancient-trails','passes'].includes(id)?'route':
      ['attractions','historic-cities','heritage-sites'].includes(id)?'places':id
    const topic=topics[key] || topics.globe
    rect(52,55,90,55,accent)
    text('05',72,95,37,paper,730)
    text(tr('地 貌 图 解','LANDFORMS'),170,98,40,ink,680)
    text(title,1388,95,45,ink,620,880,'right')
    map(52,152,1336,1040)
    text(topic[english?2:0],54,1324,93,ink,720,1330,'left',serif)
    rect(55,1382,7,118,accent)
    const words=english?topic[3].split(/(?<= )/):[...topic[1]]
    let row='',y=1429
    ctx.font='500 39px '+sans
    for(const word of words) {
      if (ctx.measureText(row+word).width>1250) {
        text(row,94,y,39)
        row=''
        y+=63
      }
      row+=word
    }
    text(row,94,y,39)
  }
  rect(gap,footer,(y<=footer+10?x-26:W-gap)-gap,2,muted)
  const stamp=qrStamp(qr,style,module)
  ctx.drawImage(stamp,x-3*module,y-3*module)
  stamp.width=stamp.height=0
  const top=footer+102*m
  ctx.save()
  ctx.translate(gap,top-51*m)
  ctx.scale(1.95*m,1.95*m)
  ctx.strokeStyle=ink
  ctx.lineWidth=2.2
  ctx.stroke(new Path2D('M1 21l15 8 16-8M1 15l15 8 16-8M1 9l15 8 16-8L16 1Z'))
  ctx.restore()
  text('Terra',gap+82*m,top,67*m,ink,690)
  const cue=id?tr('扫码体验案例','Scan to explore'):tr('扫码打开三维地球','Scan to open the globe')
  text(cue+'  ↗',x-28,top,31*m,accent,640,x-gap-390*m,'right')
  text([tr('三维地球','3D Earth'),terrain,credit].filter(Boolean).join('   /   '),gap,top+50*m,28*m,muted,550,x-gap-28)
  if (terrain==='GLO-90') {
    const note=['Terrain produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence',
      'and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA;',
      'all rights reserved.']
    note.forEach((row,i)=>text(row,gap,H-gap-(2-i)*26*m,21*m,muted,450,x-gap-22))
  } else text(coordinate,gap,H-gap,32*m,muted)
  return c
}
