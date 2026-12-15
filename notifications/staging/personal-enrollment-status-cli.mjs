// Remote read-only verification of the device enrollment. No user identifiers.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
let result;
for(let i=0;i<8;i++){
 const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify({v:1,op:'personal_enrollment_status'})),sig=await signer.sign(ts,bytes);
 const r=await fetch('https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 console.log(JSON.stringify({http:r.status}));
 if(r.status===200){result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));break;}
 if(r.status!==403&&r.status!==503)throw Error('unexpected status');
 if(i<7)await new Promise(r=>setTimeout(r,10000));
}
assert.equal(result?.ok,true);assert.equal(result.deliveryEnabled,false);assert.equal(result.active,null);
const d=result.enrollment;assert.ok(d&&typeof d.registered==='boolean');
console.log(JSON.stringify({readOnly:true,registered:d.registered,devices:d.devices,pending:d.pending,notices:d.notices,deliveries:d.deliveries,deliveryEnabled:false}));
assert.equal(d.registered,true);assert.equal(d.devices,1);assert.equal(d.pending,0);assert.equal(d.notices,0);assert.equal(d.deliveries,0);
