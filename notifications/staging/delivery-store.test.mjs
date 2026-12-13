import {createDeliveryStore} from './delivery-store.mjs';
async function runTests(createDeliveryStore){
 let checks=0;const check=x=>{if(!x)throw Error('assertion '+(checks+1));checks++};
 let changes=1,row={id:'group',installation_id:'device',member_count:3,state:'prepared'},calls=[];
 const db={prepare:sql=>({bind:(...args)=>{calls.push({sql,args});return {all:async()=>({success:true,results:changes?[{id:args[0]}]:[],meta:{changes:5}}),first:async()=>row}}})};
 const store=createDeliveryStore(db);
 const a=await store.claim('device','group',1000);
 check(a.count===3);check(a.id==='group');check(a.installationId==='device');check(calls[0].args.join(',')==='group,1000,device,880,1000,1000');check(calls[0].sql.includes('ON CONFLICT DO NOTHING'));
 changes=0;check(await store.claim('device','other',1000)===null);
 row={member_count:3,eligible:3};check((await store.inspect('device','group',1000)).count===3);check(calls.at(-1).args.join(',')==='1000,group,device,1000');
 row={member_count:3,eligible:2};check(await store.inspect('device','group',1000)===null);
 row=null;check(await store.inspect('device','group',1000)===null);
 for(const args of [['bad/id','group',1000],['device','group',0],['device','group',NaN],['device','',1000]]){
  let rejected=false;try{await store.claim(...args)}catch{rejected=true}check(rejected);
 }
 return checks;
}
console.log('Delivery store assertions: '+await runTests(createDeliveryStore));
