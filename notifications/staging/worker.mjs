import {handlePublicationHttp} from './publication-intake-http.mjs';
import {createStagingWorker,hasNonEmptyBody} from './core.mjs';
import {createRegistrySmoke} from './registry-smoke.mjs';
import {createLabHttp,readJsonBounded} from './lab-http.mjs';
import {makeRuntimeTrial} from './lab-runtime.mjs';
import {assets} from './lab-assets.mjs';
const lab=createLabHttp({makeTrial:makeRuntimeTrial,assets,emptyBody:hasNonEmptyBody});
import {createPipelineSmoke} from './pipeline-smoke.mjs';
const pipelineSmoke=createPipelineSmoke(crypto,()=>Math.floor(Date.now()/1000));
const registrySmoke=createRegistrySmoke(crypto,()=>Math.floor(Date.now()/1000));
const worker=createStagingWorker({randomId:()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join(''),nowSeconds:()=>Math.floor(Date.now()/1000),registrySmoke,pipelineSmoke});
export default {async fetch(request,env){
 const publication=await handlePublicationHttp(request,env);if(publication)return publication;
 const url=new URL(request.url);
 const labResult=await lab.handle({method:request.method,path:url.pathname,hasQuery:url.search!=='',authorization:request.headers.get('authorization'),origin:request.headers.get('origin'),urlOrigin:url.origin,contentType:request.headers.get('content-type'),body:request.body,readJson:()=>readJsonBounded(request.body)},env);
 if(labResult)return new Response(labResult.type==='application/json'?JSON.stringify(labResult.body):labResult.body,{status:labResult.status,headers:{'Content-Type':labResult.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
 const result=await worker.handle({method:request.method,path:url.pathname,authorization:request.headers.get('authorization'),hasBody:()=>hasNonEmptyBody(request.body),hasQuery:url.search!==''},env);
 return new Response(JSON.stringify(result.body),{status:result.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}};
