'use strict';
// Reference expansion via hit-count distributions, independent of engine enumeration.
// All receipts are synthetic; official amounts come exclusively from the local archive.
function auditAdvanced(create,games){
 const stats={},failures=[];
 const cent=n=>Math.round(Number(n)*100),sum=a=>a.reduce((x,y)=>x+y,0);
 const choose=(n,k)=>{if(k<0||k>n||n<0)return 0;let v=1;for(let i=1;i<=k;i++)v=v*(n-i+1)/i;return Math.round(v);};
 const clone=x=>JSON.parse(JSON.stringify(x));
 const sel=(main,extra=[])=>({main,extra});
 const names={EMIL:'euromillones',BONO:'bonoloto',LAPR:'primitiva',ELGR:'gordo',EDMS:'eurodreams'};
 const limits={EMIL:50,BONO:49,LAPR:49,ELGR:54,EDMS:40},units={EMIL:250,BONO:50,LAPR:100,ELGR:150,EDMS:250};
 const ordinary={EMIL:5,BONO:6,LAPR:6,ELGR:5,EDMS:6};
 const miss=(w,max,excluded=[])=>Array.from({length:max},(_,i)=>i+1).filter(n=>!w.includes(n)&&!excluded.includes(n));
 const pick=(w,max,k,h,comp=null)=>[...w.slice(0,h),...(comp!=null?[comp]:[]),...miss(w,max,comp==null?[]:[comp]).slice(0,k-h-(comp==null?0:1))].sort((a,b)=>a-b);
 const emilCats=[[5,2],[5,1],[5,0],[4,2],[4,1],[3,2],[4,0],[2,2],[3,1],[3,0],[1,2],[2,1],[2,0]];
 function breakdown(code,d,r){
  const w=d.result,rows=d.prizes.filter(p=>p.product===code),out={cash:0,periodic:{}};
  const add=(cat,n)=>{
   if(!cat||!n)return;const p=rows[cat-1],v=cent(p.amount_eur);
   if(code==='EDMS'&&cat<=2&&Number(p.winners_europe)>0&&Number(p.winners_europe)<=(cat===1?3:12)){
    const months=cat===1?360:60;out.periodic[months]=(out.periodic[months]||0)+v*n/months;
   }else out.cash+=v*n;
  };
  for(const s of r.selections){
   const n=s.main.length,h=s.main.filter(x=>w.numbers.includes(x)).length,target=ordinary[code],banker=n===5&&target===6&&r.modality==='multiple';
   const hasC=Number(['BONO','LAPR'].includes(code)&&s.main.includes(w.complementary));
   const extras=code==='EMIL'?s.extra.filter(x=>w.stars.includes(x)).length:0;
   // For 5-number bankers, exactly one external number completes each bet.
   const dist=[];
   if(banker){
    for(let i=0;i<2;i++)for(let j=0;j<2;j++){
     if(i+j>1)continue;
     const cAvail=['BONO','LAPR'].includes(code)?1-hasC:0;
     const k=choose(6-h,i)*choose(cAvail,j)*choose(limits[code]-n-(6-h)-cAvail,1-i-j);
     if(k)dist.push([h+i,hasC+j,k]);
    }
   }else for(let i=0;i<=target;i++)for(let j=0;j<=1;j++){
    const k=choose(h,i)*choose(hasC,j)*choose(n-h-hasC,target-i-j);
    if(k)dist.push([i,j,k]);
   }
   for(const [hits,c,nRows] of dist){
    if(code==='EMIL'){
     for(let e=0;e<=2;e++){const nExtra=choose(extras,e)*choose(s.extra.length-extras,2-e);add(emilCats.findIndex(([a,b])=>a===hits&&b===e)+1,nRows*nExtra);}
    }else if(code==='BONO'||code==='LAPR'){
     const refund=r.complements.reintegro===w.reintegro,bono=code==='BONO';
     const cat=bono?(hits===6?1:hits===5?(c?2:3):hits===4?4:hits===3?5:0):(hits===6?(refund?1:2):hits===5?(c?3:4):hits===4?5:hits===3?6:0);
     add(cat,nRows);if(!bono&&cat===1)add(2,nRows);if(refund)add(bono?6:7,nRows);
    }else if(code==='ELGR'){
     const match=s.extra[0]===w.key_number;add(hits>=2?(5-hits)*2+(match?1:2):0,nRows);if(match)add(9,nRows);
    }else add(hits===6?(s.extra[0]===w.dream?1:2):hits>=2?8-hits:0,nRows);
   }
  }
  if(code==='EMIL'&&(Array.isArray(r.complements.elMillon)?r.complements.elMillon:[r.complements.elMillon]).includes(w.millon.combinacion))out.cash+=cent(d.prizes.find(p=>p.product==='EL_MILLON').amount_eur);
  if(code==='LAPR'&&r.complements.joker!==null){
   const a=r.complements.joker,b=String(w.joker.combinacion).padStart(7,'0'),table=[0,100,500,5000,30000,100000,1000000,100000000];let p=0,q=0;
   while(p<7&&a[p]===b[p])p++;
   if(p!==7)while(q<7-p&&a[6-q]===b[6-q])q++;
   const top=Math.max(p,q),row=d.prizes.find(x=>x.product==='JOKER'&&Number(x.category_code)===8-top);
   if(top&&cent(row?.amount_eur)>0)out.cash+=table[p]+table[q];
  }
  return out;
 }
 const current=create({games});
 const compare=(code,kind,r,dates,count,history=games,missing=false)=>{
  const st=stats[code]??={cases:0,passed:0,failed:0};st.cases++;
  const e=history===games?current:create({games:history}),v=e.validate(r),cost=e.price(r),actual=e.check(r);
  const expectedCost=dates.length*(count*units[code]+(code==='LAPR'&&r.complements.joker!==null?100:0));
  const expected={cash:0,periodic:{}};
  if(!missing)for(const date of dates){const p=breakdown(code,history[code][date],r);expected.cash+=p.cash;for(const [m,c] of Object.entries(p.periodic))expected.periodic[m]=(expected.periodic[m]||0)+c;}
  const periodic={};for(const p of actual.periodic||[])periodic[p.months]=(periodic[p.months]||0)+cent(p.monthly);
  const actualCount=v.combinationCount??v.count;
  const ok=v.ready&&actualCount===count&&JSON.stringify(e.dates(r))===JSON.stringify(dates)&&cost.cents===expectedCost&&
   (missing?actual.state==='pending'&&actual.prize==null:
    ['won','lost','matched_unpaid'].includes(actual.state)&&cent(actual.prize)===expected.cash&&JSON.stringify(periodic)===JSON.stringify(expected.periodic)&&
    (expected.cash>0||Object.keys(expected.periodic).length?actual.state==='won':actual.state!=='won'));
  if(ok){st.passed++;return;}
  st.failed++;failures.push({code,kind,date:r.drawDate,count,actualCount,dates,actualDates:e.dates(r),cost:cost.cents,expectedCost,state:actual.state,expected,actualCash:actual.prize,actualPeriodic:periodic,message:actual.days?.find(d=>d.state==='pending')?.message||actual.message,validation:v.ready?undefined:v});
 };
 const make=(code,d,selections,modality,count,complements,drawCount=1,subscription=0)=>{
  const r={game:names[code],drawDate:d.draw.date,drawCount,subscription,modality,selections,complements,amountCents:null,evidence:{}};
  if(['LAPR','ELGR','EDMS'].includes(code))r.combinationCount=count;
  if(code==='BONO'&&modality==='multiple')r.multipleSize=selections[0].main.length;
  if(['EMIL','BONO'].includes(code))r.evidence=Object.fromEntries(['game','drawDate','modality','selections',code==='EMIL'?'complements.elMillon':'complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
  return r;
 };
 for(const code of Object.keys(names)){
  const all=Object.values(games[code]).filter(d=>!d.issues.length);
  const first=all[0],last=all.at(-1),selected=first===last?[first]:[first,last];
  for(const d of selected){
   const w=d.result,max=limits[code],size=ordinary[code],wrong=(w.reintegro+1)%10;
   if(code==='EMIL'){
    for(let n=5;n<=10;n++)for(let s=2;s<=5;s++){
     if(n===5&&s===2)continue;
     const count=choose(n,5)*choose(s,2),codes=Array.from({length:count},(_,i)=>'ZZZ'+String(10000+i));
     for(const winning of [false,true]){
      const extras=[...w.stars,...miss(w.stars,12).slice(0,s-2)],main=[...w.numbers,...miss(w.numbers,max).slice(0,n-5)].sort((a,b)=>a-b);
      const c=codes.slice();if(winning)c[c.length-1]=w.millon.combinacion;
      compare(code,'multiple '+n+'+'+s+' Millón '+winning,make(code,d,[sel(main,extras)],'multiple',count,{elMillon:c}),[d.draw.date],count);
     }
    }
   }else{
    const sizes=code==='EDMS'?[5,7,8,9,10]:code==='ELGR'?[6,7,8,9,10,11]:[5,7,8,9,10,11];
    for(const n of sizes)for(const h of [Math.min(size,n),Math.min(3,n),0])for(const extraHit of [false,true]){
     const count=n===5&&size===6?max-5:choose(n,size),comp=['BONO','LAPR'].includes(code)&&h<n&&extraHit?w.complementary:null;
     const main=pick(w.numbers,max,n,h,comp),extra=code==='ELGR'?[extraHit?w.key_number:(w.key_number+1)%10]:code==='EDMS'?[extraHit?w.dream:w.dream%5+1]:[];
     const complements=code==='BONO'?{reintegro:extraHit?w.reintegro:wrong}:code==='LAPR'?{reintegro:extraHit?w.reintegro:wrong,joker:extraHit?String(w.joker.combinacion).padStart(7,'0'):null}:{};
     compare(code,'multiple '+n+' hits '+h+' extra '+extraHit,make(code,d,[sel(main,extra)],'multiple',count,complements),[d.draw.date],count);
    }
   }
  }
 }
 // Independently specified schedules, including the 2026/27 year boundary.
 const passes=[
  ['LAPR',['2026-11-09','2026-11-12','2026-11-14'],1],
  ['LAPR',['2026-11-12','2026-11-14','2026-11-16','2026-11-19','2026-11-21'],2],
  ['LAPR',['2026-12-31','2027-01-02','2027-01-04','2027-01-07','2027-01-09'],2],
  ['ELGR',['2026-11-08','2026-11-15'],2],
  ['ELGR',['2026-12-27','2027-01-03'],2],
  ['EDMS',['2026-11-09','2026-11-12'],1],
  ['EDMS',['2026-11-09','2026-11-12','2026-11-16','2026-11-19'],2],
  ['EDMS',['2026-12-31','2027-01-04','2027-01-07'],2]
 ];
 for(const [code,dates,subscription] of passes){
  const d=Object.values(games[code])[0],w=d.result,size=ordinary[code],max=limits[code];
  // For future dates use no invented published result. Synthetic shifted draws
  // are separately used only to exercise a complete cross-year pass.
  const g=clone(games);
  for(const [i,date] of dates.entries())if(!g[code][date]){
   const source=Object.values(games[code])[i%Object.values(games[code]).length];g[code][date]={...clone(source),draw:{...source.draw,date}};
  }
  const first=g[code][dates[0]],v=first.result;
  for(const multiple of [false,true]){
   const main=multiple?[...v.numbers,miss(v.numbers,max)[0]]:v.numbers,extra=code==='ELGR'?[v.key_number]:code==='EDMS'?[v.dream]:[],count=multiple?choose(size+1,size):1;
   const complements=code==='LAPR'?{reintegro:v.reintegro,joker:String(v.joker.combinacion).padStart(7,'0')}:{};
   const r=make(code,first,[sel(main,extra)],multiple?'multiple':'simple',count,complements,dates.length,subscription);
   compare(code,'pass '+dates.join('/')+' multiple '+multiple,r,dates,count,g);
   const missing=clone(g);delete missing[code][dates.at(-1)];
   compare(code,'pass missing final '+dates.join('/')+' multiple '+multiple,r,dates,count,missing,true);
  }
 }
 return {stats,failures};
}
if(typeof module==='object'&&module.exports)module.exports={auditAdvanced};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
 const result=auditAdvanced(require('../integration/prize-engine.js').createPrizeEngine,games);
 console.log(JSON.stringify(result,null,2));
 if(result.failures.length)process.exitCode=1;
}
