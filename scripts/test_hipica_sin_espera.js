const fs=require('fs'),vm=require('vm'),assert=require('assert');
const all=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
const date='2026-11-29',doc=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'))[date];
for(const path of ['integration/prize-engine.js','integracion-app/index.html','preview-reconocimiento/index.html']){
 const src=fs.readFileSync(path,'utf8');
 const start=src.indexOf('function hipicaRaceSource('),end=src.indexOf('\n}',src.indexOf('function mergeHipicaArchive('))+2;
 assert(start>=0&&end>start,path);
 const context={HIPICA_DOCUMENTS:{},LotoScanRules:{dateOf:d=>/^\d{4}-\d{2}-\d{2}$/.test(d)}};
 vm.createContext(context);vm.runInContext(src.slice(start,end),context);
 const onlyQ={QUPL:all.QUPL,LOTU:{}},onlyL={QUPL:{},LOTU:all.LOTU};
 assert.equal(context.mergeHipicaArchive({[date]:doc},onlyQ),1,path+' QUPL alone');
 assert.equal(Object.keys(context.HIPICA_DOCUMENTS[date].final).length,5);
 context.HIPICA_DOCUMENTS={};
 assert.equal(context.mergeHipicaArchive({[date]:doc},onlyL),1,path+' LOTU alone');
 assert.deepEqual(Object.keys(context.HIPICA_DOCUMENTS[date].final),['4']);
 assert.equal(context.mergeHipicaArchive({[date]:doc},all),1,path+' upgrade');
 assert.equal(Object.keys(context.HIPICA_DOCUMENTS[date].final).length,5);
 context.HIPICA_DOCUMENTS={};
 const bad=JSON.parse(JSON.stringify(all));bad.LOTU[date].result.complementary=99;
 assert.equal(context.mergeHipicaArchive({[date]:doc},bad),0,path+' conflict');
 const wrong=JSON.parse(JSON.stringify(doc));wrong.jornada++;
 assert.equal(context.mergeHipicaArchive({[date]:wrong},onlyQ),0,path+' wrong identity');
}
console.log('OK: independent horse evidence, safe partial upgrade and conflict rejection across all three engines');
