// Browser-side consent state for one installation. Credentials stay in the
// caller's credential store until remote revocation is acknowledged.
const KEY='lotoscan_notifications_wallet_consent_v1';
const validId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
function createPersonalConsent({storage,installationId,transport,unsubscribe}){
 if(!validId(installationId))throw Error('invalid consent device');
 let busy=false;
 function read(){
  const raw=storage.getItem(KEY);
  if(raw===null)return {raw,state:'disabled'};
  const d=JSON.parse(raw);
  if(d?.version!==1||d.installationId!==installationId||!['enabled','revoking','revoked'].includes(d.state))throw Error('invalid consent state');
  return {raw,state:d.state};
 }
 function save(before,state){
  const raw=JSON.stringify({version:1,installationId,state});
  if(storage.getItem(KEY)!==before.raw)throw Error('consent changed');
  storage.setItem(KEY,raw);
  if(storage.getItem(KEY)!==raw)throw Error('consent persistence unverified');
 }
 function isEnabled(){try{return read().state==='enabled'}catch{return false}}
 // Explicit user action only, after verified enrollment for this ID.
 // A revoked installation must never be reused.
 function activate(){
  const before=read();
  if(busy||before.state==='revoking'||before.state==='revoked')throw Error('new installation required');
  if(before.state==='disabled')save(before,'enabled');
  return {state:'enabled'};
 }
 async function deactivate(){
  if(busy)return {state:'busy'};
  busy=true;
  try{
   let before=read();
   if(before.state==='revoked')return {state:'revoked'};
   // Store revoking before any I/O. All sync operations must check isEnabled.
   if(before.state!=='revoking'){save(before,'revoking');before=read()}
   let local=false,remote=false;
   try{local=await unsubscribe()===true}catch{}
   try{remote=await transport.revoke()==='revoked'}catch{}
   if(local&&remote){save(before,'revoked');return {state:'revoked'}}
   // No success claim while either cancellation remains uncertain.
   return {state:'revoking',local,remote};
  }finally{busy=false}
 }
 function state(){return read().state}
 return Object.freeze({activate,deactivate,isEnabled,state});
}
export {createPersonalConsent,KEY};
