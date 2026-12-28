// LAB ONLY. The caller must pass the fixed pre-encrypted synthetic fixture
// and must enforce LAB_TOKEN plus the existing D1 run cap before invoking.
// No receipt sealing, result retrieval, queue or transport in this request.
import {verifyCpuFixture,decryptCpuFixture} from './compact-cpu-probe.mjs';
async function measureCpuFixture(webcrypto,fixture,size,{fast=false,reuseDates=false}={}){
 if(![6,18].includes(size)||fixture?.owners?.length!==18)throw Error('CPU probe size');
 const start=Date.now();
 const checked=await verifyCpuFixture(webcrypto,{key:fixture.key,owners:fixture.owners.slice(0,size)},{fast,reuseDates});
 if(checked.owners!==size||checked.tickets!==size*5||checked.won!==size*5)throw Error('CPU probe invariant');
 return {...checked,codec:fast?'optimized':'original',reuseDates,nativeBase64:typeof Uint8Array.fromBase64==='function',elapsedMs:Math.max(0,Date.now()-start),guardQueries:1,note:'Fixed pre-encrypted synthetic fixture; real AES-GCM decryption and checker, no D1 except guard, no encryption at registration or external transport. elapsedMs is wall time, not CPU. Read invocation CPU time from Cloudflare Workers Logs.'};
}
// Comparison uses the same bundle, auth and run gate as the full probe.
async function measureCpuDiagnostic(webcrypto,fixture,mode){
 if(!['baseline','decrypt'].includes(mode)||fixture?.owners?.length!==18)throw Error('CPU diagnostic');
 const start=Date.now();
 const result=mode==='decrypt'?await decryptCpuFixture(webcrypto,{key:fixture.key,owners:fixture.owners.slice(0,6)}):{owners:0,tickets:0,ordinary:0,passes:0,checked:0};
 return {...result,mode,elapsedMs:Math.max(0,Date.now()-start),guardQueries:1,note:'Diagnostic only, no prize decisions or sends. Compare invocation CPU from Workers Logs, not elapsedMs. Same fixed bundle and guard as full probe.'};
}
export {measureCpuFixture,measureCpuDiagnostic};
