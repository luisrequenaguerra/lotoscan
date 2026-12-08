'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createPrizeEngine}=require('../integration/prize-engine.js');
const wallet=require('../integration/wallet-v1.js');
const {createWalletService}=require('../integration/wallet-service.js');
const {games}=JSON.parse(fs.readFileSync('resultados/selae-interfaz.json','utf8'));
const season='2026-2027';
// Fixed historical cutoff for the fixture; the repository keeps accumulating draws.
for(const code of ['LAQU','QGOL'])for(const date of Object.keys(games[code]))if(date>'2026-12-06')delete games[code][date];
for(const [game,code,number,next,id] of [['quiniela','LAQU',27,28,'1331106073'],['quinigol','QGOL',29,30,'1331107083']]){
 const official=games[code]['2026-12-06'];
 assert.ok(official);assert.equal(Number(official.draw.jornada),number);
 const calendar={jornadas:[
  {game_id:code,jornada:number,inicio:'2026-12-05',fin:'2026-12-06',estado:'por_confirmar'},
  {game_id:code,jornada:next,temporada:season,inicio:'2026-12-09',fin:'2026-12-10',fecha_sorteo:'2026-12-09',estado:'horarios_confirmados',fuente_confirmacion:'fechav3',id_sorteo:id},
  {game_id:code,jornada:next+1,inicio:'2026-12-12',fin:'2026-12-13',estado:'por_confirmar'},
  {game_id:code,jornada:next+2,inicio:'2027-07-01',fin:'2027-07-02',estado:'por_confirmar'}
 ]};
 const engine=createPrizeEngine({games}),rows=engine.sportsJornadas(game,calendar);
 const row=n=>rows.find(x=>x.season===season&&x.jornada===String(n));
 assert.equal(row(number).date,'2026-12-06');assert.equal(row(number).start,'2026-12-05');assert.equal(row(number).status,'published');
 assert.equal(row(next).status,'confirmed');assert.equal(row(next+1).status,'provisional');assert.equal(row(next+2),undefined);
 const receipt={game,drawDate:'2026-12-05',drawCode:null,drawCount:1,subscription:0,jornada:String(number),season,amountCents:null,
  modality:game==='quiniela'?'several':'simple',columns:game==='quiniela'?[official.result.quiniela_signs,official.result.quiniela_signs]:[official.result.quinigol_scores.map(s=>[s.replace('-','')])],
  ...(game==='quiniela'?{pleno:[...official.result.pleno_15.replace(/-/g,'')],elige:null,marked:[],conditions:{}}:{}),
  evidence:{jornada:{source:'manual',state:'confirmed'},season:{source:'manual',state:'confirmed'}}};
 const exact=engine.check({...receipt,drawDate:'2026-12-06'}),resolved=engine.check(receipt);
 assert.ok(['won','lost','matched_unpaid'].includes(exact.state));
 assert.equal(resolved.state,exact.state);assert.equal(resolved.prize,exact.prize);assert.deepEqual(resolved.components,exact.components);
 assert.equal(resolved.draw.draw.date,'2026-12-06');
 assert.equal(engine.check({...receipt,season:'2025-2026'}).state,'pending');
 assert.equal(engine.check({...receipt,drawCode:'999'}).state,'pending');
 const dateOnly={...receipt,drawDate:'2026-12-06',jornada:'',season:'',evidence:{}};
 assert.equal(engine.check(dateOnly).state,exact.state);
 assert.equal(engine.check({...dateOnly,drawDate:'2026-12-05'}).state,'pending');
 const otherDate='2026-12-02';
 assert.equal(engine.check({...receipt,drawDate:otherDate,evidence:{}}).state,'pending');
 // Synthetic publication with a shifted official date. No live result is fabricated.
 const future={...receipt,drawDate:'2026-12-12',jornada:String(next+1)};
 // Keep fixtures independent of future real publications by removing any row with this identity.
 const base={...games,[code]:Object.fromEntries(Object.entries(games[code]).filter(([_,d])=>!(d?.draw?.temporada===season&&Number(d.draw.jornada)===next+1)))};
 const pre=createPrizeEngine({games:base});
 const svc=createWalletService(wallet,pre);
 const record=svc.make({id:'synthetic-'+game,receipt:future,origin:'manual',createdAt:'2026-12-08T12:00:00Z'});
 const original=JSON.stringify(record);assert.equal(svc.checkRecord(record).state,'pending');
 const published=JSON.parse(JSON.stringify(official));published.draw={...published.draw,date:'2026-12-13',jornada:String(next+1),id_sorteo:code==='LAQU'?'1331506074':'1331507084'};
 const later={...base,[code]:{...base[code],'2026-12-13':published}};
 const post=createWalletService(wallet,createPrizeEngine({games:later}));
 const settled=post.checkRecord(record);assert.equal(settled.state,exact.state);assert.equal(settled.prize,exact.prize);
 assert.equal(settled.draw.draw.date,'2026-12-13');assert.equal(JSON.stringify(record),original);
 const backup=svc.exportBackup({...wallet.empty(),records:[record]});
 const restored=post.mergeBackup(wallet.empty(),backup);
 assert.equal(restored.status,'merged');assert.deepEqual(restored.wallet.records[0],record);
 const duplicate=JSON.parse(JSON.stringify(published));duplicate.draw.date='2026-12-14';
 const ambiguous=createPrizeEngine({games:{...later,[code]:{...later[code],'2026-12-14':duplicate}}});
 assert.equal(ambiguous.check(future).state,'pending');
 assert.equal(ambiguous.sportsJornadas(game,calendar).some(x=>x.jornada===String(next+1)&&x.season===season),false);
 console.log('OK '+game+': date mismatch, pending round, later settlement, season/code conflicts, duplicate identity, backup unchanged');
}
