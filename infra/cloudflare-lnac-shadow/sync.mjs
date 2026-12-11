// Shadow-only: a stale snapshot cannot authorize even a simulated wake.
import {decide} from "./worker.mjs";
const API="https://api.github.com/repos/luisrequenaguerra/lotoscan";
const SIDE_REF="lotoscan-plan-lnac-sombra";
const SHA=/^[a-f0-9]{40}$/;
const KEY=/^[a-f0-9]{64}$/;
const review=(reason,base)=>({action:"review",reason,base,keys:[],dispatch:false});
export function synchronizedDecision(plan, head, now){
  if(typeof head!=="string"||!SHA.test(head)||plan?.source!==head)
    return review("source_changed");
  const base=decide(plan,now);
  if(base.decision==="review")return review("planner_review",base);
  if(base.decision==="idle")return {action:"idle",base,keys:[],dispatch:false};
  const keys=plan.intervals.find(i=>i.start<=now&&now<i.end)?.keys;
  if(!Array.isArray(keys)||!keys.length||keys.length>32||
     new Set(keys).size!==keys.length||keys.some(k=>typeof k!=="string"||!KEY.test(k)))
    return review("missing_or_invalid_keys",base);
  return {action:"candidate",base,keys,source:head,dispatch:false};
}
export async function readSynchronized(fetcher, token, now){
  if(!token)return review("missing_read_token");
  const headers={Accept:"application/vnd.github+json","User-Agent":"lotoscan-shadow",
    Authorization:"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28"};
  async function get(url,raw=false){
    const res=await fetcher(url,{method:"GET",cache:"no-store",
      headers:{...headers,...(raw?{Accept:"application/vnd.github.raw+json"}:{})},redirect:"error"});
    if(!res.ok||!res.body)throw Error("HTTP "+res.status);
    const reader=res.body.getReader(), chunks=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>32768){await reader.cancel();throw Error("oversize");}
      chunks.push(value);
    }
    const bytes=new Uint8Array(size);
    let at=0;
    for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    return JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes));
  }
  try{
    const plan=await get(API+"/contents/plan.json?ref="+SIDE_REF,true);
    const head=await get(API+"/git/ref/heads/main");
    if(head.ref!=="refs/heads/main"||head.object?.type!=="commit")return review("invalid_head");
    return synchronizedDecision(plan,head.object.sha,now);
  }catch{
    return review("sync_unavailable");
  }
}
// Alternate experimental entrypoint. No public endpoint and no POST.
export default {
  async scheduled(_event,env){
    const result=await readSynchronized(fetch,env.GITHUB_READ_TOKEN,Math.floor(Date.now()/1000));
    console.log(JSON.stringify({component:"lnac_sync_shadow",...result}));
  },
  async fetch(){return new Response("Not found",{status:404});}
};
