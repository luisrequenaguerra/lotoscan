'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {createAdapters}=require('../src/recognition/selae-qr-adapters.js');
// Test against actual validators embedded in preview #110, not duplicated rules.
const html=fs.readFileSync(path.join(__dirname,'../preview-reconocimiento/index.html'),'utf8');
const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const script=scripts[1],range=script.slice(script.indexOf('function millionRows('),script.indexOf('function refreshMillionInput('));
const ctx=vm.createContext({});vm.runInContext(scripts[0]+'\n'+range,ctx);
const api=createAdapters({validateBonoloto:ctx.LotoScanBonolotoReceipt.validateBonoloto,validateReceipt:ctx.LotoScanReceipt.validateReceipt,expandMillionRanges:ctx.expandMillionRanges});
let n=0;function ck(ok,label){if(!ok)throw Error(label);n++;}
const q=(p,tail,s='01210ENE26:1',w='0')=>'A=111111111;P='+p+';S='+s+';W='+w+';'+tail+';T=99999-0;';
const b='010203040506',b2='111213141516';
const e='0102030405:0102',e2='1112131415:0304';
const ri=(ranges,s='00510ENE26:1',id=11)=>'RI='+id+'[S='+s+','+ranges+']';
const seq=count=>Array.from({length:count},(_,i)=>String(i+1).padStart(2,'0')).join('');
for(let count=2;count<=8;count++){
 const r=api.parse(q(2,Array.from({length:count},(_,i)=>'.'+(i+1)+'='+b).join('')+';R=0'));
 ck(r.status==='review'&&r.receipt.selections.length===count&&r.validation.combinationCount===count,'bono '+count);
 ck(!r.validation.ready&&r.receipt.evidence.selections.state==='recognized','must review');
}
for(const [size,count] of [[5,44],[7,7],[8,28],[9,84],[10,210],[11,462]]){
 const r=api.parse(q(2,'.1='+seq(size)+';R=7'));
 ck(r.status==='review'&&r.receipt.modality==='multiple'&&r.receipt.multipleSize===size&&r.validation.combinationCount===count,'bono multiple '+size);
}
const simple=api.parse(q(7,'.1='+e+';'+ri('ABC12345')));
ck(simple.status==='review'&&simple.receipt.complements.elMillon==='ABC12345','em simple');
ck(simple.relatedDraw.code==='005'&&simple.receipt.drawCode==='012','independent draw identifiers');
for(let count=2;count<=5;count++){
 const r=api.parse(q(7,Array.from({length:count},(_,i)=>'.'+(i+1)+'='+(i%2?e2:e)).join('')+';'+ri('ABC00000-ABC'+String(count-1).padStart(5,'0'))));
 ck(r.status==='review'&&r.validation.combinationCount===count&&r.receipt.complements.elMillon.length===count,'em several '+count);
 ck(r.receipt.selections[1].extra.join(',')==='3,4','independent stars');
}
const table=[[1,6,21,56,126,252],[3,18,63,168,378,756],[6,36,126,336,756,1512],[10,60,210,560,1260,2520]];
for(let extra=2;extra<=5;extra++)for(let main=5;main<=10;main++){
 if(main===5&&extra===2)continue;
 const count=table[extra-2][main-5];
 const r=api.parse(q(7,'.1='+seq(main)+':'+seq(extra)+';'+ri('BCD00000-BCD'+String(count-1).padStart(5,'0'))));
 ck(r.status==='review'&&r.receipt.modality==='multiple'&&r.validation.combinationCount===count&&r.receipt.complements.elMillon.length===count,'em multiple '+main+'/'+extra);
}
const multi=api.parse(q(7,'.1='+seq(9)+':'+seq(4)+';'+ri('BCD12000-BCD12399:BCD12400-BCD12755')));
ck(multi.status==='review'&&multi.receipt.complements.elMillon.length===756&&multi.receipt.complements.elMillon.includes('BCD12500'),'756 several ranges');
const split=api.parse(q(7,'.1='+e+'.2='+e2+';'+ri('BCD99999:DEF00000')));
ck(split.status==='review'&&split.receipt.complements.elMillon.length===2,'separate prefixes permitted');
for(const raw of [
 q(2,'.1='+b+';R=0'),q(2,'.1='+b+'.2='+b2),q(2,'.1='+b+'.2='+b2+';R=0;J=NO'),q(2,'.1='+seq(12)+';R=0'),q(2,'.1=010101040506.2='+b2+';R=0'),q(2,'.1=010203040550.2='+b2+';R=0'),q(2,'.1='+b+'.2='+seq(7)+';R=0'),q(2,'.1='+b+'.2='+b2+';R=0','01210ENE26:2','1'),q(2,'.1='+b+'.2='+b2+';R=0;'+ri('ABC12345')),
 q(7,'.1='+e),q(7,'.1='+e+';'+ri('ABC12345','00511ENE26:1')),q(7,'.1='+e+';'+ri('ABC12345','00510ENE26:1',99)),q(7,'.1='+e+';'+ri('ABC12345')+';'+ri('DEF12345')),q(7,'.1='+e+';'+ri('ABC12345-ABC12346')),q(7,'.1='+e+'.2='+e2+';'+ri('ABC12345')),q(7,'.1='+e+'.2='+e2+';'+ri('ABC99999-ABD00000')),q(7,'.1='+e+'.2='+e2+';'+ri('ABC12345:ABC12345')),q(7,'.1='+e+'.2='+e2+';'+ri('ABC12346-ABC12345')),q(7,'.1='+e+';'+ri('0b012345')),q(7,'.1='+e+';'+ri('ABC12345')+';R=0'),q(7,'.1='+e+';'+ri('ABC12345','00510ENE26:2')),q(7,'.1='+e+';'+ri('ABC12345')+':[S=00610ENE26:1,DEF12345]'),q(7,'.1=0102030405:0101;'+ri('ABC12345')),q(7,'.1='+e+'.2='+seq(6)+':0102;'+ri('ABC12345-ABC12351')),q(3,'.1=11111111111111:0-0')
])ck(api.parse(raw).status==='unsupported','fail closed');
ck(!JSON.stringify(multi).includes('111111111')&&!JSON.stringify(multi).includes('99999-0'),'privacy');
ck(multi.receipt.amountCents===null&&multi.experimental&&!multi.validation.ready,'no confirmation or price inferred');
console.log(n+' assertions passed');
