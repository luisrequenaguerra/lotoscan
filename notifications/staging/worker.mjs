import {createStagingWorker,hasNonEmptyBody} from './core.mjs';
import {createRegistrySmoke} from './registry-smoke.mjs';
const registrySmoke=createRegistrySmoke(crypto,()=>Math.floor(Date.now()/1000));
const worker=createStagingWorker({randomId:()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),nowSeconds:()=>Math.floor(Date.now()/1000),registrySmoke});
export default {async fetch(request,env){
 const url=new URL(request.url);
 const result=await worker.handle({method:request.method,path:url.pathname,authorization:request.headers.get('authorization'),hasBody:()=>hasNonEmptyBody(request.body),hasQuery:url.search!==''},env);
 return new Response(JSON.stringify(result.body),{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}};
