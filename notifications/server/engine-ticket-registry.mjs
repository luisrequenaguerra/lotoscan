import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import {createNotificationPolicy} from '../client/policy.mjs';
import {createProjection} from '../client/receipt-projection.mjs';
import {createRouting} from './routing.mjs';
import {requiredCoverage} from './ticket-coverage.mjs';
import {createTicketRegistry} from './ticket-registry.mjs';
// Internal only. trustedSnapshot MUST be a complete, verified server-side
// snapshot, not an HTTP body, partial publication or unverified client cache.
// The caller must fence registration against publication progress before use.
function createEngineTicketRegistry({db,auth,cipher,trustedSnapshot,snapshotRelease,nowSeconds,compact=null}){
 if(typeof snapshotRelease!=='string'||!/^[a-f0-9]{40}$/.test(snapshotRelease))throw Error('missing snapshot release');
 if(!trustedSnapshot||typeof trustedSnapshot.games!=='object'||!trustedSnapshot.games||typeof trustedSnapshot.national!=='object'||!trustedSnapshot.national)throw Error('missing trusted snapshot');
 const engine=prize.createPrizeEngine({...trustedSnapshot,strictHorseEvidence:true}),svc=service.createWalletService(wallet,engine);
 const project=createProjection(engine),routes=createRouting(engine),policy=createNotificationPolicy();
 function isPending(record){
  const result=svc.checkRecord(record);
  if(policy.classifyCheck(result,record.drawDates)!==null)return false;
  // Do not register tickets explicitly requiring review. A partial pass
  // remains eligible only when the engine identifies outstanding draws.
  return result?.state==='pending'||(['won','lost','matched_unpaid'].includes(result?.state)&&(result.partialTotal===true||result.jokerPending===true||result.mainPending===true||result.days?.some(d=>d.state==='pending')===true));
 }
 return createTicketRegistry({db,auth,cipher,project:project.project,ticketKeys:routes.ticketKeys,isPending,nowSeconds,snapshotRelease,requiredCoverage,compact});
}
export {createEngineTicketRegistry};
