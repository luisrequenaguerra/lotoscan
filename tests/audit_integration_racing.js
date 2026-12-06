'use strict';
// Reference evaluation of all archived horse-racing draws, using separately
// frozen participant/withdrawal lists from the existing documented archive.
// No live requests. Synthetic receipts, not proof of actual bets.
const RACES={
 '2026-11-08':[[[1,2,3,4,5,6,7,8,9],[]],[[1,2,3,4,5,6,7,8,9,10,11,12],[]],[[1,2,3,4,5,6,7,8,9,10,11,12,13],[]],[[1,2,3,4,5,6,7,8,9,10,11,12],[]],[[1,3,4,5,6,7,8,9,10,11,12,13],[2]]],
 '2026-11-12':[[[1,2,3,4,5,6,7,8,9,10,11],[]],[[1,2,3,4,5,6,8,9,10,11,12,13,14,15,16],[7]],[[1,2,3,4,5,6,7,8,9,10,11,12,13],[]],[[1,2,4,5,6,7,8,9,10],[3]],[[1,2,3,4,5,6,7,8,9,10,11,12],[]]],
 '2026-11-15':[[[1,2,3,4,6,7],[5]],[[1,2,3,4,5,6],[]],[[1,3,4,5,6,7,8,9,10,11,12,13,14,15],[2]],[[1,2,3,5,6,7,8,9,10,11,12],[4]],[[1,2,3,4,5,6,7,8,9],[]]],
 '2026-11-22':[[[2,3,4,5,6,7,8,9],[1]],[[1,2,3,4,5,6,7,8,9,10],[]],[[1,2,3,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20],[5]],[[1,2,3,4,5,6,7,8,9,10,11,12],[]],[[1,2,3,4,5,6,7,8,9,10,11],[]]],
 '2026-11-29':[[[1,2,3,4,5],[]],[[1,2,3,4,5,6,7,8,9,11],[10]],[[1,2,3,4,5,6,7,8,9],[]],[[1,3,4,5,6,7,8,9,10,11,12],[2]],[[1,2,3,4,5,6,7,8,9],[]]]
};
function auditRacing(create,games,hipica){
 const stats={LOTU:{cases:0,passed:0,failed:0},QUPL:{cases:0,passed:0,failed:0}},failures=[];
 const clone=x=>JSON.parse(JSON.stringify(x)),cent=x=>Math.round(Number(x)*100),sum=a=>a.reduce((x,y)=>x+y,0);
 const range=n=>Array.from({length:n},(_,i)=>i+1);
 const product=sets=>sets.reduce((a,s)=>a.flatMap(x=>s.map(v=>[...x,v])),[[]]);
 const choose=(a,n)=>a.reduce((all,x)=>[...all,...all.filter(b=>b.length<n).map(b=>[...b,x])],[[]]).filter(b=>b.length===n);
 const C=(n,k)=>{let v=1;for(let i=1;i<=k;i++)v=v*(n-i+1)/i;return Math.round(v);};
 const substitute=(n,active,exclude=null)=>{const a=active.filter(x=>x!==exclude).sort((a,b)=>a-b);return a.filter(x=>x<=n).at(-1)??a.at(-1);};
 const pick=(w,n,h)=>[...w.slice(0,h),...range(31).filter(x=>!w.includes(x)).slice(0,n-h)].sort((a,b)=>a-b);
 const base=(game,d)=>({game,drawDate:d.draw.date,drawCount:1,subscription:0,amountCents:null,complements:{},evidence:{}});
 const mkL=(d,rows,refund,modality)=>({...base('lototurf',d),modality,selections:rows,combinationCount:sum(rows.map(s=>C(s.main.length,6)*s.extra.length)),complements:{reintegro:refund}});
 const mkQ=(d,picks)=>({...base('quintuple',d),modality:picks.some(x=>x.length>1)?'multiple':'simple',picks});
 const e=create({games,hipica});
 function refL(r,d,doc){
  const w=d.result,table=d.prizes.filter(p=>p.product==='LOTU'),counts=Array(7).fill(0);
  let count=0,uncertain=0;
  for(const s of r.selections)for(const nums of choose(s.main,6))for(const h of s.extra){
   count++;
   const hits=nums.filter(n=>w.numbers.includes(n)).length;
   if(hits<3)continue;
   if(!doc&&h!==w.complementary){uncertain++;continue;}
   const correct=(doc?substitute(h,doc[3][0]):h)===w.complementary;
   const cat=hits===6?(correct?1:2):hits===5?(correct?3:4):hits===4?(correct?5:6):hits===3&&correct?7:0;
   if(cat)counts[cat-1]++;
  }
  const refund=r.complements.reintegro===w.reintegro?count*100:0;
  return {count,counts,refund,cents:sum(counts.map((n,i)=>n*cent(table[i].amount_eur)))+refund,pending:uncertain>0,uncertain};
 }
 function refQ(r,d,doc){
  const w=d.result,table=d.prizes.filter(p=>p.product==='QUPL'),counts=Array(4).fill(0);
  const expanded=product(r.picks).filter(p=>p[4]!==p[5]);let pending=false,invalid=false;
  for(const p of expanded){
   let a=p.slice();
   if(doc){
    if(p.some((n,i)=>!doc[Math.min(i,4)].flat().includes(n))){invalid=true;continue;}
    a=p.slice(0,4).map((n,i)=>substitute(n,doc[i][0]));
    const active=doc[4][0],first=active.includes(p[4])?p[4]:substitute(p[4],active,p[5]);
    const second=active.includes(p[5])&&p[5]!==first?p[5]:substitute(p[5],active,first);
    a.push(first,second);
   }else if(p.some((n,i)=>n!==(i===5?w.second_fifth_race:w.races[i]))){pending=true;continue;}
   const h=a.slice(0,5).filter((n,i)=>n===w.races[i]).length,s=a[5]===w.second_fifth_race;
   const cat=h===5?(s?1:2):h===4?(s?3:4):0;
   if(cat)counts[cat-1]++;
  }
  const special=counts[0]>0&&cent(table[0].amount_eur)>0;
  return {count:expanded.length,counts,cents:sum(counts.map((n,i)=>n*cent(table[i+1].amount_eur))),pending:pending||invalid||special,invalid,special};
 }
 function check(code,kind,r,d,{history=games,archive=hipica,doc=RACES[d.draw.date],forcePending=false}={}){
  const st=stats[code];st.cases++;
  const ref=code==='LOTU'?refL(r,d,doc):refQ(r,d,doc),x=history===games&&archive===hipica?e:create({games:history,hipica:archive}),v=x.validate(r),cost=x.price(r),result=x.check(r);
  const pending=forcePending||ref.pending,expectedComponents=sum(ref.counts),actualComponents=sum((result.components||[]).filter(c=>!/^Reintegro/.test(c.label)).map(c=>c.count||0));
  const ok=v.ready&&v.count===ref.count&&cost.cents===(r.amountCents??ref.count*100)&&
   (pending?result.state==='pending'&&result.prize==null:
    ['won','lost','matched_unpaid'].includes(result.state)&&cent(result.prize)===ref.cents&&actualComponents===expectedComponents&&(ref.cents>0?result.state==='won':result.state!=='won'));
  if(ok)st.passed++;else{st.failed++;failures.push({code,kind,date:r.drawDate,ref,state:result.state,prize:result.prize,cost:cost.cents,count:v.count,actualComponents,message:result.message});}
 }
 function invalid(code,kind,r){const st=stats[code];st.cases++;if(!e.validate(r).ready&&e.check(r).state==='pending')st.passed++;else{st.failed++;failures.push({code,kind,validation:e.validate(r)});}}
 for(const [date,doc] of Object.entries(RACES)){
  const d=games.LOTU[date],w=d.result,wrong=(w.reintegro+1)%10;
  for(let hits=0;hits<=6;hits++)for(let horse=1;horse<=12;horse++)for(const refund of [wrong,w.reintegro]){
   check('LOTU','simple '+hits+' horse '+horse,mkL(d,[{main:pick(w.numbers,6,hits),extra:[horse]}],refund,'simple'),d);
  }
  for(let n=6;n<=10;n++)for(let h=1;h<=4;h++){
   if(n===6&&h===1)continue;
   for(const hits of [0,3,6]){
    const horses=[w.complementary,...range(12).filter(n=>n!==w.complementary)].slice(0,h);
    check('LOTU','multiple '+n+' x '+h,mkL(d,[{main:pick(w.numbers,n,hits),extra:horses}],w.reintegro,'multiple'),d);
   }
  }
  const rows=range(6).map(h=>({main:pick(w.numbers,6,h),extra:[w.complementary]}));
  check('LOTU','six original rows',mkL(d,rows,w.reintegro,'several'),d);
  check('LOTU','wrong paid amount',{...mkL(d,rows,w.reintegro,'several'),amountCents:100},d,{forcePending:true});
  invalid('LOTU','invalid count',{...mkL(d,rows,w.reintegro,'several'),combinationCount:7});
  for(const mutate of [x=>x.result.complementary=x.result.complementary%12+1,x=>x.prizes.pop(),x=>x.issues.push('unknown'),x=>x.prizes[6].amount_eur='1.49']){
   const g=clone(games);mutate(g.LOTU[date]);check('LOTU','damaged settlement',mkL(d,[rows[4]],wrong,'simple'),d,{history:g,forcePending:true});
  }
  const q=games.QUPL[date],qw=q.result,win=[...qw.races,qw.second_fifth_race],valid=doc.map(x=>[...x[0],...x[1]].sort((a,b)=>a-b));
  const single=win.map(n=>[n]);
  check('QUPL','exact six',mkQ(q,single),q);
  for(let i=0;i<6;i++)for(const n of range(20)){
   const a=win.slice();a[i]=n;if(a[4]===a[5])continue;
   check('QUPL','one position '+i+' horse '+n,mkQ(q,a.map(n=>[n])),q);
  }
  for(let mask=0;mask<64;mask++){
   const a=win.map((n,i)=>mask&(1<<i)?[...new Set([n,...valid[Math.min(i,4)].filter(x=>x!==n).slice(0,2)])]:[n]);
   check('QUPL','multiple mask '+mask,mkQ(q,a),q);
  }
  // All pairs for the final race, including both withdrawn, first and
  // second collisions, and cyclic predecessor. First four winners unchanged.
  for(const a of valid[4])for(const b of valid[4])if(a!==b)check('QUPL','fifth pair '+a+' '+b,mkQ(q,[...single.slice(0,4),[a],[b]]),q);
  invalid('QUPL','same fifth positions',mkQ(q,[...single.slice(0,4),[win[4]],[win[4]]]));
  for(const mutate of [x=>x.result.second_fifth_race=x.result.races[4],x=>x.prizes.pop(),x=>x.issues.push('unknown'),x=>{x.prizes[4].amount_eur='1.49';x.prizes[4].winners='1';},x=>x.prizes[3].category_label='wrong category']){
   const g=clone(games);mutate(g.QUPL[date]);check('QUPL','damaged settlement',mkQ(q,single),q,{history:g,forcePending:true});
  }
 }
 // Test archive gaps and future-date behavior with synthetic shifted draws.
 // These are not published results. Missing final evidence must never imply
 // a negative result for a possibly substituted winner.
 const date='2027-01-03',g=clone(games),src='2026-11-29';
 for(const code of ['LOTU','QUPL'])g[code][date]={...clone(g[code][src]),draw:{...g[code][src].draw,date}};
 const l=g.LOTU[date],q=g.QUPL[date],w=l.result;
 for(const hits of [0,2,3,4,5,6])for(const h of [w.complementary,w.complementary%12+1]){
  check('LOTU','missing final future fixture',mkL(l,[{main:pick(w.numbers,6,hits),extra:[h]}],w.reintegro,'simple'),l,{history:g,doc:null});
 }
 const picks=[...q.result.races,q.result.second_fifth_race].map(n=>[n]);
 check('QUPL','missing final exact fixture',mkQ(q,picks),q,{history:g,doc:null});
 const alternative=clone(picks);alternative[1]=[q.result.races[1]%20+1];
 check('QUPL','missing final uncertain fixture',mkQ(q,alternative),q,{history:g,doc:null});
 // Explicitly test an unclassified starter versus a withdrawn horse.
 // A horse that took the start remains a participant, even if it did not finish.
 const invalidArchive=clone(hipica);if(invalidArchive['2026-11-12']){
  invalidArchive['2026-11-12'].final['4'].source='https://invalid.example/';
  const d=games.LOTU['2026-11-12'],w=d.result;
  check('LOTU','invalid final source cannot resolve substitution',mkL(d,[{main:pick(w.numbers,6,5),extra:[w.complementary%12+1]}],(w.reintegro+1)%10,'simple'),d,{archive:invalidArchive,doc:null});
 }
 return {stats,failures};
}
if(typeof module==='object'&&module.exports)module.exports={auditRacing};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8')).games,hipica=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json','utf8'));
 const result=auditRacing(require('../integration/prize-engine.js').createPrizeEngine,games,hipica);
 console.log(JSON.stringify(result,null,2));if(result.failures.length)process.exitCode=1;
}
