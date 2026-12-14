import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {deploymentEvidence,assertAttestation,makeAttestation} from './publication-attestation.mjs';
import {intakeCrypto} from './publication-intake-crypto.mjs';
import {createPagesPlanBuilder} from './pages-plan-builder.mjs';
const base='a'.repeat(40),release='b'.repeat(40),repository='luisrequenaguerra/lotoscan',now=1800000000;
const run={id:123,path:'dynamic/pages/pages-build-deployment',event:'dynamic',status:'completed',conclusion:'success',head_branch:'main',head_sha:release,repository:{full_name:repository},head_repository:{full_name:repository},updated_at:'2026-12-14T21:01:28Z'};
const evidence=deploymentEvidence(run,release),normal='1'.repeat(64),hipica='2'.repeat(64),national='3'.repeat(64),artifacts={normal,hipica,national};
const plan={from:base,to:release,blocked:[],conflicts:[],events:[{key:'BONO:2026-12-14',kind:'new',draft:{v:1,release,code:'BONO',date:'2026-12-14',drawId:'1331601348',digest:normal,supplementDigest:null,round:null,season:null}}]};
const att=makeAttestation(plan,evidence,artifacts,now);assert.equal(assertAttestation(att,now),att);
for(const patch of [{conclusion:'cancelled'},{head_sha:base},{head_branch:'feature/x'},{head_repository:{full_name:'other/repo'}},{updated_at:'2026-02-31T00:00:00Z'},{id:0}])assert.throws(()=>deploymentEvidence({...run,...patch},release));
assert.throws(()=>deploymentEvidence(undefined,release));
for(const mutate of [x=>x.proof.base=release,x=>x.proof.release=base,x=>x.proof.repository='other/repo',x=>x.proof.completedAt='2099-01-01T00:00:00Z',x=>x.proof.artifacts.normal='4'.repeat(64),x=>x.proof.extra=1,x=>x.plan.events[0].draft.release=base,x=>x.plan.events[0].draft.digest=hipica,x=>x.plan.conflicts.push({})]){
 const copy=structuredClone(att);mutate(copy);assert.throws(()=>assertAttestation(copy,now));
}
const key='a'.repeat(64),crypto=await intakeCrypto(webcrypto,key),timestamp=String(now),encode=x=>new TextEncoder().encode(JSON.stringify(x));
const signature=await crypto.sign(timestamp,encode(att));assert.equal(await crypto.verify(timestamp,encode(att),signature),true);
const changed=structuredClone(att);changed.proof.runId++;
assert.equal(await crypto.verify(timestamp,encode(changed),signature),false);
const root='resultados/selae-interfaz.json',hip='resultados/hipica-complementaria.json',manifest='resultados/lnac/manifest.json',docs={[root]:Uint8Array.of(1),[hip]:Uint8Array.of(2),[manifest]:Uint8Array.of(3)};
let reads=0,proofs=0;
const builder=createPagesPlanBuilder({planner:{index:async()=>({}),plan:()=>plan},readCommitArtifact:async(r,p)=>docs[p],isAncestor:async()=>true,makeReader:()=>({assertPublished:async()=>{proofs++;return run},readPublishedArtifact:async(r,p)=>{reads++;return docs[p]}}),hashBytes:async b=>String(b[0]).repeat(64),decodeJson:()=>({draws:[]}),nationalArtifactPath:()=>null});
assert.deepEqual(await builder.buildAttested(base,release,now),att);assert.equal(reads,3);assert.equal(proofs,1);
console.log('Publication attestation: verified deployment, exact ancestry and digests, signed payload tamper rejection, no extra artifact reads');
