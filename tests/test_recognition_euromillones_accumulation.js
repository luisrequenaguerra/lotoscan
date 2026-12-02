'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function officialUiCheck(t)'),end=html.indexOf('loadOfficialUi();',start);
assert(start>=0&&end>start);
const data=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
const context={OFFICIAL_DRAWS_UI:data.games,ticketEntries:t=>t.entries,reviewNumbers062:(v,count,max)=>{const a=Array.isArray(v)?v.map(Number):String(v??'').match(/\d+/g)?.map(Number)||[];return a.length===count&&new Set(a).size===count&&a.every(n=>Number.isInteger(n)&&n>=1&&n<=max)?a:null;}};
vm.createContext(context);vm.runInContext(html.slice(start,end),context);
const engine=t=>context.officialUiCheck(t);
const expand=require('../src/recognition/euromillones-entries.js').expand;
const pairs=[[5,2],[5,1],[5,0],[4,2],[4,1],[3,2],[4,0],[2,2],[3,1],[3,0],[1,2],[2,1],[2,0]];
let tested=0;
for(const [date,draw] of Object.entries(data.games.EMIL)){
 const n=draw.result?.numbers,s=draw.result?.stars,code=draw.result?.millon?.combinacion;
 const rows=draw.prizes.filter(r=>r.product==='EMIL'),million=draw.prizes.filter(r=>r.product==='EL_MILLON');
 if(!Array.isArray(n)||n.length!==5||!Array.isArray(s)||s.length!==2||rows.length!==13||million.length!==1||!/^[A-Z]{3}[0-9]{5}$/.test(code??''))continue;
 const others=Array.from({length:50},(_,i)=>i+1).filter(x=>!n.includes(x)),otherStars=Array.from({length:12},(_,i)=>i+1).filter(x=>!s.includes(x));
 const t={game:'euromillones',date,entries:[n,n,n],extra:s,entryStars:[s,[s[0],otherStars[0]],otherStars.slice(0,2)],elMillon:code};
 const result=engine(t);
 const ordinary=result.components?.filter(x=>x.label.startsWith('Apuesta '))??[];
 assert.equal(ordinary.length,3,date);
 for(let i=0;i<3;i++)assert.equal(ordinary[i].amount,Number(rows[i].amount_eur),date);
 assert.equal(result.components.filter(x=>x.label.startsWith('El Millón')).length,1,date);
 const old=engine({...t,entryStars:[s,s,s]});
 const legacy={...t};delete legacy.entryStars;
 assert.equal(JSON.stringify(engine(legacy)),JSON.stringify(old));
 for(const bad of [null,[],[s], [s,s,[1,1]]]){
 const blocked=engine({...t,entryStars:bad});assert.equal(blocked.state,'pending');assert.equal(blocked.prize,undefined);
 }
 const receipt={game:'euromillones',drawDate:date,drawCode:null,modality:'multiple',selections:[{main:[...n,others[0]],extra:[...s,otherStars[0]]}],amountCents:null,complements:{elMillon:code},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.elMillon'].map(k=>[k,{source:'manual',state:'confirmed'}]))};
 const x=expand(receipt);assert.equal(x.ready,true);assert.equal(x.entries.length,18);
 const m=engine({...t,entries:x.entries.map(e=>e.main),entryStars:x.entries.map(e=>e.extra)});
 const expected=x.entries.reduce((sum,e)=>{const hit=e.main.filter(z=>n.includes(z)).length,star=e.extra.filter(z=>s.includes(z)).length;const cat=pairs.findIndex(p=>p[0]===hit&&p[1]===star);return sum+(cat<0?0:Number(rows[cat].amount_eur));},0);
 const actual=m.components.filter(c=>c.label.startsWith('Apuesta ')).reduce((sum,c)=>sum+c.amount,0);
 assert.ok(Math.abs(expected-actual)<0.00001,date);assert.equal(m.components.filter(c=>c.label.startsWith('El Millón')).length,1,date);
 tested++;
}
assert(tested>0,'No complete draws with El Millón');
console.log('OK: independent stars, historical compatibility, 18-combination accumulation and single-code complement on '+tested+' archived draws');
