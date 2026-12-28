// Dedicated, manually invoked synthetic D1 metering. No push, no fetch,
// no production binding, no cron. A secret and a 20-run DB guard are required.
import {createCompactDrawStore} from './compact-draw-store.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {createMixedReserve} from './compact-mixed-reserve.mjs';
import {createHybridReserve} from './compact-hybrid-reserve.mjs';
import {createMixedBatchReserve} from './compact-mixed-reserve.mjs';
import {createMixedDispatch} from './compact-mixed-dispatch.mjs';
import {measureCpuFixture,measureCpuDiagnostic} from './compact-cpu-meter.mjs';
import {fixture as cpuFixture} from './compact-cpu-fixture.mjs';
import {enqueueCpuProbe,consumeCpuProbe} from './compact-cpu-queue.mjs';
import {prepareHybridPilot} from './compact-hybrid-pilot.mjs';
import {createMixedQueue} from './compact-mixed-queue.mjs';
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
function equal(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
 let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
function meter(db){
 const totals={queries:0,rowsRead:0,rowsWritten:0,sqlMs:0};
 function record(r){
  if(!r.success||!r.meta||!Number.isFinite(r.meta.rows_read)||!Number.isFinite(r.meta.rows_written))throw Error('missing D1 metadata');
  totals.queries++;totals.rowsRead+=r.meta.rows_read;totals.rowsWritten+=r.meta.rows_written;
  totals.sqlMs+=r.meta.timings?.sql_duration_ms??r.meta.duration??0;return r;
 }
 let calls=0,batches=0;
 return {totals,record,callCounts:()=>({calls,batches}),adapter:{
  prepare(s){return {bind:(...args)=>({
   statement:db.prepare(s).bind(...args),
   all:async()=>{calls++;return record(await db.prepare(s).bind(...args).all())},
   first:async()=>{calls++;return record(await db.prepare(s).bind(...args).all()).results[0]??null}
  })}},
  async batch(statements){calls++;batches++;return (await db.batch(statements.map(x=>x.statement))).map(record)}
 }};
}
const delta=(before,after)=>Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-before[k]]));
async function measure(db){
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000),nowSeconds=()=>clock;
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds});
 const id=()=>crypto.randomUUID().replaceAll('-',''),draw='BONO:2026-11-21';
 await store.publish(draw,1,true);
 const cases=[];
 for(const count of [5,10,20]){
  const owner=id(),before={...totals};
  await q('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)',owner,'0'.repeat(64),'synthetic-endpoint',clock+86400).all();
  // Opaque synthetic snapshot, sized by ticket count; not actual encryption.
  const snapshot=JSON.stringify(Array.from({length:count},(_,i)=>({id:id(),numbers:[1,2,3,4,5,6],stake:100,draw,ordinal:i})));
  const cipher='x'.repeat(Math.ceil((new TextEncoder().encode(snapshot).length+28)*4/3));
  if(!await store.register(draw,owner,1,cipher))throw Error('seed');
  const registration=delta(before,totals),deliveryStart={...totals};
  const job=await normal.reserve(owner,[{draw,revision:1,epoch:1,cipher}],id());
  if(!job||!await normal.authorized(job)||await normal.settle(job,'accepted')!=='sent')throw Error('delivery');
  cases.push({tickets:count,snapshotBytes:cipher.length,registration,delivery:delta(deliveryStart,totals)});
 }
 return {cases,total:{...totals},note:'Synthetic same-draw opaque snapshots; measures storage and reservation only. No real encryption, checker, queue, Web Push or CPU. Registration includes one installation per case.'};
}
// Browser-only key generation. No secret is embedded or stored.
const PANEL_HTML="<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>LotoScan · Laboratorio D1</title>\n<style nonce=\"NONCE_PLACEHOLDER\">*{box-sizing:border-box}body{font:16px system-ui;background:#f8f6ef;color:#303326;max-width:620px;margin:32px auto;padding:0 20px}button,input,select{font:inherit;width:100%;padding:12px;border:1px solid #939980;border-radius:8px;margin:8px 0}button{background:#626e45;color:white}button:disabled{opacity:.5}input{background:white}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:12px;border-radius:8px}</style>\n<h1>Laboratorio D1</h1><p>Solo datos ficticios. Máximo 20 mediciones. No se envían notificaciones.</p>\n<h2>1. Clave de seguridad</h2><p>Genera una clave y cópiala como secreto LAB_TOKEN del Worker de laboratorio. No la compartas.</p>\n<button id=\"generate\" type=\"button\">Generar clave segura</button>\n<label for=\"key\">Clave (64 caracteres hexadecimales)</label><input id=\"key\" type=\"password\" autocomplete=\"off\" autocapitalize=\"off\" spellcheck=\"false\">\n<button id=\"copy\" type=\"button\">Copiar clave</button><small id=\"status\" role=\"status\"></small>\n<h2>2. Medir</h2><p>Una vez guardado el secreto en Cloudflare, introduce la misma clave si la página se ha cerrado.</p><label for=\"scenario\">Escenario</label><select id=\"scenario\"><option value=\"cpu-baseline\">CPU diagnóstico: referencia sin comprobación</option><option value=\"cpu-decrypt\">CPU diagnóstico: solo descifrado (6 usuarios)</option><option value=\"cpu-queue-integrated\">Cola integrada final: 18 usuarios y 90 boletos</option><option value=\"cpu-queue-six\">CPU cola real: 6 usuarios y 30 boletos</option><option value=\"cpu-queue-eighteen\">CPU cola real: 18 usuarios y 90 boletos</option><option value=\"cpu-reuse-six\">CPU optimizada: 6 usuarios y 30 boletos</option><option value=\"cpu-six\">CPU real: 6 usuarios y 30 boletos</option><option value=\"cpu-eighteen\">CPU real: 18 usuarios y 90 boletos</option><option value=\"pilot-queue-page\">Consumidor híbrido: diagnóstico por fases (18 usuarios)</option><option value=\"pilot-read-page\">Consumidor híbrido: lecturas batch (18 usuarios)</option><option value=\"pilot-page\">Consumidor híbrido: 18 usuarios y 90 boletos</option><option value=\"phase-batches\">Velocidad D1: paralelo frente a batch</option><option value=\"round-trips\">Velocidad D1: secuencial frente a 6 simultáneos</option><option value=\"discovery\">Histórico creciente: 100 y 1.000 registros</option><option value=\"incremental\">Usuario existente: altas, cambios y sincronización</option><option value=\"multi\">Cinco boletos: varios sorteos y abonos</option><option value=\"same\">Mismo sorteo: 5, 10 y 20 boletos</option></select><button id=\"run\" type=\"button\">Ejecutar medición</button><pre id=\"result\" aria-live=\"polite\">Sin mediciones.</pre>\n<script nonce=\"NONCE_PLACEHOLDER\">const key=document.getElementById('key'),status=document.getElementById('status'),run=document.getElementById('run'),result=document.getElementById('result');document.getElementById('generate').onclick=()=>{key.value=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');status.textContent='Clave generada en este navegador.'};document.getElementById('copy').onclick=async()=>{if(!/^[a-f0-9]{64}$/.test(key.value)){status.textContent='Genera o introduce la clave primero.';return}try{await navigator.clipboard.writeText(key.value);status.textContent='Clave copiada.'}catch{key.type='text';key.select();status.textContent='Copia la clave manualmente y no la compartas.'}};run.onclick=async()=>{if(!/^[a-f0-9]{64}$/.test(key.value)){result.textContent='Introduce una clave válida.';return}run.disabled=true;result.textContent='Ejecutando…';try{const r=await fetch('/measure?scenario='+document.getElementById('scenario').value,{method:'POST',headers:{Authorization:'Bearer '+key.value},cache:'no-store',credentials:'omit',redirect:'error'});const body=await r.json();result.textContent='HTTP '+r.status+'\\n'+JSON.stringify(body,null,2)}catch{result.textContent='Error de conexión.'}finally{run.disabled=false}};</script></html>";
function panel(){
 const nonce=crypto.randomUUID().replaceAll('-','');
 return new Response(PANEL_HTML.replaceAll('NONCE_PLACEHOLDER',nonce),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

// Fixed synthetic cases; five receipts per device in every case. The pass is
// one receipt with multiple draw dependencies, not multiple receipts.
// No public input changes the workload; the existing LAB_TOKEN and cap apply.
async function measureMulti(db){
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000),nowSeconds=()=>clock;
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds}),mixed=createMixedReserve({db:adapter,nowSeconds});
 const id=()=>crypto.randomUUID().replaceAll('-','');
 const draws=['BONO:2026-11-21','LAPR:2026-11-21','EDMS:2026-11-21','EMIL:2026-11-21','ELGR:2026-11-21'];
 const passDraws=['LAPR:2026-11-12','LAPR:2026-11-14','LAPR:2026-11-19','LAPR:2026-11-21'];
 const cases=[
  {name:'one_draw',counts:[5],dependencies:0},
  {name:'three_draws',counts:[2,2,1],dependencies:0},
  {name:'five_draws',counts:[1,1,1,1,1],dependencies:0},
  {name:'mixed_two_dates',counts:[2,2],dependencies:2},
  {name:'mixed_four_dates',counts:[2,2],dependencies:4}
 ];
 for(const draw of new Set([...draws,...passDraws]))await store.publish(draw,1,true);
 const publication={...totals},results=[];
 // Model ciphertext length, not encryption or real checking.
 function opaque(items){return 'x'.repeat(Math.ceil((new TextEncoder().encode(JSON.stringify(items)).length+28)*4/3))}
 for(const c of cases){
  const owner=id(),start={...totals},rows=[],passes=[];
  await q('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)',owner,'0'.repeat(64),'synthetic-endpoint',clock+86400).all();
  for(let i=0;i<c.counts.length;i++){
   const draw=draws[i],cipher=opaque(Array.from({length:c.counts[i]},(_,ordinal)=>({id:id(),draw,numbers:[1,2,3,4,5,6],ordinal})));
   if(!await store.register(draw,owner,1,cipher))throw Error('multi seed');
   rows.push({draw,revision:1,epoch:1,cipher});
  }
  if(c.dependencies){
   const keys=passDraws.slice(-c.dependencies).map(k=>k.replace(':',':date:')),ticketId='receipt:'+id(),cipher=opaque([{id:ticketId,keys,numbers:[1,2,3,4,5,6]}]);
   await q("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,?,1,?,?,'pending')",owner,ticketId,JSON.stringify(keys),cipher).all();
   passes.push({ticketId,revision:1,cipher,evidence:keys.map(key=>({key,epoch:1}))});
  }
  const registration=delta(start,totals),before={...totals};
  const transport=passes.length?mixed:normal;
  const job=passes.length?await mixed.reserve(owner,rows,passes,id()):await normal.reserve(owner,rows,id());
  if(!job||!await transport.authorized(job)||await transport.settle(job,'accepted')!=='sent')throw Error('multi delivery');
  const delivery=delta(before,totals),tickets=c.counts.reduce((a,b)=>a+b,0)+passes.length;
  if(tickets!==5||delivery.queries!==3)throw Error('multi invariant');
  results.push({name:c.name,tickets,ordinaryDraws:rows.length,passTickets:passes.length,passDependencies:c.dependencies,registration,delivery,total:delta(start,totals)});
 }
 // 43 measured statements + one guard statement; conservative lab cap, not the current D1 platform quota.
 if(totals.queries>49)throw Error('multi query budget');
 return {cases:results,publication,total:{...totals},guardQueries:1,note:'Fixed synthetic five-receipt comparison. Prechecked opaque data, simulated acceptance. No checker, real encryption, queue, Web Push or CPU. Publication separately counted; guard excluded from total.'};
}

