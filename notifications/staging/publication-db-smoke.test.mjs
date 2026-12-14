import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createPublicationDbSmoke} from './publication-db-smoke.mjs';
import {createStagingWorker} from './core.mjs';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const f of ['0001_storage.sql','0002_revision.sql','0003_guard.sql','0004_lab_trial.sql','0005_deliveries.sql','0006_publication_queue.sql','0007_publication_replacement.sql'])db.exec(readFileSync(new URL('migrations/'+f,import.meta.url),'utf8'));
const adapter={prepare(sql){return {first:async()=>db.prepare(sql).get()??null,bind:(...args)=>({sql,args})}},batch:async statements=>{db.exec('BEGIN');try{const results=statements.map(({sql,args})=>({success:true,results:db.prepare(sql).all(...args)}));db.exec('COMMIT');return results}catch(e){db.exec('ROLLBACK');throw e}}};
let i=0;const random=()=> (++i).toString(16).padStart(32,'0'),smoke=createPublicationDbSmoke(random,()=>1800000000);
const secret='a'.repeat(64),env={LOTOSCAN_ENV:'notifications-staging-v1',STAGING_SECRET:secret,NOTIFICATIONS_DB:adapter},worker=createStagingWorker({randomId:random,nowSeconds:()=>1800000000,publicationDbSmoke:smoke}),request={method:'POST',path:'/internal/publication-db-smoke',authorization:'Bearer '+secret,hasBody:false,hasQuery:false};
assert.equal((await worker.handle({...request,authorization:'Bearer '+'b'.repeat(64)},env)).status,401);
assert.equal((await worker.handle({...request,hasBody:true},env)).status,404);
for(let n=0;n<2;n++){const r=await worker.handle(request,env);assert.equal(r.status,200);assert.equal(Object.keys(r.body.checks).length,7);assert.ok(Object.values(r.body.checks).every(Boolean))}
db.prepare('INSERT INTO publication_checkpoint VALUES (1,?)').run('a'.repeat(40));assert.equal((await worker.handle(request,env)).status,500);
assert.equal(db.prepare('SELECT release FROM publication_checkpoint').get().release,'a'.repeat(40));
assert.equal(db.prepare('SELECT count(*) n FROM publication_batches').get().n,0);
db.exec('DELETE FROM publication_checkpoint; DELETE FROM notification_test_guard;');
assert.equal((await worker.handle(request,env)).status,500);
db.close();console.log('Publication D1 smoke: seven checks, repeat, auth, refusal of existing checkpoint and missing guard verified in SQLite');
