import {createReconciler,createReconciliationStore} from './reconcile.mjs';
async function runTests(createReconciler,createReconciliationStore){
 let checks=0;const check=x=>{if(!x)throw Error('assertion '+(checks+1));checks++};
 let now=1000;const rows=new Map(),queued=new Set();
 const key=r=>r.installation_id+':'+r.ticket_id+':'+r.revision;
 const r=(i,state)=>({installation_id:'test',ticket_id:String(i).padStart(3,'0'),revision:1,receipt_cipher:state});
 for(let i=0;i<30;i++){const row=r(i,i===0?'pending':i===1?'review':i===2?'error':i===3?'stale':i%2?'lost':'won');rows.set(key(row),row)}
 const store={candidates:async(k,c,t,n)=>[...rows.values()].filter(x=>!c||key(x)>key(c)).slice(0,n),queue:async(row,t,e)=>{check(e===t+86400);if(row.receipt_cipher==='stale'||!rows.has(key(row)))return false;queued.add(key(row));rows.delete(key(row));return true}};
 const rec=createReconciler({store,openReceipt:async(s,ctx)=>{if(s==='error')throw Error('private data');return {state:s,context:ctx}},makeChecker:()=>({check:records=>records.map(x=>({id:x.id,state:x.state==='stale'?'won':x.state}))}),nowSeconds:()=>now});
 const pub={keys:['BONO:date:2026-12-12'],snapshot:{}};
 const a=await rec.page(pub);check(a.stats.examined===25);check(a.stats.pending===2);check(a.stats.errors===1);check(a.stats.skipped===1);check(a.stats.queued===21);check(a.nextCursor.ticket_id==='024');check(!JSON.stringify(a).includes('private data'));
 const b=await rec.page(pub,a.nextCursor);check(b.stats.examined===5);check(b.stats.queued===5);check(b.nextCursor===null);check(queued.size===26);
 const c=await rec.page(pub);check(c.stats.queued===0);check(c.stats.examined===4);
 for(const p of [{...pub,keys:[]},{...pub,keys:['bad']},{...pub,keys:[pub.keys[0],pub.keys[0]]}]){let rejected=false;try{await rec.page(p)}catch{rejected=true}check(rejected)}
 let rejected=false;try{await rec.page(pub,{installation_id:'a',ticket_id:'b',revision:0})}catch{rejected=true}check(rejected);
 const calls=[];const db={prepare:sql=>({bind:(...args)=>{calls.push({sql,args});return {all:async()=>({success:true,results:sql.includes('RETURNING')?[{ticket_id:args[3]}]:[],meta:{changes:4}})}}})};
 const s=createReconciliationStore(db);await s.candidates(pub.keys,null,1000,26);check(calls[0].args.join(',')==='BONO:date:2026-12-12,1000,1000,26');
 await s.candidates(pub.keys,{installation_id:'test',ticket_id:'024',revision:1},1000,26);check(calls[1].args.join(',')==='BONO:date:2026-12-12,test,024,1,1000,1000,26');
 check(await s.queue(r(1,'won'),1000,87400));check(calls[2].args.join(',')==='1000,87400,test,001,1,won,1000,1000');
 return checks;
}
console.log('Reconciliation assertions: '+await runTests(createReconciler,createReconciliationStore));
