import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {synchronizedDecision,readSynchronized} from "./sync.mjs";
import {reserve,observe} from "./ledger.mjs";

const normal=JSON.parse(readFileSync(process.env.LNAC_SHADOW_SYNTHETIC,"utf8"));
const flagged=JSON.parse(readFileSync(process.env.LNAC_SHADOW_FLAGGED,"utf8"));
const now=normal.starts+60*60;
const decision=synchronizedDecision(normal,normal.source,now);
const nonce=n=>n.toString(16).padStart(64,"0");
// Serialized, copy-on-write transaction emulator. Tests protocol, not Cloudflare runtime.
function memory(){
  let data={},tail=Promise.resolve();
  return {transaction(fn){
    const next=tail.then(async()=>{
      const copy=structuredClone(data);
      const ret=await fn({get:async k=>structuredClone(copy[k]),put:async(k,v)=>{copy[k]=structuredClone(v);}});
      data=copy;return ret;
    });
    tail=next.catch(()=>{});
    return next;
  }};
}
test("source, time and review must match before a candidate",()=>{
  assert.equal(decision.action,"candidate");
  assert.equal(decision.dispatch,false);
  assert.equal(synchronizedDecision(normal,"b".repeat(40),now).reason,"source_changed");
  assert.equal(synchronizedDecision(normal,normal.source,normal.expires).action,"review");
  assert.equal(synchronizedDecision(normal,normal.source,normal.starts).action,"idle");
  assert.equal(synchronizedDecision(flagged,flagged.source,now).action,"review");
  const broken=structuredClone(normal);
  broken.intervals.find(i=>i.start<=now&&now<i.end).keys=[];
  assert.equal(synchronizedDecision(broken,broken.source,now).reason,"missing_or_invalid_keys");
});
test("same slot keeps same identity when recovery takes over",()=>{
  const keys=m=>normal.intervals.find(i=>i.start<=normal.starts+m*60&&normal.starts+m*60<i.end)?.keys;
  assert.deepEqual(keys(180),keys(210));
  assert.notDeepEqual(keys(180),keys(240));
  const updated={...normal,source:"c".repeat(40)};
  assert.deepEqual(synchronizedDecision(updated,updated.source,now).keys,decision.keys);
});
test("two bounded GETs only; missing plan or changed head fail closed",async()=>{
  for(const sha of [normal.source,"b".repeat(40)]){
    const calls=[];
    const out=await readSynchronized(async(url,opts)=>{
      calls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");
      assert.equal(opts.headers.Authorization,"Bearer dummy");
      return new Response(JSON.stringify(calls.length===1?normal:{ref:"refs/heads/main",object:{type:"commit",sha}}));
    },"dummy",now);
    assert.equal(calls.length,2);
    assert.equal(out.action,sha===normal.source?"candidate":"review");
  }
  assert.equal((await readSynchronized(async()=>new Response("",{status:404}),"dummy",now)).action,"review");
  assert.equal((await readSynchronized(async()=>new Response("x".repeat(33000)),"dummy",now)).action,"review");
});
test("20 simultaneous reservations result in one reservation",async()=>{
  const store=memory();
  const out=await Promise.all(Array.from({length:20},(_,i)=>reserve(store,{decision,now,nonce:nonce(i+1)})));
  assert.equal(out.filter(x=>x.action==="reserved").length,1);
  assert.equal(out.filter(x=>x.reason==="in_flight_or_unconfirmed").length,19);
  assert.ok(out.every(x=>x.dispatch===false));
});
test("uncertain acknowledgement remains locked even after one day",async()=>{
  const store=memory(),id=nonce(1);
  await reserve(store,{decision,now,nonce:id});
  await observe(store,{id,now:now+1,status:"uncertain"});
  assert.equal((await reserve(store,{decision,now:now+90000,nonce:nonce(2)})).action,"hold");
  await observe(store,{id,now:now+90001,status:"queued",runId:123});
  assert.equal((await observe(store,{id,now:now+90002,status:"completed",runId:124,completedKeys:decision.keys})).reason,"run_identity_mismatch");
});
test("only matching confirmed receipt completes keys and prevents duplicates",async()=>{
  const store=memory(),id=nonce(1);
  await reserve(store,{decision,now,nonce:id});
  await observe(store,{id,now:now+1,status:"queued",runId:123});
  await observe(store,{id,now:now+2,status:"in_progress",runId:123});
  assert.equal((await observe(store,{id,now:now+3,status:"queued",runId:123})).reason,"out_of_order");
  assert.equal((await observe(store,{id,now:now+4,status:"completed",runId:123})).action,"review");
  assert.equal((await reserve(store,{decision,now:now+5,nonce:nonce(2)})).action,"hold");
  assert.equal((await observe(store,{id,now:now+6,status:"completed",runId:123,completedKeys:decision.keys})).action,"completed");
  assert.equal((await reserve(store,{decision,now:now+100,nonce:nonce(2)})).reason,"cooldown");
  const regenerated={...decision,source:"c".repeat(40)};
  assert.equal((await reserve(store,{decision:regenerated,now:now+306,nonce:nonce(3)})).reason,"already_completed");
});
test("daily cap and failed runs require review, never silent retries",async()=>{
  const store=memory();
  for(let i=1;i<=24;i++){
    const d={...decision,keys:[nonce(100+i)]},t=now+i*400,id=nonce(i);
    assert.equal((await reserve(store,{decision:d,now:t,nonce:id})).action,"reserved");
    assert.equal((await observe(store,{id,now:t+1,status:"completed",runId:i,completedKeys:d.keys})).action,"completed");
  }
  assert.equal((await reserve(store,{decision,now:now+25*400,nonce:nonce(25)})).reason,"daily_cap");
  const other=memory(),id=nonce(1);
  await reserve(other,{decision,now,nonce:id});
  assert.equal((await observe(other,{id,now:now+1,status:"failed",runId:1})).action,"review");
  assert.equal((await reserve(other,{decision,now:now+1000,nonce:nonce(2)})).action,"hold");
});

test("Python runner receipts confirm only actually executed work",async()=>{
  const receipts=JSON.parse(readFileSync(process.env.LNAC_SHADOW_RECEIPTS,"utf8"));
  assert.equal(receipts.length,2);
  for(const [i,{reservation,receipt,now}] of receipts.entries()){
    const store=memory(),id=nonce(i+1);
    const d={action:"candidate",...reservation};
    assert.equal((await reserve(store,{decision:d,now,nonce:id})).action,"reserved");
    await observe(store,{id,now:now+1,status:"queued",runId:123});
    assert.equal((await observe(store,{id,now:now+2,status:"completed",runId:123,completedKeys:receipt.completedKeys,unattemptedKeys:receipt.unattemptedKeys})).action,"completed");
    assert.equal((await reserve(store,{decision:{...d,keys:receipt.completedKeys},now:now+302,nonce:nonce(100)})).reason,"already_completed");
    if(receipt.unattemptedKeys.length){
      const next=await reserve(store,{decision:d,now:now+303,nonce:nonce(101)});
      assert.deepEqual(next.keys,receipt.unattemptedKeys);
    }
  }
});
