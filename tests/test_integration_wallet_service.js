'use strict';
function runTests(engine,wallet,service,games,national){
 let n=0;const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify([a,b]));};const ok=(a,msg)=>{if(!a)throw Error(msg);};const test=(label,fn)=>{try{fn();n++;}catch(e){throw Error(label+': '+e.message);}};
 const clone=x=>JSON.parse(JSON.stringify(x));
 const mk=(r,id='new:1')=>service.make({id,receipt:r,origin:'manual',createdAt:'2026-12-05T17:00:00Z'});
 const base=(game,date,number,extra,more={})=>({id:1,game,date,number,entries:[number],extra,price:null,...more});
 const draw=(code,date)=>games[code][date];
 const e=draw('EMIL','2026-11-10'),b=draw('BONO','2026-11-08'),p=draw('LAPR','2026-11-09'),g=draw('ELGR','2026-11-08'),d=draw('EDMS','2026-11-09'),q=draw('LAQU','2026-11-08'),s=draw('QGOL','2026-11-08'),l=draw('LOTU','2026-11-08'),h=draw('QUPL','2026-11-08');
 const line=a=>a.map(x=>String(x).padStart(2,'0')).join(' '),qline=q.result.quiniela_signs.join('');
 const legacy=[
 base('euromillones',e.draw.date,line(e.result.numbers),line(e.result.stars),{elMillon:e.result.millon.combinacion,price:2.5}),
 base('bonoloto',b.draw.date,line(b.result.numbers),String(b.result.reintegro),{entries:[line(b.result.numbers),'01 02 03 04 05 06']}),
 base('primitiva',p.draw.date,line(p.result.numbers),String(p.result.reintegro),{joker:String(p.result.joker.combinacion).padStart(7,'0')}),
 base('gordo',g.draw.date,line(g.result.numbers),String((g.result.key_number+1)%10)),
 base('eurodreams',d.draw.date,line(d.result.numbers),String(d.result.dream%5+1)),
 base('quiniela',q.draw.date,qline,[...q.result.pleno_15].join('-'),{entries:[qline,'11111111111111'],elige8:[0,1,2,3,4,5,6,7]}),
 base('quinigol',s.draw.date,s.result.quinigol_scores.map(x=>[...x].join('-')).join(', '),''),
 base('lototurf',l.draw.date,line(l.result.numbers),String(l.result.complementary),{horse:String(l.result.complementary),reintegro:String(l.result.reintegro)}),
 base('quintuple_plus',h.draw.date,line([...h.result.races,h.result.second_fifth_race]),String(h.result.second_fifth_race),{racePicks:[...h.result.races,h.result.second_fifth_race]}),
 {id:1,game:'loteria_nacional',date:'2026-12-03',number:national.primerPremio.decimo,series:null,fraction:1,price:3}
 ];
 const wrap=t=>({kind:'legacy',schemaVersion:1,id:'old:'+t.game,original:t});
 for(const t of legacy)test('Legado '+t.game,()=>{const before=clone(t),a=service.adaptLegacy(t);ok(a.ready,t.game+': '+a.message);eq(t,before);const r=mk(a.receipt,'new:'+t.game);eq(service.checkRecord(wrap(t)),service.checkRecord(r));eq(service.checkRecord(clone(r)),service.checkRecord(r));});
 test('No inventar columnas ni estrellas',()=>{for(const t of [{...legacy[1],entries:[legacy[1].number]},{...legacy[5],entries:[qline]},{...legacy[0],entries:[legacy[0].number,'01 02 03 04 05']},{...legacy[2],extra:''}])eq(service.checkRecord(wrap(t)).state,'pending');});
 test('Elige8 base cero a uno',()=>eq(service.adaptLegacy(legacy[5]).receipt.elige,[1,2,3,4,5,6,7,8]));
 test('Precio en céntimos y no inferir precio legado',()=>{eq(mk(service.adaptLegacy(legacy[0]).receipt).price,{cents:250,source:'manual',rateId:null});eq(mk(service.adaptLegacy(legacy[1]).receipt).price.cents,100);eq(service.balance([wrap(legacy[1])]).missingPrice,1);});
 test('Tarifas deportivas, hípica y Nacional',()=>{for(const i of [5,6,7,8]){const r=mk(service.adaptLegacy(legacy[i]).receipt);ok(r.price.cents>0&&r.price.rateId,'rate '+i);}const r=service.adaptLegacy({...legacy[9],price:null}).receipt;delete r.modality;eq(mk(r).price.cents,300);});
 test('Futuro guardado y pendiente',()=>{const r={...service.adaptLegacy(legacy[2]).receipt,drawDate:'2027-01-02'},record=mk(r);eq(record.drawDates,['2027-01-02']);eq(service.checkRecord(record).state,'pending');});
 test('Balance periódico',()=>{const r=mk(service.adaptLegacy(legacy[4]).receipt),x=service.balance([r]);eq(x.won,1);eq(x.cashPrizesCents,0);eq(x.periodic.map(p=>[p.monthlyCents,p.months]),[[200000,60]]);ok(x.provisional,'periodic');});
 test('Balance de premios y filtros',()=>{const r=mk(service.adaptLegacy(legacy[9]).receipt),x=service.balance([r],'month','2026-12-05');eq(x.spentCents,300);eq(x.cashPrizesCents,national.primerPremio.prize);eq(x.netCashCents,national.primerPremio.prize-300);eq(service.balance([r],'month','2027-01-01').count,0);});
 test('Persistencia y restauración',()=>{const backup={format:'lotoscan-backup',version:1,storageKey:wallet.LEGACY_KEY,tickets:[legacy[0],legacy[0]]};let w=service.restoreBackup(backup);eq(w.records.map(x=>x.original),backup.tickets);const r=mk(service.adaptLegacy(legacy[9]).receipt);w=wallet.append(w,r).wallet;const m=new Map();const st={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};wallet.write(st,null,w);eq(service.restoreBackup(service.exportBackup(wallet.read(st).wallet)),w);eq(service.checkRecord(wallet.read(st).wallet.records[2]),service.checkRecord(r));});
 test('Edición sin arrastrar veredicto anterior',()=>{let r=mk(service.adaptLegacy(legacy[9]).receipt);const before=service.checkRecord(r);let w=wallet.append(wallet.empty(),r).wallet;const next=mk({...r.receipt,drawDate:'2027-01-02'});w=wallet.replace(w,r.id,next);eq(service.checkRecord(w.records[0]).state,'pending');ok(before.state==='won','old');});
 test('Calendario guardado incompatible queda pendiente',()=>{const r=mk(service.adaptLegacy(legacy[2]).receipt);r.drawDates=['2027-01-02'];eq(service.checkRecord(r).state,'pending');});
 test('Mezcla segura de copias modernas',()=>{
  const r=mk(service.adaptLegacy(legacy[9]).receipt),w=wallet.append(wallet.empty(),r).wallet,other={...r,id:'another'};
  const incoming=wallet.append(w,other,{allowSimilar:true}).wallet,backup=service.exportBackup(incoming),a=service.mergeBackup(w,backup);
  eq(a.added,1);eq(a.unchanged,1);eq(a.wallet.records,[r,other]);eq(service.mergeBackup(a.wallet,backup).status,'unchanged');
  const edited=mk({...r.receipt,drawDate:'2027-01-02'});const conflict=service.mergeBackup(w,service.exportBackup(wallet.replace(w,r.id,edited)));eq(conflict.status,'conflict');eq(w.records,[r]);
 });
 test('Importación anterior opcional junto a boletos actuales',()=>{
  const r=mk(service.adaptLegacy(legacy[9]).receipt),w=wallet.append(wallet.empty(),r).wallet,b={format:'lotoscan-backup',version:1,storageKey:wallet.LEGACY_KEY,tickets:[legacy[0],legacy[0]]};
  const a=service.mergeBackup(w,b);eq(a.added,2);eq(a.wallet.records[0],r);eq(service.mergeBackup(a.wallet,b).added,0);
 });
 test('Copia nueva estructuralmente válida pero con apuestas inválidas no se incorpora',()=>{
  const r=mk(service.adaptLegacy(legacy[9]).receipt),bad={...r,receipt:{...r.receipt,number:'999999'}},w=wallet.empty();
  let rejected=false;try{service.mergeBackup(w,service.exportBackup({...w,records:[bad]}));}catch{rejected=true;}ok(rejected,'invalid');eq(w.records.length,0);
 });

 // Fase 6a: ciclo de vida de resguardos nuevos normalizados, no cámara física.
 for(const t of legacy)test('Ciclo transversal '+t.game,()=>{
  const r={...service.adaptLegacy(t).receipt,amountCents:275};r.evidence.amountCents={source:'manual',state:'confirmed'};
  const snapshot=clone(r),createdAt='2026-12-05T17:00:00Z';
  const create=(id,origin,receipt=r)=>service.make({id,receipt,origin,createdAt});
  const manual=create('cycle:manual','manual'),recognized=create('cycle:recognized',t.game==='loteria_nacional'?'barcode':'qr');
  eq(r,snapshot);eq(manual.receipt,recognized.receipt);eq(manual.drawDates,recognized.drawDates);
  eq(manual.price,{cents:275,source:'manual',rateId:null});eq(recognized.price,manual.price);
  const expected=engine.check(r);
  // Hípica may remain pending without the complementary race archive.
  if(!['lototurf','quintuple_plus'].includes(t.game))ok(expected.state!=='pending',t.game+' fixture must be settled');
  eq(service.checkRecord(manual),expected);eq(service.checkRecord(recognized),expected);
  const m=new Map([[wallet.LEGACY_KEY,'sentinel']]);
  const st={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
  let w=wallet.append(wallet.empty(),manual).wallet;
  const candidate=wallet.append(w,recognized);eq(candidate.status,'review_duplicate');eq(candidate.wallet,w);
  w=wallet.append(w,recognized,{allowSimilar:true}).wallet;
  wallet.write(st,null,w);const loaded=wallet.read(st);eq(loaded.wallet.records,[manual,recognized]);
  for(const saved of loaded.wallet.records){eq(service.checkRecord(saved),expected);ok(!Object.hasOwn(saved,'result'),'no cached result');}
  const updated=create(manual.id,manual.origin,{...r,amountCents:375});
  const edited=wallet.replace(loaded.wallet,manual.id,updated);
  eq(edited.records,[updated,recognized]);eq(updated.createdAt,manual.createdAt);eq(service.checkRecord(updated),expected);
  const totals=service.balance(edited.records);
  eq(totals.count,2);eq(totals.spentCents,650);
  eq(totals.cashPrizesCents,expected.state==='won'?Math.round(expected.prize*100)*2:0);
  eq(totals.netCashCents,totals.cashPrizesCents-650);
  if(expected.state==='pending')eq(totals.pending,2);
  const before=clone(edited);let rejected=false;
  try{create(manual.id,manual.origin,{...r,drawDate:'2026-02-30'});}catch{rejected=true;}
  ok(rejected,'invalid edit must be rejected');eq(edited,before);
  eq(service.restoreBackup(service.exportBackup(edited)),edited);
  const remaining=wallet.remove(edited,manual.id);eq(remaining.records,[recognized]);
  wallet.write(st,loaded.raw,remaining);eq(wallet.read(st).wallet,remaining);eq(st.getItem(wallet.LEGACY_KEY),'sentinel');
  eq(service.balance(remaining.records).spentCents,275);eq(service.checkRecord(remaining.records[0]),expected);
 });
 test('Conflicto y fallo de escritura no sustituyen el snapshot',()=>{
  const r=mk(service.adaptLegacy(legacy[9]).receipt),w=wallet.append(wallet.empty(),r).wallet;
  let raw=JSON.stringify(w),writes=0;
  const st={getItem:()=>raw,setItem:()=>{writes++;throw Error('QuotaExceededError');}};
  const snapshot=wallet.read(st),next=wallet.remove(w,r.id);
  let failed=false;try{wallet.write(st,'old snapshot',next);}catch{failed=true;}
  ok(failed,'stale write');eq(writes,0);eq(raw,snapshot.raw);
  failed=false;try{wallet.write(st,snapshot.raw,next);}catch{failed=true;}
  ok(failed,'quota failure');eq(writes,1);eq(raw,snapshot.raw);eq(wallet.read(st).wallet,w);
 });

 // Fase 6c: accounting expectations independent of the balance implementation.
 const createEngine=require('../integration/prize-engine.js').createPrizeEngine;
 const createService=require('../integration/wallet-service.js').createWalletService;
 const withData=(data)=>createService(wallet,createEngine(data));
 const money=n=>Math.round(Number(n)*100);
 const ed=games.EDMS['2026-12-03'];
 const dreamReceipt={game:'eurodreams',drawDate:'2026-12-03',drawCode:null,drawCount:1,subscription:0,modality:'simple',selections:[{main:ed.result.numbers,extra:[ed.result.dream]}],combinationCount:1,complements:{},amountCents:null,evidence:{}};
 const nationalReceipt={...service.adaptLegacy({...legacy[9],price:null}).receipt,number:national.primerPremio.decimo};
 const noData=withData({games:{}}),record=(svc,r,id)=>svc.make({id,receipt:r,origin:'manual',createdAt:'2026-12-05T17:00:00Z'});
 test('Nacional: precio desconocido antes del sorteo y recuperado sin modificar registro',()=>{
  const r=record(noData,nationalReceipt,'late:national'),before=clone(r);
  eq(r.price.source,'unknown');eq(noData.balance([r]).missingPrice,1);
  const x=service.balance([r]);eq(x.spentCents,300);eq(x.estimatedPrice,1);eq(x.missingPrice,0);eq(x.cashPrizesCents,national.primerPremio.prize);eq(r,before);
 });
 test('Nacional: importe manual y tarifa previamente registrada conservados',()=>{
  const r=record(noData,{...nationalReceipt,amountCents:700},'manual:national');
  eq(service.balance([r]).spentCents,700);eq(service.balance([r]).estimatedPrice,0);
  const saved=record(service,nationalReceipt,'tariff:national');eq(noData.balance([saved]).spentCents,300);eq(noData.balance([saved]).pending,1);
  eq(service.balance([wrap({...legacy[9],price:null})]).missingPrice,1);
 });
 test('EuroDreams especial de 50.000 euros mensuales excluido del saldo monetario',()=>{
  const r=mk(dreamReceipt,'dream:special'),x=service.balance([r]);eq(x.spentCents,250);eq(x.cashPrizesCents,0);eq(x.netCashCents,-250);
  eq(x.periodic.map(p=>[p.monthlyCents,p.months]),[[5000000,360]]);eq(x.partialPeriodic,[]);eq(x.won,1);
 });
 test('EuroDreams abono: mensualidad parcial visible sin computarla dos veces',()=>{
  const first=games.EDMS['2026-11-09'],r={...dreamReceipt,drawDate:'2026-11-09',subscription:1,drawCount:2,selections:[{main:first.result.numbers,extra:[first.result.dream%5+1]}]};
  const complete=clone(games),missing=clone(games);delete missing.EDMS['2026-11-12'];
  const svc=withData({games:missing}),saved=record(svc,r,'pass:periodic'),x=svc.balance([saved]);
  eq(saved.drawDates,['2026-11-09','2026-11-12']);eq(x.spentCents,500);eq(x.pending,1);eq(x.cashPrizesCents,0);eq(x.periodic,[]);
  eq(x.partialPeriodic.map(p=>[p.monthlyCents,p.months]),[[200000,60]]);eq(x.partialCashCents,0);
  const y=withData({games:complete}).balance([saved]);eq(y.pending,0);eq(y.partialPeriodic,[]);eq(y.partialCashCents,0);eq(y.periodic[0].monthlyCents,200000);eq(y.spentCents,500);
 });
 test('Primitiva abono: premio de Joker y reintegro parcial excluidos hasta liquidación',()=>{
  const first=games.LAPR['2026-11-09'],wrong=Array.from({length:49},(_,i)=>i+1).filter(n=>!first.result.numbers.includes(n)).slice(0,6);
  const r={...service.adaptLegacy(legacy[2]).receipt,amountCents:null,subscription:1,drawCount:3,selections:[{main:wrong,extra:[]}],complements:{reintegro:first.result.reintegro,joker:String(first.result.joker.combinacion).padStart(7,'0')}};
  const missing=clone(games);delete missing.LAPR['2026-11-12'];delete missing.LAPR['2026-11-14'];
  const svc=withData({games:missing}),saved=record(svc,r,'pass:cash'),x=svc.balance([saved]);
  eq(x.pending,1);eq(x.spentCents,600);eq(x.cashPrizesCents,0);eq(x.partialCashCents,100000100);eq(x.netCashCents,-600);
  const y=service.balance([saved]);eq(y.pending,0);eq(y.partialCashCents,0);ok(y.cashPrizesCents>=100000100,'complete award');eq(y.spentCents,600);
 });
 test('Múltiple Bonoloto: siete combinaciones, reintegros por apuesta y gasto único',()=>{
  const w=b.result,main=[...w.numbers.slice(0,3),...Array.from({length:49},(_,i)=>i+1).filter(n=>!w.numbers.includes(n)).slice(0,4)];
  const r={...service.adaptLegacy(legacy[1]).receipt,modality:'multiple',multipleSize:7,selections:[{main,extra:[]}],amountCents:null};
  const x=service.balance([mk(r,'multiple:bono')]);eq(x.spentCents,350);eq(x.cashPrizesCents,4*money(b.prizes[4].amount_eur)+350);eq(x.count,1);eq(x.won,1);
 });
 test('Abono entre años: todo el coste se asigna a la primera fecha',()=>{
  const r={...dreamReceipt,drawDate:'2026-12-31',subscription:2,drawCount:3};
  const saved=mk(r,'pass:year');eq(saved.drawDates,['2026-12-31','2027-01-04','2027-01-07']);
  const a=service.balance([saved],'year','2026-12-31'),b=service.balance([saved],'year','2027-01-01');
  eq(a.count,1);eq(a.spentCents,750);eq(a.pending,1);eq(b.count,0);eq(b.spentCents,0);
 });
 test('Cartera mixta: neto, estados, filtros, no alteración y ausencia de doble cómputo',()=>{
  const a=mk(nationalReceipt,'mix:n'),b=mk(dreamReceipt,'mix:e'),c=mk({...nationalReceipt,drawDate:'2027-01-02'},'mix:future');
  const records=[a,b,c,wrap({...legacy[9],date:'invalid',price:null})],before=clone(records);
  const x=service.balance(records,'month','2026-12-06');eq(x.count,2);eq(x.spentCents,550);eq(x.cashPrizesCents,national.primerPremio.prize);eq(x.netCashCents,national.primerPremio.prize-550);eq(x.won,2);eq(x.undated,1);
  const y=service.balance(records);eq(y.count,4);eq(y.pending,2);eq(y.missingPrice,2);eq(y.periodic.length,1);eq(y.count,y.won+y.lost+y.unpaid+y.pending);eq(records,before);
 });

 // Fase 6d: loss of result availability must not destroy valid receipts.
 test('Diez juegos sin histórico: todos pendientes y cartera íntegra',()=>{
  const records=legacy.map(t=>record(noData,service.adaptLegacy(t).receipt,'offline:'+t.game));
  const snapshot=clone(records);
  for(const r of records)eq(noData.checkRecord(r).state,'pending');
  const x=noData.balance(records);eq(x.count,10);eq(x.pending,10);eq(x.won,0);eq(x.lost,0);eq(x.cashPrizesCents,0);eq(x.periodic,[]);ok(x.provisional,'offline provisional');
  let w=wallet.empty();for(const r of records)w=wallet.append(w,r).wallet;
  const m=new Map(),storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};
  wallet.write(storage,null,w);const loaded=wallet.read(storage).wallet;
  eq(loaded.records,snapshot);
  for(const r of loaded.records){const actual=service.checkRecord(r);if(!['lototurf','quintuple'].includes(r.receipt.game))ok(actual.state!=='pending',r.receipt.game+' recovery');}
  eq(wallet.read(storage).wallet.records,snapshot);
 });
 test('Escrutinio incompleto recibido después de uno completo: no declarar pérdida',()=>{
  const r=mk(service.adaptLegacy(legacy[1]).receipt),saved=clone(r),broken=clone(games);
  broken.BONO['2026-11-08'].prizes.pop();
  const svc=withData({games:broken}),x=svc.balance([r]);
  eq(svc.checkRecord(r).state,'pending');eq(x.pending,1);eq(x.lost,0);eq(x.cashPrizesCents,0);
  eq(service.checkRecord(r).state,'won');eq(r,saved);
 });
 test('Almacenamiento inaccesible o dañado: rechazo sin escritura ni reinicialización',()=>{
  const corrupt='{invalid JSON';let writes=0,raw=corrupt;
  const storage={getItem:()=>raw,setItem:()=>{writes++;}};
  let error='';try{wallet.read(storage);}catch(e){error=e.message;}
  ok(error.includes('datos incompatibles'),'corrupt');eq(writes,0);eq(raw,corrupt);
  const blocked={...storage,getItem:()=>{throw Error('SecurityError');}};
  try{wallet.read(blocked);}catch(e){error=e.message;}
  ok(error.includes('almacenamiento local no está disponible'),'access');eq(writes,0);
  try{wallet.write(blocked,null,wallet.empty());}catch(e){error=e.message;}
  ok(error.includes('acceder al almacenamiento local'),'write access');eq(writes,0);eq(raw,corrupt);
 });
 return n;
}
const fs=require('node:fs');const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));const games=read('resultados/selae-interfaz.json').games,national=read('resultados/lnac/1330509097.json');const engine=require('../integration/prize-engine.js').createPrizeEngine({games,national:{'2026-12-03':national}});const wallet=require('../integration/wallet-v1.js');const service=require('../integration/wallet-service.js').createWalletService(wallet,engine);console.log('OK: '+runTests(engine,wallet,service,games,national)+' grupos de integración cartera/motor');
