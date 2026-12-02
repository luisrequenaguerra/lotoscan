'use strict';
const {parse}=require('../src/recognition/bonoloto-qr.js');
function runTests(parse){
 const good='A=1111111111111111111111111111111111;P=2;S=00101JAN26:1;W=0;.1=010203040506.2=111213141516;T=99999-0;R=7;';
 const check=(v,m)=>{if(!v)throw Error(m);};
 const r=parse(good);
 check(r.status==='review','valid');check(r.receipt.game==='bonoloto'&&r.receipt.modality==='several','game');check(r.receipt.drawDate==='2026-01-01'&&r.receipt.drawCode==='001','date');check(r.receipt.selections.length===2&&r.receipt.selections[1].main.join(',')==='11,12,13,14,15,16','rows');check(r.receipt.complements.reintegro===7&&r.receipt.amountCents===null,'refund and amount');
 check(!JSON.stringify(r).includes('1111111111111111111111111111111111')&&!JSON.stringify(r).includes('99999-0'),'privacy');
 const invalid=[good.replace('P=2','P=3'),good.replace('W=0','W=1'),good.replace(':1;',':2;'),good.replace('.2=111213141516',''),good.replace('.2=111213141516','.3=111213141516'),good.replace('.2=111213141516','.2=111213141516.3=212223242526'),good.replace('.2=111213141516',';.2=111213141516'),good.replace('010203040506','010103040506'),good.replace('111213141516','111213141550'),good.replace('111213141516','001213141516'),good.replace('R=7','R=10'),good.replace('R=7','R=7;R=8'),good.replace('00101JAN26','00130FEB26'),good.replace('00101JAN26','00001JAN26'),good.replace('00101JAN26','00101XYZ26'),good+'X=1;',good.replace('A=','B='),'',null];
 for(const item of invalid)check(parse(item).status==='unsupported','must reject invalid sample');
 check(parse(good.slice(0,-1)).status==='review','optional final delimiter');
 return 7+invalid.length;
}
console.log('Bonoloto QR: '+runTests(parse)+' comprobaciones correctas');
