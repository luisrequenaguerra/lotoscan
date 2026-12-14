function createPublicationExecution({makeRuntime,report=()=>{}}){
 async function run(env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_INTAKE_ENABLED!=='1'||env.PUBLICATION_EXECUTION_ENABLED!=='1')return null;
  try{const runtime=await makeRuntime(env);const result=await runtime.tick(1);report({ok:true,pages:result.pages,failed:result.failed,stale:result.stale,finished:result.finished});return result}
  catch{report({ok:false});return null}
 }
 function afterIntake(result,env,ctx){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PUBLICATION_INTAKE_ENABLED!=='1'||env.PUBLICATION_EXECUTION_ENABLED!=='1'||!ctx||typeof ctx.waitUntil!=='function'||![200,202].includes(result?.status)||result.body?.ok!==true||result.body.state!=='active')return false;
  ctx.waitUntil(run(env));return true;
 }
 return Object.freeze({run,afterIntake});
}
export {createPublicationExecution};
