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

const today='2026-12-06';
const real=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'))[today];
assert.deepEqual(Object.values(real.final).map(r=>r.winners[0]),[1,4,7,10,3]);
assert.deepEqual(Object.values(real.final).map(r=>r.withdrawn),[[],[5],[3],[6],[]]);
const {createPrizeEngine}=require('../integration/prize-engine.js');
const games={...all,LOTU:{}};
const engine=createPrizeEngine({games,hipica:{[today]:real}});
const check=picks=>engine.check({game:'quintuple',drawDate:today,drawCount:1,subscription:0,modality:'simple',amountCents:null,picks:picks.map(n=>[n])});
assert.equal(check([1,4,7,10,2,1]).prize,14.23);
assert.equal(check([1,4,7,10,2,6]).prize,5.87);
assert.equal(check([2,1,1,1,2,4]).state,'lost');
assert.equal(check([1,5,7,10,2,1]).prize,14.23,'withdrawn race 2 dorsal 5 substitutes to 4');
assert.equal(check([1,4,7,10,3,1]).state,'matched_unpaid');
assert.equal(check([1,4,7,10,3,1]).prize,0);
console.log('OK: real 6 December results, paid categories, withdrawn horse and zero-winner category');


// Actual Pineda jornada 76: the third-place dead heat does not affect the
// winning pair. Reject a flattened or inconsistent official rank structure.
const pineda='2026-12-08';
const pdoc=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'))[pineda];
assert.deepEqual(Object.values(pdoc.final).map(r=>r.winners[0]),[2,3,2,3,1]);
assert.deepEqual(Object.values(pdoc.final).map(r=>r.withdrawn),[[],[],[],[7],[]]);
assert.deepEqual(pdoc.final[5].rank_groups[2],{rank:3,dorsals:[2,4]});
for(const path of ['integration/prize-engine.js','integracion-app/index.html','preview-reconocimiento/index.html','index.html']){
 const src=fs.readFileSync(path,'utf8');
 const start=src.indexOf('function hipicaRaceSource('),end=src.indexOf('\n}',src.indexOf('function mergeHipicaArchive('))+2;
 const context={HIPICA_DOCUMENTS:{},LotoScanRules:{dateOf:d=>/^\d{4}-\d{2}-\d{2}$/.test(d)}};
 vm.createContext(context);vm.runInContext(src.slice(start,end),context);
 assert.equal(context.mergeHipicaArchive({[pineda]:pdoc},all),1,path+' Pineda');
 assert.equal(context.hipicaRaceRecord(pineda,4).final.withdrawn[0],7);
 for(const mutate of [
  d=>delete d.final[5].rank_groups,
  d=>d.final[5].rank_groups[3].rank=4,
  d=>d.final[5].rank_groups[0].dorsals.push(3),
  d=>d.sources[0].url=d.sources[0].url.replace('id=6','id=99'),
  d=>d.final[4].withdrawn=[],
 ]){
  const copy=JSON.parse(JSON.stringify(pdoc));mutate(copy);
  context.HIPICA_DOCUMENTS={};
  assert.equal(context.mergeHipicaArchive({[pineda]:copy},all),0,path+' reject malformed Pineda');
 }
}
const pengine=createPrizeEngine({games:all,hipica:{[pineda]:pdoc}});
const pcheck=picks=>pengine.check({game:'quintuple',drawDate:pineda,drawCount:1,subscription:0,modality:'simple',amountCents:null,picks:picks.map(n=>[n])});
for(const [picks,amount] of [
 [[2,3,2,3,1,3],944.21],
 [[2,3,2,3,1,4],57.21],
 [[2,3,2,3,2,3],3.47],
 [[2,3,2,3,2,4],3.47],
 [[2,3,2,7,1,3],3.47],
 [[1,1,1,1,2,4],0],
]){
 const r=pcheck(picks);assert.equal(r.state,amount?'won':'lost',JSON.stringify(picks));assert.equal(r.prize,amount);
}
assert.equal(pcheck([2,3,2,11,1,3]).state,'review');
// All 40,320 valid simple combinations, independent expected category.
let total=0;
for(let a=1;a<=4;a++)for(let b=1;b<=4;b++)for(let c=1;c<=6;c++)for(let d=1;d<=10;d++)for(let e=1;e<=7;e++)for(let f=1;f<=7;f++){
 if(e===f)continue;
 const hits=Number(a===2)+Number(b===3)+Number(c===2)+Number(d===3)+Number(e===1);
 const expected=hits===5?(f===3?944.21:57.21):hits===4?3.47:0;
 const r=pcheck([a,b,c,d,e,f]);assert.equal(r.prize,expected,[a,b,c,d,e,f].join(','));assert.equal(r.state,expected?'won':'lost');total++;
}
assert.equal(total,40320);
console.log('OK: Pineda 8 December, 40320 simple combinations, all prize categories, withdrawal and dead heat validated');

