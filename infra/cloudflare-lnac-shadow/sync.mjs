// Shadow-only: a stale snapshot cannot authorize even a simulated wake.
import {decide} from "./worker.mjs";
const API="https://api.github.com/repos/luisrequenaguerra/lotoscan";
const SIDE_REF="lotoscan-plan-lnac-sombra";
const SHA=/^[a-f0-9]{40}$/;
const KEY=/^[a-f0-9]{64}$/;
export function synchronizedDecision(plan, head, now){
  if(!SHA.test(head||"") || plan?.source!==head)
    return {action:"review",reason:"source_changed",keys:[]};
  const base=decide(plan,now);
  const keys=(plan.intervals||[]).find(i=>i.start<=now&&now<i.end)?.keys;
  if(!Array.isArray(keys)||!keys.length||keys.length>32||
     new Set(keys).size!==keys.length||keys.some(k=>!KEY.test(k))){
    // No active interval is a legitimate idle; unknown/malformed work isn't.
    if(!keys && !(plan.intervals||[]).some(i=>i.start<=now&&now<i.end))
      return {action:"idle",base,keys:[]};
    return {action:"review",reason:"missing_or_invalid_keys",base,keys:[]};
  }
  return {action:"candidate",base,keys,source:head};
}
export async function readSynchronized(fetcher, token, now){
  const headers={Accept:"application/vnd.github+json","User-Agent":"lotoscan-shadow"};
  if(token)headers.Authorization="Bearer "+token;
  async function get(url,raw=false){
    const res=await fetcher(url,{headers:{...headers,...(raw?{Accept:"application/vnd.github.raw+json"}:{})},redirect:"error"});
    if(!res.ok)throw Error("HTTP "+res.status);
    const text=await res.text();
    if(text.length>32768)throw Error("oversize");
    return JSON.parse(text);
  }
  try{
    const plan=await get(API+"/contents/plan.json?ref="+SIDE_REF,true);
    const head=await get(API+"/git/ref/heads/main");
    return synchronizedDecision(plan,head.object?.sha,now);
  }catch{
    return {action:"review",reason:"sync_unavailable",keys:[]};
  }
}
