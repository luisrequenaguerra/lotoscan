import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema,createCompactDrawStore} from './compact-draw-store.mjs';
const draw='LNAC:2026-12-22',id=n=>n.toString(16).padStart(32,'0'),now=1800000000;
function setup(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
 let statements=0;const cache=new Map();
 const get=sql=>{if(!cache.has(sql))cache.set(sql,db.prepare(sql));return cache.get(sql)};
 const adapter={prepare(sql){return {bind:(...args)=>({all:async()=>{statements++;return {success:true,results:get(sql).all(...args)}},first:async()=>{statements++;return get(sql).get(...args)??null}})}}};
 return {db,s:createCompactDrawStore(adapter),measure:()=>({statements,rows:db.prepare('SELECT total_changes() n').get().n})};
}
{
 const {db,s}=setup(),a=id(1),b=id(2),lease=id(3);
 assert.equal(await s.publish(draw,1,true),true);
 assert.equal(await s.register(draw,a,1,'opaque-v1'),true);
 assert.equal(await s.register(draw,b,1,'opaque-b'),true);
 assert.equal(await s.prepare(draw,a,1,1,'opaque-v1'),true);
 assert.equal(await s.register(draw,a,2,'opaque-v2'),true);
 assert.equal(await s.prepare(draw,a,1,1,'opaque-v1'),false);
 assert.equal(await s.prepare(draw,a,2,1,'opaque-v2'),true);
 assert.equal(await s.publish(draw,2,false),true);
 assert.equal(await s.reserve(draw,a,2,1,lease,now),null);
 assert.deepEqual(await s.candidates(draw),[]);
 assert.equal(await s.publish(draw,2,true),true);
 assert.equal(await s.publish(draw,1,true),false);
 assert.equal((await s.candidates(draw)).length,2);
 assert.equal(await s.prepare(draw,a,2,2,'opaque-v2'),true);
 const raced=await Promise.all([s.reserve(draw,a,2,2,lease,now),s.reserve(draw,a,2,2,id(4),now)]);
 assert.equal(raced.filter(Boolean).length,1);
 assert.equal(await s.authorized(draw,b,2,2,lease,now),false);
 assert.equal(await s.authorized(draw,a,2,2,lease,now),true);
 assert.equal(await s.publish(draw,3,true),true);
 assert.equal(await s.authorized(draw,a,2,2,lease,now),false);
 assert.equal(await s.expire(draw,a,2,now+120),true);
 assert.equal(await s.reserve(draw,a,2,2,lease,now+121),null);
 assert.equal(await s.prepare(draw,b,1,3,'opaque-b'),true);
 assert.ok(await s.reserve(draw,b,1,3,id(5),now));
 assert.equal(await s.revoke(draw,b,1),true);
 assert.equal(await s.authorized(draw,b,1,3,id(5),now),false);
 assert.equal(await s.settle(draw,b,1,id(5),now,'sent'),false);
 assert.equal(db.prepare('SELECT count(*) n FROM lab_owner_draw WHERE cipher IS NOT NULL').get().n,0);
 db.close();
}
for(const size of [100,1000,10000,40000]){
 const {db,s,measure}=setup();const start=performance.now();
 await s.publish(draw,1,true);
 // Simulated authenticated encrypted snapshots of five ticket references.
 // These strings are synthetic, NOT encryption or real receipts.
 for(let i=1;i<=size;i++)assert.equal(await s.register(draw,id(i),1,'synthetic-five-ticket-snapshot'),true);
 const registration=measure();let after='',prepared=0;
 while(true){
  const page=await s.candidates(draw,after,50);if(!page.length)break;
  for(const row of page){
   assert.equal(await s.prepare(draw,row.owner,row.revision,row.epoch,row.cipher),true);prepared++;
  }
  after=page.at(-1).owner;
 }
 const prep=measure();assert.equal(prepared,size);const seen=new Set();
 // 10 groups per consumer invocation concept: 3 SQL statements per group
 // plus the bounded page read. This loop is local, not a Queue or Worker.
 const pageStmt=db.prepare("SELECT owner,revision,epoch FROM lab_owner_draw WHERE draw_key=? AND owner>? AND state='prepared' ORDER BY owner LIMIT 10");
 after='';let invocations=0;
 while(true){
  const page=pageStmt.all(draw,after);if(!page.length)break;invocations++;
  for(const row of page){
   const lease=row.owner;
   assert.ok(await s.reserve(draw,row.owner,row.revision,row.epoch,lease,now));
   assert.equal(await s.authorized(draw,row.owner,row.revision,row.epoch,lease,now),true);
   assert.ok(!seen.has(row.owner));seen.add(row.owner);
   assert.equal(await s.settle(draw,row.owner,row.revision,lease,now,'sent'),true);
   assert.equal(await s.reserve(draw,row.owner,row.revision,row.epoch,lease,now),null);
  }
  after=page.at(-1).owner;
 }
 const done=measure();
 assert.equal(seen.size,size);assert.equal(db.prepare("SELECT count(*) n FROM lab_owner_draw WHERE state='sent' AND cipher IS NULL").get().n,size);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 console.log('COMPACT_BASELINE '+JSON.stringify({devices:size,syntheticTickets:size*5,notifications:seen.size,registrationRowChanges:registration.rows-1,preparationRowChanges:prep.rows-registration.rows,deliveryRowChanges:done.rows-prep.rows,totalAfterRegistration:done.rows-registration.rows,sqlStatementsIncludingReplayTest:done.statements-registration.statements,simulatedDeliveryInvocations:invocations,elapsedMs:Math.round(performance.now()-start)}));
 db.close();
}
console.log('Compact laboratory only: revision fence, publication epoch fence, owner isolation, exclusive lease, revoke, ambiguous expiry, no duplicate and cleared snapshots passed');
