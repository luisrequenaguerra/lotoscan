'use strict';
const assert=require('node:assert/strict');
const {validateReceipt:v}=require('../src/recognition/receipt.js');
const confirmed={source:'manual',state:'confirmed'};
const base=()=>({game:'euromillones',drawDate:'2026-12-01',drawCode:null,modality:'simple',selections:[{main:[1,2,3,4,5],extra:[1,2]}],amountCents:null,complements:{elMillon:'ABC12345'},evidence:Object.fromEntries(['game','drawDate','modality','selections','complements.elMillon'].map(k=>[k,{...confirmed}]))});
const cases=[
 ['simple',r=>{},true,true,1],
 ['several independent stars',r=>{r.modality='several';r.selections.push({main:[1,2,3,4,5],extra:[3,4]});},true,true,2],
 ['multiple numbers',r=>{r.modality='multiple';r.selections[0].main.push(6);},true,true,6],
 ['multiple stars',r=>{r.modality='multiple';r.selections[0].extra.push(3);},true,true,3],
 ['both multiple',r=>{r.modality='multiple';r.selections[0].main.push(6);r.selections[0].extra.push(3);},true,true,18],
 ['false multiple',r=>{r.modality='multiple'},false,false,null],
 ['duplicate',r=>{r.selections[0].main[0]=2},false,false,null],
 ['range',r=>{r.selections[0].extra[0]=13},false,false,null],
 ['invalid date',r=>{r.drawDate='2026-02-30'},false,false,null],
 ['missing million',r=>{r.complements.elMillon=null},true,false,1],
 ['ambiguous',r=>{r.evidence.selections.state='ambiguous'},true,false,1],
 ['unknown mode',r=>{r.modality='reduced'},false,false,null],
 ['unknown game',r=>{r.game='bonoloto'},false,false,null],
 ['negative price',r=>{r.amountCents=-1},false,false,null],
 ['price unconfirmed',r=>{r.amountCents=250},true,false,1],
 ['price confirmed',r=>{r.amountCents=250;r.evidence.amountCents={...confirmed}},true,true,1],
 ['missing evidence',r=>{delete r.evidence.game},true,false,1],
 ['bad million',r=>{r.complements.elMillon='ABC1234'},false,false,null],
 ['two rows simple',r=>{r.selections.push(r.selections[0])},false,false,null],
 ['missing selections',r=>{r.selections=null},false,false,null],
 ['separate extra invalid',r=>{r.modality='several';r.selections.push({main:[1,2,3,4,5],extra:[3,3]})},false,false,null],
 ['maximum multiple',r=>{r.modality='multiple';r.selections[0]={main:[1,2,3,4,5,6,7,8,9,10],extra:[1,2,3,4,5]}},true,true,2520],
 ['bad draw code',r=>{r.drawCode='abc'},false,false,null]
];
for(const [name,mutate,ok,ready,count] of cases){const r=base();mutate(r);const before=JSON.stringify(r);const got=v(r);assert.deepEqual([got.ok,got.ready,got.combinationCount],[ok,ready,count],name);assert.equal(JSON.stringify(r),before,name+' mutation');}
assert.equal(v(null).ready,false);
console.log('OK: '+(cases.length+1)+' receipt cases');
