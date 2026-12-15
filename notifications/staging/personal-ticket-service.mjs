// Internal authenticated bridge. No public API, enrollment or delivery.
import {createRegistrationSnapshotReader} from './registration-snapshot-reader.mjs';
import {createEngineTicketRegistry} from './engine-ticket-registry.mjs';
import {createTicketRegistry} from './ticket-registry.mjs';
const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const validToken=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validTicket=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const validRevision=n=>Number.isSafeInteger(n)&&n>=1;
function createPersonalTicketService({db,auth,cipher,webcrypto=crypto,fetcher,nowSeconds=()=>Math.floor(Date.now()/1000),onArtifact=()=>{}}){
 const reader=createRegistrationSnapshotReader({db,webcrypto,fetcher,nowSeconds,onArtifact});
 // This registry is used exclusively for owner-authenticated tombstones.
 const deletion=createTicketRegistry({db,auth,cipher,project:()=>null,ticketKeys:()=>[],isPending:()=>false,nowSeconds});
 async function preflight(req){
  if(!validId(req.installationId)||!validToken(req.token)||!validTicket(req.ticketId)||!validRevision(req.revision))return 'unauthorized';
  const now=nowSeconds();
  if(!Number.isSafeInteger(now)||now<0)throw Error('registration clock');
  const row=await db.prepare(`SELECT i.id,i.credential_hash,i.expires_at,h.revision AS head_revision,h.state AS head_state
   FROM installations i LEFT JOIN ticket_heads h ON h.installation_id=i.id AND h.ticket_id=?
   WHERE i.id=? AND i.platform='web'
   AND EXISTS(SELECT 1 FROM notification_test_guard WHERE id=1 AND environment='lotoscan-notifications-staging-v1')`).bind(req.ticketId,req.installationId).first();
  if(!await auth.verify(row,req.installationId,req.token,now))return 'unauthorized';
  // A replay never fetches artifacts or mutates a newer revision. It is not
  // an acknowledgement of protection; client must distinguish stale/conflict.
  if(row.head_revision!==null&&row.head_revision>=req.revision)return 'stale';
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
  const pre=await preflight(req);if(pre!=='ready')return pre;
  let loaded;
  try{loaded=await reader.load(req.record)}catch{
   // Explicit committed local edit: a failed snapshot must not leave the
   // previous revision eligible. A new revision is required on retry.
   return invalidate(req,'retry_snapshot');
  }
  if(loaded.state==='unsupported'||loaded.state==='retry_publication')return invalidate(req,loaded.state);
  if(loaded.state!=='ready')throw Error('registration snapshot state');
  const registry=createEngineTicketRegistry({db,auth,cipher,trustedSnapshot:loaded.trustedSnapshot,snapshotRelease:loaded.snapshotRelease,nowSeconds});
  // Reauth + expiry + checkpoint are checked by the existing registry.
  return registry.sync({...req,record:loaded.projected});
 }
 async function remove(input){
  const req=request(input,false);if(!req)return 'unauthorized';
  const pre=await preflight(req);if(pre!=='ready')return pre;
  return deletion.remove(req);
 }
 return Object.freeze({sync,remove});
}
export {createPersonalTicketService};
