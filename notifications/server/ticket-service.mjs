// Production owner-authenticated bridge. Snapshot reader must be supplied by the trusted publication runtime.
import {createEngineTicketRegistry} from './engine-ticket-registry.mjs';
import {createTicketRegistry} from './ticket-registry.mjs';
import {requiredCoverage} from './ticket-coverage.mjs';
import prize from '../../integration/prize-engine.js';
import {createProjection} from '../client/receipt-projection.mjs';
import {createRouting} from './routing.mjs';
const engine=prize.createPrizeEngine(),project=createProjection(engine).project,routeKeys=createRouting(engine).ticketKeys;
// Conservatively count all SQL statements, including D1 batch members.
// Four tickets: runtime configuration 1, snapshot 2, up to 9 statements
// per ticket including preflight, conflict check and invalidation, plus routes.
// Reserve 3 spare statements under the 50-statement target.
const batchRouteBudget=8;
const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const validToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validTicket=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
const validRevision=n=>Number.isSafeInteger(n)&&n>=1;
function createProductionTicketService({db,auth,cipher,reader,compact=null,nowSeconds=()=>Math.floor(Date.now()/1000)}){
 if(typeof reader?.load!=='function'||typeof reader?.loadMany!=='function')throw Error('trusted production snapshot reader required');
 // This registry is used exclusively for owner-authenticated tombstones.
 const deletion=createTicketRegistry({db,auth,cipher,project:()=>null,ticketKeys:()=>[],isPending:()=>false,nowSeconds});
 async function preflight(req,{restore=false}={}){
  if(!validId(req.installationId)||!validToken(req.token)||!validTicket(req.ticketId)||!validRevision(req.revision))return 'unauthorized';
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0)throw Error('registration clock');
  const row=await db.prepare(`SELECT i.id,i.credential_hash,i.expires_at,h.revision AS head_revision,h.state AS head_state
   FROM installations i LEFT JOIN ticket_heads h ON h.installation_id=i.id AND h.ticket_id=?
   WHERE i.id=? AND i.platform='web'
   AND EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')`).bind(req.ticketId,req.installationId).first();
  if(!await auth.verify(row,req.installationId,req.token,now))return 'unauthorized';
  // A replay never fetches artifacts or mutates a newer revision. It is not
  // an acknowledgement of protection; client must distinguish stale/conflict.
  if(row.head_revision!==null&&row.head_revision>=req.revision)return 'stale';
  if(restore&&compact&&!(compact.freshRegistration&&row.head_revision===null))await compact.restore({owner:req.installationId,credentialHash:row.credential_hash,ticketId:req.ticketId});
  return 'ready';
 }
 function request(input,includeRecord){
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  const {installationId,token,ticketId,revision}=input;
  const req={installationId,token,ticketId,revision};
  if(!validId(installationId)||!validToken(token)||!validTicket(ticketId)||!validRevision(revision))return null;
  // Copy before asynchronous work; accept no results, release or paths.
  if(includeRecord)req.record=structuredClone(input.record);
  return req;
 }
 async function invalidate(req,reason){
  const state=await deletion.remove(req);
  return state==='deleted'?'invalidated_'+reason:state;
 }
 async function sync(input){
  const req=request(input,true);if(!req)return 'unauthorized';
  const pre=await preflight(req,{restore:true});if(pre!=='ready')return pre;
  let loaded;
  try{loaded=await reader.load(req.record)}catch{
   // Explicit committed local edit: a failed snapshot must not leave the
   // previous revision eligible. A new revision is required on retry.
   return invalidate(req,'retry_snapshot');
  }
  return applyLoaded(req,loaded);
 }
 async function applyLoaded(req,loaded){
  if(loaded.state==='unsupported'||loaded.state==='retry_publication')return invalidate(req,loaded.state);
  if(loaded.state!=='ready')throw Error('registration snapshot state');
  const registry=createEngineTicketRegistry({db,auth,cipher,trustedSnapshot:loaded.trustedSnapshot,snapshotRelease:loaded.snapshotRelease,nowSeconds,compact});
  // Reauth + expiry + checkpoint are checked by the existing registry.
  return registry.sync({...req,record:loaded.projected});
 }
 async function remove(input){
  const req=request(input,false);if(!req)return 'unauthorized';
  const pre=await preflight(req,{restore:true});if(pre!=='ready')return pre;
  return deletion.remove(req);
 }
 // Bound both the number of receipts and aggregate route count.
 // A single installation owns all entries; duplicate IDs are rejected before I/O.
 // Independent per-ticket transactions, not an all-or-nothing batch.
 async function syncMany(input){
  if(!input||typeof input!=='object'||!validId(input.installationId)||!validToken(input.token)||!Array.isArray(input.items)||input.items.length<1||input.items.length>4)throw Error('invalid personal batch');
  const reqs=input.items.map(item=>{
   if(!item||Object.keys(item).sort().join(',')!=='record,revision,ticketId')throw Error('invalid personal batch item');
   const req=request({...item,installationId:input.installationId,token:input.token},true);
   if(!req)throw Error('invalid personal batch item');
   return req;
  });
  if(new Set(reqs.map(r=>r.ticketId)).size!==reqs.length)throw Error('duplicate personal ticket');
  // A single large receipt (up to 31 routes) fits independently. Multi-ticket
  // requests with too many routes must be split before any mutation or fetch.
  const routeCount=reqs.reduce((n,r)=>{const p=project(r.record);return n+(p?routeKeys(p).length:0)},0);
  if(reqs.length>1&&routeCount>batchRouteBudget)return reqs.map(()=> 'split_required');
  const states=[],eligible=[];
  // Authenticate every item before any downloads or writes.
  for(let i=0;i<reqs.length;i++){
   const state=await preflight(reqs[i]);
   states.push(state);
   if(state==='ready')eligible.push(i);
  }
  if(states.includes('unauthorized'))return reqs.map(()=> 'unauthorized');
  if(!eligible.length)return states;
  // Authenticate the whole batch before restoring any compact group.
  if(compact){
   for(const i of eligible){
    const state=await preflight(reqs[i],{restore:true});
    if(state!=='ready')return reqs.map(()=>state);
   }
  }
  let loaded;
  try{loaded=await reader.loadMany(eligible.map(i=>reqs[i].record))}catch{
   for(const i of eligible)states[i]=await invalidate(reqs[i],'retry_snapshot');
   return states;
  }
  for(let j=0;j<eligible.length;j++){
   const i=eligible[j];
   states[i]=await applyLoaded(reqs[i],loaded[j]);
  }
  return states;
 }
 // Read-only acknowledgement for a lost response. Exact revision only;
 // does not imply a prize was checked, a notification was sent or delivered.
 // Client must persist one immutable payload per revision.
 async function status(input){
  const req=request(input,false);if(!req)return {state:'unauthorized'};
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0)throw Error('registration clock');
  const row=await db.prepare(`SELECT i.id,i.credential_hash,i.expires_at,h.revision AS head_revision,h.state AS head_state,
   p.receipt_cipher,p.expires_at AS pending_expiry
   FROM installations i LEFT JOIN ticket_heads h ON h.installation_id=i.id AND h.ticket_id=?
   LEFT JOIN pending_tickets p ON p.installation_id=h.installation_id AND p.ticket_id=h.ticket_id AND p.revision=h.revision
   WHERE i.id=? AND i.platform='web'
   AND EXISTS(SELECT 1 FROM notification_production_guard WHERE id=1 AND environment='lotoscan-notifications-production-v1')`).bind(req.ticketId,req.installationId).first();
  if(!await auth.verify(row,req.installationId,req.token,now))return {state:'unauthorized'};
  if(row.head_revision===null||row.head_revision<req.revision)return {state:'not_recorded'};
  if(row.head_revision>req.revision)return {state:'superseded'};
  if(row.head_state==='deleted'||row.head_state==='closed')return {state:row.head_state,revision:req.revision};
  if(row.head_state!=='pending')return {state:'unavailable'};
  let record,pendingExpiry=row.pending_expiry;
  try{
   if(row.receipt_cipher&&Number.isSafeInteger(pendingExpiry))record=await cipher.open(row.receipt_cipher,{installationId:req.installationId,ticketId:req.ticketId,revision:req.revision,purpose:'receipt'});
   else if(compact){
    const member=await compact.readMember(req.installationId,req.ticketId,req.revision);
    if(!member||!Number.isSafeInteger(member.expiresAt))return {state:'unavailable'};
    record=member.record;pendingExpiry=member.expiresAt;
   }else return {state:'unavailable'};
  }catch{return {state:'unavailable'}}
  const through=requiredCoverage(record?.drawDates,nowSeconds());
  if(through===null)return {state:'unavailable'};
  const expiresAt=Math.min(row.expires_at,pendingExpiry);
  return {state:expiresAt>=through?'pending':'coverage_insufficient',revision:req.revision,expiresAt,requiredThrough:through};
 }
 return Object.freeze({sync,remove,syncMany,status});
}
export {createProductionTicketService};