{
// Exact production meeting, with the official venue's dated linked program.
const day='2026-12-20',actual=JSON.parse(fs.readFileSync('resultados/hipica-complementaria.json'))[day];
assert.deepEqual(Object.values(actual.final).map(r=>r.winners[0]),[3,6,4,1,1]);
assert.deepEqual(Object.values(actual.final).map(r=>r.withdrawn),[[],[],[],[4,8],[]]);
for(const path of ['index.html','integration/prize-engine.js','integracion-app/index.html','preview-reconocimiento/index.html']){
 const src=fs.readFileSync(path,'utf8'),start=src.indexOf('function hipicaRaceSource('),end=src.indexOf('\n}',src.indexOf('function mergeHipicaArchive('))+2;
 const context={HIPICA_DOCUMENTS:{},LotoScanRules:{dateOf:d=>/^\d{4}-\d{2}-\d{2}$/.test(d)}};
 vm.createContext(context);vm.runInContext(src.slice(start,end),context);
 assert.equal(context.mergeHipicaArchive({[day]:actual},all),1,path+' official venue-linked program');
 assert.equal(Object.keys(context.HIPICA_DOCUMENTS[day].final).length,5);
 for(const mutate of [s=>delete s.official_page,s=>s.date='2026-12-19',s=>s.official_page='https://example.com/',s=>s.sha256='bad',s=>s.kind='race_result',s=>s.url='https://drive.google.com/anything']){
  const bad=JSON.parse(JSON.stringify(actual));mutate(bad.sources.find(s=>s.url.includes('drive.usercontent.google.com')));
  context.HIPICA_DOCUMENTS={};assert.equal(context.mergeHipicaArchive({[day]:bad},all),0,path+' reject invalid provenance');
 }
 const conflict=JSON.parse(JSON.stringify(actual));conflict.final[0+1].winners=[7];
 context.HIPICA_DOCUMENTS={};assert.equal(context.mergeHipicaArchive({[day]:conflict},all),0,path+' reject contradictory results');
}
for(const strictHorseEvidence of [false,true]){
 const engine=createPrizeEngine({games:all,hipica:{[day]:actual},strictHorseEvidence});
 const check=(picks,modality='simple')=>engine.check({game:'quintuple',drawDate:day,drawCount:1,subscription:0,modality,amountCents:null,picks:picks.map(n=>Array.isArray(n)?n:[n])});
 assert.equal(check([3,6,4,3,1,7]).prize,96.9);
 assert.equal(check([3,6,4,4,1,7]).prize,96.9); // withdrawn 4 -> effective 3
 assert.equal(check([1,4,2,3,2,3]).state,'lost');
 assert.equal(check([[3,1],6,4,4,1,7],'multiple').prize,96.9);
 assert.equal(check([20,6,4,4,1,7]).state,'review');
}
console.log('Real Dos Hermanas 20 Dec: official venue source, all 5 races, simple/multiple, withdrawals, loss and review OK');
}
