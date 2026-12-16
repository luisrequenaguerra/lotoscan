import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {makePublicationOrder,executePublicationDispatch} from './publication-dispatch.mjs';
const slot=Date.parse('2026-12-16T16:00:00Z'),a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40);
function store(){
 const db=new DatabaseSync(':memory:');
 return {db,sql:{exec(q,...args){if(q.startsWith('SELECT'))return {toArray:()=>db.prepare(q).all(...args)};db.prepare(q).run(...args);return {}}},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}},sync:async()=>{}};
}
const candidate=(checkpoint=a,release=b,runId=123)=>({state:'candidate',checkpoint,release,runId});
const order=(r=candidate(),t=slot)=>makePublicationOrder(r,c,t,t);
test('disabled, malformed, stale and changed publication do not reserve or dispatch',async()=>{
 const s=store();let calls=0;
 const send=async()=>{calls++;throw Error('not expected')},go=(o,e='1',r=candidate())=>executePublicationDispatch(s,'test',o,e,()=>slot,send,async()=>r);
 assert.equal((await go(order(),'0')).state,'disabled');
 assert.equal((await go({...order(),release:'bad'})).state,'invalid_order');
 assert.equal((await go({...order(),slot:slot-600000})).state,'invalid_order');
 assert.equal((await go(order(),'1',candidate(a,c))).state,'changed_before_reservation');
 assert.equal(calls,0);assert.equal(s.db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'notification_publication_%'").get().n,0);s.db.close();
});
test('durable reservation before POST, no duplicate, checkpoint advancement required',async()=>{
 const s=store();let calls=0;
 const send=async(url,opt)=>{
  calls++;assert.equal(url,'https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/notifications-cloudflare-publication.yml/dispatches');
  assert.equal(opt.method,'POST');assert.equal(opt.redirect,'manual');assert.deepEqual(JSON.parse(opt.body),{ref:'main'});
  assert.equal(s.db.prepare('SELECT state FROM notification_publication_meta').get().state,'reserved');
  return new Response(null,{status:204});
 };
 const go=(r,t)=>executePublicationDispatch(s,'test',order(r,t),'1',()=>t,send,async()=>r);
 assert.deepEqual(await go(candidate(),slot),{state:'accepted',httpStatus:204});
 assert.equal((await go(candidate(),slot+600000)).state,'awaiting_checkpoint');
 assert.equal((await go(candidate(a,c,124),slot+1200000)).state,'awaiting_checkpoint');
 assert.equal((await go(candidate(c,b,123),slot+1800000)).state,'already_attempted');
 assert.equal((await go(candidate(b,c,124),slot+1800000)).state,'accepted');
 assert.equal(calls,2);assert.equal(s.db.prepare('SELECT count(*) n FROM notification_publication_orders').get().n,2);s.db.close();
});
test('ambiguous and HTTP errors never retry without checkpoint advancement',async()=>{
 for(const send of [async()=>{throw Error('lost response')},async()=>new Response(null,{status:429})]){
  const s=store();let calls=0;
  const go=(r,t)=>executePublicationDispatch(s,'test',order(r,t),'1',()=>t,async(...x)=>{calls++;return send(...x)},async()=>r);
  assert.ok(['uncertain','http_review'].includes((await go(candidate(),slot)).state));
  assert.equal((await go(candidate(a,c,124),slot+600000)).state,'awaiting_checkpoint');assert.equal(calls,1);s.db.close();
 }
});
test('expiry after durable reservation prevents POST and daily cap bounds distinct releases',async()=>{
 const s=store();let n=0,calls=0;
 assert.equal((await executePublicationDispatch(s,'test',order(),'1',()=>++n<=2?slot:slot+301000,async()=>{calls++;return new Response(null,{status:204})},async()=>candidate())).state,'expired');
 assert.equal(calls,0);s.db.close();
 const p=store(),id=i=>i.toString(16).padStart(40,'0');
 for(let i=0;i<13;i++){
  const t=slot+i*600000,r=candidate(id(i+1),id(i+2),i+1);
  const x=await executePublicationDispatch(p,'test',order(r,t),'1',()=>t,async()=>new Response(null,{status:204}),async()=>r);
  assert.equal(x.state,i<12?'accepted':'daily_cap');
 }
 p.db.close();
});
