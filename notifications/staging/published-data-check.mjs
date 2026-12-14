import {pilotBaseline} from './baseline-initialization.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import routing from '../routing.js';
import {notificationReadiness} from './notification-readiness.mjs';
// Remote read-only smoke. No installation, notice, queue or checkpoint writes.
function createPublishedDataCheck({webcrypto,nowSeconds,fetcher=(...args)=>globalThis.fetch(...args)}){
 return async function check(env){
  if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB||['PUBLICATION_INTAKE_ENABLED','PUBLICATION_EXECUTION_ENABLED','NOTIFICATION_CYCLE_ENABLED','PERSONAL_DELIVERY_ENABLED','NOTIFICATION_RECOVERY_ENABLED','NOTIFICATION_CLEANUP_ENABLED'].some(k=>env[k]==='1'))return {ok:false,error:'activation_flags_enabled'};
  const db=env.NOTIFICATIONS_DB,now=nowSeconds();
  const readiness=await notificationReadiness(db,now,true);
  const state=await db.prepare("SELECT release,NOT EXISTS(SELECT 1 FROM installations) AS empty_installations FROM publication_checkpoint WHERE id=1").first();
  if(state?.release!==pilotBaseline||state.empty_installations!==1||readiness.active||readiness.publicationDue||readiness.deliveryDue)return {ok:false,error:'unexpected_state'};
  const checks={baseline:true,publishedBytes:false,authenticatedDraw:false,unchanged:false};
  let requests=0,bytes;
  try{
   const reader=createPagesPublicationReader({release:pilotBaseline,fetcher:(...args)=>{requests++;return fetcher(...args)}});
   const path='resultados/selae-interfaz.json';
   bytes=await reader.readPublishedArtifact(pilotBaseline,path,4194304);
   checks.publishedBytes=true;
   // Ephemeral test key, never reused for the real publisher or returned.
   const key=webcrypto.getRandomValues(new Uint8Array(32)),ops=await publicationCrypto(webcrypto,key);
   const signer=await webcrypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
   const route=routing.createRouting(null);
   const gate=createPublicationGate({...ops,publicationKeys:route.publicationKeys,nowSeconds,readPublishedArtifact:async(release,p,max)=>{if(release!==pilotBaseline||p!==path||bytes.length>max)throw Error('scope');return bytes}});
   const event={v:1,release:pilotBaseline,code:'BONO',date:'2026-12-12',drawId:'1331401346',round:null,season:null,digest:await ops.hashBytes(bytes),supplementDigest:null,issuedAt:nowSeconds()};
   const sig=Array.from(new Uint8Array(await webcrypto.subtle.sign('HMAC',signer,new TextEncoder().encode(gate.signedText(event)))),x=>x.toString(16).padStart(2,'0')).join('');
   const publication=await gate.accept(event,sig);
   checks.authenticatedDraw=publication.id===pilotBaseline+':BONO:1331401346'&&publication.keys.length===1&&publication.keys[0]==='BONO:date:2026-12-12';
   const after=await db.prepare("SELECT release,NOT EXISTS(SELECT 1 FROM installations) AS empty_installations FROM publication_checkpoint WHERE id=1").first();
   const idle=await notificationReadiness(db,nowSeconds(),true);
   checks.unchanged=after?.release===pilotBaseline&&after.empty_installations===1&&!idle.active&&!idle.publicationDue&&!idle.deliveryDue;
  }catch{return {ok:false,checks,requests,error:'published_data_unavailable'}}
  return {ok:Object.values(checks).every(Boolean),checks,requests,artifactBytes:bytes.length};
 };
}
export {createPublishedDataCheck};
