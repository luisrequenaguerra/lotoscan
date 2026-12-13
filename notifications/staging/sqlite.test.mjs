// Node 22.13+ local integration test: executes the actual staging core against SQLite.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createStagingWorker} from './core.mjs';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const p of ['../storage.sql','../revision.sql','./guard.sql'])db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
const adapter={
 prepare(sql){return {first:async()=>db.prepare(sql).get()??null,bind:(...params)=>({sql,params})}},
 async batch(statements){
  db.exec('BEGIN');
  try{
   const results=statements.map(({sql,params})=>{
    const statement=db.prepare(sql);
    if(/^SELECT\b/i.test(sql))return {success:true,results:statement.all(...params)};
    statement.run(...params);return {success:true,results:[]};
   });
   db.exec('COMMIT');return results;
  }catch(e){db.exec('ROLLBACK');throw e}
 }
};
let n=0;
const worker=createStagingWorker({randomId:()=>String(++n).padStart(32,'0'),nowSeconds:()=>1800000000});
const secret='a'.repeat(64);
const env={LOTOSCAN_ENV:'notifications-staging-v1',STAGING_SECRET:secret,NOTIFICATIONS_DB:adapter};
const request={method:'POST',path:'/internal/smoke',authorization:'Bearer '+secret,hasBody:false,hasQuery:false};
for(let i=0;i<2;i++){
 const result=await worker.handle(request,env);
 assert.equal(result.status,200,JSON.stringify(result));
 assert.equal(result.body.ok,true);
 assert.equal(Object.keys(result.body.checks).length,6);
 assert.ok(Object.values(result.body.checks).every(Boolean));
 for(const name of ['installations','ticket_heads','pending_tickets','draw_routes','notices'])assert.equal(db.prepare('SELECT count(*) AS n FROM '+name).get().n,0);
}
db.exec('DELETE FROM notification_test_guard');
assert.equal((await worker.handle(request,env)).status,500);
db.close();
console.log('SQLite integration smoke passed twice; absent guard rejected');
