'use strict';
const LARGE_REDUCTIONS={"6,2":{"id":4,"d":["111111111111111X1111111X1XXX11XXXXXXXX1X11X1XXXXXXXXXXXXXXX111XX","1XXX11XX11XXX1111XXXXX11111X111XXX1XX1111111XXX1111XXXXX111XXXXX","111X11X1X1XX111111XX1111X11XXX1XX11X11X1XXXX111XXXXXX111XXXXX1XX","1111X11XXXXX11XX1X1XX1XX111111111XXX1XX11XXX1XX1XX1XX11X11X1XXX1","X1X111X11XXX1XX111X1XX1XXXXX1X1X11XXX1X1111XXX1XX1XX111X11X11X11","11111XXX11X1XXX111111XXXX1X1111XX11XXX1XXX1X11X11XX1X1XX1XXXXX11"],"t":["X21X2111XXX222111X211XXXX21X21X21X21X21X21X2111111XXX222222X2221","XX2221X21X21X21X111X21X211XXX22211111122X21X2222221XXXXXXXX21X21"]},"11,0":{"id":6,"d":["XXXX11X11XX11X1XX1X1X11XX11XX1XX1111X11X1X1XX1XX11X1111XXX1111111X1XXXXXXX111XXXX1XX11X11X1X1XX1XXXX11X11XX11XX1X1X11X1XX11XX1XX1111","XX11XXX1X1X1X1XX11X11XXX1X11XX11111XXXX11X111X1X1X1X11X11X1X111X11XX1XXX1X1XX1XX1X1X1X1XXX1XX1111XXXXX11XX1X111XX1XX11X1X1X1X111XX11","X1XXXX11X1XX1X111X1XX1XX11X11XX11X11X1X1X1X1X1X1X11X11XX1111X111X1X1XXX1XXXX11XX1XX1X1X1X1X1X1X1XX1XX11XX1XX11X11X1XXX1X11X1XX1111X1","XX1X1X1XXX1X11X1X11XXX11XX11X111XX111X1XXXX111X11X11X1X1X1111XX111XXX11XXXX1X1X1XX1XX1XXX1111X1XXX11XXX1XX11XX111XX1X1XX1X111X1X1X11","X1X1X1XX1X1XXXX111XX1X11X1X11X1X11X11XXX11XX111XX1111X1X11XX11X111XXX1XX11XX1X1XXXX11XXX11XX111XX1XX1X1XX1X1XX1X11XXX1111X1X11X1X1X1","1XXXX11XXX11X11X1XXX11X11X1X11X1X1X1XX11X11X1X11X1X1X111X1X1X11X11XX1XX1X1X1XXX1X1X1XX1X1XX1XX11X1X1X1XX1X1XX1XX111X1XX1XX111XX1111X","1XX11XXX11XXX111XX11XXX111XX111XX11X11XXX111XX111XX11X111XX11X11X1X1XX1XX11XXX1XX11XXX11XXX111XX1XX11XXX11XXX111XX11XXX111XX111XX11X","111XXXXX11111XXXXX11111XXXXX11111XXX11111XXXXX11111XXX11111XXX111X1XXX111XXXXX111XXXXX11111XXXXX111XXXXX11111XXXXX11111XXXXX11111XXX","11111111XXXXXXXXXX1111111111XXXXXXXX1111111111XXXXXXXX11111111XXXX1111XXXXXXXX11111111XXXXXXXXXX11111111XXXXXXXXXX1111111111XXXXXXXX","111111111111111111XXXXXXXXXXXXXXXXXX111111111111111111XXXXXXXXXXXX111111111111XXXXXXXXXXXXXXXXXX111111111111111111XXXXXXXXXXXXXXXXXX","111111111111111111111111111111111111XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX111111111111111111111111111111XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"],"t":[]}};
const RED={
 '0,4':{d:[],t:['111XXX222','1X21X21X2','1X2X2121X','1X221XX21']},
 '7,0':{d:['11XXXX11XX11XX11','11XXXX1111XX11XX','11XX11XXXX1111XX','11XX11XX11XXXX11','1X1XX1X11X1X1X1X','1X1X1X1XX1X11X1X','1X1X1X1X1X1XX1X1'],t:[]},
 '3,3':{d:['111XXXXXX111XXX111111XXX','111111XXXXXXXXXXXX111111','111111XXXXXX111111XXXXXX'],t:['1X21X21X21X21X21X21X21X2','1X21X21X21X2X2121XX2121X','1X21X21X21X221XX2121XX21']},
 '0,8':{d:[],t:['1','1','2','1'].map((_,i)=>['11X21X2X2','1X122X12X','2111XXX22','1X2121XX2'][i].split('').map(v=>v.repeat(9)).join('')).concat(['11X21X2X2','12X1X122X','X111222XX','121XX21X2'].map(x=>x.repeat(9)))},
 ...LARGE_REDUCTIONS
};
function auditSports(create,games){
 const stats={LAQU:{cases:0,passed:0,failed:0},QGOL:{cases:0,passed:0,failed:0}},failures=[];
 const clone=x=>JSON.parse(JSON.stringify(x)),cent=x=>Math.round(Number(x)*100),sum=a=>a.reduce((x,y)=>x+y,0);
 const product=sets=>sets.reduce((a,s)=>a.flatMap(x=>[...s].map(v=>[...x,v])),[[]]);
 const size={ '0,4':9,'7,0':16,'3,3':24,'6,2':64,'0,8':81,'11,0':132 };
 const opposite=x=>[...'1X2'].find(y=>y!==x),otherGoal=x=>[...'012M'].find(y=>y!==x);
 const scores=[...'012M'].flatMap(a=>[...'012M'].map(b=>a+b));
 const changeScore=x=>scores.find(y=>y!==x);
 const common=(game,d)=>({game,drawDate:d.draw.date,drawCount:1,subscription:0,amountCents:null,complements:{},evidence:{},jornada:d.draw.jornada,season:d.draw.temporada});
 function expandQ(r){
  if(r.modality==='reduced'){
   const col=r.columns[0],d=r.marked.filter(n=>col[n-1].length===2).sort((a,b)=>a-b),t=r.marked.filter(n=>col[n-1].length===3).sort((a,b)=>a-b),key=d.length+','+t.length,tab=RED[key],result=[];
   if(!tab||[...tab.d,...tab.t].some(s=>s.length!==size[key]))throw Error('reference table '+key);
   for(let j=0;j<size[key];j++){
    const c=col.slice();d.forEach((n,i)=>{c[n-1]=[...'1X2'].filter(v=>col[n-1].includes(v))[tab.d[i][j]==='1'?0:1];});t.forEach((n,i)=>{c[n-1]=tab.t[i][j];});result.push(...product(c));
   }return result;
  }
  const expanded=r.columns.flatMap(product);
  if(r.modality!=='conditioned')return expanded;
  return expanded.filter(c=>{const x=r.marked.filter(n=>c[n-1]==='X').length,d=r.marked.filter(n=>c[n-1]==='2').length;return [['V',x+d],['X',x],['D',d]].every(([k,n])=>!r.conditions[k]?.length||r.conditions[k].includes(n));});
 }
 function expectedQ(r,d){
  const w=d.result.quiniela_signs,pleno=d.result.pleno_15,table=d.prizes.filter(p=>p.product==='LAQU'),cols=expandQ(r),picks=product(r.pleno),counts=Array(6).fill(0);
  for(const c of cols)for(const p of picks){const h=c.filter((x,i)=>x===w[i]).length;if(h>=10)counts[15-h]++;if(h===14&&p.join('')===pleno)counts[0]++;}
  const e=d.prizes.find(p=>p.product==='ELIGE8'),eRows=r.elige===null?[]:product(r.elige.map(n=>r.columns[0][n-1])),target=e?Number(e.category_label.trim()[0]):null;
  const eHits=eRows.map(c=>c.filter((x,i)=>x===w[r.elige[i]-1]).length),eCount=eHits.filter(n=>n===target&&target>0).length;
  return {count:cols.length*picks.length,eCount:eRows.length,cost:cols.length*picks.length*75+eRows.length*50,cents:sum(counts.map((n,i)=>n*cent(table[i].amount_eur)))+(eCount?eCount*cent(e.amount_eur):0),counts,eAwardCount:eCount,partial:eHits.some(h=>h>target)};
 }
 function expectedG(r,d){
  const w=d.result.quinigol_scores,table=d.prizes.filter(p=>p.product==='QGOL'),cols=r.columns.flatMap(product),counts=Array(5).fill(0);
  for(const c of cols){const h=c.filter((x,i)=>x===w[i]).length;if(h>=2)counts[6-h]++;}
  return {count:cols.length,cost:cols.length*100,cents:sum(counts.map((n,i)=>n*cent(table[i].amount_eur))),counts};
 }
 const check=(code,kind,r,d,history=games,forcePending=false)=>{
  const st=stats[code];st.cases++;
  const e=create({games:history}),v=e.validate(r),cost=e.price(r),actual=e.check(r),ex=code==='LAQU'?expectedQ(r,d):expectedG(r,d);
  const pending=forcePending||ex.partial;
  const main=actual.components?.filter(c=>!c.label.startsWith('Elige8'))||[];
  const actualCount=main.reduce((n,c)=>n+(c.count||0),0),expectedCount=sum(ex.counts);
  const extra=actual.components?.find(c=>c.label.startsWith('Elige8'));
  const ok=v.ready&&v.count===ex.count&&cost.cents===ex.cost&&
   (pending?actual.state==='pending'&&actual.prize==null:
    ['won','lost','matched_unpaid'].includes(actual.state)&&cent(actual.prize)===ex.cents&&actualCount===expectedCount&&(extra?.count||0)===(ex.eAwardCount||0)&&
    (ex.cents>0?actual.state==='won':actual.state!=='won'));
  if(ok)st.passed++;else{st.failed++;failures.push({code,kind,date:r.drawDate,expected:ex,actual:actual.state,prize:actual.prize,components:actual.components,count:v.count,cost:cost.cents,message:actual.message});}
 };
 const invalid=(code,kind,r)=>{const st=stats[code];st.cases++;const e=create({games});if(!e.validate(r).ready&&e.check(r).state==='pending')st.passed++;else{st.failed++;failures.push({code,kind,validation:e.validate(r)});}};
 for(const d of Object.values(games.LAQU).filter(d=>!d.issues.length)){
  const w=d.result.quiniela_signs,p=[...d.result.pleno_15],q={...common('quiniela',d),modality:'several',pleno:p,elige:null,marked:[],conditions:{}},loser=w.map(opposite);
  for(let h=0;h<=14;h++){
   const col=w.map((v,i)=>i<h?v:opposite(v));
   for(const pleno of [p,[otherGoal(p[0]),p[1]],[p[0]+otherGoal(p[0]),p[1]+otherGoal(p[1])]]){
    check('LAQU','simple hits '+h,{...q,columns:[col,loser],pleno},d);
   }
  }
  const multi=w.map((v,i)=>i<4?'1X2':i<7?v+opposite(v):v);
  for(const pleno of [p,[p[0]+otherGoal(p[0]),p[1]+otherGoal(p[1])],['012M','012M']]){
   for(const elige of [null,[1,2,3,4,5,6,7,8],[7,8,9,10,11,12,13,14]])check('LAQU','direct multiple',{...q,modality:'multiple',columns:[multi],pleno,elige},d);
  }
  // All six reductions, nonconsecutive marks, double substitutions and
  // extra non-reduced matches; compare explicit columns to optimized engine.
  for(const key of Object.keys(RED)){
   const [nd,nt]=key.split(',').map(Number),marked=Array.from({length:nd+nt},(_,i)=>i+1).reverse();
   for(let variant=0;variant<3;variant++){
    const order=Array.from({length:14},(_,i)=>(i+variant*3)%14+1),ds=order.slice(0,nd),ts=order.slice(nd,nd+nt),marks=[...ds,...ts].reverse();
    const col=w.map((v,i)=>ds.includes(i+1)?['1X','12','X2'][(i+variant)%3]:ts.includes(i+1)?'1X2':v);
    if(variant>0&&order[nd+nt]!=null)col[order[nd+nt]-1]='1X2';
    check('LAQU','reduction '+key+' variant '+variant,{...q,modality:'reduced',columns:[col],marked:marks,pleno:variant===2?[p[0]+otherGoal(p[0]),p[1]]:p},d);
   }
  }
  const marked=[1,2,3,4,5],col=w.map((v,i)=>i<5?'1X2':i===6?v+opposite(v):v);
  for(const conditions of [{V:[1,3]},{X:[0,2]},{D:[1,2]},{V:[2,3],X:[1]},{V:[2,4],D:[1,2]},{X:[1,2],D:[0,1]},{V:[2,3],X:[1,2],D:[1,2]}]){
   check('LAQU','conditioned '+JSON.stringify(conditions),{...q,modality:'conditioned',columns:[col],marked,conditions,pleno:[p[0]+otherGoal(p[0]),p[1]]},d);
  }
  const base={...q,columns:[w,loser],elige:[1,2,3,4,5,6,7,8]};
  check('LAQU','Elige8 first block',base,d);check('LAQU','Elige8 not second block',{...base,columns:[loser,w]},d);
  for(const field of ['jornada','season'])check('LAQU','wrong '+field,{...base,[field]:field==='jornada'?'999':'2025-2026'},d,games,true);
  for(const mutate of [x=>x.prizes.pop(),x=>x.issues.push('incomplete'),x=>x.draw.date='2000-01-01',x=>x.prizes.find(p=>p.product==='ELIGE8').category_label='unknown']){
   const g=clone(games);mutate(g.LAQU[d.draw.date]);check('LAQU','damaged archive',base,d,g,true);
  }
  invalid('LAQU','invalid selected matches',{...base,elige:[1,1,2,3,4,5,6,7]});
  invalid('LAQU','Elige8 on reduction',{...q,modality:'reduced',columns:[multi],marked:[1,2,3,4],elige:base.elige});
 }
 // Synthetic settlement with a lower published Elige8 winning category.
 // 7 correct out of 8: multiple bets can yield several paid columns.
 const actual=Object.values(games.LAQU)[0],w=actual.result.quiniela_signs,p=[...actual.result.pleno_15],g=clone(games),d=g.LAQU[actual.draw.date],e=d.prizes.find(p=>p.product==='ELIGE8');
 e.category_label='7 Acertados 8';e.amount_eur='100';e.winners='10';
 const elige=[1,2,3,4,5,6,7,8],loser=w.map(opposite),q={...common('quiniela',d),modality:'several',pleno:p,elige,marked:[],conditions:{}};
 check('LAQU','synthetic lower Elige8 category',{...q,columns:[w.map((v,i)=>i===0?opposite(v):v),loser]},d,g);
 check('LAQU','synthetic above published Elige8 category',{...q,columns:[w,loser]},d,g,true);
 const col=w.map((v,i)=>i===0?[...'1X2'].filter(x=>x!==v).join(''):i===8?v+opposite(v):v);
 check('LAQU','synthetic lower category two winning Elige8 combinations',{...q,modality:'multiple',columns:[col],pleno:[p[0]+otherGoal(p[0]),p[1]]},d,g);
 for(const d of Object.values(games.QGOL).filter(d=>!d.issues.length)){
  const w=d.result.quinigol_scores,q={...common('quinigol',d),modality:'simple'};
  for(let h=0;h<=6;h++){
   const col=w.map((x,i)=>[i<h?x:changeScore(x)]);
   check('QGOL','simple hits '+h,{...q,columns:[col]},d);
   check('QGOL','six columns hits '+h,{...q,columns:Array.from({length:6},(_,i)=>i%2?col:w.map(x=>[changeScore(x)]))},d);
  }
  for(const n of [2,3,4,6,8,9,12,16]){
   const axes=[...[...'012M']].flatMap(a=>[...'012M'].map(b=>a+b));
   const shape={2:[1,2],3:[1,3],4:[2,2],6:[2,3],8:[2,4],9:[3,3],12:[3,4],16:[4,4]}[n];
   const row=w.map((x,i)=>i<3?[x[0],...[...'012M'].filter(y=>y!==x[0])].slice(0,shape[0]).flatMap(a=>[x[1],...[...'012M'].filter(y=>y!==x[1])].slice(0,shape[1]).map(b=>a+b)):[x]);
   check('QGOL','teams '+n,{...q,modality:'teams',columns:[row]},d);
   const exact=w.map((x,i)=>i<3?[x,...scores.filter(y=>y!==x).slice(0,n-1)]:[x]);
   check('QGOL','scores '+n,{...q,modality:'scores',columns:[exact]},d);
  }
  const base={...q,columns:[w.map(x=>[x])]};
  for(const field of ['jornada','season'])check('QGOL','wrong '+field,{...base,[field]:field==='jornada'?'999':'2025-2026'},d,games,true);
  for(const mutate of [x=>x.prizes.pop(),x=>x.issues.push('incomplete'),x=>x.result.quinigol_scores[0]='99']){
   const h=clone(games);mutate(h.QGOL[d.draw.date]);check('QGOL','damaged archive',base,d,h,true);
  }
  invalid('QGOL','nonrectangular teams',{...q,modality:'teams',columns:[w.map((x,i)=>i===0?['00','11']:[x])]});
 }
 return {stats,failures};
}
if(typeof module==='object'&&module.exports)module.exports={auditSports};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games;
 const result=auditSports(require('../integration/prize-engine.js').createPrizeEngine,games);
 console.log(JSON.stringify(result,null,2));if(result.failures.length)process.exitCode=1;
}
