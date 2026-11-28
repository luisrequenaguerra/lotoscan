'use strict';
const fs=require('fs'),assert=require('assert/strict');
const {calcLNAC82}=require('./lnac_modelo82');
const {prepare105}=require('./lnac_modelo105');
for(const file of fs.readdirSync('resultados/lnac').filter(x=>/^extra(82|105)_.*\.json$/.test(x))){
 const d=JSON.parse(fs.readFileSync('resultados/lnac/'+file));
 const e=d.premioEspecial,n=e.numero;
 const f=d.modelDraw===105?prepare105(d):null;
 const calc=(num,s,k)=>f?f(num,s,k).cents:Math.round(calcLNAC82(d,num,s,k).amount*100);
 const base=d.primerPremio.prize;
 let winners=0;
 for(let s=1;s<=10;s++)for(let k=1;k<=10;k++){
   const actual=calc(n,s,k),match=s===e.serie&&k===e.fraccion;
   assert.equal(actual,match?e.premio+(d.modelDraw===105?base-20000000:0):base);
   if(actual>base)winners++;
 }
 assert.equal(winners,1);
 const other=String((Number(n)+1)%100000).padStart(5,'0');
 assert.equal(calc(other,e.serie,e.fraccion),calc(other,e.serie===1?2:1,e.fraccion));
 console.log(file,'100 combinaciones verificadas; un único premio especial');
}
