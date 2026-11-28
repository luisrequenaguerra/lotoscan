'use strict';
const fs=require('fs');
const {prepare101}=require('./lnac_modelo101');
const {prepare105}=require('./lnac_modelo105');
const {prepare113}=require('./lnac_modelo113');
const {calcLNAC82}=require('./lnac_modelo82');
function validate(d){
 let calc;
 if(d.modelDraw===82)calc=n=>Math.round(calcLNAC82(d,n, d.premioEspecial.serie===1?2:1,1).amount*100);
 else {const prepare={101:prepare101,105:prepare105,113:prepare113}[d.modelDraw];if(!prepare)throw Error('Modelo no admitido');const f=prepare(d);calc=n=>f(n).cents;}
 let total=0;
 for(let i=0;i<100000;i++){const v=calc(String(i).padStart(5,'0'));if(!Number.isSafeInteger(v)||v<0)throw Error('Importe inválido');total+=v;}
 const principals=[d.primerPremio,d.segundoPremio,...d.tercerosPremios];
 for(const p of principals)if(calc(p.decimo)!==p.prize)throw Error('Importe principal incoherente');
 return {model:d.modelDraw,totalBaseCents:total};
}
if(require.main===module){try{console.log(JSON.stringify(validate(JSON.parse(fs.readFileSync(process.argv[2],'utf8')))));}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={validate};
