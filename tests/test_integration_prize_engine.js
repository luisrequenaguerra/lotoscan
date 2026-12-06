'use strict';
function runTests(create,{games,hipica,nationalDraw}){
 let n=0,results=[];
 const ok=(x,m)=>{if(!x)throw Error(m)};
 const eq=(x,y,m)=>ok(JSON.stringify(x)===JSON.stringify(y),m+': '+JSON.stringify([x,y]));
 const test=(label,fn)=>{fn();n++;};
 const clone=x=>JSON.parse(JSON.stringify(x));
 const engine=create({games,hipica,national:{'2026-12-03':nationalDraw}});
 const common=(game,drawDate)=>({game,drawDate,drawCount:1,subscription:0,modality:'simple',amountCents:null,complements:{},evidence:{}});
 const evidence=(r,keys)=>{r.evidence=Object.fromEntries(keys.map(k=>[k,{source:'manual',state:'confirmed'}]));return r};
 const select=(main,extra=[])=>({main,extra});
 const d=(code,date)=>games[code][date];
 const er=d('EMIL','2026-11-10'),br=d('BONO','2026-11-08'),pr=d('LAPR','2026-11-09'),gr=d('ELGR','2026-11-08'),dr=d('EDMS','2026-11-09'),qr=d('LAQU','2026-11-08'),gg=d('QGOL','2026-11-08'),lr=d('LOTU','2026-11-08'),hr=d('QUPL','2026-11-08');
 const receipts=[
 evidence({...common('euromillones',er.draw.date),selections:[select(er.result.numbers,er.result.stars)],complements:{elMillon:er.result.millon.combinacion}},['game','drawDate','modality','selections','complements.elMillon']),
 evidence({...common('bonoloto',br.draw.date),modality:'several',selections:[select(br.result.numbers),select([1,2,3,4,5,6])],complements:{reintegro:br.result.reintegro}},['game','drawDate','modality','selections','complements.reintegro']),
 {...common('primitiva',pr.draw.date),selections:[select(pr.result.numbers)],combinationCount:1,complements:{reintegro:pr.result.reintegro,joker:String(pr.result.joker.combinacion).padStart(7,'0')}},
 {...common('gordo',gr.draw.date),selections:[select(gr.result.numbers,[(gr.result.key_number+1)%10])],combinationCount:1},
 {...common('eurodreams',dr.draw.date),selections:[select(dr.result.numbers,[(dr.result.dream%5)+1])],combinationCount:1},
 {...common('quiniela',qr.draw.date),modality:'several',columns:[qr.result.quiniela_signs,Array(14).fill('1')],pleno:[...qr.result.pleno_15],elige:null,marked:[],conditions:{},jornada:qr.draw.jornada,season:qr.draw.temporada},
 {...common('quinigol',gg.draw.date),columns:[gg.result.quinigol_scores.map(x=>[x])],jornada:gg.draw.jornada,season:gg.draw.temporada},
 {...common('lototurf',lr.draw.date),selections:[select(lr.result.numbers,[lr.result.complementary])],combinationCount:1,complements:{reintegro:lr.result.reintegro}},
 {...common('quintuple',hr.draw.date),picks:[...hr.result.races,hr.result.second_fifth_race].map(x=>[x])},
 {...common('loteria_nacional','2026-12-03'),number:nationalDraw.primerPremio.decimo,series:null,fractions:[1,2],fractionCount:2,drawCode:null,productId:null}
 ];
 for(const r of receipts)test('Histórico '+r.game,()=>{
  ok(engine.validate(r).ready,r.game+' invalid: '+JSON.stringify(engine.validate(r)));
  const result=engine.check(r);results.push({game:r.game,state:result.state,prize:result.prize,periodic:result.periodic,message:result.message});
  ok(['won','lost','matched_unpaid','pending','candidate'].includes(result.state),r.game+' unknown state');
  ok(result.state!=='pending'||!result.message?.startsWith('No se pudo completar'),r.game+' runtime error');
  const empty=create();eq(empty.check(r).state,'pending',r.game+' missing history');
  eq(engine.check(clone(r)),result,r.game+' roundtrip');
 });
 test('Euromillones premio principal + Millón',()=>{let x=engine.check(receipts[0]);eq(x.state,'won','EMIL state');eq(x.prize,Number(er.prizes[0].amount_eur)+Number(er.prizes.find(p=>p.product==='EL_MILLON').amount_eur),'EMIL total');});
 test('Euromillones estrellas individuales',()=>{const r=clone(receipts[0]);r.modality='several';r.selections.push(select(er.result.numbers,Array.from({length:12},(_,i)=>i+1).filter(x=>!er.result.stars.includes(x)).slice(0,2)));r.complements.elMillon=[er.result.millon.combinacion,'ZZZ99999'];const x=engine.check(r);eq(x.state,'won','several state');eq(x.prize,Number(er.prizes[0].amount_eur)+Number(er.prizes[2].amount_eur)+Number(er.prizes.find(p=>p.product==='EL_MILLON').amount_eur),'different stars');});
 test('Bonoloto reintegro dos apuestas',()=>{const r=receipts[1],x=engine.check(r);eq(x.state,'won','refund');ok(x.components.some(c=>/^Reintegro/.test(c.label)&&c.amount===1),'refund total');});
 test('Gordo segunda categoría',()=>{const x=engine.check(receipts[3]);eq(x.prize,Number(gr.prizes[1].amount_eur),'gordo prize');});
 test('EuroDreams premio periódico',()=>{const x=engine.check(receipts[4]);eq(x.state,'won','periodic state');eq(x.prize,0,'cash');eq(x.periodic.map(p=>[p.monthly,p.months]),[[2000,60]],'monthly');});

 test('EuroDreams especial 03/12: 50.000 mensuales 360 meses, no efectivo',()=>{
  const d=games.EDMS['2026-12-03'],r={...common('eurodreams',d.draw.date),selections:[select(d.result.numbers,[d.result.dream])],combinationCount:1};
  const x=engine.check(r);eq(x.state,'won','special state');eq(x.prize,0,'not cash');eq(x.periodic.map(p=>[p.monthly,p.months]),[[50000,360]],'official special prize');
  eq(engine.check({...r,selections:[select(d.result.numbers,[(d.result.dream%5)+1])]}).state,'matched_unpaid','no second-category winners');
  const absent=Array.from({length:40},(_,i)=>i+1).filter(n=>!d.result.numbers.includes(n));
  const lower=engine.check({...r,selections:[select([...d.result.numbers.slice(0,5),absent[0]],[d.result.dream])]});
  eq(lower.state,'won','lower category');eq(lower.prize,717.91,'official five-number payout');
  eq(engine.check({...r,selections:[select(absent.slice(0,6),[d.result.dream])]}).state,'lost','no hits');
  const several=engine.check({...r,modality:'several',combinationCount:2,selections:[r.selections[0],select([...d.result.numbers.slice(0,5),absent[0]],[d.result.dream])]});
  eq(several.prize,717.91,'cash separately');eq(several.periodic.map(p=>[p.monthly,p.months]),[[50000,360]],'periodic separately');
 });
 test('EuroDreams especial: reparto único sobre tres premios y rechazo de importes incoherentes',()=>{
  const d=games.EDMS['2026-12-03'],r={...common('eurodreams',d.draw.date),selections:[select(d.result.numbers,[d.result.dream])],combinationCount:1};
  const withFirst=(amount,eu,es=0)=>{const g=clone(games);Object.assign(g.EDMS[d.draw.date].prizes[0],{amount_eur:String(amount),winners_europe:String(eu),winners:String(es)});return create({games:g}).check(r);};
  const divided=withFirst(13500000,4);eq(divided.state,'won','shared fund');eq(divided.prize,13500000,'54M / 4');eq(divided.periodic,[],'single payout');
  for(const [a,eu,es] of [[18000000,4,0],[18000001,1,0],[18000000,0,0],[18000000,1,2],[19000000,1,0]])eq(withFirst(a,eu,es).state,'pending','inconsistent '+[a,eu,es]);
 });
 test('Quiniela pleno acumulado',()=>{const x=engine.check(receipts[5]);eq(x.state,'won','quiniela');eq(x.prize,Number(qr.prizes[0].amount_eur)+Number(qr.prizes[1].amount_eur),'pleno total');});
 test('Atribución Quiniela sin alterar el total',()=>{const x=engine.check(receipts[5]);ok(x.rowPrizes.length===2,'rows');eq(x.rowPrizes.reduce((a,p)=>a+p.cents,0),Math.round(x.prize*100),'row sums');});
 test('Atribución Quinigol sin alterar el total',()=>{const x=engine.check(receipts[6]);eq(x.rowPrizes.reduce((a,p)=>a+p.cents,0),Math.round(x.prize*100),'row sums');});
 test('Nacional dos fracciones',()=>{const x=engine.check(receipts[9]);eq(x.state,'won','national');eq(x.prize,nationalDraw.primerPremio.prize*2/100,'two fractions');});
 test('Procedencia, identidad, incidencias y categoría ausente',()=>{for(const modify of [x=>x.source.provider='other',x=>x.draw.date='2026-11-11',x=>x.issues=['incomplete'],x=>x.prizes.pop()]){const g=clone(games);modify(g.EMIL[er.draw.date]);eq(create({games:g}).check(receipts[0]).state,'pending','invalid draw');}eq(engine.check({...receipts[0],drawCode:'999',evidence:{...receipts[0].evidence,drawCode:{source:'manual',state:'confirmed'}}}).state,'pending','wrong draw code');});
 test('Abono incompleto sin falso negativo',()=>{const r={...receipts[2],drawCount:3,subscription:1};const g=clone(games);delete g.LAPR['2026-11-12'];let x=create({games:g}).check(r);eq(x.state,'pending','pass state');eq(x.days.length,3,'pass days');ok(x.days.some(d=>d.state==='pending'),'missing day');});
 test('Entrada futura sin escrutinio',()=>{let r={...receipts[2],drawDate:'2027-01-02'};eq(engine.dates(r),['2027-01-02'],'future dates');eq(engine.check(r).state,'pending','future');});
 test('Entradas inválidas no se liquidan',()=>{for(const r of [null,{}, {...receipts[2],selections:[]},{...receipts[9],fractionCount:3}])eq(engine.check(r).state,'pending','malformed');});
 return {n,results};
}
const fs=require('node:fs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const result=runTests(require('../integration/prize-engine.js').createPrizeEngine,{games:read('resultados/selae-interfaz.json').games,hipica:read('resultados/hipica-complementaria.json'),nationalDraw:read('resultados/lnac/1330509097.json')});
console.log(JSON.stringify(result,null,2));
console.log('OK: '+result.n+' grupos del motor de premios');
