// Isolated signed publication endpoint; scheduled recovery is disabled by default.
// No admin/lab routes, enrollment or delivery imports.
import {personalPilotAssets} from './personal-pilot-assets.mjs';
import {handlePersonalHttp} from './personal-http.mjs';
import {handlePublicationHttp} from './publication-intake-http.mjs';
import {createGeneralRecovery} from './publication-general-recovery.mjs';
const recovery=createGeneralRecovery({report:r=>console.log('publication-recovery',JSON.stringify(r))});
const notFound=()=>new Response('{"ok":false,"error":"not_found"}',{status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
function createStatusWorker(handle=handlePublicationHttp,recover=recovery,personal=handlePersonalHttp){
 return {async scheduled(event,env){return recover.run(event,env)},async fetch(request,env){
  const asset=personalPilotAssets(request,env);if(asset)return asset;
  const result=await personal(request,env);if(result)return result;
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!['status','queue-pilot','process-pilot','attested-read-pilot','attested-queue-pilot','attested-process-pilot','attested-general-staging'].includes(env.PUBLICATION_PILOT_MODE)||env.PUBLICATION_INTAKE_ENABLED!=='1'||new URL(request.url).pathname!=='/internal/publication-v1')return notFound();
  return await handle(request,env)??notFound();
 }};
}
export {createStatusWorker};
export default createStatusWorker();
