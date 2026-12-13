import {createStagingWorker,hasNonEmptyBody} from './core.mjs';
async function runStagingTests(createStagingWorker){
 const secret='a'.repeat(64), now=1800000000;
 const request={method:'POST',path:'/internal/smoke',authorization:'Bearer '+secret,hasBody:false,hasQuery:false};
 let count=0;
 const makeDb=(mode='ok')=>({
  calls:0,batches:0,statements:[],
  prepare(sql){this.calls++;return {first:async()=>mode==='guard'?null:{environment:'lotoscan-notifications-staging-v1'},bind:(...params)=>({sql,params})}},
  async batch(statements){this.batches++;this.statements=statements;if(mode==='throw')throw Error('private internal error');const r=statements.map(()=>({success:true,results:[]}));r[9].results=[{notices:mode==='duplicate'?2:1,pending:0,routes:0,head:'closed',other_pending:1}];r[11].results=[{remaining:mode==='cleanup'?1:0}];return r}
 });
 function setup(mode){const db=makeDb(mode);let n=0;const worker=createStagingWorker({randomId:()=>String(++n).padStart(32,'0'),nowSeconds:()=>now});return {db,worker,env:{LOTOSCAN_ENV:'notifications-staging-v1',STAGING_SECRET:secret,NOTIFICATIONS_DB:db}}}
 const check=(ok)=>{if(!ok)throw Error('Assertion '+(count+1));count++};
 let a=setup();let out=await a.worker.handle(request,a.env);
 check(out.status===200);check(Object.values(out.body.checks).every(Boolean));check(a.db.batches===1&&a.db.statements.length===12);check(a.db.statements[10].sql.startsWith('DELETE FROM installations'));
 for(const [req,envOverride,expected] of [
 [request,{LOTOSCAN_ENV:'production'},503],[request,{STAGING_SECRET:''},503],[request,{NOTIFICATIONS_DB:null},503],
 [{...request,authorization:'Bearer '+'b'.repeat(64)},{},401],[{...request,authorization:null},{},401],
 [{...request,method:'GET'},{},404],[{...request,path:'/register'},{},404],[{...request,hasQuery:true},{},404],[{...request,hasBody:true},{},404]
 ]){a=setup();out=await a.worker.handle(req,{...a.env,...envOverride});check(out.status===expected);check(a.db.calls===0)}
 for(const mode of ['guard','throw','duplicate','cleanup']){a=setup(mode);out=await a.worker.handle(request,a.env);check(out.status===500);check(!JSON.stringify(out).includes('private internal error'));if(mode==='guard')check(a.db.batches===0)}
 // Test lazy body inspection only after authentication and route checks.
 let reads=0;
 const stream=(chunks)=>({getReader:()=>({read:async()=>{reads++;return chunks.length?{done:false,value:chunks.shift()}:{done:true}},releaseLock(){}})});
 a=setup();out=await a.worker.handle({...request,hasBody:()=>hasNonEmptyBody(stream([]))},a.env);
 check(out.status===200);check(reads===1);
 a=setup();out=await a.worker.handle({...request,hasBody:()=>hasNonEmptyBody(stream([new Uint8Array(0)]))},a.env);
 check(out.status===200);
 a=setup();out=await a.worker.handle({...request,hasBody:()=>hasNonEmptyBody(stream([new Uint8Array([1])]))},a.env);
 check(out.status===404);check(a.db.calls===0);
 a=setup();out=await a.worker.handle({...request,authorization:null,hasBody:()=>{throw Error('must not inspect')}},a.env);
 check(out.status===401);check(a.db.calls===0);
 a=setup();out=await a.worker.handle({...request,path:'/',hasBody:()=>{throw Error('must not inspect')}},a.env);
 check(out.status===404);check(a.db.calls===0);
 a=setup();out=await a.worker.handle({...request,hasBody:()=>hasNonEmptyBody(null)},a.env);
 check(out.status===200);
 // Registry smoke is only accessible after the same authenticated empty-POST gate.
 let registryCalls=0;
 const rw=createStagingWorker({randomId:()=>'',nowSeconds:()=>now,registrySmoke:async db=>{registryCalls++;return {ok:true,checks:{fixture:true}}}});
 a=setup();
 const route={...request,path:'/internal/registry-smoke'};
 check((await rw.handle(route,a.env)).status===200);
 check(registryCalls===1);
 for(const bad of [{...route,authorization:null},{...route,method:'GET'},{...route,hasBody:true},{...route,hasQuery:true}]){
  check((await rw.handle(bad,a.env)).status>=400);
 }
 check(registryCalls===1);
 check((await a.worker.handle(route,a.env)).status===404);
 // Pipeline smoke uses the same administrator-only route gate.
 let pipelineCalls=0;
 const pw=createStagingWorker({randomId:()=>'',nowSeconds:()=>now,pipelineSmoke:async()=>{pipelineCalls++;return {ok:true,checks:{fixture:true}}}});
 const pipeline={...request,path:'/internal/pipeline-smoke'};
 check((await pw.handle(pipeline,a.env)).status===200);
 for(const bad of [{...pipeline,authorization:null},{...pipeline,method:'GET'},{...pipeline,hasBody:true},{...pipeline,hasQuery:true}])check((await pw.handle(bad,a.env)).status>=400);
 check(pipelineCalls===1);
 check((await a.worker.handle(pipeline,a.env)).status===404);
 const diagnostic=createStagingWorker({randomId:()=>'',nowSeconds:()=>now,pipelineSmoke:async(db,report)=>{report('grouping');report('private details');throw Error('private data')}});
 const failed=await diagnostic.handle(pipeline,a.env);
 check(failed.status===500&&failed.body.phase==='grouping'&&!JSON.stringify(failed).includes('private'));
 return count;
}
console.log('Staging assertions passed: '+await runStagingTests(createStagingWorker));