// Measure marginal writes on an existing installation; all records fictitious.
async function measureIncremental(db){
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000);
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds:()=>clock});
 const id=()=>crypto.randomUUID().replaceAll('-',''),owner=id();
 const draws=['BONO:2026-11-23','BONO:2026-11-24','LAPR:2026-11-26'];
 for(const draw of draws)await store.publish(draw,1,true);
 const publication={...totals},cases=[];
 async function step(name,fn){const before={...totals};await fn();cases.push({name,...delta(before,totals)});}
 function requireResult(actual,expected){if(actual!==expected)throw Error('incremental invariant');}
 const cipher='x'.repeat(1024),updated='y'.repeat(1280);
 await step('installation',async()=>{await q('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)',owner,'0'.repeat(64),'synthetic-endpoint',clock+86400).all()});
 await step('first_draw',async()=>requireResult(await store.register(draws[0],owner,1,cipher),true));
 await step('unchanged_revision',async()=>requireResult(await store.register(draws[0],owner,1,cipher),false));
 await step('changed_revision',async()=>requireResult(await store.register(draws[0],owner,2,updated),true));
 await step('older_revision',async()=>requireResult(await store.register(draws[0],owner,1,cipher),false));
 await step('another_draw',async()=>requireResult(await store.register(draws[1],owner,1,cipher),true));
 await step('first_delivery',async()=>{
  const job=await normal.reserve(owner,[{draw:draws[0],revision:2,epoch:1,cipher:updated}],id());
  if(!job||!await normal.authorized(job)||await normal.settle(job,'accepted')!=='sent')throw Error('incremental delivery');
 });
 await step('terminal_replay',async()=>requireResult(await store.register(draws[0],owner,2,updated),false));
 await step('later_draw',async()=>requireResult(await store.register(draws[2],owner,1,cipher),true));
 await step('remaining_delivery',async()=>{
  const job=await normal.reserve(owner,draws.slice(1).map(draw=>({draw,revision:1,epoch:1,cipher})),id());
  if(!job||!await normal.authorized(job)||await normal.settle(job,'accepted')!=='sent')throw Error('incremental delivery');
 });
 if(totals.queries>49)throw Error('incremental query budget');
 return {cases,publication,total:{...totals},guardQueries:1,note:'Synthetic existing installation; separate operation costs, not a calendar simulation. No wallet authentication, real encryption, checker, queue, Web Push or CPU. Publication separately counted; guard excluded.'};
}

