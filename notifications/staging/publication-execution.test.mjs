import {createPublicationExecution} from './publication-execution.mjs';
async function tests(create){
 let n=0,calls=0,logs=[],tasks=[];const check=x=>{if(!x)throw Error('execution assertion '+(n+1));n++};
 const env={LOTOSCAN_ENV:'notifications-staging-v1',PUBLICATION_INTAKE_ENABLED:'1',PUBLICATION_EXECUTION_ENABLED:'1'},ctx={waitUntil:p=>tasks.push(p)},active={status:202,body:{ok:true,state:'active'}};
 const x=create({makeRuntime:async()=>({tick:async limit=>{check(limit===1);calls++;return {pages:1,failed:0,stale:0,finished:1}}}),report:r=>logs.push(r)});
 check(!x.afterIntake(active,{},ctx));check(!x.afterIntake(active,{...env,PUBLICATION_EXECUTION_ENABLED:'0'},ctx));check(!x.afterIntake({status:200,body:{ok:true,checkpoint:'x'}},env,ctx));check(!x.afterIntake({status:409,body:{ok:false}},env,ctx));check(!x.afterIntake(active,env,null));check(calls===0);
 check(x.afterIntake(active,env,ctx));await Promise.all(tasks);check(calls===1&&logs[0].ok===true);
 check(x.afterIntake({status:200,body:{ok:true,state:'active',duplicate:true}},env,ctx));await Promise.all(tasks);check(calls===2);
 check(await x.run({...env,PUBLICATION_INTAKE_ENABLED:'0'})===null);check(calls===2);
 const bad=create({makeRuntime:async()=>{throw Error('private data')},report:r=>logs.push(r)});check(await bad.run(env)===null);check(JSON.stringify(logs.at(-1))==='{"ok":false}');return n;
}
console.log('Publication execution: '+await tests(createPublicationExecution)+' checks');
