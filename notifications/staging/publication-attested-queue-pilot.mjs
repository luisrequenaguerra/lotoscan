// One additional authenticated publication, in the isolated empty-ticket D1.
// No processing or supersession. The signed publisher chooses the next actual release.
import {target as baseline,base as initialBase} from './publication-queue-pilot.mjs';
import {assertAttestation} from './publication-attestation.mjs';
import {createAttestedIntake} from './publication-attested-intake.mjs';
import {createAttestationStore} from './publication-attestation-store.mjs';
import {createAttestedArtifactVerifier} from './publication-attested-artifacts.mjs';
async function queueProof(db){
 const r=await db.prepare("SELECT (SELECT release FROM publication_checkpoint WHERE id=1) AS checkpoint,(SELECT count(*) FROM publication_batches) AS batches,(SELECT count(*) FROM publication_jobs) AS jobs,(SELECT count(*) FROM publication_batches WHERE release=? AND base_release=? AND state='done' AND superseded_by IS NULL) AS prior,(SELECT count(*) FROM publication_jobs WHERE release=? AND state='done' AND draw_key IN ('BONO:2026-12-14','EDMS:2026-12-14')) AS priorJobs,(SELECT count(*) FROM publication_attestations) AS attestations,(SELECT count(*) FROM publication_replacements) AS replacements,(SELECT count(*) FROM publication_batches WHERE state='active' AND superseded_by IS NULL) AS activeCount,(SELECT release FROM publication_batches WHERE state='active' AND superseded_by IS NULL) AS active,(SELECT count(*) FROM publication_jobs WHERE release<>? AND state='queued' AND attempts=0 AND last_error IS NULL) AS queued,(SELECT count(*) FROM installations) AS installations,(SELECT count(*) FROM pending_tickets) AS pending,(SELECT count(*) FROM draw_routes) AS routes,(SELECT count(*) FROM notices) AS notices,(SELECT count(*) FROM notification_deliveries) AS deliveries").bind(baseline,initialBase,baseline,baseline).first();
 if(!r||r.checkpoint!==baseline||r.prior!==1||r.priorJobs!==2||r.replacements!==0||[r.installations,r.pending,r.routes,r.notices,r.deliveries].some(n=>n!==0))throw Error('unexpected attested queue state');
 if(r.attestations===0){
  if(r.batches!==1||r.jobs!==2||r.activeCount!==0||r.active!==null||r.queued!==0)throw Error('unexpected empty attested queue');
 }else{
  if(r.attestations!==1||r.batches!==2||r.activeCount!==1||typeof r.active!=='string'||r.queued<1||r.queued>8||r.jobs!==2+r.queued)throw Error('unexpected stored attested queue');
  const bound=await db.prepare("SELECT count(*) AS n FROM publication_attestations a JOIN publication_batches b ON b.release=a.release WHERE a.release=? AND a.base_release=? AND b.base_release=a.base_release AND b.events_json=a.events_json AND b.blocked_json=a.blocked_json AND json_array_length(a.events_json)=? AND json_array_length(a.blocked_json)=0").bind(r.active,baseline,r.queued).first();
  if(bound?.n!==1)throw Error('attestation batch mismatch');
 }
 return {checkpoint:baseline,active:r.active,attestations:r.attestations,queued:r.queued,installations:0,pending:0,notices:0,deliveries:0};
}
async function attestedQueuePilot(body,env,{webcrypto,fetcher,nowSeconds,verify,timestamp,signature,bytes}){
 const err=(status,error)=>({status,body:{ok:false,error}});
 const status=body&&Object.keys(body).sort().join(',')==='op,v'&&body.v===1&&body.op==='status';
 const submit=body?.v===2&&body.op==='submit';
 if(!status&&!submit)return err(403,'attested_queue_only');
 const before=await queueProof(env.NOTIFICATIONS_DB);
 if(status)return {status:200,body:{ok:true,pilot:'attested-queue-pilot',diagnosticVersion:6,...before}};
 try{assertAttestation(body,nowSeconds())}catch{return err(400,'invalid_attestation')}
 const p=body.plan;
 if(p.from!==baseline||p.events.length<1||p.events.length>8||p.blocked.length!==0||before.active!==null&&before.active!==p.to)return err(409,'pilot_plan_only');
 const verifier=createAttestedArtifactVerifier({webcrypto,fetcher,nowSeconds});
 const intake=createAttestedIntake({store:createAttestationStore(env.NOTIFICATIONS_DB),verify,verifyArtifacts:verifier.verifyArtifacts,nowSeconds});
 const result=await intake.handle({timestamp,signature,bytes});
 if(result.body.ok===true){
  const after=await queueProof(env.NOTIFICATIONS_DB);
  if(after.active!==p.to||after.attestations!==1||after.queued!==p.events.length)throw Error('attested queue proof failed');
 }
 return result;
}
export {attestedQueuePilot,queueProof};