// Measure real discovery SQL with an increasing terminal history but
// identical active work. No real queue, transport or receipt evaluation.
async function measureDiscovery(db,run){
 if(!Number.isInteger(run)||run<1||run>20)throw Error('lab run');
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000);
 const store=createCompactDrawStore(adapter),cases=[];
 for(const [code,history] of [['BONO',100],['LAPR',1000]]){
  const draw=code+':2001-01-'+String(run).padStart(2,'0'),before={...totals};
  if(!await store.publish(draw,1,true))throw Error('discovery fixture exists');
  await q('INSERT INTO lab_group_publications VALUES(?,?,?)',draw,1,clock-121).all();
  // Deterministic owner IDs scoped by draw and run. Seed costs reported,
  // but excluded from the discovery-only metrics.
  const prefix=(code==='BONO'?'b':'a')+String(run).padStart(2,'0');
  await q("WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<?) INSERT INTO lab_installations SELECT ?||printf('%029x',n),?,'synthetic-endpoint',1,?,1 FROM seq",history+8,prefix,'0'.repeat(64),clock+86400).all();
  await q("WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<?) INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) SELECT ?,?||printf('%029x',n),1,CASE WHEN n>? THEN 'synthetic' ELSE NULL END,CASE WHEN n>? THEN 'pending' ELSE 'sent' END FROM seq",history+8,draw,prefix,history,history).all();
  const seed=delta(before,totals),wakes=[],seen=[];
  const queue=createMixedQueue({db:adapter,nowSeconds:()=>clock,enabled:true,maxOwners:8,
   reservations:{settle:async()=>{throw Error('unexpected expiry')}},
   dispatch:{process:async owner=>{seen.push(owner);return {state:'idle'}}},
   sendWake:async (message,options)=>wakes.push({message,options})
  });
  let start={...totals};
  if(await queue.start(draw)!=='continued'||wakes.length!==1||wakes[0].options.delaySeconds!==0)throw Error('discovery start');
  const wake=delta(start,totals);start={...totals};
  const consumed=await queue.consume(wakes[0].message);
  if(consumed.state!=='fallback'||consumed.attempted!==8||seen.length!==8||new Set(seen).size!==8||seen.some(x=>!x.startsWith(prefix)||parseInt(x.slice(3),16)<=history))throw Error('discovery page');
  const page=delta(start,totals);
  // Mark the eight pending rows terminal to measure an idle draw.
  start={...totals};
  await q("UPDATE lab_owner_draw SET state='sent',cipher=NULL WHERE draw_key=? AND state='pending'",draw).all();
  const fixtureClose=delta(start,totals);start={...totals};
  if(await queue.start(draw)!=='idle'||wakes.length!==1)throw Error('discovery idle');
  const idle=delta(start,totals);
  if([wake,page,idle].some(x=>x.rowsWritten!==0))throw Error('discovery mutation');
  cases.push({history,active:8,seed,wake,page,fixtureClose,idle});
 }
 if(totals.queries>49)throw Error('discovery query budget');
 return {cases,total:{...totals},guardQueries:1,note:'Synthetic terminal history, eight active ordinary owners per draw, actual mixed-queue discovery SQL with simulated idle dispatch. No pass-route load, checker, encryption, Web Push, real Queue or CPU. Seed/fixture close costs are not delivery costs.'};
}

