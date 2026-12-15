// One authenticated observation. Never polls or starts recovery.
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
const url='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1';
const {sign}=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
const bytes=new TextEncoder().encode(JSON.stringify({v:1,op:'recovery_probe'})),ts=String(Math.floor(Date.now()/1000)),signature=await sign(ts,bytes);
const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':signature},body:bytes});
const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)));
assert.equal(r.status,200);assert.equal(data.ok,true);assert.equal(data.pilot,'attested-general-staging');assert.equal(data.recoveryProbe.migrationReady,true);
const p=data.recoveryProbe.receipt;
console.log(JSON.stringify({ok:true,verifiedBinding:p!==null,receipt:p,checkpoint:data.checkpoint,active:data.active,processingEnabled:data.recoveryEnabled===true}));
if(!p&&process.env.REQUIRE_RECEIPT==='1')process.exitCode=2;
if(process.env.REQUIRE_RECOVERY_ENABLED==='1')assert.equal(data.recoveryEnabled,true);
