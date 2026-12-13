import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRegistrySmoke} from './registry-smoke.mjs';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const p of ['../storage.sql','../revision.sql','./guard.sql'])db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
const adapter={prepare(sql){
 return {
  first:async()=>db.prepare(sql).get()??null,
  bind:(...params)=>({
   first:async()=>db.prepare(sql).get(...params)??null,
   run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...params).changes)}})
  })
 };
}};
const smoke=createRegistrySmoke(webcrypto,()=>1800000000);
for(let i=0;i<2;i++){
 const r=await smoke(adapter);
 assert.equal(r.ok,true,JSON.stringify(r));
 assert.equal(Object.keys(r.checks).length,8);
 for(const v of Object.values(r.checks))assert.equal(v,true);
 for(const t of ['installations','pending_tickets','draw_routes','notices','ticket_heads'])assert.equal(db.prepare('SELECT count(*) AS n FROM '+t).get().n,0);
}
db.exec('DELETE FROM notification_test_guard');
await assert.rejects(smoke(adapter));
db.close();
console.log('Registry smoke: 8 checks passed twice with real Web Crypto and SQLite; missing guard rejected');
