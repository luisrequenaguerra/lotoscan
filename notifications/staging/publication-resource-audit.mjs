// Read-only CI measurement of the actual attested verifier. No Worker or SELAE calls.
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {makePagesPlanBuilder} from './pages-plan-cli.mjs';
import {createCiPublicationFetcher} from './ci-publication-fetcher.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const [base,target]=process.argv.slice(2);
assert.ok(process.argv.length===4&&sha(base)&&sha(target)&&base!==target);
const nowSeconds=()=>Math.floor(Date.now()/1000);
const fetcher=createCiPublicationFetcher({fetcher:globalThis.fetch,token:process.env.GH_TOKEN,wait:ms=>new Promise(resolve=>setTimeout(resolve,ms)),report:message=>console.error(message)});
const att=await makePagesPlanBuilder(fetcher).buildAttested(base,target,nowSeconds());
const byPath=new Map();let calls=0,totalBytes=0;
const measured=async(url,init)=>{
 const u=new URL(url);
 assert.ok(['https://raw.githubusercontent.com','https://luisrequenaguerra.github.io'].includes(u.origin));
 assert.ok(!init.headers.Authorization&&!init.headers.authorization);
 const prefix=u.origin==='https://raw.githubusercontent.com'?'/luisrequenaguerra/lotoscan/'+target+'/':'/lotoscan/';
 assert.ok(u.pathname.startsWith(prefix));
 const path=u.pathname.slice(prefix.length);
 calls++;
 const r=await fetcher(url,init);
 if(!r.body)return r;
 const body=r.body.pipeThrough(new TransformStream({transform(chunk,controller){
  totalBytes+=chunk.byteLength;byPath.set(path,(byPath.get(path)??0)+chunk.byteLength);controller.enqueue(chunk);
 }}));
 return {status:r.status,redirected:r.redirected,body};
};
const before=process.cpuUsage(),started=performance.now();
assert.equal(await createAttestedArtifactVerifier({webcrypto,fetcher:measured,nowSeconds}).verifyArtifacts(att),true);
const cpu=process.cpuUsage(before),wall=performance.now()-started;
const national=att.plan.events.filter(e=>e.draft.code==='LNAC').length;
assert.equal(calls,6+2*national);
assert.equal(byPath.size,3+national);
const eightEventWorstCase=6+2*8;
assert.ok(eightEventWorstCase<50);
console.log(JSON.stringify({ok:true,readOnly:true,release:target,events:att.plan.events.length,blocked:att.plan.blocked.length,nationalEvents:national,verifierArtifactRequests:calls,verifierArtifactBytes:totalBytes,bytesByPath:Object.fromEntries(byPath),maxArtifactRequestsAtEightEvents:eightEventWorstCase,ciNodeCpuMs:Math.round((cpu.user+cpu.system)/1000),ciWallMs:Math.round(wall),workerCpuMeasured:false,workerRequests:0,selaeRequests:0}));
