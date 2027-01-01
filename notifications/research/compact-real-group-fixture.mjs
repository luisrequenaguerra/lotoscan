import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createCrypto} from '../server/crypto.mjs';
import {createCompactSnapshot} from './compact-snapshot.mjs';
const date='2026-12-21',codes=['BONO','LAPR','EDMS'];
const games=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8')).games;
const cipher=createCrypto(webcrypto,new Map([['lab1',webcrypto.getRandomValues(new Uint8Array(32))]]),'lab1');
const snapshot=createCompactSnapshot({cipher}),fixtures=new Map(),evaluators=new Map(),expected=new Map();
const evidence=Object.fromEntries(['game','drawDate','modality','selections','complements.reintegro'].map(k=>[k,{source:'manual',state:'confirmed'}]));
const member=(ticketId,receipt)=>({ticketId,revision:1,record:{kind:'receipt',schemaVersion:1,drawDates:[date],receipt}});
const baseReceipt=game=>({game,drawDate:date,drawCode:null,drawCount:1,subscription:0,modality:'simple',amountCents:null,combinationCount:1});
for(const code of codes){
 const draw=code+':'+date,official=games[code][date];assert.ok(official);assert.deepEqual(official.issues,[]);
 const win=official.result,other=Array.from({length:49},(_,i)=>i+1).filter(n=>!win.numbers.includes(n)).slice(0,7);
 let items;
 if(code==='BONO'){
  const r={...baseReceipt('bonoloto'),modality:'several',combinationCount:2,selections:[{main:win.numbers,extra:[]},{main:other.slice(0,6),extra:[]}],complements:{reintegro:win.reintegro},evidence};
  items=[member('receipt:bono1',r),member('receipt:bono2',{...r,selections:[{main:other.slice(0,6),extra:[]},{main:other.slice(1,7),extra:[]}],complements:{reintegro:(win.reintegro+1)%10}})];
 }else if(code==='LAPR'){
  items=[member('receipt:primitiva',{...baseReceipt('primitiva'),selections:[{main:other.slice(0,6),extra:[]}],complements:{reintegro:(win.reintegro+1)%10,joker:null}})];
 }else{
  items=[member('receipt:dream',{...baseReceipt('eurodreams'),selections:[{main:[1,2,3,4,5,6],extra:[1]}]})];
 }
 const evaluate=snapshot.evaluator({games:{[code]:{[date]:official}}});
 const states=evaluate(items);assert.ok(states.every(x=>['won','lost','matched_unpaid'].includes(x.state)),JSON.stringify(states));
 fixtures.set(draw,items);evaluators.set(draw,evaluate);expected.set(draw,states);
}
assert.equal(expected.get('BONO:'+date)[0].state,'won');
export {date,codes,cipher,snapshot,fixtures,evaluators,expected};
