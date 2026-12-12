import assert from "node:assert/strict";
import {test} from "node:test";
import {pilotIntent,validPilot,executePilot} from "./dashboard-worker.mjs";
const now=Date.parse("2026-12-12T10:20:00Z"), live=Date.parse("2026-12-13T09:05:00Z"), sha="a".repeat(40);
const key="c6a4c4a53b8deea88815571590ff80b5cc9428850a9666665fb0de0e65e530e0";
const idle={action:"idle",base:{source:sha}};
const candidate={action:"candidate",source:sha,keys:[key],base:{reasons:["planner"]}};
function fakeStore(){
 const rows=new Map();
 return {rows,sql:{exec(q,...a){
   if(q.startsWith("CREATE"))return {};
   if(q.startsWith("SELECT"))return {toArray:()=>rows.has(a[0])?[rows.get(a[0])]:[]};
   if(q.startsWith("INSERT")){assert(!rows.has(a[0]));rows.set(a[0],{state:a[1],http_status:null});return {};}
   if(q.startsWith("UPDATE")){rows.set(a[2],{state:a[0],http_status:a[1]});return {};}
   throw Error("unexpected SQL");
 }},transactionSync:f=>f(),sync:async()=>{}};
}
test("negative probe only on synchronized idle and bounded time",()=>{
 const o=pilotIntent(idle,now);assert.equal(o.id,"entry-reject-v1");assert.deepEqual(o.keys,[]);
 assert(validPilot(o,now));assert.equal(pilotIntent({action:"review"},now),null);
 assert.equal(pilotIntent(idle,live),null);assert(!validPilot(o,live));
});
test("live only exact known refresh key and window",()=>{
 const o=pilotIntent(candidate,live);assert.equal(o.id,"calendar-live-v1");assert(validPilot(o,live));
 assert.equal(pilotIntent(candidate,now),null);assert.equal(pilotIntent(candidate,live+3*3600000),null);
 assert.equal(pilotIntent({...candidate,keys:["b".repeat(64)]},live),null);
 assert.equal(pilotIntent({...candidate,base:{reasons:["recover"]}},live),null);
 assert.equal(pilotIntent({...candidate,keys:[key,"b".repeat(64)]},live),null);
});
test("persist before POST, never send twice, fixed workflow and safe inputs",async()=>{
 const store=fakeStore(),order=pilotIntent(idle,now);let calls=0;
 const send=async(url,opt)=>{
   calls++;assert.equal(store.rows.get(order.id).state,"reserved");
   assert.equal(url,"https://api.github.com/repos/luisrequenaguerra/lotoscan/actions/workflows/actualizar-lnac-extraordinarios.yml/dispatches");
   assert.equal(opt.method,"POST");assert.equal(opt.redirect,"manual");
   assert.deepEqual(JSON.parse(opt.body),{ref:"main",inputs:{refresh:false,cloudflare_source:sha,cloudflare_keys:"[]"}});
   return new Response(null,{status:204});
 };
 assert.equal((await executePilot(store,"fake",order,()=>now,send)).state,"accepted");
 assert.equal((await executePilot(store,"fake",order,()=>now,send)).state,"duplicate_blocked");
 assert.equal(calls,1);
});
test("ambiguous response never retries; live separately reserved",async()=>{
 const s=fakeStore(),o=pilotIntent(candidate,live);let calls=0;
 const send=async()=>{calls++;throw Error("network");};
 assert.equal((await executePilot(s,"fake",o,()=>live,send)).state,"uncertain");
 assert.equal((await executePilot(s,"fake",o,()=>live,send)).state,"duplicate_blocked");
 assert.equal(calls,1);
});
test("no token, invalid order or expired after reservation means no POST",async()=>{
 const s=fakeStore(),o=pilotIntent(candidate,live),send=async()=>{throw Error("must not send");};
 assert.equal((await executePilot(s,"",o,()=>live,send)).state,"missing_dispatch_token");
 assert.equal((await executePilot(s,"fake",{...o,keys:[]},()=>live,send)).state,"outside_or_invalid");
 let n=0;assert.equal((await executePilot(s,"fake",o,()=>n++?live+3*3600000:live,send)).state,"reservation_expired");
});
