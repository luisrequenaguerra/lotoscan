import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createReconciler,createReconciliationStore} from './reconcile.mjs';
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import policy from '../policy.js';
import batch from '../batch-checker.js';
import projection from '../receipt-projection.js';
import routing from '../routing.js';
import crypt from '../crypto.js';
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const row=Object.values(read('../../resultados/selae-interfaz.json').games.BONO).at(-1);
const date=row.draw.date,drawId=row.draw.id_sorteo;
const snapshot={games:{BONO:{[date]:row}},national:{}};
const deps={wallet,...prize,...service,policy};
const engine=prize.createPrizeEngine(snapshot),svc=service.createWalletService(wallet,engine);
const proj=projection.createProjection(engine),route=routing.createRouting(engine);
const makeChecker=s=>batch.createBatchChecker(deps,s);
const cipher=crypt.createCrypto(webcrypto,new Map([['fixture',webcrypto.getRandomValues(new Uint8Array(32))]]),'fixture');
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0003_guard.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){return {bind:(...args)=>({all:async()=>({success:true,results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})})}}};
let now=1800000000;
const rec=createReconciler({store:createReconciliationStore(adapter),openReceipt:cipher.open,makeChecker,nowSeconds:()=>now});
const pub={keys:route.publicationKeys({code:'BONO',date,drawId}),snapshot};
assert.equal(pub.keys.length,1);
const miss=Array.from({length:49},(_,i)=>i+1).filter(n=>!row.result.numbers.includes(n)).slice(0,6);
const tickets=[
 {id:'win',number:[...row.result.numbers.slice(0,4),...miss.filter(n=>n!==row.result.complementary).slice(0,2)].sort((a,b)=>a-b),extra:row.result.reintegro},
 {id:'lose',number:miss,extra:(row.result.reintegro+1)%10},
 {id:'pending',number:miss,extra:(row.result.reintegro+1)%10}
];
const mk=(id,number,extra)=>{const a=svc.adaptLegacy({game:'bonoloto',date,number,entries:[number,number],extra});assert.equal(a.ready,true,a.message);const record=svc.make({id,receipt:a.receipt,origin:'manual',createdAt:'2026-12-13T00:00:00Z'});const p=proj.project(record);assert.ok(p);return p};
db.prepare("INSERT INTO installations VALUES ('fixture',?,'web','synthetic-only',?)").run('0'.repeat(64),now+3600);
for(const t of tickets){
 const p=mk(t.id,t.number,t.extra);
 const envelope=await cipher.seal(p,{installationId:'fixture',ticketId:t.id,revision:1,purpose:'receipt'});
 db.prepare("INSERT INTO ticket_heads VALUES ('fixture',?,1,'pending')").run(t.id);
 db.prepare("INSERT INTO pending_tickets VALUES ('fixture',?,1,?,?)").run(t.id,envelope,now+3600);
 for(const key of route.ticketKeys(p))db.prepare("INSERT INTO draw_routes VALUES (?,'fixture',?,1)").run(key,t.id);
}
assert.equal(makeChecker(snapshot).check([{...mk('win',tickets[0].number,tickets[0].extra),id:'win'}])[0].state,'won');
assert.equal(makeChecker(snapshot).check([{...mk('lose',miss,tickets[1].extra),id:'lose'}])[0].state,'lost');
// A missing result snapshot must not queue any of the three receipts.
const empty=await rec.page({...pub,snapshot:{games:{},national:{}}});
assert.equal(empty.stats.queued,0);assert.equal(empty.stats.pending,3);
// Remove one routing record to represent an unrelated ticket.
db.prepare("DELETE FROM draw_routes WHERE ticket_id='pending'").run();
const real=await rec.page(pub);
assert.deepEqual(real.stats,{examined:2,pending:0,queued:2,skipped:0,errors:0});
assert.equal(db.prepare("SELECT count(*) n FROM notices").get().n,2);
assert.equal(db.prepare("SELECT count(*) n FROM pending_tickets").get().n,1);
assert.equal(db.prepare("SELECT count(*) n FROM ticket_heads WHERE state='closed'").get().n,2);
assert.equal((await rec.page(pub)).stats.queued,0);
db.prepare("DELETE FROM installations WHERE id='fixture'").run();
for(const t of ['notices','pending_tickets','draw_routes','ticket_heads'])assert.equal(db.prepare('SELECT count(*) n FROM '+t).get().n,0);
db.close();
console.log('Real Bonoloto fixture, shared prize engine, Web Crypto and SQLite: win/loss, missing data, routing, replay and cleanup verified');
