'use strict';
// Reference projection: build one monetary table by distributing each
// documented prize to all matching numbers, rather than evaluating each
// receipt with the production engine. Rule values come from the previously
// certified local model specifications, not a new official full-list oracle.
function reference(d){
 const m=d.modelDraw,price=d.precioDecimo,p=[d.primerPremio,d.segundoPremio,...d.tercerosPremios,...d.cuartosPremios,...d.quintosPremios];
 const amounts=new Float64Array(100000),major=new Map(p.map(x=>[Number(x.decimo),x]));
 const add=(n,c,exclude=null)=>{if(n!==exclude)amounts[n]+=c;};
 const suffix=(s,c,exclude=null)=>{const step=10**s.length;for(let n=Number(s);n<100000;n+=step)add(n,c,exclude);};
 const hundred=(n,c)=>{const start=Math.floor(n/100)*100;for(let x=start;x<start+100;x++)add(x,c,n);};
 const near=(n,c)=>{add((n+1)%100000,c);add((n+99999)%100000,c);};
 const first=Number(p[0].decimo);
 const model={
  88:{base:[3000000,600000],hundred:[3000,1500],near:[120000,74700],end:[[0,4,7500],[0,3,1500],[0,2,600]],ordinary:true},
  102:{base:[6000000,1200000],hundred:[3000,3000],near:[100000,55400],end:[[0,3,3000],[0,2,1200]],ordinary:true},
  82:{base:[13000000,2500000],hundred:[7500,7500],near:[240000,153250],end:[[0,3,7500],[0,2,7500]],special:1487000000},
  101:{base:[10000000,2500000,500000],hundred:[6000,6000,6000],near:[173000,90800],end:[[0,3,6000],[0,2,2400]]},
  105:{base:[20000000,6000000,2000000],hundred:[10000,5000,5000],near:[80000,43000],end:[[0,3,10000],[1,3,10000],[0,2,4000]],special:1980000000},
  112:{base:[15000000,3000000,1500000],hundred:[7500,7500,7500],near:[210000,120000,62250],end:[[0,3,7500],[0,2,3000]]},
  113:{base:[20000000,7500000,2500000],hundred:[10000,10000,10000],near:[120000,61000],end:[[0,3,10000],[1,3,10000],[0,2,10000]]},
  108:{base:[40000000,12500000,5000000,2000000,2000000,...Array(8).fill(600000)],hundred:[10000,10000,10000,10000,10000],near:[200000,125000,96000],end:[[0,2,10000],[1,2,10000],[2,2,10000]]}
 }[m];
 if(!model||p.length!==model.base.length)throw Error('Unknown reference model '+m);
 for(const [i,x] of p.entries()){
  const n=Number(x.decimo);add(n,model.base[i]);if(model.hundred[i])hundred(n,model.hundred[i]);if(model.near[i])near(n,model.near[i]);
 }
 for(const [i,k,c] of model.end)suffix(p[i].decimo.slice(-k),c,Number(p[i].decimo));
 for(const k of ['extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras'])for(const x of d[k])suffix(x.decimo,x.prize);
 if(m===112){for(const n of new Set(d.extraccionesDeCincoCifras.map(x=>x.decimo)))add(Number(n),750000);}
 else for(const x of d.extraccionesDeCincoCifras)add(Number(x.decimo),x.prize);
 for(const x of d.reintegros)suffix(x.decimo,x.prize,x.decimo===p[0].decimo.slice(-1)?first:null);
 // Ordinary official main rows already contain their accumulated amounts.
 // Treat these as authoritative stored totals, not a new independent
 // certification of the source amounts; never add a second refund to them.
 if(model.ordinary)for(const [n,x] of major)amounts[n]=x.prize;
 else for(const [n,x] of major)if(amounts[n]!==x.prize)throw Error('Reference main prize mismatch '+m+' '+x.decimo+' '+amounts[n]+' != '+x.prize);
 if(m===112)for(const x of d.extraccionesDeCincoCifras)if(x.prize!==750000&&amounts[Number(x.decimo)]!==x.prize)throw Error('Reference five-digit accumulation mismatch');
 const total=amounts.reduce((a,b)=>a+b,0);
 if(m===108&&total!==140000000)throw Error('Christmas prize pool mismatch '+total);
 return {amounts,total,special:model.special??0};
}
const ORACLES={
 '1328609092':{'75409':60000,'75408':1030,'75410':1036,'75400':36,'75414':48,'75491':60,'38422':12000,'38421':596,'38423':584,'38409':78,'75450':48,'75407':42},
 '1329109093':{'51664':30000,'51663':1230,'51665':1230,'51600':33,'51684':48,'68523':6000,'68522':762,'68524':765,'68580':93,'51670':39,'68500':18,'51625':36},
 '1329309094':{'23641':60000,'23640':1036,'23642':1030,'23600':36,'23607':48,'23673':60,'26323':12000,'26322':584,'26324':584,'26346':60,'23688':42,'26300':36},
 '1325309082':{'77265':130000,'43526':25000,'00000':0,'00996':150},
 '1298509006':{'58451':100000,'09224':5012,'09265':108,'00002':0}
};
function auditNational(create,draws){
 const report={},failures=[];
 const clone=x=>JSON.parse(JSON.stringify(x)),pad=n=>String(n).padStart(5,'0'),cent=v=>Math.round(Number(v)*100);
 for(const d of draws){
  const date=d.fechaSorteo.slice(0,10),m=d.modelDraw,st=report[m]??={draws:0,referenceNumbers:0,cases:0,passed:0,failed:0,officialControls:0};st.draws++;
  let ref;
  try{ref=reference(d);st.referenceNumbers+=100000;}catch(e){st.failed++;failures.push({date,m,message:e.message});continue;}
  const e=create({national:{[date]:d}}),special=d.premioEspecial,normalSeries=special?(special.serie===1?2:1):null;
  const make=(n,opts={})=>({game:'loteria_nacional',modality:'simple',drawDate:date,drawCode:String(d.drawIdSorteo).slice(-3),productId:null,drawCount:1,subscription:0,number:pad(n),fractionCount:1,series:normalSeries,fractions:null,amountCents:null,complements:{},evidence:{},...opts});
  function check(kind,r,expected,engine=e){
   st.cases++;const x=engine.check(r),price=engine.price(r);
   const ok=expected===null?x.state==='pending'&&x.prize==null:
    x.state===(expected?'won':'lost')&&cent(x.prize)===expected&&sumComponents(x)===expected&&price.cents===d.precioDecimo*100*r.fractionCount;
   if(ok)st.passed++;else{st.failed++;if(failures.length<50)failures.push({date,m,kind,number:r.number,expected,state:x.state,actual:x.prize,price:price.cents,message:x.message});}
  }
  function sumComponents(x){return (x.components||[]).reduce((s,c)=>s+cent(c.amount),0);}
  const sample=new Set([0,1,99998,99999]);
  // All main prizes, all 100 numbers in every affected hundred, all
  // approximations, every five-digit extraction, and suffix witnesses.
  for(const x of [d.primerPremio,d.segundoPremio,...d.tercerosPremios,...d.cuartosPremios,...d.quintosPremios]){
   const n=Number(x.decimo),h=Math.floor(n/100)*100;for(let i=h;i<h+100;i++)sample.add(i);sample.add((n+1)%100000);sample.add((n+99999)%100000);
  }
  for(const k of ['extraccionesDeCincoCifras','extraccionesDeCuatroCifras','extraccionesDeTresCifras','extraccionesDeDosCifras','reintegros'])for(const x of d[k]){
   const n=Number(x.decimo),step=10**x.decimo.length;sample.add(n);sample.add(n+Math.floor((99999-n)/step)*step);
  }
  // At least the first/last example of every distinct payout, plus evenly
  // distributed numbers including leading zeros and loss cases.
  const bucket=new Map();for(let i=0;i<100000;i++){const c=ref.amounts[i],v=bucket.get(c);if(v)v[1]=i;else bucket.set(c,[i,i]);}for(const [a,b] of bucket.values()){sample.add(a);sample.add(b);}
  for(let i=0;i<100000;i+=197)sample.add(i);
  for(const [n,v] of Object.entries(ORACLES[d.drawIdSorteo]||{})){st.officialControls++;check('transcribed official control',make(n),v*100);}
  for(const n of sample)check('one fraction',make(n),ref.amounts[n]);
  for(const n of [Number(d.primerPremio.decimo),Number(d.segundoPremio.decimo),0,99999]){
   for(const count of [2,3,5,10])check('quantity '+count,make(n,{fractionCount:count}),ref.amounts[n]*count);
   check('known fractions',make(n,{fractionCount:3,fractions:[2,5,9]}),ref.amounts[n]*3);
  }
  if(special){
   const n=Number(special.numero),base=ref.amounts[n];
   for(let s=1;s<=10;s++)for(let k=1;k<=10;k++)check('series/fraction '+s+'/'+k,make(n,{series:s,fractions:[k]}),base+(s===special.serie&&k===special.fraccion?ref.special:0));
   check('unknown series and fraction',make(n,{series:null,fractions:null}),null);
   check('known winning series, unknown fraction',make(n,{series:special.serie}),null);
   check('known winning fraction, unknown series',make(n,{series:null,fractions:[special.fraccion]}),null);
   check('known nonwinning fraction',make(n,{series:null,fractions:[special.fraccion===1?2:1]}),base);
   check('all ten fractions',make(n,{series:special.serie,fractionCount:10}),base*10+ref.special);
   check('selected fractions include special',make(n,{series:special.serie,fractionCount:2,fractions:[special.fraccion,special.fraccion===1?2:1]}),base*2+ref.special);
   check('all ten fractions unknown series',make(n,{series:null,fractionCount:10}),null);
  }
  const sampleReceipt=make(d.primerPremio.decimo);
  for(const opts of [{drawCode:'999'},{drawCode:'x'},{productId:999},{number:12345},{number:'1234'},{fractionCount:0},{fractionCount:11},{fractionCount:2,fractions:[1,1]},{fractionCount:2,fractions:[1]},{fractions:[11]},{series:0},{drawDate:'2027-01-03'}])check('invalid/unknown receipt', {...sampleReceipt,...opts},null);
  if(m===88||m===102)check('wrong product', {...sampleReceipt,productId:m===88?5:10},null);
  if(m===108){
   check('printed Christmas', {...sampleReceipt,printed:true,printedYearDigit:date[3],estimatedUnitCents:2000},ref.amounts[Number(sampleReceipt.number)]);
   check('printed wrong year', {...sampleReceipt,printed:true,printedYearDigit:date[3]==='9'?'0':'9'},null);
  }
  for(const mutate of [x=>x.drawIdSorteo='invalid',x=>x.fechaSorteo='2000-01-01',x=>x.modelDraw=999,x=>x.reintegros.pop(),x=>x.primerPremio.prize=-1,x=>x.extraccionesDeDosCifras.push({decimo:'12',prize:100}),x=>x.reintegros[0].prize++,
   ...(m===108?[x=>x.extraccionesDeCincoCifras.pop(),x=>x.lotoscan.complete=false,x=>x.lotoscan.pedreaCount=1793,x=>x.extraccionesDeCincoCifras[0].decimo=x.primerPremio.decimo]:
    [x=>x.reintegros[1].decimo=x.reintegros[0].decimo]),
   ...([88,102].includes(m)?[x=>x.tercerosPremios.push({decimo:'12345',prize:100})]:[])]){
   const bad=clone(d);mutate(bad);check('damaged archive',sampleReceipt,null,create({national:{[date]:bad}}));
  }
 }
 return {report,failures};
}
if(typeof module==='object'&&module.exports)module.exports={auditNational};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),manifest=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json','utf8')),seen=new Set();
 const draws=manifest.draws.map(x=>{if(seen.has(x.date)||!/^\.\/resultados\/lnac\/[A-Za-z0-9_-]+\.json$/.test(x.file))throw Error('manifest');seen.add(x.date);const d=JSON.parse(fs.readFileSync(x.file,'utf8'));if(d.fechaSorteo.slice(0,10)!==x.date)throw Error('date');return d;});
 const result=auditNational(require('../integration/prize-engine.js').createPrizeEngine,draws);
 console.log(JSON.stringify(result,null,2));if(result.failures.length||Object.values(result.report).some(x=>x.failed))process.exitCode=1;
}
