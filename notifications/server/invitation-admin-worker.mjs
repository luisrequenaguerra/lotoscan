import {createInvitationAdmin} from './invitation-admin.mjs';
const enc=new TextEncoder();
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
const response=(body,status=200,type='application/json')=>new Response(body,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8'}});
const json=(value,status=200)=>response(JSON.stringify(value),status);
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const page='<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LotoScan · Invitaciones</title><link rel="stylesheet" href="/style.css"><main><h1>LotoScan</h1><h2>Invitaciones privadas</h2><form id="login"><label>Clave administrativa <input id="key" type="password" autocomplete="current-password" required></label><button>Acceder</button></form><section id="panel" hidden><p id="status"></p><label>Validez <select id="hours"><option value="1">1 hora</option><option value="6" selected>6 horas</option><option value="24">24 horas</option></select></label><button id="generate">Generar invitación</button><output id="code"></output><button id="copy" hidden>Copiar código</button><h3>Pendientes</h3><div id="pending"></div><button id="logout">Cerrar sesión</button></section><p id="message" role="status"></p></main><script src="/app.js" defer></script></html>';
const css='body{font:16px system-ui;background:#f7f5ed;color:#343c29;margin:0}main{max-width:480px;margin:auto;padding:28px}button,input,select{font:inherit;padding:12px;border:1px solid #747c63;border-radius:8px;margin:6px 0;max-width:100%;box-sizing:border-box}button{background:#465039;color:white;cursor:pointer}label,output{display:block}output{overflow-wrap:anywhere;font-family:monospace}#pending div{border-bottom:1px solid #ccc;padding:8px 0}[hidden]{display:none!important}';
const js=`const el=id=>document.getElementById(id);let key='';
async function call(action,data={}){const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:JSON.stringify({action,...data}),cache:'no-store'});if(!r.ok)throw Error(r.status===401?'Clave incorrecta':'Operación no disponible');return r.json()}
async function refresh(){const r=await call('status');el('status').textContent=r.devices+' / '+r.maxDevices+' dispositivos · '+r.pending+' pendientes · '+r.used+' usadas · '+r.expired+' caducadas · '+r.available+' plazas libres';el('pending').replaceChildren();for(const p of r.invitations){const row=document.createElement('div'),b=document.createElement('button');row.textContent='Caduca: '+new Date(p.expiresAt*1000).toLocaleString('es-ES')+' ';b.textContent='Revocar';b.onclick=()=>run(async()=>{if(confirm('¿Revocar esta invitación?')){await call('cancel',{id:p.id});await refresh()}});row.append(b);el('pending').append(row)}}
async function run(fn){el('message').textContent='';try{await fn()}catch(e){el('message').textContent=e.message}}
el('login').onsubmit=e=>{e.preventDefault();run(async()=>{key=el('key').value;el('key').value='';try{await refresh()}catch(e){key='';throw e}el('login').hidden=true;el('panel').hidden=false})};
el('generate').onclick=()=>run(async()=>{el('generate').disabled=true;try{el('code').textContent='';el('copy').hidden=true;const r=await call('issue',{hours:Number(el('hours').value)});if(r.state!=='invited')throw Error('No hay plazas disponibles');el('code').textContent=r.code;el('copy').hidden=false;await refresh()}finally{el('generate').disabled=false}});
el('copy').onclick=()=>run(async()=>{await navigator.clipboard.writeText(el('code').textContent);el('message').textContent='Código copiado'});
el('logout').onclick=()=>location.reload();`;
export function createAdminWorker({webcrypto=crypto}={}){
 return {async fetch(request,env){
  try{
   const u=new URL(request.url),secret=env.ADMIN_ACCESS_KEY;
   if(env.ADMIN_ENABLED!=='1'||env.ADMIN_ORIGIN!==u.origin||u.protocol!=='https:'||u.search||typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))return json({state:'not_found'},404);
   if(request.method==='GET'){if(u.pathname==='/')return response(page,200,'text/html');if(u.pathname==='/style.css')return response(css,200,'text/css');if(u.pathname==='/app.js')return response(js,200,'application/javascript');return json({state:'not_found'},404)}
   if(request.method!=='POST'||u.pathname!=='/api'||request.headers.get('Origin')!==u.origin||request.headers.get('Content-Type')!=='application/json')return json({state:'not_found'},404);
   const auth=request.headers.get('Authorization')||'';
   if(!/^Bearer [a-f0-9]{64}$/.test(auth))return json({state:'unauthorized'},401);
   const a=await webcrypto.subtle.digest('SHA-256',enc.encode(auth.slice(7))),b=await webcrypto.subtle.digest('SHA-256',enc.encode(secret));
   let diff=0;for(let i=0;i<32;i++)diff|=new Uint8Array(a)[i]^new Uint8Array(b)[i];if(diff)return json({state:'unauthorized'},401);
   const reader=request.body?.getReader();if(!reader)return json({state:'invalid'},400);let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1024){await reader.cancel();return json({state:'invalid'},413)}parts.push(value)}const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length}const data=JSON.parse(new TextDecoder().decode(bytes));
   const admin=createInvitationAdmin({db:env.NOTIFICATIONS_DB,maxDevices:Number(env.NOTIFICATIONS_MAX_DEVICES??'10'),webcrypto});
   if(data.action==='status')return json({...await admin.status(),invitations:await admin.pending()});
   if(data.action==='issue'&&[1,6,24].includes(data.hours))return json(await admin.issue(data.hours));
   if(data.action==='cancel'&&typeof data.id==='string'&&/^[a-f0-9]{64}$/.test(data.id))return json(await admin.cancel(data.id));
   return json({state:'invalid'},400);
  }catch{return json({state:'unavailable'},503)}
 }};
}
export default createAdminWorker();
