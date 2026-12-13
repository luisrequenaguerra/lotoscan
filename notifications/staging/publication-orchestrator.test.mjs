import {createPublicationOrchestrator} from './publication-orchestrator.mjs';
async function runTests(create){
 let checks=0;const check=x=>{if(!x)throw Error('orchestrator check '+(checks+1));checks++};
 const release='a'.repeat(40),draft={code:'BONO',drawId:'1331501347'},job={release,draft,cursor:null};
 function setup({phase=null,stale=false,progress=true,empty=false}={}){
  let active=release,claimed=false,done=false,failures=[],writes=0,reads=0;
  const queue={active:async()=>active,finish:async()=>{if(!done)return false;active=null;return true},claim:async()=>{if(claimed||empty)return null;claimed=true;return job},owns:async()=>!stale,progress:async()=>{writes++;done=progress;return progress},fail:async(j,p)=>{failures.push(p);return true}};
  const orch=create({queue,nowSeconds:()=>1800000000,randomToken:()=> 'f'.repeat(32),authenticateDraft:async()=>{reads++;if(phase==='publication')throw Error();return {id:release+':BONO:'+draft.drawId}},makeReconciler:()=>({page:async()=>{if(phase==='reconciliation')return {stats:{errors:1}};return {stats:{errors:0},nextCursor:null}}})});
  return {orch,stats:()=>({writes,reads,failures})};
 }
 let f=setup(),out=await f.orch.tick();check(out.pages===1&&out.finished===1&&out.failed===0);check(f.stats().writes===1);
 f=setup({phase:'publication'});out=await f.orch.tick();check(out.failed===1&&out.pages===0&&f.stats().failures[0]==='publication');check(f.stats().writes===0);
 f=setup({phase:'reconciliation'});out=await f.orch.tick();check(out.failed===1&&f.stats().failures[0]==='reconciliation');check(f.stats().writes===0);
 f=setup({stale:true});out=await f.orch.tick();check(out.stale===1&&f.stats().writes===0);
 f=setup({progress:false});out=await f.orch.tick();check(out.stale===1&&out.finished===0);
 f=setup({empty:true});out=await f.orch.tick(4);check(out.pages===0&&f.stats().reads===0);
 let rejected=false;try{await f.orch.tick(5)}catch{rejected=true}check(rejected);
 return checks;
}
console.log('Publication orchestrator: '+await runTests(createPublicationOrchestrator)+' checks');
