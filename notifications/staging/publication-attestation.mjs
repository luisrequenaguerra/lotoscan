// Publisher-side proof for future releases. The receiving Worker must authenticate
// the complete v2 payload before trusting this evidence; no public route here.
import {createPublicationQueue} from './publication-queue.mjs';
const repository='luisrequenaguerra/lotoscan';
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const shape=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===keys;
const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().replace('.000Z','Z')===s;
function deploymentEvidence(run,release){
 if(!sha(release)||run?.path!=='dynamic/pages/pages-build-deployment'||run.event!=='dynamic'||run.status!=='completed'||run.conclusion!=='success'||run.head_branch!=='main'||run.head_sha!==release||run.repository?.full_name!==repository||run.head_repository?.full_name!==repository||!Number.isSafeInteger(run.id)||run.id<1||!iso(run.updated_at))throw Error('deployment evidence missing');
 return {provider:'github-pages',repository,branch:'main',release,runId:run.id,completedAt:run.updated_at};
}
function assertAttestation(body,nowSeconds){
 if(!Number.isSafeInteger(nowSeconds)||nowSeconds<0||!shape(body,'op,plan,proof,v')||body.v!==2||body.op!=='submit'||!shape(body.plan,'blocked,conflicts,events,from,to')||!(shape(body.proof,'artifacts,base,branch,completedAt,provider,release,repository,runId')||shape(body.proof,'artifacts,base,branch,completedAt,provider,release,repository,runId,supersedes')))throw Error('invalid attestation');
 const {plan,proof:p}=body;
 if(p.provider!=='github-pages'||p.repository!==repository||p.branch!=='main'||p.base!==plan.from||p.release!==plan.to||!sha(p.base)||!sha(p.release)||!Number.isSafeInteger(p.runId)||p.runId<1||!iso(p.completedAt)||Date.parse(p.completedAt)>nowSeconds*1000+60000||!shape(p.artifacts,'hipica,national,normal')||!Object.values(p.artifacts).every(digest))throw Error('invalid attestation proof');
 if(Object.hasOwn(p,'supersedes')&&(!sha(p.supersedes)||p.supersedes===p.base||p.supersedes===p.release))throw Error('invalid supersession proof');
 createPublicationQueue(null).validatePlan(plan,nowSeconds);
 for(const item of plan.events){
  const d=item.draft;
  if(d.digest!==(d.code==='LNAC'?p.artifacts.national:p.artifacts.normal)||(['LOTU','QUPL'].includes(d.code)&&d.supplementDigest!==p.artifacts.hipica))throw Error('attestation artifact mismatch');
 }
 return body;
}
function makeAttestation(plan,evidence,artifacts,nowSeconds){
 return assertAttestation({v:2,op:'submit',plan,proof:{...evidence,base:plan.from,artifacts}},nowSeconds);
}
export {deploymentEvidence,assertAttestation,makeAttestation};
