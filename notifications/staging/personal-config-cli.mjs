// Authenticated diagnostic; never print key material, only validated booleans.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
const ts=String(Math.floor(Date.now()/1000)),bytes=new TextEncoder().encode(JSON.stringify({v:1,op:'personal_config'})),sig=await signer.sign(ts,bytes);
const r=await fetch('https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
console.log(JSON.stringify({http:r.status}));
assert.equal(r.status,200);
const d=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));
assert.equal(d.ok,true);assert.equal(d.migrationReady,true);assert.equal(d.active,null);
assert.match(d.checkpoint,/^[a-f0-9]{40}$/);
const fields=['endpointKeyReady','distinctKeys','vapidReady','schemaReady','guardReady','personalEnabled','deliveryEnabled'];
assert.ok(d.configuration&&fields.every(k=>typeof d.configuration[k]==='boolean'));
assert.equal(d.configuration.personalEnabled,false);assert.equal(d.configuration.deliveryEnabled,false);
assert.equal(d.configuration.guardReady,true);
console.log(JSON.stringify({ok:true,checkpoint:d.checkpoint,configuration:Object.fromEntries(fields.map(k=>[k,d.configuration[k]])),readOnly:true}));
