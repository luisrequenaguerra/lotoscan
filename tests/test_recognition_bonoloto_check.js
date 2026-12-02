'use strict';
const fs=require('node:fs');const path=require('node:path');
const {validateBonoloto,price}=require('../src/recognition/bonoloto-receipt.js');
const {check}=require('../src/recognition/bonoloto-check.js');
const h=fs.readFileSync(path.join(__dirname,'../preview-reconocimiento/index.html'),'utf8');
const start=h.indexOf('function reviewNumbers062('),end=h.indexOf('/* Adaptador de combinaciones');if(start<0||end<=start)throw Error('motor no encontrado');
const engine=h.slice(start,end);
function makeFixtureEngine(engine,options={}){
 const amounts=['100000','20000','1000','50',options.zero5?'0':'4',options.badRefund?'0.60':'0.50'];
 const rows=amounts.map((amount_eur,i)=>({product:'BONO',category_code:i+1,category_label:i===5?'Reintegro':'Categoría '+(i+1),amount_eur,winners:i===4&&options.zero5?0:10}));
 if(options.incomplete)rows.pop();
 const history={BONO:options.missing?{}:{'2026-01-01':{result:{numbers:[1,2,3,4,5,6],complementary:7,reintegro:3},prizes:rows}}};
 return new Function('OFFICIAL_DRAWS_UI',engine+'\nreturn officialUiCheck;')(history);
}
function runTests(validateBonoloto,price,check,makeEngine){
 const assert=(v,m)=>{if(!v)throw Error(m);};
 const r={game:'bonoloto',modality:'several',drawDate:'2026-01-01',drawCode:'001',selections:[{main:[1,2,3,21,22,23],extra:[]},{main:[1,2,3,4,30,31],extra:[]}],amountCents:null,complements:{reintegro:3},evidence:{}};
 for(const f of ['game','drawDate','drawCode','modality','selections','complements.reintegro'])r.evidence[f]={source:'QR',state:'confirmed'};
 const engine=makeEngine();
 const lost={...r,selections:[{main:[11,12,13,14,15,16],extra:[]},{main:[21,22,23,24,25,26],extra:[]}],complements:{reintegro:9}};
 const twoWin=check(r,engine),noRefund=check({...r,complements:{reintegro:9}},engine),onlyRefund=check({...lost,complements:{reintegro:3}},engine),none=check(lost,engine);
 const zero=check({...r,selections:[r.selections[0],lost.selections[0]],complements:{reintegro:9}},makeEngine({zero5:true}));
 const manual={...r,amountCents:200,evidence:{...r.evidence,amountCents:{source:'manual',state:'confirmed'}}};
 const duplicate={...r,selections:[r.selections[0],r.selections[0]]};
 const tests=[
 ['valid model',validateBonoloto(r).ready],
 ['price',price(r).cents===100&&price(r).source==='tariff'],
 ['manual price',price(manual).cents===200&&price(manual).source==='manual'],
 ['manual price not used for refunds',check(manual,engine).prize===55],
 ['outside coverage',price({...r,drawDate:'2025-01-01'}).cents===null],
 ['date invalid',!validateBonoloto({...r,drawDate:'2026-02-30'}).ok],
 ['missing confirmation',!validateBonoloto({...r,evidence:{}}).ready],
 ['single row',!validateBonoloto({...r,selections:[r.selections[0]]}).ok],
 ['duplicate number',!validateBonoloto({...r,selections:[{main:[1,1,2,3,4,5],extra:[]},r.selections[1]]}).ok],
 ['out of range',!validateBonoloto({...r,selections:[{main:[1,2,3,4,5,50],extra:[]},r.selections[1]]}).ok],
 ['invalid refund',!validateBonoloto({...r,complements:{reintegro:10}}).ok],
 ['missing refund',!validateBonoloto({...r,complements:{}}).ready],
 ['multi draw',!validateBonoloto({...r,drawCount:2}).ok],
 ['multiple',!validateBonoloto({...r,modality:'multiple'}).ok],
 ['two winners and refund',twoWin.state==='won'&&twoWin.prize===55&&twoWin.components.length===3&&twoWin.components[2].amount===1&&twoWin.components[1].label.startsWith('Apuesta 2')],
 ['two winners without refund',noRefund.prize===54&&noRefund.components.length===2],
 ['refund only',onlyRefund.prize===1&&onlyRefund.components.length===1],
 ['no win',none.state==='lost'&&none.prize===0],
 ['duplicate paid rows',check(duplicate,engine).prize===9],
 ['zero winners',zero.state==='matched_unpaid'&&zero.prize===0],
 ['missing historical draw',check(r,makeEngine({missing:true})).state==='pending'],
 ['invalid historical rows',check(r,makeEngine({incomplete:true})).state==='pending'],
 ['incorrect unit refund',check(r,makeEngine({badRefund:true})).state==='pending'],
 ['engine missing',check(r,null).state==='pending'],
 ['engine exception',check(r,()=>{throw Error('test');}).state==='pending'],
 ['unconfirmed input',check({...r,evidence:{}},engine).state==='pending'],
 ['inconsistent refund',check(r,t=>engine({...t,extra:t.entries[0].includes(4)?'9':'3'})).state==='pending'],
 ['one row unresolved',check(r,t=>t.entries[0].includes(4)?{state:'pending'}:engine(t)).state==='pending'],
 ['no total if partial',!('prize' in check(r,t=>t.entries[0].includes(4)?{state:'pending'}:engine(t)))]
 ];
 for(const [label,ok] of tests)assert(ok,label);
 return tests.length;
}
console.log('Bonoloto: '+runTests(validateBonoloto,price,check,options=>makeFixtureEngine(engine,options))+' pruebas correctas');
