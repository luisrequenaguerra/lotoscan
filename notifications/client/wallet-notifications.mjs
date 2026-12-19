// Production wallet boundary. No access to staging, no automatic enrollment,
// no timers or prompts. The app supplies its own validated wallet snapshot and
// a separately authorized transport. Only the minimal receipt projection leaves
// the device. Never overwrite, filter or migrate the saved wallet itself.
import {createProjection} from './receipt-projection.mjs';
import {createPersonalJournal} from './personal-journal.mjs';
import {createPersonalSync} from './personal-sync.mjs';
import {createPersonalConsent} from './personal-consent.mjs';
import {createNotificationPolicy} from './policy.mjs';
const validId=s=>typeof s==='string'&&/^(?:[A-Za-z0-9_-]{1,128}|receipt:[A-Za-z0-9_-]{1,120})$/.test(s);
function createWalletNotifications({storage,installationId,engine,readWallet,transport,unsubscribe,available=()=>false}){
 if(typeof readWallet!=='function'||typeof available!=='function'||typeof unsubscribe!=='function')throw Error('notification configuration');
 const policy=createNotificationPolicy(),projection=createProjection(engine),consent=createPersonalConsent({storage,installationId,transport,unsubscribe});
 const enabled=()=>available()===true&&consent.isEnabled();
 const journal=createPersonalJournal({storage,installationId,project:projection.project});
 const sync=createPersonalSync({journal,transport,isEnabled:enabled});
 let busy=false;
 function view(){
  const state=consent.state();
  if(state!=='enabled')return {state,confirmed:0,pending:0,needsAttention:0};
  const entries=journal.list();
  return {state,confirmed:entries.filter(e=>e.state==='confirmed').length,pending:entries.filter(e=>['queued','ambiguous'].includes(e.state)).length,needsAttention:entries.filter(e=>['blocked','needs_revision'].includes(e.state)).length};
 }
 // Explicit consent is only stored after the production enrollment is confirmed.
 function activate(confirmed){
  if(available()!==true||confirmed?.state!=='enrolled'||confirmed.installationId!==installationId)throw Error('production enrollment not confirmed');
  return consent.activate();
 }
 async function reconcile(){
  if(!enabled())return {state:'disabled',requests:0};
  if(busy)return {state:'busy',requests:0};
  busy=true;
  try{
   const w=await readWallet();
   if(!w||w.format!=='lotoscan-integration-wallet'||w.version!==1||!Array.isArray(w.records))throw Error('wallet unavailable');
   if(!enabled())return {state:'disabled',requests:0};
   const records=[],ids=new Set();let unsupported=0,legacy=0,settled=0;
   const previous=new Map(journal.list().map(e=>[e.ticketId,e]));
   // Complete snapshot, never the filtered visible list. Legacy imports
   // remain local until their identity and receipt can be certified.
   for(const record of w.records){
    if(record?.kind==='legacy'){legacy++;continue}
    if(record?.kind!=='receipt'||!validId(record.id)||ids.has(record.id))throw Error('wallet identity invalid');
    ids.add(record.id);
    const p=projection.project(record);
    if(!p){unsupported++;continue}
    // Do not register already checked historical records on first opt-in.
    // Keep an existing registration even if local results have just appeared:
    // deleting it here could cancel a legitimate queued notification.
    if(!previous.has(record.id)&&policy.classifyCheck(engine.check(p.receipt),p.drawDates)!==null){settled++;continue}
    records.push({id:record.id,...p});
   }
   // Explicit bounded failure before any mutation or transport if the audited
   // journal capacity is exceeded. Never silently omit or evict a ticket.
   if(new Set([...previous.keys(),...records.map(r=>r.id)]).size>100)return {state:'capacity',requests:0,legacy,unsupported,settled};
   await sync.reconcile(records);
   const result=await sync.flush();
   const {state:consentState,...counts}=view();
   return {...result,legacy,unsupported,settled,consentState,...counts};
  }finally{busy=false}
 }
 async function deactivate(){
  const state=consent.state();
  return state==='disabled'||state==='revoked'?{state}:consent.deactivate();
 }
 return Object.freeze({view,activate,reconcile,deactivate});
}
export {createWalletNotifications};
