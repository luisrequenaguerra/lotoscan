// Browser-side durable intent journal, independent from wallet storage and UI.
// Only projected receipts, never raw scans, images, push tokens or credentials.
// One writer per installed app; the caller must serialize actions and reconcile
// the saved wallet on launch. Persist before any remote mutation.
const KEY='lotoscan_notifications_wallet_journal_v1';
const validId=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
const validDevice=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const validRevision=n=>Number.isSafeInteger(n)&&n>=1;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':object(x)?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const states=new Set(['queued','ambiguous','confirmed','inactive','needs_revision','blocked']);
function createPersonalJournal({storage,installationId,project}){
 if(!validDevice(installationId)||typeof project!=='function')throw Error('journal configuration');
 const empty=()=>({version:1,installationId,entries:[]});
 function validate(data){
  if(!object(data)||data.version!==1||data.installationId!==installationId||!Array.isArray(data.entries)||data.entries.length>100)throw Error('journal invalid');
  const ids=new Set();
  for(const e of data.entries){
   if(!object(e)||!validId(e.ticketId)||ids.has(e.ticketId)||!validRevision(e.revision)||!states.has(e.state)||!['sync','remove'].includes(e.op))throw Error('journal entry invalid');
   ids.add(e.ticketId);
   if(e.op==='sync'){
    const p=project(e.record);if(!p||canonical(p)!==canonical(e.record))throw Error('journal projection invalid');
   }else if(e.record!==null)throw Error('journal removal invalid');
  }
  return data;
 }
 function read(){
  const raw=storage.getItem(KEY);
  return {raw,data:raw===null?empty():validate(JSON.parse(raw))};
 }
 function save(before,data){
  const raw=JSON.stringify(validate(data));
  if(raw.length>2000000)throw Error('journal capacity');
  if(storage.getItem(KEY)!==before.raw)throw Error('journal changed');
  storage.setItem(KEY,raw);
  if(storage.getItem(KEY)!==raw)throw Error('journal persistence unverified');
  return JSON.parse(raw);
 }
 function stage(ticketId,record){
  if(!validId(ticketId))throw Error('invalid ticket id');
  const before=read(),data=before.data,i=data.entries.findIndex(e=>e.ticketId===ticketId),old=data.entries[i];
  const p=record===null?null:project(record);
  const op=p?'sync':'remove';
  // Unsupported edited receipts invalidate old registrations. Do not retain
  // raw input or interpret a missing projection as successful protection.
  if(!old&&!p)return null;
  if(old&&old.op===op&&canonical(old.record)===canonical(p)&&old.state!=='needs_revision')return structuredClone(old);
  const revision=(old?.revision??0)+1;
  if(!validRevision(revision))throw Error('revision exhausted');
  const e={ticketId,revision,op,record:p,state:'queued'};
  if(i<0){if(data.entries.length>=100)throw Error('journal capacity');data.entries.push(e)}else data.entries[i]=e;
  save(before,data);
  return structuredClone(e);
 }
 function transition(ticketId,revision,fn){
  const before=read(),e=before.data.entries.find(x=>x.ticketId===ticketId);
  if(!e||e.revision!==revision)return false;
  const state=fn(e);
  if(state===null)return false;
  if(state===e.state)return true;
  e.state=state;
  save(before,before.data);return true;
 }
 function markSent(ticketId,revision){
  return transition(ticketId,revision,e=>e.state==='queued'?'ambiguous':null);
 }
 function acknowledge(ticketId,revision,result){
  return transition(ticketId,revision,e=>{
   if(e.state!=='ambiguous')return null;
   if(result==='registered'&&e.op==='sync')return 'confirmed';
   if(result==='deleted'&&e.op==='remove'||['invalidated_not_pending','invalidated_unsupported'].includes(result))return 'inactive';
   if(['invalidated_retry_snapshot','invalidated_retry_publication','invalidated_coverage_insufficient'].includes(result))return 'needs_revision';
   if(result==='unauthorized')return 'blocked';
   if(result==='split_required')return 'queued';
   // stale, conflict, lost response: exact-revision status must be queried.
   return 'ambiguous';
  });
 }
 function observe(ticketId,revision,result){
  return transition(ticketId,revision,e=>{
   if(!['ambiguous','confirmed'].includes(e.state)||!object(result))return null;
   if(result.state==='not_recorded')return e.state==='ambiguous'?'queued':'blocked';
   if(result.state==='superseded'||result.state==='unauthorized')return 'blocked';
   if(result.revision!==revision)return null;
   if(result.state==='pending'&&e.op==='sync')return 'confirmed';
   if(result.state==='deleted')return e.op==='remove'?'inactive':'needs_revision';
   if(result.state==='closed')return 'inactive';
   if(result.state==='coverage_insufficient')return 'needs_revision';
   return null;
  });
 }
 function list(){return structuredClone(read().data.entries)}
 return Object.freeze({stage,markSent,acknowledge,observe,list});
}
export {createPersonalJournal,KEY};
