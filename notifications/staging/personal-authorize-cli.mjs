// The value below is a public SHA-256 authorization digest, not a bearer invite.
// Sign with the pre-existing CI secret; never log signing credentials or private codes.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const hash='e3212c95057ccfb1c4245b88efff576a362c7a3b1512f4a1c70dee983e1928f0',origin='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
async function call(body){
 const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify(body)),sig=await signer.sign(ts,bytes);
 const r=await fetch(origin+'/internal/publication-v1',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 return {status:r.status,data:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)))};
}
let ready=false;
for(let i=0;i<8;i++){
 const r=await call({v:1,op:'personal_config'});
 if(r.status===200&&r.data.configuration?.personalEnabled===true){
  const c=r.data.configuration;
  assert.equal(c.deliveryEnabled,false);assert.equal(r.data.active,null);
  for(const k of ['endpointKeyReady','distinctKeys','vapidReady','schemaReady','guardReady'])assert.equal(c[k],true);
  ready=true;break;
 }
 if(i<7)await new Promise(r=>setTimeout(r,10000));
}
assert.equal(ready,true,'deployed enrollment not ready');
const r=await call({v:1,op:'personal_invite_hash',hash});
console.log(JSON.stringify({http:r.status,state:r.data.state,expiresAt:r.data.expiresAt}));
assert.equal(r.status,200);assert.equal(r.data.state,'invited');assert.ok(Number.isSafeInteger(r.data.expiresAt)&&r.data.expiresAt>Date.now()/1000);
