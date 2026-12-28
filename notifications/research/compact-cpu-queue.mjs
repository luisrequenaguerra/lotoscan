// LAB ONLY. Real Queue event probe; no live data, pushes or continuations.
// Existing authenticated fetch gate charges one run before enqueue.
// One-time D1 claim prevents duplicate work even on message redelivery.
import {measureCpuFixture} from './compact-cpu-meter.mjs';
import {prepareIntegratedQueue,runIntegratedQueue} from './compact-integrated-queue-probe.mjs';
import {fixture} from './compact-cpu-fixture.mjs';
const queueName='lotoscan-notifications-cpu-lab';
const schema="CREATE TABLE IF NOT EXISTS lab_cpu_queue_probe(run INTEGER PRIMARY KEY CHECK(run BETWEEN 1 AND 20),nonce TEXT NOT NULL,size INTEGER NOT NULL CHECK(size IN(6,18)),state TEXT NOT NULL CHECK(state IN('queued','started','completed','failed')),result TEXT)";
const validRun=n=>Number.isInteger(n)&&n>=1&&n<=20;
const validSize=n=>n===6||n===18;
const validNonce=n=>typeof n==='string'&&/^[a-f0-9]{32}$/.test(n);
async function checked(db,sql,...args){
 const p=db.prepare(sql),r=await (args.length?p.bind(...args):p).all();
 if(!r?.success||!Array.isArray(r.results))throw Error('queue lab database');
 return r.results;
}
async function enqueueCpuProbe(env,run,size,{integrated=false}={}){
 if(!validRun(run)||!validSize(size)||!env.LAB_CPU_QUEUE||!env.LAB_DB)throw Error('queue lab binding');
 if(integrated&&size!==18)throw Error('integrated size');
 const db=env.LAB_DB,nonce=crypto.randomUUID().replaceAll('-','');
 await checked(db,schema);
 const preparation=integrated?await prepareIntegratedQueue(db,run):null;
 const rows=await checked(db,"INSERT INTO lab_cpu_queue_probe(run,nonce,size,state,result) SELECT ?,?,?,'queued',? WHERE EXISTS(SELECT 1 FROM lab_meter_guard WHERE id=1 AND environment='synthetic-meter-v1' AND calls>=?) ON CONFLICT(run) DO NOTHING RETURNING run",run,nonce,size,integrated?'integrated-v1':null,run);
 if(rows.length!==1)throw Error('queue lab run');
 await env.LAB_CPU_QUEUE.send({v:integrated?2:1,run,size,nonce});
 return {queued:true,size,queue:queueName,...(integrated?{integrated:true,preparation}:{})};
}
async function consumeCpuProbe(batch,env,{measure=measureCpuFixture,log=x=>console.log(JSON.stringify(x))}={}){
 if(batch.queue!==queueName||batch.messages.length!==1)throw Error('unexpected lab queue batch');
 const m=batch.messages[0],b=m.body,db=env.LAB_DB;
 if(!b||![1,2].includes(b.v)||b.v===2&&b.size!==18||!validRun(b.run)||!validSize(b.size)||!validNonce(b.nonce)||!db){m.ack();return;}
 const rows=await checked(db,"UPDATE lab_cpu_queue_probe SET state='started' WHERE run=? AND nonce=? AND size=? AND state='queued' AND ((?=1 AND result IS NULL) OR (?=2 AND result='integrated-v1')) AND EXISTS(SELECT 1 FROM lab_meter_guard WHERE id=1 AND environment='synthetic-meter-v1' AND calls>=?) RETURNING run",b.run,b.nonce,b.size,b.v,b.v,b.run);
 if(rows.length!==1){m.ack();return;}
 try{
  // Use same original codec/checker as HTTP #13, not an unproven variant.
  const result=b.v===2?await runIntegratedQueue(db):await measure(crypto,fixture,b.size);
  if(result.owners!==b.size||result.tickets!==b.size*5||result.won!==b.size*5)throw Error('queue lab result');
  const recorded=await checked(db,"UPDATE lab_cpu_queue_probe SET state='completed',result=? WHERE run=? AND nonce=? AND state='started' RETURNING run",JSON.stringify(b.v===2?result:{owners:result.owners,tickets:result.tickets,won:result.won}),b.run,b.nonce);
  if(recorded.length!==1)throw Error('queue lab settlement');
  log(b.v===2?{marker:'INTEGRATED_QUEUE_PROBE_COMPLETED',run:b.run,...result}:{marker:'CPU_QUEUE_PROBE_COMPLETED',run:b.run,owners:result.owners,tickets:result.tickets,won:result.won});
  m.ack();
 }catch(e){
  await checked(db,"UPDATE lab_cpu_queue_probe SET state='failed' WHERE run=? AND nonce=? AND state='started' RETURNING run",b.run,b.nonce);
  log({marker:'CPU_QUEUE_PROBE_FAILED',run:b.run});
  throw e;
 }
}
export {queueName,enqueueCpuProbe,consumeCpuProbe};
