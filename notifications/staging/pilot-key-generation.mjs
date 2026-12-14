import {pilotBaseline} from './baseline-initialization.mjs';
// Temporary authenticated provisioning helper for the isolated pilot.
// Values are generated once per explicit request, never persisted or logged.
// Operator copies directly into secret stores, never into source or chat.
const keyPaths=Object.freeze({'/internal/generate-pilot-key/intake':'PUBLICATION_INTAKE_KEY','/internal/generate-pilot-key/signing':'PUBLICATION_SIGNING_KEY','/internal/generate-pilot-key/receipt':'RECEIPT_ENCRYPTION_KEY'});
function createPilotKeyGeneration({webcrypto}){
 return async function generate(env,path){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB||['PUBLICATION_INTAKE_ENABLED','PUBLICATION_EXECUTION_ENABLED','NOTIFICATION_CYCLE_ENABLED','PERSONAL_DELIVERY_ENABLED','NOTIFICATION_RECOVERY_ENABLED','NOTIFICATION_CLEANUP_ENABLED'].some(k=>env[k]==='1'))return {ok:false,error:'activation_flags_enabled'};
  const name=Object.hasOwn(keyPaths,path)?keyPaths[path]:null;
  if(!name)return {ok:false,error:'unknown_key'};
  if(env[name]!==undefined)return {ok:false,error:'key_already_configured'};
  const row=await env.NOTIFICATIONS_DB.prepare("SELECT p.release FROM publication_checkpoint p JOIN notification_test_guard g ON g.id=1 AND g.environment='lotoscan-notifications-staging-v1' WHERE p.id=1 AND NOT EXISTS(SELECT 1 FROM installations) AND NOT EXISTS(SELECT 1 FROM publication_batches) AND NOT EXISTS(SELECT 1 FROM publication_jobs) AND NOT EXISTS(SELECT 1 FROM publication_replacements)").first();
  if(row?.release!==pilotBaseline)return {ok:false,error:'unexpected_state'};
  const value=Array.from(webcrypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!/^[a-f0-9]{64}$/.test(value)||[env.STAGING_SECRET,...Object.values(keyPaths).map(k=>env[k])].includes(value))throw Error('key generation failed');
  return {ok:true,value};
 };
}
export {createPilotKeyGeneration,keyPaths};
