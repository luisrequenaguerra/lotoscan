import wallet from '../../integration/wallet-v1.js';
import prize from '../../integration/prize-engine.js';
import service from '../../integration/wallet-service.js';
import policy from '../policy.js';
import batch from '../batch-checker.js';
import projection from '../receipt-projection.js';
import routing from '../routing.js';
import crypt from '../crypto.js';
import {historicalFixture} from './pipeline-fixture.mjs';
import {createPublicationGate,publicationCrypto} from './publication-gate.mjs';
import {createReconciliationStore,createReconciler} from './reconcile.mjs';
import {createDeliveryStore} from './delivery-store.mjs';

const enc=new TextEncoder();
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const deps={wallet,...prize,...service,policy};
function createPipelineSmoke(webcrypto,nowSeconds){
 return async function pipelineSmoke(db,report=()=>{}){
  report('guard');
  const guard=await db.prepare("SELECT environment FROM notification_test_guard WHERE id=1").first();
  if(guard?.environment!=='lotoscan-notifications-staging-v1')throw Error('missing staging guard');
  const now=nowSeconds();if(!Number.isSafeInteger(now)||now<120)throw Error('clock');
  const id='smoke_'+hex(webcrypto.getRandomValues(new Uint8Array(16)));
  const deliveryId='smoke_'+hex(webcrypto.getRandomValues(new Uint8Array(16)));
  report('publication');
  const bytes=enc.encode(JSON.stringify(historicalFixture));
  const publicationKey=webcrypto.getRandomValues(new Uint8Array(32));
  const ops=await publicationCrypto(webcrypto,publicationKey);
  const signingKey=await webcrypto.subtle.importKey('raw',publicationKey,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const date='2026-12-12',row=historicalFixture.games.BONO[date],release='1'.repeat(40);
  const route=routing.createRouting(null);
  // Only a pinned historical fixture. This adapter SIMULATES publication;
  // it cannot read from GitHub, SELAE, or arbitrary URLs.
  const gate=createPublicationGate({...ops,publicationKeys:route.publicationKeys,nowSeconds:()=>now,readPublishedArtifact:async(r,path)=>{
   if(r!==release||path!=='resultados/selae-interfaz.json')throw Error('fixture scope');return bytes;
  }});
  const event={v:1,release,code:'BONO',date,drawId:row.draw.id_sorteo,digest:await ops.hashBytes(bytes),round:null,season:null,supplementDigest:null,issuedAt:now};
  const signature=hex(new Uint8Array(await webcrypto.subtle.sign('HMAC',signingKey,enc.encode(gate.signedText(event)))));
  let rejectsTamper=false;
  try{await gate.accept({...event,issuedAt:now-1},signature)}catch{rejectsTamper=true}
  const published=await gate.accept(event,signature);
  report('engine');
  const engine=prize.createPrizeEngine(published.snapshot),svc=service.createWalletService(wallet,engine);
  const project=projection.createProjection(engine),routes=routing.createRouting(engine);
  const checker=s=>batch.createBatchChecker(deps,s);
  const cipher=crypt.createCrypto(webcrypto,new Map([['fixture',webcrypto.getRandomValues(new Uint8Array(32))]]),'fixture');
  const miss=Array.from({length:49},(_,i)=>i+1).filter(n=>!row.result.numbers.includes(n)).slice(0,6);
  const hit=[...row.result.numbers.slice(0,4),...miss.filter(n=>n!==row.result.complementary).slice(0,2)].sort((a,b)=>a-b);
  const definitions=[
   {id:'won',date,number:hit,extra:row.result.reintegro},
   {id:'lost',date,number:miss,extra:(row.result.reintegro+1)%10},
   {id:'unrelated',date:'2026-12-13',number:miss,extra:(row.result.reintegro+1)%10}
  ];
  const q=(sql,...params)=>db.prepare(sql).bind(...params);
  const writes=[q("INSERT INTO installations VALUES (?,?,'web','synthetic-only',?)",id,'0'.repeat(64),now+900)];
  const records=[];
  for(const item of definitions){
   const a=svc.adaptLegacy({game:'bonoloto',date:item.date,number:item.number,entries:[item.number,item.number],extra:item.extra});
   if(!a.ready)throw Error('fixture invalid');
   const p=project.project(svc.make({id:item.id,receipt:a.receipt,origin:'manual',createdAt:'2026-12-13T00:00:00Z'}));
   if(!p)throw Error('projection rejected');
   const keys=routes.ticketKeys(p);
   if(keys.length!==1)throw Error('fixture routing');
   records.push({...p,id:item.id});
   const sealed=await cipher.seal(p,{installationId:id,ticketId:item.id,revision:1,purpose:'receipt'});
   writes.push(q("INSERT INTO ticket_heads VALUES (?,?,1,'pending')",id,item.id),q("INSERT INTO pending_tickets VALUES (?,?,1,?,?)",id,item.id,sealed,now+900),q("INSERT INTO draw_routes VALUES (?,?,?,1)",keys[0],id,item.id));
  }
  let inserted=false,checks={},groupedCount=0;
  try{
   report('fixture_write');
   const result=await db.batch(writes);
   inserted=Array.isArray(result)&&result.length===writes.length&&result.every(x=>x.success===true);
   if(!inserted)throw Error('fixture write failed');
   const expected=checker(published.snapshot).check(records);
   const scoped=createReconciliationStore(db,id);
   const rec=createReconciler({store:scoped,openReceipt:cipher.open,makeChecker:checker,nowSeconds:()=>now});
   report('reconcile');
   const incomplete=await rec.page({...published,snapshot:{games:{},national:{}}});
   const settled=await rec.page(published);
   const repeated=await rec.page(published);
   report('grouping');
   const deliveries=createDeliveryStore(db);
   // Advance only the test clock; no cron, timer or actual 2-minute wait.
   const tooEarly=await deliveries.claim(id,deliveryId,now);
   const group=await deliveries.claim(id,deliveryId,now+120);
   const verified=group?await deliveries.inspect(id,group.id,now+120):null;
   groupedCount=verified?.count??0;
   report('verification');
   const pending=await q("SELECT count(*) AS n FROM pending_tickets WHERE installation_id=?",id).first();
   const notices=await q("SELECT count(*) AS n FROM notices WHERE installation_id=?",id).first();
   checks={
    signedFixture:rejectsTamper&&published.keys.length===1,
    engineStates:expected.map(x=>x.state??'pending').join(',')==='won,lost,pending',
    noPrematureNotice:incomplete.stats.examined===2&&incomplete.stats.pending===2&&incomplete.stats.queued===0&&incomplete.stats.errors===0,
    finalNotices:settled.stats.examined===2&&settled.stats.queued===2&&settled.stats.errors===0&&notices?.n===2,
    unaffectedTicket:pending?.n===1,
    replayBlocked:repeated.stats.examined===0&&repeated.stats.queued===0,
    groupingWindow:tooEarly===null&&group?.count===2&&verified?.count===2
   };
  }finally{
   if(inserted){
    const removed=await q("DELETE FROM installations WHERE id=?",id).run();
    if(removed.success!==true){report('cleanup');throw Error('cleanup failed');}
   }
  }
  report('cleanup');
  const remaining=await q("SELECT (SELECT count(*) FROM installations WHERE id=?)+(SELECT count(*) FROM pending_tickets WHERE installation_id=?)+(SELECT count(*) FROM notices WHERE installation_id=?)+(SELECT count(*) FROM ticket_heads WHERE installation_id=?)+(SELECT count(*) FROM draw_routes WHERE installation_id=?)+(SELECT count(*) FROM notification_deliveries WHERE installation_id=?) AS n",id,id,id,id,id,id).first();
  checks.cleanup=remaining?.n===0;
  const ok=Object.values(checks).every(Boolean);
  return {ok,checks,groupedCount:ok?groupedCount:0};
 };
}
export {createPipelineSmoke};
