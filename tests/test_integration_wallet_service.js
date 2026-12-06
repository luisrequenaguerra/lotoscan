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
 return n;
}
const fs=require('node:fs');const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));const games=read('resultados/selae-interfaz.json').games,national=read('resultados/lnac/1330509097.json');const engine=require('../integration/prize-engine.js').createPrizeEngine({games,national:{'2026-12-03':national}});const wallet=require('../integration/wallet-v1.js');const service=require('../integration/wallet-service.js').createWalletService(wallet,engine);console.log('OK: '+runTests(engine,wallet,service,games,national)+' grupos de integración cartera/motor');
