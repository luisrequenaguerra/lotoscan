import {createAttestedRuntimeReader} from './publication-attested-runtime-reader.mjs';
import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import policy from '../policy.js';
import batch from '../batch-checker.js';
import routing from '../routing.js';
import crypt from '../crypto.js';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import {target as pilotTarget,createPilotReader} from './publication-queue-pilot.mjs';
import {createPagesPublicationReader} from './pages-publication-reader.mjs';
import {createPublicationQueue} from './publication-queue.mjs';
import {createReconciliationStore,createReconciler} from './reconcile.mjs';
import {createPublicationOrchestrator} from './publication-orchestrator.mjs';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const raw=s=>{if(typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s))throw Error('invalid runtime key');return Uint8Array.from(s.match(/../g),v=>parseInt(v,16))};
const deps={wallet,...prize,...service,policy};
// Internal only. No HTTP, scheduled handler, automatic enrollment or delivery.
// The future intake must authenticate plans independently before queue.submit.
async function makePublicationRuntime(env,webcrypto=crypto,fetcher=(url,init)=>globalThis.fetch(url,init),nowSeconds=()=>Math.floor(Date.now()/1000)){
 if(env?.LOTOSCAN_ENV!=='notifications-staging-v1'||!env.NOTIFICATIONS_DB)throw Error('runtime unavailable');
 const keys=[env.PUBLICATION_SIGNING_KEY,env.RECEIPT_ENCRYPTION_KEY,env.STAGING_SECRET];
 if(new Set(keys).size!==3||keys.some(k=>typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k)))throw Error('separate staging keys required');
 const db=env.NOTIFICATIONS_DB;
 const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
 if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('staging guard missing');
 const key=raw(keys[0]),ops=await publicationCrypto(webcrypto,key);
 const signer=await webcrypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const cipher=crypt.createCrypto(webcrypto,new Map([['receipt1',raw(keys[1])]]),'receipt1');
 const route=routing.createRouting(null),queue=createPublicationQueue(db),enc=new TextEncoder();
 const orchestrator=createPublicationOrchestrator({queue,nowSeconds,randomToken:()=>hex(webcrypto.getRandomValues(new Uint8Array(16))),
  authenticateDraft:async (draft,job)=>{
   // Re-check served bytes each job. Avoid a cache across publications.
   const pilot=env.PUBLICATION_PILOT_MODE==='process-pilot';
   if(pilot&&draft.release!==pilotTarget)throw Error('wrong pilot publication');
   const reader=pilot?createPilotReader(fetcher):['attested-process-pilot','attested-general-staging'].includes(env.PUBLICATION_PILOT_MODE)?await createAttestedRuntimeReader({db,job,fetcher,nowSeconds}):createPagesPublicationReader({release:draft.release,fetcher});
   const gate=createPublicationGate({...ops,publicationKeys:route.publicationKeys,nowSeconds,readPublishedArtifact:reader.readPublishedArtifact});
   const event={...draft,issuedAt:nowSeconds()};
   const signature=hex(new Uint8Array(await webcrypto.subtle.sign('HMAC',signer,enc.encode(gate.signedText(event)))));
   return gate.accept(event,signature);
  },
  makeReconciler:job=>createReconciler({store:createReconciliationStore(db,null,job),openReceipt:cipher.open,makeChecker:s=>batch.createBatchChecker(deps,s),nowSeconds})
 });
 return Object.freeze({tick:orchestrator.tick});
}
export {makePublicationRuntime};
