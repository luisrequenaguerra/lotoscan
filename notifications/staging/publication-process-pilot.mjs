// Only process the two already stored pilot events. No enrollment or push.
import {base,target,validPilotPlan} from './publication-queue-pilot.mjs';
import {makePublicationRuntime} from './publication-runtime.mjs';
async function processProof(db){
 const r=await db.prepare("SELECT (SELECT release FROM publication_checkpoint WHERE id=1) AS checkpoint,(SELECT count(*) FROM publication_batches) AS batches,(SELECT count(*) FROM publication_jobs) AS jobs,(SELECT count(*) FROM publication_jobs WHERE release=? AND draw_key IN ('BONO:2026-12-14','EDMS:2026-12-14')) AS expectedJobs,(SELECT count(*) FROM publication_jobs WHERE state='queued') AS queued,(SELECT count(*) FROM publication_jobs WHERE state='leased') AS leased,(SELECT count(*) FROM publication_jobs WHERE state='done') AS done,(SELECT count(*) FROM publication_jobs WHERE last_error IS NOT NULL) AS errors,(SELECT count(*) FROM installations) AS installations,(SELECT count(*) FROM pending_tickets) AS pending,(SELECT count(*) FROM draw_routes) AS routes,(SELECT count(*) FROM notices) AS notices,(SELECT count(*) FROM notification_deliveries) AS deliveries,(SELECT state FROM publication_batches WHERE release=? AND base_release=? AND superseded_by IS NULL) AS batchState,(SELECT events_json FROM publication_batches WHERE release=?) AS events,(SELECT blocked_json FROM publication_batches WHERE release=?) AS blocked").bind(target,target,base,target,target).first();
 if(!r||r.batches!==1||r.jobs!==2||r.expectedJobs!==2||r.queued+r.leased+r.done!==2||[r.installations,r.pending,r.routes,r.notices,r.deliveries].some(n=>n!==0)||!validPilotPlan({from:base,to:target,events:JSON.parse(r.events),blocked:JSON.parse(r.blocked),conflicts:[]})||!((r.checkpoint===base&&r.batchState==='active')||(r.checkpoint===target&&r.batchState==='done'&&r.done===2)))throw Error('unexpected process pilot state');
 return {checkpoint:r.checkpoint,active:r.batchState==='active'?target:null,proof:{jobs:r.jobs,queued:r.queued,leased:r.leased,done:r.done,errors:r.errors,installations:r.installations,pending:r.pending,routes:r.routes,notices:r.notices,deliveries:r.deliveries}};
}
async function processPilot(body,env,webcrypto,fetcher,nowSeconds){
 const shape=body&&Object.keys(body).sort().join(',')==='op,v'&&body.v===1;
 if(!shape||!['status','tick'].includes(body.op))return {status:403,body:{ok:false,error:'process_pilot_only'}};
 const before=await processProof(env.NOTIFICATIONS_DB);
 const common={ok:true,pilot:'process-pilot',diagnosticVersion:4};
 if(body.op==='status')return {status:200,body:{...common,...before}};
 // Status and an explicit tick are the only operations; one page per call.
 const result=before.active===null?{pages:0,failed:0,stale:0,finished:0}:await (await makePublicationRuntime(env,webcrypto,fetcher,nowSeconds)).tick(1);
 const after=await processProof(env.NOTIFICATIONS_DB);
 return {status:200,body:{...common,...after,result}};
}
export {processPilot,processProof};