// Fixed remote round-trip comparison, no simulated sleep or real transport.
// Twelve fictitious owners, same draw, independent reservations. Keep the
// existing authenticated 20-run guard and conservative statement budget.
async function measureRoundTrips(db,run){
 if(!Number.isInteger(run)||run<1||run>20)throw Error('lab run');
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000);
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds:()=>clock});
 const draw='BONO:2004-01-'+String(run).padStart(2,'0'),cipher='x'.repeat(1024);
 const id=()=>crypto.randomUUID().replaceAll('-','');
 if(!await store.publish(draw,1,true))throw Error('round trip fixture exists');
 const publication={...totals},cases=[];
 for(const concurrency of [1,6]){
  const owners=Array.from({length:6},id),start={...totals};
  await q("INSERT INTO lab_installations SELECT value,?,'synthetic-endpoint',1,?,1 FROM json_each(?)",'0'.repeat(64),clock+86400,JSON.stringify(owners)).all();
  await q("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) SELECT ?,value,1,?,'pending' FROM json_each(?)",draw,cipher,JSON.stringify(owners)).all();
  const seed=delta(start,totals),before={...totals},wallStart=Date.now();
  let active=0,peak=0,completed=0;
  async function send(owner){
   active++;peak=Math.max(peak,active);
   try{
    const job=await normal.reserve(owner,[{draw,revision:1,epoch:1,cipher}],id());
    if(!job||!await normal.authorized(job)||await normal.settle(job,'accepted')!=='sent')throw Error('round trip invariant');
    completed++;
   }finally{active--}
  }
  for(let i=0;i<owners.length;i+=concurrency){
   const results=await Promise.allSettled(owners.slice(i,i+concurrency).map(send));
   if(results.some(x=>x.status!=='fulfilled'))throw Error('round trip wave');
  }
  const elapsedMs=Date.now()-wallStart,delivery=delta(before,totals);
  if(completed!==6||active!==0||peak!==concurrency||delivery.queries!==18)throw Error('round trip count');
  cases.push({concurrency,owners:6,peak,completed,seed,delivery,elapsedMs});
 }
 const before={...totals};
 const verify=await q("SELECT count(*) AS n FROM lab_owner_draw WHERE draw_key=? AND state='sent' AND cipher IS NULL",draw).first();
 if(verify.n!==12||totals.queries>49)throw Error('round trip verify');
 return {cases,publication,verification:delta(before,totals),total:{...totals},guardQueries:1,note:'D1 round trips for ordinary prechecked synthetic owners, sequential then six concurrent. Wall time is not CPU time. No receipt checking, real encryption, queue or Web Push. Six owners per case is not a load test.'};
}

