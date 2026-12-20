// Internal adapter; deliberately not wired to the Worker.
import {sendPersonalPush} from './web-push.mjs';
function createPersonalSender({openSubscription,pushDeps,transport=sendPersonalPush}){
 return async function send(job,beforeSend){
  if(!job||typeof job.endpointCipher!=='string'||typeof job.installationId!=='string'||!Number.isInteger(job.count)||job.count<1||job.count>100)throw Error('invalid delivery');
  const sub=await openSubscription(job.endpointCipher,job.installationId);
  const targets=typeof pushDeps.targetInstallation==='string'&&/^[a-f0-9]{32}$/.test(pushDeps.targetInstallation)&&job.installationId===pushDeps.targetInstallation?job.ticketIds:null;
  return transport({...pushDeps,beforeSend},sub,job.count,targets);
 };
}
export {createPersonalSender};
