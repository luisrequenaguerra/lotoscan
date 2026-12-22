// RESEARCH ONLY. Connect the group planner, encrypted receipts, immutable
// publication epoch, all-or-none reservation and existing sender contract.
// Do not run alongside the single-draw consumer for the same installations.
import {planGroup} from './compact-group-plan.mjs';
const schema=`
CREATE TABLE lab_group_publications(
 draw_key TEXT PRIMARY KEY REFERENCES lab_draw_epoch(draw_key),
 epoch INTEGER NOT NULL CHECK(epoch>0),
 published_at INTEGER NOT NULL CHECK(published_at>0)
) WITHOUT ROWID;
`;
function createGroupDispatch({db,store,reservations,snapshot,evaluateForDraw,nowSeconds,randomToken,send}){
 const q=(s,...a)=>db.prepare(s).bind(...a);
 const clock=()=>{const t=nowSeconds();if(!Number.isSafeInteger(t)||t<=0)throw Error('clock');return t};
 async function process(owner){
  if(typeof owner!=='string'||!/^[a-f0-9]{32}$/.test(owner))throw Error('owner');
  const t=clock();
  // At most ten candidate draw snapshots per invocation. Publication time is
  // attached to the exact authenticated epoch, not the receipt registration.
  const found=await q("SELECT p.draw_key AS draw,p.owner,p.revision,p.cipher,p.state,p.available_at AS availableAt,e.epoch,g.published_at AS readyAt FROM lab_owner_draw p INDEXED BY lab_group_owner JOIN lab_draw_epoch e USING(draw_key) JOIN lab_group_publications g ON g.draw_key=e.draw_key AND g.epoch=e.epoch JOIN lab_installations i ON i.id=p.owner WHERE p.owner=? AND i.enabled=1 AND i.expires_at>? AND p.state='pending' AND p.attempts<4 AND p.available_at<=? AND e.ready=1 AND g.published_at<=? AND (p.blocked_epoch IS NULL OR p.blocked_epoch<>e.epoch) AND NOT EXISTS(SELECT 1 FROM lab_owner_draw x WHERE x.owner=p.owner AND x.state='dispatching') ORDER BY g.published_at,p.draw_key LIMIT 10",owner,t,t,t).all();
  if(!found.success||!Array.isArray(found.results))throw Error('group read');
  if(!found.results.length)return {state:'idle'};
  const rows=[];let blocked=0;
  for(const row of found.results){
   const members=await snapshot.open(owner,row.draw,row.revision,row.cipher);
   const evaluate=await evaluateForDraw(row.draw,row.epoch);
   const checked=await evaluate(members);
   if(!Array.isArray(checked)||checked.length!==members.length||!checked.every((r,i)=>r?.ticketId===members[i].ticketId&&r.revision===members[i].revision))throw Error('checker identity mismatch');
   if(!checked.every(r=>['won','lost','matched_unpaid'].includes(r.state))){
    if(await store.blockIncomplete(row.draw,row))blocked++;
    continue;
   }
   rows.push({...row,ready:true,members:checked});
  }
  const plan=planGroup({owner,rows,now:clock()});
  if(plan.state!=='ready')return {...plan,blocked};
  const selected=plan.groups.map(g=>rows.find(r=>r.draw===g.draw&&r.revision===g.revision&&r.epoch===g.epoch));
  const job=await reservations.reserve(owner,selected,randomToken());
  if(!job)return {state:'stale',blocked};
  let used=false,permitted=false,response;
  const beforeSend=async()=>{
   if(used)return false;used=true;
   permitted=await reservations.authorized(job);return permitted;
  };
  try{response=await send({owner,endpointCipher:job.endpointCipher,ticketIds:plan.ticketIds},beforeSend)}catch{response={outcome:'unknown'}}
  let outcome='unknown';
  if(used&&!permitted&&response?.outcome==='not_authorized')outcome='unsent';
  else if(used&&permitted&&response?.outcome==='accepted')outcome='accepted';
  else if(used&&permitted&&response?.outcome==='transient'&&response.status===429)outcome='retry429';
  const state=await reservations.settle(job,outcome,response?.retryAfterSeconds??0);
  return {state,blocked,groups:job.rows.length,tickets:plan.ticketIds.length};
 }
 return Object.freeze({process});
}
export {schema,createGroupDispatch};