// Collect exactly one reservation-store statement per owner. The store
// remains the source of the SQL and validates each result independently.
async function batchGroupPhase(db,record,clock,items,fn){
 const pending=[];
 function collect(s,args,first){
  return new Promise((resolve,reject)=>{
   pending.push({statement:db.prepare(s).bind(...args),first,resolve,reject});
  });
 }
 const batched=createGroupReserve({db:{prepare(s){return {bind:(...args)=>({all:()=>collect(s,args,false),first:()=>collect(s,args,true)})}}},nowSeconds:()=>clock});
 const settled=Promise.allSettled(items.map(async item=>fn(batched,item)));
 try{
  if(pending.length!==items.length||items.length<1||items.length>6)throw Error('phase statements');
  const results=await db.batch(pending.map(x=>x.statement));
  if(results.length!==pending.length)throw Error('batch response count');
  const measured=results.map(record);
  pending.forEach((entry,i)=>entry.resolve(entry.first?measured[i].results[0]??null:measured[i]));
 }catch(error){pending.forEach(entry=>entry.reject(error));}
 const result=await settled;
 if(result.some(x=>x.status!=='fulfilled'))throw Error('phase failed');
 return result.map(x=>x.value);
}

// Compare independent concurrent calls with D1 batch, retaining separate
// reservation, authorization and settlement phases. Synthetic only: a
// real sender must authorize immediately before transport and handle
// independent outcomes; this barrier experiment is not a dispatcher.
async function measurePhaseBatches(db,run){
 if(!Number.isInteger(run)||run<1||run>20)throw Error('lab run');
 const {adapter,totals,record}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000);
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds:()=>clock});
 const draw='BONO:2005-01-'+String(run).padStart(2,'0'),cipher='x'.repeat(1024),id=()=>crypto.randomUUID().replaceAll('-','');
 if(!await store.publish(draw,1,true))throw Error('batch fixture exists');
 const publication={...totals},cases=[];
 for(const mode of ['concurrent','batch']){
  const owners=Array.from({length:6},id),start={...totals};
  await q("INSERT INTO lab_installations SELECT value,?,'synthetic-endpoint',1,?,1 FROM json_each(?)",'0'.repeat(64),clock+86400,JSON.stringify(owners)).all();
  await q("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) SELECT ?,value,1,?,'pending' FROM json_each(?)",draw,cipher,JSON.stringify(owners)).all();
  const seed=delta(start,totals),before={...totals},wallStart=Date.now(),phases=[];
  async function phase(name,items,fn){
   const initial={...totals},phaseStart=Date.now();
   let result;
   if(mode==='batch')result=await batchGroupPhase(db,record,clock,items,fn);
   else{
    const settled=await Promise.allSettled(items.map(item=>fn(normal,item)));
    if(settled.some(x=>x.status!=='fulfilled'))throw Error('phase failed');
    result=settled.map(x=>x.value);
   }
   const metrics=delta(initial,totals);
   if(metrics.queries!==6)throw Error('phase queries');
   phases.push({name,elapsedMs:Date.now()-phaseStart,d1Calls:mode==='batch'?1:6,...metrics});
   return result;
  }
  const jobs=await phase('reserve',owners,(store,owner)=>store.reserve(owner,[{draw,revision:1,epoch:1,cipher}],id()));
  if(jobs.some(x=>!x))throw Error('reservation missing');
  const permitted=await phase('authorize',jobs,(store,job)=>store.authorized(job));
  if(!permitted.every(Boolean))throw Error('authorization missing');
  // No external send. The fixture models known acceptance only.
  const final=await phase('settle',jobs,(store,job)=>store.settle(job,'accepted'));
  if(!final.every(x=>x==='sent'))throw Error('settlement missing');
  cases.push({mode,owners:6,completed:6,seed,phases,delivery:delta(before,totals),d1Calls:mode==='batch'?3:18,elapsedMs:Date.now()-wallStart});
 }
 const before={...totals};
 const verify=await q("SELECT count(*) AS n FROM lab_owner_draw WHERE draw_key=? AND state='sent' AND cipher IS NULL",draw).first();
 if(verify.n!==12||totals.queries>49)throw Error('batch verify');
 return {cases,publication,verification:delta(before,totals),total:{...totals},guardQueries:1,note:'Synthetic prechecked owners. Separate phase barriers; D1 batch atomic per phase. API call count is not SQL statement count or billing. No real transport, no receipt checking or CPU measurement. Batch errors may roll back a whole phase; not a production sender.'};
}

