// Read-only physical pilot status; no personal identifiers or content.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
let d;
for(let i=0;i<10;i++){
 const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify({v:1,op:'personal_demo_status'})),sig=await signer.sign(ts,bytes);
 const r=await fetch('https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 if(r.status===200){d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));if(d.deliveryEnabled===true)break}
 if(i<9)await new Promise(r=>setTimeout(r,10000));
}
assert.equal(d?.ok,true);assert.equal(d.deliveryEnabled,true);assert.equal(d.arbitraryTicketsEnabled,false);
console.log(JSON.stringify({checkpoint:d.checkpoint,active:d.active,...d.demo,deliveryEnabled:d.deliveryEnabled,arbitraryTicketsEnabled:d.arbitraryTicketsEnabled}));
if(process.argv.includes('--observe')){
 assert.equal(d.demo.devices,1);
 for(const k of ['pending','routes'])assert.ok([0,1].includes(d.demo[k]));
 for(const k of ['notices','sent'])assert.ok([1,2].includes(d.demo[k]));
}else assert.deepEqual(d.demo,{devices:1,pending:1,routes:1,notices:0,sent:0});
