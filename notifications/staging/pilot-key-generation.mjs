import {pilotBaseline} from './baseline-initialization.mjs';
// Temporary authenticated provisioning helper for the isolated pilot.
// Values are generated once per explicit request, never persisted or logged.
// Operator copies directly into secret stores, never into source or chat.
function createPilotKeyGeneration({webcrypto}){
 return async function generate(env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB||['PUBLICATION_INTAKE_ENABLED','PUBLICATION_EXECUTION_ENABLED','NOTIFICATION_CYCLE_ENABLED','PERSONAL_DELIVERY_ENABLED','NOTIFICATION_RECOVERY_ENABLED','NOTIFICATION_CLEANUP_ENABLED'].some(k=>env[k]==='1'))return {ok:false,error:'activation_flags_enabled'};
  const names=['PUBLICATION_INTAKE_KEY','PUBLICATION_SIGNING_KEY','RECEIPT_ENCRYPTION_KEY'];
  if(names.some(k=>env[k]!==undefined))return {ok:false,error:'keys_already_configured'};
  const row=await env.NOTIFICATIONS_DB.prepare("SELECT p.release FROM publication_checkpoint p JOIN notification_test_guard g ON g.id=1 AND g.environment='lotoscan-notifications-staging-v1' WHERE p.id=1 AND NOT EXISTS(SELECT 1 FROM installations) AND NOT EXISTS(SELECT 1 FROM publication_batches) AND NOT EXISTS(SELECT 1 FROM publication_jobs) AND NOT EXISTS(SELECT 1 FROM publication_replacements)").first();
  if(row?.release!==pilotBaseline)return {ok:false,error:'unexpected_state'};
  const values=names.map(()=>Array.from(webcrypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join(''));
  if(new Set([...values,env.STAGING_SECRET]).size!==4||values.some(v=>!(/^[a-f0-9]{64}$/).test(v)))throw Error('key generation failed');
  return {ok:true,keys:Object.fromEntries(names.map((name,i)=>[name,values[i]]))};
 };
}
export {createPilotKeyGeneration};