async function measureIntegrated(db,run,kind,hybridRecovery=false,batchDiscovery=false,batchQueueReads=false){
 if(!Number.isInteger(run)||run<1||run>20||!['one','three','mixed','one-pass','page'].includes(kind))throw Error('lab run');
 const fullPage=kind==='page',hasPass=['mixed','one-pass','page'].includes(kind);
 if((fullPage||kind==='one-pass')&&!hybridRecovery)throw Error('hybrid only');
 const size=fullPage?18:2;
 const {adapter,totals,callCounts}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000),nowSeconds=()=>clock;
 const store=createCompactDrawStore(adapter),reservations=(hybridRecovery?createHybridReserve:createMixedBatchReserve)({db:adapter,nowSeconds});
 const id=()=>crypto.randomUUID().replaceAll('-',''),owners=Array.from({length:size},id),day=String(run).padStart(2,'0');
 const draw='BONO:2007-01-'+day,extra1='EDMS:2007-01-'+day,extra2='EMIL:2007-01-'+day;
 const passDraws=['LAPR:2007-01-'+day,'LAPR:2007-02-'+day],keys=passDraws.map(k=>k.replace(':',':date:')).sort();
 const groups=kind==='one'?[[draw,5]]:kind==='three'?[[draw,2],[extra1,2],[extra2,1]]:kind==='mixed'?[[draw,2],[extra1,2]]:[[draw,4]];
 const passOwners=hasPass?owners.filter((_,i)=>!fullPage||[3,7,11,15].includes(i)):[];
 const plainOwners=owners.filter(owner=>!passOwners.includes(owner));
 for(const key of [...groups.map(x=>x[0]),...(hasPass?passDraws:[])]){
  if(!await store.publish(key,1,true))throw Error('integrated fixture exists');
  await q('INSERT INTO lab_group_publications VALUES(?,?,?)',key,1,clock-121).all();
 }
 const publication={...totals},before={...totals};
 await q("INSERT INTO lab_installations SELECT value,?,'synthetic-endpoint',1,?,1 FROM json_each(?)",'0'.repeat(64),clock+86400,JSON.stringify(owners)).all();
 for(const [key,count] of groups){
  const groupsByOwner=fullPage?[[passOwners,count],[plainOwners,5]]:[[owners,count]];
  for(const [ids,tickets] of groupsByOwner){
   const payload=JSON.stringify(Array.from({length:tickets},(_,i)=>({ticketId:'receipt:'+key.replace(':','-')+'-'+i,revision:1})));
   await q("INSERT INTO lab_owner_draw(draw_key,owner,revision,cipher,state) SELECT ?,value,1,?,'pending' FROM json_each(?)",key,payload,JSON.stringify(ids)).all();
  }
 }
 if(hasPass)await q("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) SELECT value,'receipt:pass',1,?,?,'pending' FROM json_each(?)",JSON.stringify(keys),JSON.stringify({keys}),JSON.stringify(passOwners)).all();
 const registration=delta(before,totals),seen=new Set(),messages=[];
 const phaseTimings=[];
 const worker=createMixedDispatch({db:adapter,store,reservations,nowSeconds,randomToken:id,batchDiscovery,
  observePhase:batchQueueReads?(phase,ms)=>phaseTimings.push({phase,ms}):null,
  snapshot:{open:async(owner,key,revision,cipher)=>JSON.parse(cipher)},
  cipher:{open:async cipher=>JSON.parse(cipher)},
  policy:{dependencies:r=>r,check:({record,epochs})=>{
   const evidence=record.keys.map(key=>({key,epoch:epochs.get(key)?.epoch}));
   if(evidence.some(x=>!Number.isInteger(x.epoch)))return {state:'pending'};
   return {state:'ready',resultState:'lost',evidence};
  }},
  evaluateForDraw:async()=>items=>items.map(x=>({...x,state:'lost'})),
  loadEvidence:async keys=>{
   const result=await q("SELECT d.value AS key,e.epoch FROM json_each(?) d JOIN lab_draw_epoch e ON e.draw_key=replace(d.value,':date:',':') WHERE e.ready=1",JSON.stringify(keys)).all();
   return {epochs:new Map(result.results.map(x=>[x.key,x]))};
  },
  send:async(job,fence)=>{
   if(!await fence())return {outcome:'not_authorized'};
   if(job.ticketIds.length!==5||new Set(job.ticketIds).size!==5||seen.has(job.owner))throw Error('integrated transport');
   seen.add(job.owner);return {outcome:'accepted'};
  }
 });
 const queue=createMixedQueue({db:adapter,reservations,dispatch:worker,nowSeconds,enabled:true,maxOwners:size,parallelOwners:fullPage?6:2,cohortDiscovery:true,batchMutations:true,hybridRecovery,batchQueueReads,sendWake:async(m,o)=>{if(o.delaySeconds!==0)throw Error('delay');messages.push(m)}});
 const start={...totals},calls0=callCounts(),wallStart=Date.now();
 if(await queue.start(draw)!=='continued'||messages.length!==1)throw Error('integrated start');
 const wake=delta(start,totals),cycleStart={...totals},cycleWallStart=Date.now();
 const wakeWallMs=cycleWallStart-wallStart;
 const result=await queue.consume(messages.shift());
 if(result.state!=='drained'||result.sent!==size||result.attempted!==size||seen.size!==size||messages.length!==0)throw Error('integrated drain');
 const cycle=delta(cycleStart,totals),idleStart={...totals},idleWallStart=Date.now();
 const cycleWallMs=idleWallStart-cycleWallStart;
 if(await queue.start(draw)!=='idle')throw Error('integrated idle');
 const idle=delta(idleStart,totals),delivery=delta(start,totals),calls=delta(calls0,callCounts()),elapsedMs=Date.now()-wallStart;
 const profile=batchQueueReads?{
  clock:'Date.now wall time, not CPU',
  wakeWallMs,cycleWallMs,idleWallMs:Date.now()-idleWallStart,
  phases:phaseTimings,
  phaseTotals:Object.fromEntries(['discovery','prepare','reserve','authorizeTransport','settle'].map(phase=>[phase,phaseTimings.filter(x=>x.phase===phase).reduce((s,x)=>s+x.ms,0)])),
  note:'Three serial waves, each phase may contain parallel work. authorizeTransport includes the final fence and simulated send. Queue work and JS between phases are outside phase totals.'
 }:null;
 const verifyStart={...totals};
 const ordinary=await q("SELECT count(*) n FROM lab_owner_draw WHERE owner IN(SELECT value FROM json_each(?)) AND state='sent' AND cipher IS NULL",JSON.stringify(owners)).first();
 const passes=await q("SELECT count(*) n FROM lab_pass WHERE owner IN(SELECT value FROM json_each(?)) AND state='sent' AND cipher IS NULL",JSON.stringify(owners)).first();
 const jobs=await q("SELECT count(*) n FROM lab_mixed_jobs WHERE owner IN(SELECT value FROM json_each(?))",JSON.stringify(owners)).first();
 if(ordinary.n!==size*groups.length||passes.n!==passOwners.length||jobs.n!==0||wake.rowsWritten!==0||idle.rowsWritten!==0||calls.batches!==(fullPage?6:2)+(batchDiscovery?(fullPage?3:1):0)+(batchQueueReads?4:0)||totals.queries>(fullPage?199:49))throw Error('integrated verify');
 return {kind,hybridRecovery,batchDiscovery,batchQueueReads,owners:size,tickets:size*5,notifications:seen.size,ordinaryGroupsPerOwner:groups.length,passOwners:passOwners.length,passesPerOwner:fullPage?null:hasPass?1:0,publication,registration,wake,cycle,idle,delivery,calls,elapsedMs,profile,verification:delta(verifyStart,totals),total:{...totals},guardQueries:1,note:'Fixed synthetic pilot, one complete 18-owner page. Integrated real D1 SQL, opaque fixture checker and simulated acceptance. No real crypto, push, CPU or registration auth. Includes cohort index and optional hybrid global expiry index, excludes additional maintenance index. Publication, registration and verification reported separately.'};
}

