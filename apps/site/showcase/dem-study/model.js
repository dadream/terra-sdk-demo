'use strict'

;(function(){
  function check(ok,key) {
    if (!ok) throw Error('Invalid DEM comparison: '+key)
  }
  const difference=(h,k)=>h==null||k==null ? null : Math.round((h-k)*100)/100

  function load(data) {
    check(data?.schema==='terra.shanhai-profiles.v1' && data.sourceCRS==='EPSG:4490','schema')
    for (const key of ['glo90','srtm']) {
      const source=data[key]
      check(/^globe-[0-9a-f]{16}$/.test(source?.dataset) &&
        Number.isFinite(source.spacing) && source.spacing>0,key)
    }
    check(data.glo90.dataset!==data.srtm.dataset && data.requestedSpacing===90,'sources')
    check(Array.isArray(data.rows) && data.rows.length===69,'length')
    const samples=data.rows.map((row,i)=>{
      check(Array.isArray(row) && row.length===5,'row '+i)
      const [s,x,y,h,k]=row
      check([x,y,s].every(Number.isFinite) && x>119.72 && x<119.81 && y>39.96 && y<40.06 &&
        [h,k].every(z=>z===null || Number.isFinite(z) && z>=-100 && z<1500),'value '+i)
      if (i===0) check(s===0,'start')
      else {
        const [prev,a,b]=data.rows[i-1]
        const meters=111195*Math.hypot((x-a)*Math.cos((y+b)*Math.PI/360),y-b)
        check(Math.abs(meters-(s-prev))<.05 && Math.abs(meters-150)<3,'spacing '+i)
      }
      return {center:[x,y],s,h,k,delta:difference(h,k)}
    })
    const points=[
      ['mountain',0,'角山','Mount Jiao'],['town',29,'天下第一关','First Pass'],['sea',68,'老龙头','Laolongtou']
    ].map(([group,sample,label,en])=>({id:group,group,sample,label,en,center:samples[sample].center}))
    return {samples,points,srtm:data.srtm,glo90:data.glo90,requestedSpacing:data.requestedSpacing}
  }

  // Only pairs measured at the same location contribute to the comparison.
  function summary(samples,start,end) {
    let count=0,total=0,peak=null,minimum=null,maximum=null
    for (let i=start;i<=end;i++) {
      const {delta}=samples[i]
      if (delta==null) continue
      count++
      total+=Math.abs(delta)
      if (peak==null || Math.abs(delta)>Math.abs(samples[peak].delta)) peak=i
      if (minimum==null || delta<samples[minimum].delta) minimum=i
      if (maximum==null || delta>samples[maximum].delta) maximum=i
    }
    return {count,mean:count?total/count:null,peak,minimum,maximum}
  }

  function paths(samples,start,end,key,x,y) {
    const runs=[]
    let run=null
    for (let i=start;i<=end;i++) {
      const value=samples[i][key]
      if (value===null) {run=null;continue}
      if (!run) runs.push(run=[])
      run.push([x(i),y(value)])
    }
    return runs
  }
  const model={load,summary,paths}
  if (typeof module!=='undefined') module.exports=model
  else window.DemComparison=model
})()
