const fs=require('fs'),vm=require('vm'),assert=require('assert');
const archive=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'));
const games=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json')).games;
for(const path of ['index.html','integracion-app/index.html']){
 const src=fs.readFileSync(path,'utf8');
 const start=src.indexOf('function hipicaRaceSource('),end=src.indexOf('\n}',src.indexOf('function mergeHipicaArchive('))+2;
 const a=src.indexOf('function drawsHipicaDetails('),b=src.indexOf('function drawsLatestCard(',a);
 assert(start>=0&&end>start&&a>=0&&b>a,path);
 const context={HIPICA_DOCUMENTS:{},OFFICIAL_DRAWS_UI:games,LotoScanRules:{dateOf:d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)},drawsEsc:s=>String(s)};
 vm.createContext(context);vm.runInContext(src.slice(start,end)+'\n'+src.slice(a,b),context);
 assert.equal(context.mergeHipicaArchive(archive,games),Object.keys(archive).length);
 const render=(code,date)=>context.drawsHipicaDetails(code,date,games[code]?.[date]);
 const q=render('QUPL','2026-12-20'),l=render('LOTU','2026-12-20');
 for(const out of [q,l]){assert(out.includes('Caballos retirados · 2'));assert(out.includes('04 · 08'));assert(!out.includes('pendientes'));}
 assert(q.includes('C.4')&&!q.includes('C.1'));
 const q13=render('QUPL','2026-12-13'),l13=render('LOTU','2026-12-13');
 assert(q13.includes('C.1')&&q13.includes('07 · 09')&&q13.includes('C.5')&&q13.includes('06')&&!q13.includes('C.4'));
 assert(l13.includes('Sin retirados confirmados en la cuarta carrera.'));
 assert.equal(render('BONO','2026-12-20'),'');
 context.HIPICA_DOCUMENTS={};
 const missing=render('QUPL','2026-12-20');
 assert(missing.includes('pendientes en 5 carreras')&&!missing.includes('Sin retirados'));
 context.mergeHipicaArchive({'2026-12-20':archive['2026-12-20']},{LOTU:games.LOTU,QUPL:{}});
 const partial=render('QUPL','2026-12-20');
 assert(partial.includes('04 · 08')&&partial.includes('pendientes en 4 carreras'));
 assert(!partial.includes('Sin retirados'));
 const wrong=JSON.parse(JSON.stringify(games));wrong.LOTU['2026-12-20'].result.complementary=2;
 context.OFFICIAL_DRAWS_UI=wrong;
 const conflict=context.drawsHipicaDetails('QUPL','2026-12-20',wrong.QUPL['2026-12-20']);
 assert(conflict.includes('pendientes en 5 carreras')&&!conflict.includes('04 · 08'));
 console.log('OK '+path+': real withdrawals for 13 and 20 December, scope, missing/partial/conflicting data');
}
const shell=fs.readFileSync('integration/app-shell.js','utf8');
const refresh=shell.slice(shell.indexOf('async function refreshDraws('),shell.indexOf('async function refreshBalance('));
assert(refresh.includes('await getArchive().catch(()=>{})'));
assert(refresh.indexOf('ui.renderDraws(')<refresh.indexOf('await getArchive()'));
console.log('OK draw archive loads independently after rendering ordinary results');
