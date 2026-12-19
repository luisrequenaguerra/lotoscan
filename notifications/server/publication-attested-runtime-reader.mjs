// Use only the durable proof accepted atomically by the authenticated intake.
import {assertAttestation} from './publication-attestation.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {createPublicationGate} from './publication-gate.mjs';
const signedText=createPublicationGate({}).signedText;
async function createAttestedRuntimeReader({db,job,fetcher,nowSeconds}){
 const now=nowSeconds(),queue=createPublicationQueue(db);
 if(!await queue.owns(job,now))throw Error('attested lease unavailable');
 const row=await db.prepare("SELECT a.base_release,a.events_json,a.blocked_json,a.proof_json,b.base_release AS batch_base,b.events_json AS batch_events,b.blocked_json AS batch_blocked FROM publication_attestations a JOIN publication_batches b ON b.release=a.release WHERE a.release=? AND b.state='active' AND b.superseded_by IS NULL").bind(job.release).first();
 if(!row||row.base_release!==row.batch_base||row.events_json!==row.batch_events||row.blocked_json!==row.batch_blocked)throw Error('attested proof missing');
 const body=assertAttestation({v:2,op:'submit',plan:{from:row.base_release,to:job.release,events:JSON.parse(row.events_json),blocked:JSON.parse(row.blocked_json),conflicts:[]},proof:JSON.parse(row.proof_json)},now);
 const matches=body.plan.events.filter(e=>e.key===job.draw_key);
 if(matches.length!==1||signedText({...matches[0].draft,issuedAt:now})!==signedText({...job.draft,issuedAt:now}))throw Error('attested job mismatch');
 // Recheck actual published bytes. If a newer release changed these files,
 // stop and retry rather than send against stale results. No GitHub API calls.
 return createPagesPublicationReader({release:job.release,fetcher,verifyDeployment:async r=>r===body.proof.release});
}
export {createAttestedRuntimeReader};
