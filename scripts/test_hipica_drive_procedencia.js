const fs=require('fs'),vm=require('vm'),assert=require('assert');
const archive=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'));
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const clone=x=>JSON.parse(JSON.stringify(x));
for(const path of ['index.html','integration/prize-engine.js','integracion-app/index.html','preview-reconocimiento/index.html']){
 const src=fs.readFileSync(path,'utf8'),start=src.indexOf('function hipicaRaceSource('),end=src.indexOf('\n}',src.indexOf('function mergeHipicaArchive('))+2;
 const context={HIPICA_DOCUMENTS:{},LotoScanRules:{dateOf:d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)}};
 assert(start>=0&&end>start,path);
 vm.createContext(context);vm.runInContext(src.slice(start,end),context);
 for(const date of ['2026-12-13','2026-12-20']){
  const doc=archive[date];
  assert(doc&&Object.keys(doc.final).length===5);
  context.HIPICA_DOCUMENTS={};
  assert.equal(context.mergeHipicaArchive({[date]:doc},games),1,path+' '+date+' both games');
  for(let i=1;i<=5;i++){
   const rec=context.hipicaRaceRecord(date,i);
   assert(rec?.final);assert.deepEqual(clone(rec.withdrawn),doc.final[i].withdrawn);
  }
  context.HIPICA_DOCUMENTS={};
  assert.equal(context.mergeHipicaArchive({[date]:doc},{QUPL:{},LOTU:games.LOTU}),1,path+' LOTU alone');
  assert.deepEqual(Object.keys(context.HIPICA_DOCUMENTS[date].final),['4']);
  assert.equal(context.mergeHipicaArchive({[date]:doc},games),1,path+' upgrade');
  for(const mutate of [
   d=>d.sources[0].sha256='a'.repeat(64),
   d=>d.sources[0].url=d.sources[0].url.replace(/id=[^&]+/,'id='+'x'.repeat(30)),
   d=>d.sources[0].kind='race_result',
   d=>d.sources[0].races=[1,2,3,4],
   d=>d.venue='Otro hipódromo',
   d=>d.final[4].withdrawn=[],
   d=>d.sources[0].url+='&extra=1',
  ]){
   const bad=clone(doc);mutate(bad);context.HIPICA_DOCUMENTS={};
   if(date==='2026-12-13'&&JSON.stringify(doc)===JSON.stringify(bad))continue;
   assert.equal(context.mergeHipicaArchive({[date]:bad},games),0,path+' reject altered source or final');
  }
 }
 const date='2026-12-27',doc={venue:'Gran Hipódromo de Andalucía'};
 const id='A'.repeat(30);
 const program={kind:'race_program',races:[1,2,3,4,5],url:'https://drive.usercontent.google.com/download?id='+id+'&export=download&confirm=t',sha256:'b'.repeat(64),provenance:{kind:'official_event_link',date,label:'PARTICIPANTES DEFINITIVOS GHA 27-12-2026',event_url:'https://www.granhipodromodeandalucia.es/?tribe_events=cuarta-jornada-de-carreras-de-la-temporada-2026-2027',event_sha256:'c'.repeat(64),link:'https://drive.google.com/file/d/'+id+'/view'}};
 assert.equal(context.hipicaSourceRecord(program,date,doc),true);
 for(const mutate of [s=>delete s.provenance,s=>s.provenance.date='2026-12-20',s=>s.provenance.event_url='https://evil.example/?tribe_events=test',s=>s.provenance.label='INSCRIPCIONES',s=>s.provenance.event_sha256='wrong',s=>s.provenance.link=s.provenance.link.replace(id,'X'.repeat(30)),s=>s.kind='race_result']){
  const bad=clone(program);mutate(bad);assert.equal(context.hipicaSourceRecord(bad,date,doc),false,path+' future source tampering');
 }
 console.log('OK '+path+': 13 and 20 December, five races, partial upgrade, Drive restricted to official programs, malformed evidence rejected');
}
