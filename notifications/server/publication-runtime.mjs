// Internal commercial publication runtime. No pilot branches or public triggers.
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import {createNotificationPolicy} from '../client/policy.mjs';
import {createRouting} from './routing.mjs';
import {createCrypto} from './crypto.mjs';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import {createAttestedRuntimeReader} from './publication-attested-runtime-reader.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
import {createReconciliationStore,createReconciler} from './reconcile.mjs';
import {createPublicationOrchestrator} from './publication-orchestrator.mjs';
import {productionGuard} from './delivery-fence.mjs';
import {createCompactBridgeRuntime} from './compact-bridge-runtime.mjs';
import {latencyTrace} from './delivery-latency.mjs';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const raw=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
function publicationKeys(env){
 const keys=['ENDPOINT_ENCRYPTION_KEY','RECEIPT_ENCRYPTION_KEY','ENDPOINT_FINGERPRINT_KEY','PUBLICATION_SIGNING_KEY','PUBLICATION_INTAKE_KEY'].map(n=>env?.[n]);
 if(keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))||new Set(keys).size!==keys.length)throw Error('distinct production keys required');
 return keys;
}
async function assertProductionPublication(env){
 if(env?.LOTOSCAN_ENV!=='notifications-production-v1'||env.NOTIFICATIONS_PUBLICATION_ENABLED!=='1'||!env.NOTIFICATIONS_DB)throw Error('publication disabled');
 const keys=publicationKeys(env);
 const row=await env.NOTIFICATIONS_DB.prepare("SELECT 1 AS ready WHERE "+productionGuard).first();
 if(row?.ready!==1)throw Error('production guard missing');
 return keys;
}
function makeChecker(snapshot){
 const engine=prize.createPrizeEngine({...snapshot,strictHorseEvidence:true}),svc=service.createWalletService(wallet,engine),policy=createNotificationPolicy();
 return {check(records){return records.map(record=>{
  let state=null;
  try{if(record.kind==='receipt'&&record.schemaVersion===1&&engine.validate(record.receipt).ready)state=policy.classifyCheck(svc.checkRecord(record),engine.dates(record.receipt))}catch{}
  return {id:record.id,state};
 })}};
}
async function makePublicationRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000)){
 const keys=await assertProductionPublication(env),db=env.NOTIFICATIONS_DB,key=raw(keys[3]),ops=await publicationCrypto(webcrypto,key);
 const signer=await webcrypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const cipher=createCrypto(webcrypto,new Map([['receipt1',raw(keys[1])]]),'receipt1');
 const route=createRouting(null),queue=createPublicationQueue(db),enc=new TextEncoder();
 // Rehearsal bridge only: the existing notice/recheck triggers are retained.
 // Do not enable on live D1 before edit/status and expiry integration.
 const compact=createCompactBridgeRuntime({env,sourceCipher:cipher,webcrypto,nowSeconds});
 const rawGroups=env.NOTIFICATIONS_COMPACT_GROUPS_PER_TICK??'1';
 if(compact&&(typeof rawGroups!=='string'||!/^[1-6]$/.test(rawGroups)))throw Error('compact group budget');
 const groupBudget=compact?Number(rawGroups):1;
 // Explicit allowlisted pilot, off by default. A single authoritative notice outbox.
 const pilot=env.NOTIFICATIONS_RECONCILIATION_BATCH_PILOT_INSTALLATION;
 const batchEnabled=env.NOTIFICATIONS_RECONCILIATION_BATCH_ENABLED==='1'&&typeof pilot==='string'&&/^[a-f0-9]{32}$/.test(pilot);
 const orchestrator=createPublicationOrchestrator({queue,nowSeconds,trace:latencyTrace(env),randomToken:()=>hex(webcrypto.getRandomValues(new Uint8Array(16))),
  authenticateDraft:async(draft,job)=>{
   const reader=await createAttestedRuntimeReader({db,job,fetcher,nowSeconds});
   const gate=createPublicationGate({...ops,publicationKeys:route.publicationKeys,nowSeconds,readPublishedArtifact:reader.readPublishedArtifact});
   const event={...draft,issuedAt:nowSeconds()},signature=hex(new Uint8Array(await webcrypto.subtle.sign('HMAC',signer,enc.encode(gate.signedText(event)))));
   return gate.accept(event,signature);
  },
  makeReconciler:job=>{
   const legacy=createReconciler({store:createReconciliationStore(db,null,job),openReceipt:cipher.open,makeChecker,nowSeconds,batchSize:batchEnabled?6:1,batchInstallation:batchEnabled?pilot:null});
   if(!compact)return legacy;
   return {page:async(publication,cursor)=>{
    // Drain matching compact groups first, one per leased tick, before
    // advancing the legacy cursor. Otherwise restoration of an earlier
    // owner during a later page could leave its receipt behind the cursor.
    let queued=0,remaining=false;
    const began=nowSeconds();
    for(let i=0;i<groupBudget;i++){
     if(i>0&&nowSeconds()-began>=20)break;
     const result=env.NOTIFICATIONS_COMPACT_DIRECT_ENABLED==='1'?
      await compact.settleDirect({publication,job,makeChecker}):
      {state:await compact.restore({keys:publication.keys,job}),queued:0};
     queued+=result.queued;
     remaining=await compact.hasMatching(publication.keys);
     if(!remaining)break;
    }
    if(remaining){
     return {stats:{examined:queued,pending:0,queued,skipped:0,errors:0},nextCursor:cursor,compactContinuation:true};
    }
    const page=await legacy.page(publication,cursor);
    page.stats.examined+=queued;page.stats.queued+=queued;
    return page;
   }};
  }
 });
 return Object.freeze({tick:orchestrator.tick});
}
export {makePublicationRuntime,assertProductionPublication,publicationKeys};
