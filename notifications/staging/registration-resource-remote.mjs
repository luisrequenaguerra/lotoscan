// Authenticated, read-only fixed-case measurement. Never sends a personal record.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const url='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
async function call(body){
 const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify(body)),sig=await signer.sign(ts,bytes),started=performance.now();
 const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(60000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 const elapsedMs=Math.round(performance.now()-started),ray=r.headers.get('cf-ray');
 console.log(JSON.stringify({op:body.op,case:body.case,http:r.status,elapsedMs,ray:/^[a-f0-9]+-[A-Z]+$/i.test(ray??'')?ray:null}));
 assert.equal(r.status,200);
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));
}
const before=await call({v:1,op:'status'});
assert.equal(before.ok,true);assert.equal(before.active,null);assert.equal(before.migrationReady,true);
for(const [kind,count] of [['bono',2],['lnac-pending',2],['lnac-published',4]]){
 const r=await call({v:1,op:'registration_audit',case:kind});
 const {case:actual,readOnly,metrics,...state}=r;
 assert.equal(actual,kind);assert.equal(readOnly,true);assert.deepEqual(state,before);
 assert.equal(metrics.artifactRequests,count);assert.equal(metrics.artifacts*2,count);assert.ok(metrics.verifiedBytes>0);
 console.log(JSON.stringify({ok:true,case:kind,...metrics,fetchedBytes:metrics.verifiedBytes*2,workerCpuMeasured:false,checkpoint:before.checkpoint,personalWrites:0,selaeRequests:0}));
}
assert.deepEqual(await call({v:1,op:'status'}),before);
