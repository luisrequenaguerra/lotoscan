// Dedicated, manually invoked synthetic D1 metering. No push, no fetch,
// no production binding, no cron. A secret and a 20-run DB guard are required.
import {createCompactDrawStore} from './compact-draw-store.mjs';
import {createGroupReserve} from './compact-group-reserve.mjs';
import {createMixedReserve} from './compact-mixed-reserve.mjs';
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
 return {totals,adapter:{prepare(s){return {bind:(...args)=>({
  all:async()=>record(await db.prepare(s).bind(...args).all()),
  first:async()=>record(await db.prepare(s).bind(...args).all()).results[0]??null
 })}}}};
}
const delta=(before,after)=>Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-before[k]]));
async function measure(db){
 const {adapter,totals}=meter(db),q=(s,...a)=>adapter.prepare(s).bind(...a),clock=Math.floor(Date.now()/1000),nowSeconds=()=>clock;
 const store=createCompactDrawStore(adapter),normal=createGroupReserve({db:adapter,nowSeconds}),mixed=createMixedReserve({db:adapter,nowSeconds});
 const id=()=>crypto.randomUUID().replaceAll('-',''),a=id(),b=id(),bono='BONO:2026-11-21',first='LAPR:2026-11-19',last='LAPR:2026-11-21',ticketId='receipt:synthetic-pass';
 for(const key of [bono,first,last])await store.publish(key,1,true);
 for(const owner of [a,b]){
  await q('INSERT INTO lab_installations VALUES(?,?,?,1,?,1)',owner,'0'.repeat(64),'synthetic-endpoint',clock+86400).all();
  if(!await store.register(bono,owner,1,'synthetic-ordinary'))throw Error('seed');
 }
 const keys=[first,last].map(k=>k.replace(':',':date:'));
 await q("INSERT INTO lab_pass(owner,ticket_id,revision,dependencies,cipher,state) VALUES(?,?,1,?,?,'pending')",b,ticketId,JSON.stringify(keys),'synthetic-pass').all();
 const registration={...totals};
 let before={...totals};
 const rows=[{draw:bono,revision:1,epoch:1,cipher:'synthetic-ordinary'}];
 const ordinary=await normal.reserve(a,rows,id());
 if(!ordinary||!await normal.authorized(ordinary)||await normal.settle(ordinary,'accepted')!=='sent')throw Error('ordinary reservation');
 const ordinaryDelivery=delta(before,totals);before={...totals};
 const job=await mixed.reserve(b,rows,[{ticketId,revision:1,cipher:'synthetic-pass',evidence:keys.map(key=>({key,epoch:1}))}],id());
 if(!job||!await mixed.authorized(job)||await mixed.settle(job,'accepted')!=='sent')throw Error('mixed reservation');
 const mixedDelivery=delta(before,totals);
 return {registration,ordinaryDelivery,mixedDelivery,total:{...totals},note:'Synthetic prechecked rows; no checker, Web Push, queue or CPU measurement. Includes D1 query metadata.'};
}
// Browser-only key generation. No secret is embedded or stored.
const PANEL_HTML="<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>LotoScan · Laboratorio D1</title>\n<style nonce=\"NONCE_PLACEHOLDER\">*{box-sizing:border-box}body{font:16px system-ui;background:#f8f6ef;color:#303326;max-width:620px;margin:32px auto;padding:0 20px}button,input{font:inherit;width:100%;padding:12px;border:1px solid #939980;border-radius:8px;margin:8px 0}button{background:#626e45;color:white}button:disabled{opacity:.5}input{background:white}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:12px;border-radius:8px}</style>\n<h1>Laboratorio D1</h1><p>Solo datos ficticios. Máximo 20 mediciones. No se envían notificaciones.</p>\n<h2>1. Clave de seguridad</h2><p>Genera una clave y cópiala como secreto LAB_TOKEN del Worker de laboratorio. No la compartas.</p>\n<button id=\"generate\" type=\"button\">Generar clave segura</button>\n<label for=\"key\">Clave (64 caracteres hexadecimales)</label><input id=\"key\" type=\"password\" autocomplete=\"off\" autocapitalize=\"off\" spellcheck=\"false\">\n<button id=\"copy\" type=\"button\">Copiar clave</button><small id=\"status\" role=\"status\"></small>\n<h2>2. Medir</h2><p>Una vez guardado el secreto en Cloudflare, introduce la misma clave si la página se ha cerrado.</p><button id=\"run\" type=\"button\">Ejecutar medición</button><pre id=\"result\" aria-live=\"polite\">Sin mediciones.</pre>\n<script nonce=\"NONCE_PLACEHOLDER\">const key=document.getElementById('key'),status=document.getElementById('status'),run=document.getElementById('run'),result=document.getElementById('result');document.getElementById('generate').onclick=()=>{key.value=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');status.textContent='Clave generada en este navegador.'};document.getElementById('copy').onclick=async()=>{if(!/^[a-f0-9]{64}$/.test(key.value)){status.textContent='Genera o introduce la clave primero.';return}try{await navigator.clipboard.writeText(key.value);status.textContent='Clave copiada.'}catch{key.type='text';key.select();status.textContent='Copia la clave manualmente y no la compartas.'}};run.onclick=async()=>{if(!/^[a-f0-9]{64}$/.test(key.value)){result.textContent='Introduce una clave válida.';return}run.disabled=true;result.textContent='Ejecutando…';try{const r=await fetch('/measure',{method:'POST',headers:{Authorization:'Bearer '+key.value},cache:'no-store',credentials:'omit',redirect:'error'});const body=await r.json();result.textContent='HTTP '+r.status+'\\n'+JSON.stringify(body,null,2)}catch{result.textContent='Error de conexión.'}finally{run.disabled=false}};</script></html>";
function panel(){
 const nonce=crypto.randomUUID().replaceAll('-','');
 return new Response(PANEL_HTML.replaceAll('NONCE_PLACEHOLDER',nonce),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
}

export default {async fetch(request,env){
 const url=new URL(request.url);
 if(request.method==='GET'&&url.pathname==='/')return panel();
 if(request.method!=='POST'||url.pathname!=='/measure')return json({error:'not_found'},404);
 if(!/^[a-f0-9]{64}$/.test(env.LAB_TOKEN??'')||!equal(request.headers.get('authorization'),'Bearer '+env.LAB_TOKEN))return json({error:'unauthorized'},401);
 if(!env.LAB_DB)return json({error:'binding_missing'},503);
 try{
  // Atomic run cap: no unlimited external usage. Dedicated guard must exist.
  const gate=await env.LAB_DB.prepare("UPDATE lab_meter_guard SET calls=calls+1 WHERE id=1 AND environment='synthetic-meter-v1' AND calls<20 RETURNING calls").all();
  if(!gate.success||gate.results.length!==1)return json({error:'guard_or_cap'},409);
  return json({run:gate.results[0].calls,measurement:await measure(env.LAB_DB)});
 }catch{return json({error:'measurement_failed'},500)}
}};
export {measure};
