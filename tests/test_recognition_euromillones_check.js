'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {check}=require('../src/recognition/euromillones-check.js');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function officialUiCheck(t)'),end=html.indexOf('loadOfficialUi();',start);
assert(start>=0&&end>start);
const data=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
const context={OFFICIAL_DRAWS_UI:data.games,ticketEntries:t=>t.entries,reviewNumbers062:(v,count,max)=>{const a=Array.isArray(v)?v.map(Number):String(v??'').match(/\d+/g)?.map(Number)||[];return a.length===count&&new Set(a).size===count&&a.every(n=>Number.isInteger(n)&&n>=1&&n<=max)?a:null;}};
vm.createContext(context);vm.runInContext(html.slice(start,end),context);
const engine=t=>context.officialUiCheck(t);
const base=(date,main,extra,million)=>({game:'euromillones',drawDate:date,drawCode:null,modality:'simple',selections:[{main,extra}],amountCents:null,complements:{elMillon:million},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.elMillon'].map(k=>[k,{source:'manual',state:'confirmed'}]))});
let tested=0;
for(const [date,draw] of Object.entries(data.games.EMIL)){
 const n=draw.result?.numbers,s=draw.result?.stars;if(!Array.isArray(n)||n.length!==5||!Array.isArray(s)||s.length!==2)continue;
 const r=base(date,n,s,'ZZZ99999');
 const old=engine({game:'euromillones',date,entries:[n],extra:s,elMillon:'ZZZ99999',modality:'simple'});
 assert.equal(JSON.stringify(check(r,engine)),JSON.stringify(old),date);
 tested++;
}
assert(tested>0);
const r=base('2026-12-01',[1,2,3,4,5],[1,2],'ABC12345');
let called=0;const spy=()=>{called++;return {state:'lost',prize:0};};
r.modality='several';r.selections.push({main:[1,2,3,4,5],extra:[3,4]});assert.equal(check(r,spy).state,'pending');
r.modality='multiple';r.selections.pop();r.selections[0].main.push(6);assert.equal(check(r,spy).state,'pending');
r.modality='simple';r.selections[0].main.pop();r.evidence.selections.state='ambiguous';assert.equal(check(r,spy).state,'pending');assert.equal(called,0);
r.evidence.selections.state='confirmed';assert.equal(check(r,()=>{throw Error('test')}).state,'pending');assert.equal(check(r,null).state,'pending');
console.log('OK: official engine parity on '+tested+' archived draws; advanced and ambiguous receipts blocked');
