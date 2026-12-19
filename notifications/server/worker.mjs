// Dedicated production Worker entrypoint. No test routes, public admin,
// enrollment-on-load, scheduled trigger or automatic deployment.
import {createProductionHttp} from './http.mjs';
import {makeProductionRuntime} from './runtime.mjs';
import {createProductionPublicationHttp} from './publication-http.mjs';
const APP_ORIGIN='https://luisrequenaguerra.github.io';
const unavailable=(status=404)=>new Response(JSON.stringify({state:status===404?'not_found':'unavailable'}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function createWorker({makeRuntime=makeProductionRuntime,makePublisher=createProductionPublicationHttp}={}){
 return Object.freeze({
  async fetch(request,env){
   if(env?.LOTOSCAN_ENV!=='notifications-production-v1')return unavailable();
   const origin=env.NOTIFICATIONS_API_ORIGIN;
   // Bind to one explicitly configured HTTPS origin. Never derive trusted
   // configuration from a caller-controlled request URL or a preview host.
   try{
    if(typeof origin!=='string'||!/^https:\/\/[^/]+$/.test(origin)||new URL(origin).origin!==origin||origin.includes('staging'))return unavailable();
    const u=new URL(request.url);
    if(u.origin!==origin||u.search)return unavailable();
    if(u.pathname==='/internal/publication-v1'){
     if(env.NOTIFICATIONS_PUBLICATION_ENABLED!=='1')return unavailable();
     return await makePublisher({apiOrigin:origin})(request,env)??unavailable();
    }
    if(u.pathname.startsWith('/v1/notifications/')){
     if(env.NOTIFICATIONS_API_ENABLED!=='1')return unavailable();
     return await createProductionHttp({makeRuntime,apiOrigin:origin,appOrigin:APP_ORIGIN})(request,env)??unavailable();
    }
    return unavailable();
   }catch{return unavailable(503)}
  }
 });
}
export {createWorker};
export default createWorker();
