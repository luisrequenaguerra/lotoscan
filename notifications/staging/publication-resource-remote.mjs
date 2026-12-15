// One read-only real Worker probe. No submit, tick, personal data or SELAE requests.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {intakeCrypto,readIntakeBytes} from './publication-intake-crypto.mjs';
import {makePagesPlanBuilder} from './pages-plan-cli.mjs';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
const base='bf9a27a25cb2221fe1bfdc36d7035e08b1b8fbcd';
const url='https://lotoscan-notifications-staging.luis-requena-guerra.workers.dev/internal/publication-v1';
const nowSeconds=()=>Math.floor(Date.now()/1000);
const signer=await intakeCrypto(webcrypto,process.env.PUBLICATION_INTAKE_KEY);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function call(body){
 const ts=String(nowSeconds()),bytes=new TextEncoder().encode(JSON.stringify(body));
 assert.ok(bytes.length<=98304);
 const sig=await signer.sign(ts,bytes);
 const started=performance.now();
 const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(60000),headers:{'Content-Type':'application/json','X-LotoScan-Timestamp':ts,'X-LotoScan-Signature':sig},body:bytes});
 const ray=r.headers.get('cf-ray');const wallMs=Math.round(performance.now()-started);
 let data;
 try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readIntakeBytes(r.body)))}catch{}
 const errors=['general_publication_only','publication_unavailable','checkpoint_changed','publication_pending','staging_event_budget','migration_required','not_found','unavailable','unauthorized','invalid_attestation'];
 console.log(JSON.stringify({op:body.op,http:r.status,wallMs,ray:/^[a-f0-9]+-[A-Z]+$/i.test(ray??'')?ray:null,error:errors.includes(data?.error)?data.error:null}));
 return {status:r.status,data,ray,wallMs};
}
const before=(await call({v:1,op:'status'})).data;
assert.equal(before?.ok,true);assert.equal(before.pilot,'attested-general-staging');assert.equal(before.diagnosticVersion,8);assert.equal(before.migrationReady,true);assert.equal(before.active,null);
assert.match(before.checkpoint,/^[a-f0-9]{40}$/);assert.notEqual(before.checkpoint,base);
const fetcher=createCiPublicationFetcher({fetcher:globalThis.fetch,token:process.env.GH_TOKEN,wait,report:message=>console.error(message)});
const att=await makePagesPlanBuilder(fetcher).buildAttested(base,before.checkpoint,nowSeconds());
assert.ok(att.plan.events.length<=8,'audit plan exceeds staging budget');
const body={v:1,op:'audit',attestation:att};
let r;
for(let i=0;i<8;i++){
 r=await call(body);
 // Only a known old deployment is retried. CPU failures and other errors
 // are surfaced immediately, not hidden behind repeated requests.
 if(r.status!==403||r.data?.error!=='general_publication_only')break;
 if(i<7)await wait(10000);
}
assert.equal(r.status,200);assert.equal(r.data?.verified,true);assert.equal(r.data.submitted,false);
assert.equal(r.data.events,att.plan.events.length);assert.equal(r.data.blocked,att.plan.blocked.length);
const {verified,submitted,events,blocked,metrics,...state}=r.data;
assert.deepEqual(state,before);
assert.equal(metrics.artifactRequests,6+2*att.plan.events.filter(e=>e.draft.code==='LNAC').length);
assert.equal(metrics.artifacts*2,metrics.artifactRequests);assert.ok(metrics.verifiedBytes>0);
assert.deepEqual((await call({v:1,op:'status'})).data,before);
console.log(JSON.stringify({ok:true,readOnly:true,release:before.checkpoint,events,blocked,...metrics,artifactBytes:metrics.verifiedBytes*2,workerResponseMs:r.wallMs,workerCpuMeasured:false,checkpointUnchanged:true,submitted:false,selaeRequests:0}));
