import assert from "node:assert/strict";
import {test} from "node:test";
import {horseProgramOrder,executeHorseProgram,scheduleHorseProgram} from "./horse-program-adapter.mjs";
const now=Date.parse("2026-12-27T07:15:00Z");
const order={slot:"2026-12-27T08:15"};
function store(){
 let row,syncs=0;
 return {get row(){return row;},get syncs(){return syncs;},sql:{exec(q,...a){
  if(q.startsWith("CREATE"))return {};
  if(q.startsWith("SELECT"))return {toArray:()=>row?[row]:[]};
  if(q.startsWith("INSERT")){row={slot:a[0],at:a[1],state:a[2]};return {};}
  if(q.startsWith("UPDATE")){row.state=a[0];row.http_status=a[1];return {};}
  throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{syncs++;}};
}
test("Three Madrid slots, summer/winter, bounded catchup",()=>{
 for(const [day,base] of [["2026-12-27",now],["2027-07-04",Date.parse("2027-07-04T06:15:00Z")]]){
  for(const [n,h] of [[0,"08"],[3,"11"],[6,"14"]]){
   const t=base+n*3600000,o={slot:day+"T"+h+":15"};
   assert.equal(horseProgramOrder("1",t-1),null);
   assert.deepEqual(horseProgramOrder("1",t),o);
   assert.deepEqual(horseProgramOrder("1",t+89*60000),o);
   assert.equal(horseProgramOrder("1",t+90*60000),null);
  }
 }
 assert.equal(horseProgramOrder(undefined,now),null);
 assert.equal(horseProgramOrder("0",now),null);
});
test("durable once per slot, fixed workflow and inputs",async()=>{
 const s=store();let calls=0;
 const send=async(url,opt)=>{
  assert.equal(s.row.state,"reserved");assert.ok(s.syncs>0);
  assert.equal(url,"https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/hipica-programa-piloto.yml/dispatches");
  assert.equal(opt.method,"POST");assert.equal(opt.redirect,"manual");
  assert.equal(JSON.parse(opt.body).ref,"main");assert.equal(JSON.parse(opt.body).inputs.cloudflare_slot,s.row.slot);
  calls++;return new Response(null,{status:204});
 };
 const run=(o,t)=>executeHorseProgram(s,"token",o,"1",()=>t,send);
 const rows=await Promise.all([run(order,now),run(order,now),run(order,now)]);
 assert.equal(calls,1);assert.equal(rows.filter(x=>x.state==="accepted").length,1);
 assert.equal((await run({slot:"2026-12-27T11:15"},now+3*3600000)).state,"accepted");
 assert.equal((await run(order,now)).state,"clock_regression");assert.equal(calls,2);
});
test("ambiguous response never retries same slot, future slot independent",async()=>{
 for(const code of [0,401,403,429]){
  const s=store();let calls=0;
  const send=async()=>{calls++;if(!code)throw Error("lost");return new Response(null,{status:code});};
  const run=(o,t)=>executeHorseProgram(s,"token",o,"1",()=>t,send);
  assert.equal((await run(order,now)).state,code?"http_review":"uncertain");
  assert.equal((await run(order,now+60000)).state,"already_attempted");
  await run({slot:"2026-12-27T11:15"},now+3*3600000);assert.equal(calls,2);
 }
});
test("invalid inputs, stale reservation, missing secret",async()=>{
 const s=store(),send=async()=>{throw Error("network forbidden");};
 for(const [token,o,e] of [["token",{slot:"2026-12-26T08:15"},"1"],["",order,"1"],["token",order,"0"]])
  assert.equal((await executeHorseProgram(s,token,o,e,()=>now,send)).state,"disabled_or_invalid");
 assert.equal(s.row,undefined);
 let n=0,calls=0;
 const a=await executeHorseProgram(s,"token",order,"1",()=>n++?now+301000:now,async()=>{calls++;return new Response(null,{status:204});});
 assert.equal(a.state,"reservation_expired");assert.equal(calls,0);
});
test("cron uses internal gate only, rejects stale events",async()=>{
 const work=[],reports=[];let calls=0;
 const env={HORSE_PROGRAM_ENABLED:"1",DISPATCH_PROBE_GATE:{idFromName(n){assert.equal(n,"horse-program-production-v1");return n;},get(){return {async fetch(url,opt){calls++;assert.equal(url,"https://probe.invalid/horse-program");assert.deepEqual(JSON.parse(opt.body),order);return Response.json({state:"accepted"});}};}}};
 const ctx={waitUntil:p=>work.push(p)};
 for(const e of [{cron:"*/5 * * * *",scheduledTime:now-300000},{cron:"other",scheduledTime:now},{cron:"*/5 * * * *",scheduledTime:now+1}])
  assert.equal(scheduleHorseProgram(e,env,ctx,{clock:()=>now}),false);
 assert.equal(scheduleHorseProgram({cron:"*/5 * * * *",scheduledTime:now},env,ctx,{clock:()=>now,report:r=>reports.push(r)}),true);
 await Promise.all(work);assert.equal(calls,1);assert.deepEqual(reports,[{state:"accepted"}]);
});
