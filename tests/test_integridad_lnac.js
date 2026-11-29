const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const section=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert(i>=0&&j>i,'Missing source section '+a);return html.slice(i,j)};
const engine=new Function('const LNAC_DRAWS_066={};\n'+section('function calcLNAC82(','\nfor(const d of LNAC_FIXTURES_066)')+'\n'+section('function checkLNAC067(','async function importLNAC066(')+'\nreturn {registerLNAC066,calcLNAC066,checkLNAC067};')();
const manifest=JSON.parse(fs.readFileSync('resultados/lnac/manifest.json','utf8'));
const clone=x=>JSON.parse(JSON.stringify(x));
let draws=0,controls=0,negative=0;
function rejected(d,mutate){const x=clone(d);mutate(x);assert.throws(()=>engine.registerLNAC066(x));negative++}
for(const item of manifest.draws){
 const d=JSON.parse(fs.readFileSync(item.file.slice(2),'utf8'));
 assert.equal(engine.registerLNAC066(d),item.date);draws++;
 const e=d.premioEspecial;
 const majors=[d.primerPremio,d.segundoPremio,...(d.tercerosPremios||[]),...(d.cuartosPremios||[]),...(d.quintosPremios||[])];
 for(const x of majors){
  const r=engine.calcLNAC066(d,x.decimo,e?((e.serie%10)+1):undefined,e?.fraccion);
  assert.equal(Math.round(r.amount*100),x.prize,item.date+' '+x.decimo);controls++;
 }
 if(e){
  const t={date:item.date,number:e.numero};
  assert.equal(engine.checkLNAC067(t).state,'pending');
  assert.equal(engine.checkLNAC067({...t,series:e.serie}).state,'pending');
  assert.equal(engine.checkLNAC067({...t,series:e.serie%10+1}).prize,d.primerPremio.prize/100);
  assert.equal(engine.checkLNAC067({...t,series:String(e.serie),fraction:String(e.fraccion)}).prize,e.premio/100);
  assert.equal(engine.checkLNAC067({...t,series:0,fraction:e.fraccion}).state,'pending');
  controls+=5;
 }
 if([88,102,112,108].includes(d.modelDraw)){
  rejected(d,x=>x.primerPremio.prize=0);
  rejected(d,x=>x.segundoPremio.decimo=x.primerPremio.decimo);
  rejected(d,x=>x.segundoPremio.prize=null);
 }
 if([88,102,112].includes(d.modelDraw)){
  rejected(d,x=>x.extraccionesDeDosCifras[0].prize=0);
  rejected(d,x=>x.extraccionesDeTresCifras.pop());
  rejected(d,x=>x.reintegros[0]=x.reintegros[1]);
 }
 if(d.modelDraw===112){
  rejected(d,x=>x.extraccionesDeCincoCifras.pop());
  rejected(d,x=>x.extraccionesDeCincoCifras[0].prize++);
  assert.equal(engine.checkLNAC067({date:item.date,number:d.primerPremio.decimo}).category,'Lotería Nacional · sorteo extraordinario');controls++;
 }
 if(d.modelDraw===108){
  rejected(d,x=>x.extraccionesDeCincoCifras.pop());
  rejected(d,x=>x.extraccionesDeCincoCifras[0].decimo=x.extraccionesDeCincoCifras[1].decimo);
  rejected(d,x=>x.quintosPremios[0].prize++);
  rejected(d,x=>x.lotoscan.complete=false);
 }
}
console.log('LNAC: '+draws+' draws; '+controls+' positive controls; '+negative+' invalid data rejections');