async function measurePilotPage(db,run,batchDiscovery=false,batchQueueReads=false){
 const setup=await prepareHybridPilot(db,run);
 const measurement=await measureIntegrated(db,run,'page',true,batchDiscovery,batchQueueReads);
 return {...measurement,setup,note:measurement.note+' Additive pilot keeps both expiry indexes. Setup and gate excluded from delivery.'};
}

export default {async fetch(request,env){
 const url=new URL(request.url);
 if(request.method==='GET'&&url.pathname==='/')return panel();
 if(request.method!=='POST'||url.pathname!=='/measure')return json({error:'not_found'},404);
 if(!/^[a-f0-9]{64}$/.test(env.LAB_TOKEN??'')||!equal(request.headers.get('authorization'),'Bearer '+env.LAB_TOKEN))return json({error:'unauthorized'},401);
 if(!env.LAB_DB)return json({error:'binding_missing'},503);
 const integratedQueue=url.searchParams.get('scenario')==='cpu-queue-integrated';
 const queueSize=url.searchParams.get('scenario')==='cpu-queue-six'?6:integratedQueue||url.searchParams.get('scenario')==='cpu-queue-eighteen'?18:0;
 if(queueSize&&!env.LAB_CPU_QUEUE)return json({error:'queue_binding_missing'},503);
 try{
  // Atomic run cap: no unlimited external usage. Dedicated guard must exist.
  const gate=await env.LAB_DB.prepare("UPDATE lab_meter_guard SET calls=calls+1 WHERE id=1 AND environment='synthetic-meter-v1' AND calls<20 RETURNING calls").all();
  if(!gate.success||gate.results.length!==1)return json({error:'guard_or_cap'},409);
  if(queueSize)return json({run:gate.results[0].calls,measurement:await enqueueCpuProbe(env,gate.results[0].calls,queueSize,{integrated:integratedQueue})},202);
  return json({run:gate.results[0].calls,measurement:await (url.searchParams.get('scenario')==='cpu-reuse-six'?measureCpuFixture(crypto,cpuFixture,6,{fast:true,reuseDates:true}):url.searchParams.get('scenario')==='cpu-baseline'?measureCpuDiagnostic(crypto,cpuFixture,'baseline'):url.searchParams.get('scenario')==='cpu-decrypt'?measureCpuDiagnostic(crypto,cpuFixture,'decrypt'):url.searchParams.get('scenario')==='cpu-six'?measureCpuFixture(crypto,cpuFixture,6):url.searchParams.get('scenario')==='cpu-eighteen'?measureCpuFixture(crypto,cpuFixture,18):url.searchParams.get('scenario')==='pilot-queue-page'?measurePilotPage(env.LAB_DB,gate.results[0].calls,true,true):url.searchParams.get('scenario')==='pilot-read-page'?measurePilotPage(env.LAB_DB,gate.results[0].calls,true):url.searchParams.get('scenario')==='pilot-page'?measurePilotPage(env.LAB_DB,gate.results[0].calls):url.searchParams.get('scenario')==='phase-batches'?measurePhaseBatches(env.LAB_DB,gate.results[0].calls):url.searchParams.get('scenario')==='round-trips'?measureRoundTrips(env.LAB_DB,gate.results[0].calls):url.searchParams.get('scenario')==='discovery'?measureDiscovery(env.LAB_DB,gate.results[0].calls):url.searchParams.get('scenario')==='incremental'?measureIncremental(env.LAB_DB):url.searchParams.get('scenario')==='multi'?measureMulti(env.LAB_DB):measure(env.LAB_DB))});
 }catch{return json({error:'measurement_failed'},500)}
},async queue(batch,env){return consumeCpuProbe(batch,env)}};
export {measure,measureMulti,measureIncremental,measureDiscovery,measureRoundTrips,measurePhaseBatches};
