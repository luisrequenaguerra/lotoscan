// Experimental reservation protocol. Transactional adapter; NO dispatch capability.
// A reservation is a simulated intent, not proof that GitHub has started a run.
const KEY=/^[a-f0-9]{64}$/;
const SHA=/^[a-f0-9]{40}$/;
const DAY=86400, COOLDOWN=300, MAX_KEYS=2048, LIMIT=24;
const result=(action,reason,extra={})=>({action,reason,dispatch:false,...extra});
const fresh=()=>({version:1,active:null,done:{},day:null,count:0,notBefore:0});
function validKeys(keys){
  return Array.isArray(keys)&&keys.length>0&&keys.length<=32&&
    new Set(keys).size===keys.length&&keys.every(k=>typeof k==="string"&&KEY.test(k));
}
export function reserve(storage,{decision,now,nonce}){
  if(decision?.action!=="candidate"||!validKeys(decision.keys)||
     typeof decision.source!=="string"||!SHA.test(decision.source)||
     !Number.isSafeInteger(now)||now<0||typeof nonce!=="string"||!KEY.test(nonce))
    return Promise.resolve(result("review","invalid_reservation"));
  return storage.transaction(async tx=>{
    const s=await tx.get("ledger")||fresh();
    if(s.version!==1)return result("review","unknown_ledger");
    // Never auto-release on timeout: a missing acknowledgement is not proof of no run.
    if(s.active)return result("hold","in_flight_or_unconfirmed",{active:s.active.id});
    const day=Math.floor(now/DAY);
    if(s.day!==null&&day<s.day)return result("review","clock_regression");
    if(now<s.notBefore)return result("hold","cooldown");
    const keys=decision.keys.filter(k=>!Object.hasOwn(s.done,k));
    if(!keys.length)return result("hold","already_completed");
    // No unsafe eviction of intent keys. Explicit reviewed compaction is still needed.
    if(Object.keys(s.done).length+keys.length>MAX_KEYS)return result("review","ledger_capacity");
    if(s.day!==day){s.day=day;s.count=0;}
    if(s.count>=LIMIT)return result("review","daily_cap");
    s.count++;
    s.active={id:nonce,keys,source:decision.source,created:now,status:"reserved",runId:null};
    await tx.put("ledger",s);
    return result("reserved","shadow_only",{id:nonce,keys});
  });
}
export function observe(storage,{id,now,status,runId,completedKeys=[],unattemptedKeys=[]}){
  if(!Number.isSafeInteger(now)||!["uncertain","queued","in_progress","completed","failed"].includes(status))
    return Promise.resolve(result("review","invalid_observation"));
  return storage.transaction(async tx=>{
    const s=await tx.get("ledger"), a=s?.active;
    if(!a||a.id!==id||now<a.created)return result("review","unknown_reservation");
    if(status==="uncertain"){
      a.status="uncertain";await tx.put("ledger",s);
      return result("hold","unconfirmed");
    }
    if(!Number.isSafeInteger(runId)||runId<=0||(a.runId!==null&&runId!==a.runId))
      return result("review","run_identity_mismatch");
    if(status==="queued"||status==="in_progress"){
      if(a.status==="in_progress"&&status==="queued")return result("hold","out_of_order");
      a.runId=runId;a.status=status;await tx.put("ledger",s);
      return result("hold",status);
    }
    // A GitHub success alone doesn't prove work was performed. Require explicit receipt.
    const partition=Array.isArray(completedKeys)&&Array.isArray(unattemptedKeys)?[...completedKeys,...unattemptedKeys]:[];
    if(status==="failed"||!validKeys(completedKeys)||
       !validKeys(partition)||partition.length!==a.keys.length||
       partition.some(k=>!a.keys.includes(k))){
      a.runId=runId;a.status="uncertain";await tx.put("ledger",s);
      return result("review","incomplete_or_failed_receipt");
    }
    for(const k of a.keys)s.done[k]=now;
    s.active=null;s.notBefore=now+COOLDOWN;await tx.put("ledger",s);
    return result("completed","confirmed_shadow_receipt",{remaining:unattemptedKeys});
  });
}
