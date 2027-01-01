// LAB ONLY. Daily planning model, not an admission gate or live quota meter.
// Costs are observed on D1 local fixtures at heads 60212a2 and f08e591,
// with hybrid reservation and one global expiry index. Account-wide quotas
// checked 2026-12-28; all costs must be revalidated against remote metrics.
// https://developers.cloudflare.com/d1/platform/pricing/
// https://developers.cloudflare.com/queues/platform/pricing/
const limits=Object.freeze({writes:100000,reads:5000000,queueOps:10000});
const patterns=Object.freeze({
 one:Object.freeze({register:5,deliver:3}),
 three:Object.freeze({register:11,deliver:9}),
 onePass:Object.freeze({register:12,deliver:13}),
 mixed:Object.freeze({register:15,deliver:16})
});
const integer=(n,max=1000000000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
function counts(v){
 if(!v||Object.keys(v).sort().join(',')!=='mixed,one,onePass,three'||Object.values(v).some(n=>!integer(n)))throw Error('pattern counts');
 return v;
}
// Counts refer to daily operations, not installed users. A person may
// register or receive multiple groups across one UTC day. Each chain is
// an independent draw signal, so pages cannot be shared across chains.
function projectDay({registrations,deliveries,chains,pageSize=18,otherWrites,otherReads,deliveryReadEstimate,registrationReadEstimate,otherQueueOps,extraWakeMessages,extraRetryReads,targetPercent=80}){
 counts(registrations);counts(deliveries);
 if(![8,12,16,18].includes(pageSize)||!integer(targetPercent,100)||targetPercent<1||
  [otherWrites,otherReads,deliveryReadEstimate,registrationReadEstimate,otherQueueOps,extraWakeMessages,extraRetryReads].some(n=>!integer(n))||
  !Array.isArray(chains)||chains.length>10000||chains.some(n=>!integer(n)))throw Error('budget input');
 const delivered=Object.values(deliveries).reduce((a,b)=>a+b,0);
 if(chains.reduce((a,b)=>a+b,0)!==delivered)throw Error('chain total');
 const registrationWrites=Object.keys(patterns).reduce((s,k)=>s+registrations[k]*patterns[k].register,0);
 const deliveryWrites=Object.keys(patterns).reduce((s,k)=>s+deliveries[k]*patterns[k].deliver,0);
 const idealWakes=chains.reduce((s,n)=>s+Math.ceil(n/pageSize),0);
 const usage={writes:registrationWrites+deliveryWrites+otherWrites,reads:deliveryReadEstimate+registrationReadEstimate+otherReads,queueOps:3*(idealWakes+extraWakeMessages)+extraRetryReads+otherQueueOps};
 const budget=Object.fromEntries(Object.entries(limits).map(([k,v])=>[k,Math.floor(v*targetPercent/100)]));
 const resources=Object.fromEntries(Object.keys(limits).map(k=>[k,{usage:usage[k],limit:limits[k],budget:budget[k],headroom:budget[k]-usage[k],status:usage[k]>limits[k]?'over_limit':usage[k]>budget[k]?'over_target':'within_target'}]));
 return {registrationWrites,deliveryWrites,idealWakes,resources,status:Object.values(resources).some(x=>x.status==='over_limit')?'over_limit':Object.values(resources).some(x=>x.status==='over_target')?'over_target':'within_target'};
}
export {limits,patterns,projectDay};
