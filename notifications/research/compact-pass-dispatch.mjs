// Lab only: full-dependency multi-date dispatch using the same sender contract
// as ordinary groups. The trusted snapshot loader must bind all epochs to
// immutable results. No public registration, discovery or real queue.
function createPassDispatch({store,cipher,policy,loadEvidence,randomToken,send}){
 async function process(owner,ticketId){
  const row=await store.read(owner,ticketId);if(!row)return 'idle';
  const record=await cipher.open(row.cipher,{installationId:owner,ticketId,revision:row.revision,purpose:'receipt'});
  const dependencies=policy.dependencies(record);
  if(!dependencies||JSON.stringify(dependencies.keys)!==row.dependencies)return 'unsupported';
  const {epochs,trustedSnapshot}=await loadEvidence(dependencies.keys);
  const plan=policy.check({record,ticketId,revision:row.revision,epochs,trustedSnapshot});
  if(plan.state!=='ready')return plan.state;
  const job=await store.reserve(row,plan,randomToken());if(!job)return 'stale';
  let used=false,permitted=false,response;
  const fence=async()=>{if(used)return false;used=true;permitted=await store.authorized(job);return permitted};
  try{response=await send({owner,endpointCipher:job.endpointCipher,ticketIds:[ticketId]},fence)}catch{response={outcome:'unknown'}}
  let outcome='unknown';
  if(used&&!permitted&&response?.outcome==='not_authorized')outcome='unsent';
  else if(used&&permitted&&response?.outcome==='accepted')outcome='accepted';
  else if(used&&permitted&&response?.outcome==='transient'&&response.status===429)outcome='retry429';
  return await store.settle(job,outcome,response?.retryAfterSeconds??0);
 }
 return Object.freeze({process});
}
export {createPassDispatch};
