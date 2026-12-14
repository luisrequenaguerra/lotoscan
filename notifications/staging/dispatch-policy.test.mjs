import {createDispatchPolicy} from './dispatch-policy.mjs';
async function tests(create){
 let n=0;const check=x=>{if(!x)throw Error('assertion '+n);n++};
 for(const [outcome,attempts,expected] of [['accepted',1,'sent'],['transient',1,'retry'],['transient',4,'stopped'],['unknown',1,'stopped'],['invalid_endpoint',1,'invalid_endpoint'],['configuration',1,'stopped'],['permanent',1,'stopped']]){
  let settled;const job={attempts};const x=create({store:{reserve:async()=>job,authorize:async()=>({count:2}),settle:async(...a)=>{settled=a;return true}},send:async()=>({outcome}),nowSeconds:()=>1800000000,randomToken:()=> 'a'.repeat(32)});
  check(await x.tick()===expected);check(settled[1]===expected);check(settled[3]===(expected==='retry'?1800000060:null));
 }
 for(const job of [null,{attempts:1}]){const x=create({store:{reserve:async()=>job,authorize:async()=>null,settle:async()=>{throw Error()}},send:async()=>{throw Error()},nowSeconds:()=>1800000000,randomToken:()=> 'a'.repeat(32)});check(await x.tick()===(job?'cancelled':'idle'))}
 const stale=create({store:{reserve:async()=>({attempts:1}),authorize:async()=>({count:1}),settle:async()=>false},send:async()=>({outcome:'accepted'}),nowSeconds:()=>1800000000,randomToken:()=> 'a'.repeat(32)});check(await stale.tick()==='unconfirmed');
 const delayed=create({store:{reserve:async()=>({attempts:1}),authorize:async()=>({count:1}),settle:async(j,s,now,next)=>{check(next===now+600);return true}},send:async()=>({outcome:'transient',retryAfterSeconds:600}),nowSeconds:()=>1800000000,randomToken:()=> 'a'.repeat(32)});check(await delayed.tick()==='retry');
 const cancelled=create({store:{reserve:async()=>({attempts:1}),authorize:async()=>({count:1}),beforeSend:async()=>false,cancelBeforeSend:async()=>true,settle:async()=>{throw Error('unexpected settlement')}},send:async(j,guard)=>{check(await guard()===false);return {outcome:'not_authorized'}},nowSeconds:()=>1800000000,randomToken:()=> 'a'.repeat(32)});check(await cancelled.tick()==='cancelled');
 return n;
}
console.log('Dispatch policy: '+await tests(createDispatchPolicy)+' checks');
