// One actual, explicitly authorized push, no retry after a possible send.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
const hash='e3212c95057ccfb1c4245b88efff576a362c7a3b1512f4a1c70dee983e1928f0';
async function call(body){
 const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify(body)),sig=await signer.sign(ts,bytes);
 const r=await fetch('https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(25000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 return {http:r.status,data:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)))};
}
let ready=false;
for(let i=0;i<12;i++){
 const r=await call({v:1,op:'personal_test_status'});
 if(r.http===200&&r.data.test?.ready&&r.data.testEnabled===true){assert.equal(r.data.deliveryEnabled,false);assert.equal(r.data.active,null);if(r.data.test.attempt){console.log(JSON.stringify({alreadyAttempted:true,attempt:r.data.test.attempt}));process.exit(r.data.test.attempt.outcome==='accepted'?0:1)}ready=true;break;}
 if(i<11)await new Promise(r=>setTimeout(r,10000));
}
assert.equal(ready,true,'test deployment/migration not ready');
const r=await call({v:1,op:'personal_test_push',hash});
console.log(JSON.stringify({http:r.http,state:r.data.state,outcome:r.data.outcome,providerHttp:r.data.http}));
assert.equal(r.http,200);assert.equal(r.data.state,'attempted');assert.equal(r.data.outcome,'accepted');
const after=await call({v:1,op:'personal_test_status'});
assert.equal(after.http,200);assert.equal(after.data.test.attempt.outcome,'accepted');
console.log(JSON.stringify({durableReceipt:true,providerAccepted:true,deviceReceiptUnverified:true,automaticDeliveryEnabled:false}));
