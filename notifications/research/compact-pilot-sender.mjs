// Pilot adapter for the existing Web Push implementation. No network by
// default; a single explicitly authorized installation and an injected
// sender are required. The caller must use an isolated staging database.
function createPilotSender({enabled=false,installationId,sender}){
 if(enabled!==true||typeof installationId!=='string'||!/^[a-f0-9]{32}$/.test(installationId)||typeof sender!=='function')throw Error('pilot configuration');
 return async function send(job,fence){
  if(job?.owner!==installationId||typeof job.endpointCipher!=='string'||!Array.isArray(job.ticketIds)||job.ticketIds.length<1||job.ticketIds.length>100||new Set(job.ticketIds).size!==job.ticketIds.length||typeof fence!=='function')throw Error('pilot target');
  return sender({installationId:job.owner,endpointCipher:job.endpointCipher,count:job.ticketIds.length,ticketIds:job.ticketIds},fence);
 };
}
export {createPilotSender};
