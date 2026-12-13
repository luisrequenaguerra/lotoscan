import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createPipelineSmoke} from './pipeline-smoke.mjs';
import {historicalFixture} from './pipeline-fixture.mjs';
const source=JSON.parse(readFileSync(new URL('../../resultados/selae-interfaz.json',import.meta.url),'utf8'));
assert.deepEqual(historicalFixture.games.BONO['2026-12-12'],source.games.BONO['2026-12-12']);
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const p of ['0001_storage.sql','0002_revision.sql','0003_guard.sql','0004_lab_trial.sql','0005_deliveries.sql'])db.exec(readFileSync(new URL('migrations/'+p,import.meta.url),'utf8'));
const adapter={prepare(sql){
 return {first:async()=>db.prepare(sql).get()??null,bind:(...args)=>({sql,args,first:async()=>db.prepare(sql).get(...args)??null,all:async()=>{const before=db.prepare('SELECT total_changes() n').get().n;const results=db.prepare(sql).all(...args);return {success:true,results,meta:{changes:db.prepare('SELECT total_changes() n').get().n-before}}},run:async()=>{const before=db.prepare('SELECT total_changes() n').get().n;db.prepare(sql).run(...args);return {success:true,meta:{changes:db.prepare('SELECT total_changes() n').get().n-before}}}})};
},async batch(stmts){db.exec('BEGIN');try{const results=stmts.map(s=>({success:true,meta:{changes:Number(db.prepare(s.sql).run(...s.args).changes)}}));db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
const now=1800000000;
db.prepare("INSERT INTO installations VALUES ('unrelated',?,'web','synthetic',?)").run('0'.repeat(64),now+900);
db.exec("INSERT INTO ticket_heads VALUES ('unrelated','ticket',1,'pending'); INSERT INTO pending_tickets VALUES ('unrelated','ticket',1,'not-a-smoke-receipt',1800000900); INSERT INTO draw_routes VALUES ('BONO:date:2026-12-12','unrelated','ticket',1)");
const smoke=createPipelineSmoke(webcrypto,()=>now);
for(let i=0;i<2;i++){
 const r=await smoke(adapter);assert.equal(r.ok,true,JSON.stringify(r));assert.equal(Object.keys(r.checks).length,8);
 assert.equal(db.prepare("SELECT count(*) AS n FROM installations").get().n,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM pending_tickets WHERE installation_id='unrelated'").get().n,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM notices").get().n,0);
 assert.equal(db.prepare("SELECT count(*) AS n FROM notification_deliveries").get().n,0);
}
db.exec('DELETE FROM notification_test_guard');
await assert.rejects(smoke(adapter));
db.close();
console.log('Pipeline smoke: 8 conditions twice; real engine, HMAC, AES-GCM, SQLite and grouping, isolated from other records; no network');
