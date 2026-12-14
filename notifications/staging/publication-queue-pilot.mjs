import {createPagesPublicationReader} from './pages-publication-reader.mjs';
// One release only, no user data, no processing and no delivery.
const base='c681f9d9d4b7c6472660297543676de67a14269a',target='0dd0ca8ff1be5b3823fd407402fb032dcf0bfff9',day='2026-12-14';
// Operator-audited exact evidence, never accepted from a request.
// GH run 49391655870: completed/success, main, exact target, deploy job passed.
// GitHub compare: base is merge base, ahead 8, behind 0.
// CI 49394931745 independently verified this exact plan and public bytes.
// This exemption from repeated API metadata calls must not be used for new releases.
const auditedProof=Object.freeze({base,target,run:49391655870,completedAt:'2026-12-14T21:01:28Z',ahead:8});
const pilotAncestry=(a,b)=>a===auditedProof.base&&b===auditedProof.target;
function createPilotReader(fetcher){
 return createPagesPublicationReader({release:auditedProof.target,fetcher,verifyDeployment:async release=>release===auditedProof.target});
}
const ids=Object.freeze({BONO:'1331601348',EDMS:'1331614100'});
function validPilotPlan(p){
 return p?.from===base&&p.to===target&&Array.isArray(p.events)&&p.events.length===2&&Array.isArray(p.blocked)&&p.blocked.length===0&&Array.isArray(p.conflicts)&&p.conflicts.length===0&&new Set(p.events.map(e=>e?.draft?.code)).size===2&&p.events.every(e=>{
  const d=e?.draft;return d&&Object.hasOwn(ids,d.code)&&e.key===d.code+':'+day&&e.kind==='new'&&d.release===target&&d.date===day&&d.drawId===ids[d.code]&&d.v===1&&d.round===null&&d.season===null&&d.supplementDigest===null&&/^[a-f0-9]{64}$/.test(d.digest);
 });
}
async function provePlan(plan,reader,webcrypto){
 if(!validPilotPlan(plan))throw Error('pilot plan not permitted');
 const bytes=await reader.readPublishedArtifact(target,'resultados/selae-interfaz.json',4194304);
 const digest=Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 if(data.provider!=='SELAE'||data.schema_version!=='1')throw Error('pilot artifact contract');
 for(const e of plan.events){
  const d=e.draft,r=data.games?.[d.code]?.[day];
  if(d.digest!==digest||r?.draw?.date!==day||r.draw.game_id!==d.code||r.draw.id_sorteo!==d.drawId||r.source?.provider!=='SELAE'||!Array.isArray(r.issues)||r.issues.length||!r.result||!Array.isArray(r.prizes)||!r.prizes.length)throw Error('pilot artifact mismatch');
 }
}
async function pilotProof(db){
 const row=await db.prepare("SELECT (SELECT release FROM publication_checkpoint WHERE id=1) AS checkpoint,(SELECT count(*) FROM publication_batches) AS batches,(SELECT count(*) FROM publication_jobs) AS jobs,(SELECT count(*) FROM publication_jobs WHERE release=? AND draw_key IN ('BONO:2026-12-14','EDMS:2026-12-14') AND state='queued' AND attempts=0) AS expectedJobs,(SELECT count(*) FROM installations) AS installations,(SELECT count(*) FROM notices) AS notices,(SELECT count(*) FROM notification_deliveries) AS deliveries,(SELECT count(*) FROM publication_batches WHERE release=? AND base_release=? AND state='active' AND superseded_by IS NULL) AS expectedBatch").bind(target,target,base).first();
 if(!row||row.checkpoint!==base||row.installations!==0||row.notices!==0||row.deliveries!==0||!((row.batches===0&&row.jobs===0&&row.expectedBatch===0)||(row.batches===1&&row.jobs===2&&row.expectedJobs===2&&row.expectedBatch===1)))throw Error('unexpected pilot state');
 return {batches:row.batches,jobs:row.jobs,expectedJobs:row.expectedJobs,installations:row.installations,notices:row.notices,deliveries:row.deliveries};
}
export {base,target,validPilotPlan,provePlan,pilotProof,pilotAncestry,createPilotReader,auditedProof};
