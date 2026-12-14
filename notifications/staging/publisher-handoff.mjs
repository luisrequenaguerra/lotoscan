// Shared publisher handoff. No SELAE calls, no scheduler or credentials here.
const sha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
function createPublisherHandoff({getStatus,buildPlan,submitPlan=null}){
 async function run(target){
  if(!sha(target))throw Error('invalid target');
  const status=await getStatus();
  if(status?.ok!==true||!sha(status.checkpoint)||!(status.active===null||sha(status.active)))throw Error('explicit baseline required');
  if(status.checkpoint===target){
   if(status.active!==null)throw Error('newer publication pending');
   return {ok:true,state:'done',events:0,blocked:0};
  }
  // An active publication must finish or be safely replaced in the intake.
  // Never infer that a failed request advanced the durable checkpoint.
  const plan=await buildPlan(status.checkpoint,target);
  if(plan?.from!==status.checkpoint||plan?.to!==target||!Array.isArray(plan.events)||!Array.isArray(plan.blocked)||!Array.isArray(plan.conflicts)||plan.conflicts.length)throw Error('invalid plan');
  const counts={events:plan.events.length,blocked:plan.blocked.length};
  if(submitPlan===null)return {ok:true,state:'dry_run',...counts};
  const result=await submitPlan(plan);
  if(result?.ok!==true||!['active','done'].includes(result.state)||typeof result.duplicate!=='boolean')throw Error('intake rejected');
  return {ok:true,state:result.state,duplicate:result.duplicate,...counts};
 }
 return Object.freeze({run});
}
export {createPublisherHandoff};
