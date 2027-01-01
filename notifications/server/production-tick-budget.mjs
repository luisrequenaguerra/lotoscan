// Internal guard for authenticated publication ticks only. Registration,
// intake, cleanup and other account workloads are outside this reservation.
// Never enable without an explicit allocation and observed cost estimates.
import {productionGuard} from './delivery-fence.mjs';
const number=(s,min,max)=>typeof s==='string'&&/^[1-9][0-9]{0,8}$/.test(s)&&Number(s)>=min&&Number(s)<=max?Number(s):null;
function createProductionTickBudget({env,nowSeconds}){
 if(env.NOTIFICATIONS_TICK_BUDGET_ENABLED!=='1')return null;
 const w=number(env.NOTIFICATIONS_TICK_DAILY_WRITES,1,100000000),r=number(env.NOTIFICATIONS_TICK_DAILY_READS,1,100000000);
 const cw=number(env.NOTIFICATIONS_TICK_ESTIMATED_WRITES,1,100000000),cr=number(env.NOTIFICATIONS_TICK_ESTIMATED_READS,1,100000000);
 // Upper bounds are input sanity checks, NOT provider quotas.
 if([w,r,cw,cr].includes(null)||cw>w||cr>r||!env.NOTIFICATIONS_DB||env.NOTIFICATIONS_CAPACITY_PROFILE==='free'&&(w>70000||r>3500000))throw Error('tick budget configuration');
 async function reserve(){
  const t=nowSeconds();
  if(!Number.isSafeInteger(t)||t<1||t>253402300799)throw Error('tick budget clock');
  const day=new Date(t*1000).toISOString().slice(0,10);
  try{
   const result=await env.NOTIFICATIONS_DB.prepare(`INSERT INTO notification_tick_budget(day,reserved_writes,reserved_reads)
    SELECT ?,?,? WHERE ${productionGuard}
    ON CONFLICT(day) DO UPDATE SET reserved_writes=reserved_writes+excluded.reserved_writes,
    reserved_reads=reserved_reads+excluded.reserved_reads
    WHERE reserved_writes+excluded.reserved_writes<=? AND reserved_reads+excluded.reserved_reads<=?
    RETURNING reserved_writes,reserved_reads`).bind(day,cw,cr,w,r).all();
   if(result?.success!==true||!Array.isArray(result.results)||result.results.length>1)return {state:'unknown',day};
   if(!result.results.length)return {state:'deferred',day};
   const row=result.results[0];
   if(!Number.isSafeInteger(row.reserved_writes)||!Number.isSafeInteger(row.reserved_reads)||row.reserved_writes<cw||row.reserved_reads<cr||row.reserved_writes>w||row.reserved_reads>r)return {state:'unknown',day};
   return {state:'reserved',day};
  }catch{return {state:'unknown',day}}
 }
 return Object.freeze({reserve});
}
export {createProductionTickBudget};
