import {config,enroll,launch,consume} from './compact-staging-pilot.mjs';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const text=(body,type)=>new Response(body,{headers:{...headers,'content-type':type}});
const page=`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="manifest" href="/manifest.json"><title>LotoScan · Piloto</title><style>body{background:#f8f6ee;color:#30352b;font:17px system-ui;max-width:480px;margin:32px auto;padding:16px}button,input{font:inherit;padding:12px;width:100%;box-sizing:border-box;margin:6px 0}button{background:#65734d;color:white;border:0;border-radius:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>LotoScan · Piloto</h1><p>Prueba independiente. Cinco boletos ficticios, un único aviso. No afecta a tus boletos personales.</p><p>En Safari, añade esta página a la pantalla de inicio y ábrela desde el icono.</p><input id="token" type="password" autocomplete="off" placeholder="Clave privada del piloto"><button id="enroll">Activar avisos del piloto</button><button id="send">Enviar una sola prueba (20 segundos)</button><button id="status">Consultar estado</button><pre id="result" aria-live="polite"></pre><script src="/pilot.js"></script></html>`;
const script=`const el=id=>document.getElementById(id);let busy=false;
async function request(path,data){const token=el('token').value.trim();const r=await fetch(path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data??{})});const j=await r.json();if(!r.ok)throw Error(j.error||'Solicitud rechazada');return j}
async function run(fn){if(busy)return;busy=true;try{el('result').textContent=JSON.stringify(await fn(),null,2)}catch(e){el('result').textContent=e.message}finally{busy=false}}
el('enroll').onclick=()=>run(async()=>{if(!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)throw Error('Abre el icono instalado de la pantalla de inicio');const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Permiso no concedido');const cfg=await request('/config');const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();if(!sub){const k=Uint8Array.from(atob(cfg.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:k})}return request('/enroll',sub.toJSON())});
el('send').onclick=()=>run(async()=>{const r=await request('/send');return {...r,info:'Cierra el piloto ahora. Recibirás un aviso de prueba si Apple lo entrega.'}});
el('status').onclick=()=>run(()=>request('/status'));
if(new URL(location.href).searchParams.has('received'))el('result').textContent='Has abierto la notificación de prueba.';`;
const sw=`self.addEventListener('push',e=>{let p;try{p=e.data.json()}catch{return}if(!['lotoscan-personal-v1','lotoscan-personal-v2'].includes(p.type))return;e.waitUntil(self.registration.showNotification('LotoScan · Prueba',{body:'Cinco boletos ficticios comprobados.',data:{url:'/\u003freceived=1'}}))});self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/?received=1'))});`;
function equal(a,b){if(typeof a!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(request.method==='GET'){
  if(url.pathname==='/')return text(page,'text/html; charset=utf-8');
  if(url.pathname==='/pilot.js')return text(script,'text/javascript; charset=utf-8');
  if(url.pathname==='/sw.js')return text(sw,'text/javascript; charset=utf-8');
  if(url.pathname==='/manifest.json')return json({id:'/',name:'LotoScan Piloto',short_name:'LotoScan Piloto',start_url:'/',scope:'/',display:'standalone',background_color:'#f8f6ee',theme_color:'#65734d'});
 }
 if(request.method!=='POST'||!['/config','/enroll','/send','/status'].includes(url.pathname))return json({error:'not_found'},404);
 if(request.headers.get('origin')!==url.origin||!/^[a-f0-9]{64}$/.test(env.PILOT_TOKEN??'')||!equal(request.headers.get('authorization'),'Bearer '+env.PILOT_TOKEN))return json({error:'unauthorized'},401);
 try{
  if(url.pathname==='/enroll'){
   const raw=await request.text();if(raw.length>4096)return json({error:'invalid_subscription'},400);
   return json(await enroll(env,JSON.parse(raw)));
  }
  if(url.pathname==='/send')return json(await launch(env),202);
  const c=await config(env);return json(url.pathname==='/config'?{publicKey:c.vapid.publicKey,state:c.g.state}:{state:c.g.state});
 }catch{return json({error:'pilot_unavailable_or_already_used'},409)}
},async queue(batch,env){return consume(batch,env)}};
