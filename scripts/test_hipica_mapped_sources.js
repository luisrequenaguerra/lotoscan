const fs=require('fs'),vm=require('vm'),assert=require('assert');
const old=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'))['2026-11-29'];
const date='2027-01-03',url='https://www.loteriasyapuestas.es/f/loterias/documentos/Qu%C3%ADntuple%20Plus/Programas%20de%20carreras/Temporada%202027/PROGRAMA_DE_CARRERAS_APUESTA_H%C3%8DPICA_03_01_27.pdf';
for(const path of ['index.html','integracion-app/index.html','preview-reconocimiento/index.html','integration/prize-engine.js']){
 const code=fs.readFileSync(path,'utf8'),start=code.indexOf('function hipicaRaceSource('),end=code.indexOf('\n}',code.indexOf('function mergeHipicaArchive('))+2;
 const ctx={HIPICA_DOCUMENTS:{},LotoScanRules:{dateOf:d=>/^\d{4}-\d{2}-\d{2}$/.test(d)}};vm.createContext(ctx);vm.runInContext(code.slice(start,end),ctx);
 for(const [provider,id,venue] of [['JCE',1,'Hipódromo de La Zarzuela'],['JCE',2,'Gran Hipódromo de Andalucía'],['JCE',3,'Hipódromo de San Sebastián'],['JCE',6,'Hipódromo de Pineda'],['JCE',10,'Hipódromo de Sanlúcar de Barrameda'],['FBT',1,'Hipódromo de Son Pardo'],['FBT',2,'Hipódromo de Manacor']]){
  const doc=JSON.parse(JSON.stringify(old));Object.assign(doc,{date,season:2027,venue,withdrawals:[]});
  const proof={kind:'official_program_mapping',date,provider,venue_id:id,program_url:url,program_sha256:'a'.repeat(64),mapping:Object.fromEntries([1,2,3,4,5].map(i=>[i,provider==='JCE'?i:{ordinal:i+1,id:10000+i}])),meeting_id:123,meeting_sha256:'b'.repeat(64),calendar_sha256:'c'.repeat(64)};
  doc.sources=[{kind:'program',url,sha256:proof.program_sha256,races:[1,2,3,4,5]}];
  for(let i=1;i<=5;i++){
   for(const kind of ['race_program','race_result']){
    const source=provider==='JCE'?'https://jockey-club.es/datos-de-jornada/?date=20270103&id='+id:'https://federaciobaleardetrot.com/verCarrera.php?idCarrera='+(10000+i)+'&idTipo='+(kind==='race_result'?3:1);
    doc.sources.push({kind,url:source,sha256:'d'.repeat(64),races:[i],provenance:proof});
    if(kind==='race_result')Object.assign(doc.final[i],{source,confirmed:date});
   }
  }
  for(let i=1;i<=5;i++)assert(ctx.hipicaRaceRecord(date,i,{[date]:doc}),path+' '+venue+' '+i);
  const bad=JSON.parse(JSON.stringify(doc));bad.sources[1].provenance.program_sha256='e'.repeat(64);
  assert.equal(ctx.hipicaRaceRecord(date,1,{[date]:bad}),null);
 }
}
console.log('All seven venues accepted with valid mapped-source provenance; altered proof rejected.');
