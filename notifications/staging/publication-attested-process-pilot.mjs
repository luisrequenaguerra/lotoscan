// Process the one attested batch already stored, with no registered tickets.
import {target as baseline,base as initialBase} from './publication-queue-pilot.mjs';
import {assertAttestation} from './publication-attestation.mjs';
import {createPublicationGate} from './publication-gate.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
const signedText=createPublicationGate({}).signedText;
async function proof(db,now){
 const r=await db.prepare("SELECT (SELECT release FROM publication_checkpoint WHERE id=1) AS checkpoint,(SELECT count(*) FROM publication_batches) AS batches,(SELECT count(*) FROM publication_jobs) AS jobs,(SELECT count(*) FROM publication_batches WHERE release=? AND base_release=? AND state='done' AND superseded_by IS NULL) AS prior,(SELECT count(*) FROM publication_jobs WHERE release=? AND state='done' AND draw_key IN ('BONO:2026-12-14','EDMS:2026-12-14')) AS priorJobs,(SELECT count(*) FROM publication_attestations) AS attestations,(SELECT count(*) FROM publication_replacements) AS replacements,(SELECT count(*) FROM installations) AS installations,(SELECT count(*) FROM pending_tickets) AS pending,(SELECT count(*) FROM draw_routes) AS routes,(SELECT count(*) FROM notices) AS notices,(SELECT count(*) FROM notification_deliveries) AS deliveries").bind(baseline,initialBase,baseline).first();
 if(!r||r.batches!==2||r.prior!==1||r.priorJobs!==2||r.attestations!==1||r.replacements!==0||[r.installations,r.pending,r.routes,r.notices,r.deliveries].some(n=>n!==0))throw Error('unexpected attested process state');
 const row=await db.prepare("SELECT a.release,a.base_release,a.events_json,a.blocked_json,a.proof_json,b.state,b.base_release AS batch_base,b.events_json AS batch_events,b.blocked_json AS batch_blocked,b.superseded_by FROM publication_attestations a JOIN publication_batches b ON b.release=a.release").first();
 if(!row||row.base_release!==baseline||row.batch_base!==baseline||row.events_json!==row.batch_events||row.blocked_json!==row.batch_blocked||row.superseded_by!==null)throw Error('attestation batch mismatch');
 const body=assertAttestation({v:2,op:'submit',plan:{from:baseline,to:row.release,events:JSON.parse(row.events_json),blocked:JSON.parse(row.blocked_json),conflicts:[]},proof:JSON.parse(row.proof_json)},now);
 const events=body.plan.events;
 if(events.length<1||events.length>8||body.plan.blocked.length!==0||r.jobs!==2+events.length)throw Error('attested job scope mismatch');
 const jobs=await db.prepare('SELECT draw_key,draft_json,state,last_error FROM publication_jobs WHERE release=?').bind(row.release).all();
 if(jobs.success!==true||jobs.results.length!==events.length)throw Error('attested jobs missing');
 let queued=0,leased=0,done=0,errors=0;
 for(const j of jobs.results){
  const e=events.find(e=>e.key===j.draw_key);
  if(!e||signedText({...e.draft,issuedAt:now})!==signedText({...JSON.parse(j.draft_json),issuedAt:now}))throw Error('attested job mismatch');
  if(j.state==='queued')queued++;else if(j.state==='leased')leased++;else if(j.state==='done')done++;else throw Error('invalid job state');
  if(j.last_error!==null)errors++;
 }
 if(!((row.state==='active'&&r.checkpoint===baseline)||(row.state==='done'&&r.checkpoint===row.release&&done===events.length)))throw Error('attested checkpoint mismatch');
 return {checkpoint:r.checkpoint,active:row.state==='active'?row.release:null,release:row.release,events:events.length,queued,leased,done,errors,installations:0,pending:0,notices:0,deliveries:0};
}
async function attestedProcessPilot(body,env,webcrypto,fetcher,nowSeconds){
 if(!body||Object.keys(body).sort().join(',')!=='op,v'||body.v!==1||!['status','tick'].includes(body.op))return {status:403,body:{ok:false,error:'attested_process_only'}};
 const before=await proof(env.NOTIFICATIONS_DB,nowSeconds()),common={ok:true,pilot:'attested-process-pilot',diagnosticVersion:7};
 if(body.op==='status')return {status:200,body:{...common,...before}};
 const result=before.active===null?{pages:0,failed:0,stale:0,finished:0}:await (await makePublicationRuntime(env,webcrypto,fetcher,nowSeconds)).tick(1);
 return {status:200,body:{...common,...await proof(env.NOTIFICATIONS_DB,nowSeconds()),result}};
}
export {attestedProcessPilot,proof};
