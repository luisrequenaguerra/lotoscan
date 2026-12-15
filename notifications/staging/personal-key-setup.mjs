// Temporary static setup page. Secrets are created only in the browser.
// No storage, forms, telemetry, database access or server-side key generation.
const pagePath='/personal-key-setup',scriptPath=pagePath+'/local.js';
const html=`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>LotoScan · Claves privadas</title><style>body{font:17px system-ui,sans-serif;max-width:36rem;margin:2rem auto;padding:0 1rem;color:#253021;background:#faf9f4}h1{font-size:1.55rem}button{font:inherit;padding:.75rem 1rem;border:1px solid #59634a;border-radius:8px;background:#fff;color:#253021;margin:.4rem 0}textarea{width:100%;box-sizing:border-box;font:14px monospace;min-height:4rem;border:1px solid #999;border-radius:6px;padding:.5rem}label{display:block;font-weight:600;margin-top:1.4rem;overflow-wrap:anywhere}p{line-height:1.5}button:disabled{opacity:.45}</style><h1>Claves privadas de LotoScan</h1><p>Se generan en este dispositivo. No se envían a ningún servidor. Conserva esta pestaña abierta hasta guardar ambas claves como secretos de Cloudflare.</p><button id="generate">Generar las dos claves</button><label for="endpoint">ENDPOINT_ENCRYPTION_KEY</label><textarea id="endpoint" readonly autocomplete="off" spellcheck="false"></textarea><button id="copyEndpoint" disabled>Copiar primera clave</button><label for="vapid">PERSONAL_VAPID_JWK</label><textarea id="vapid" readonly autocomplete="off" spellcheck="false"></textarea><button id="copyVapid" disabled>Copiar segunda clave</button><p id="status" role="status">No se han generado claves.</p><p>No compartas capturas ni pegues los valores en el chat. Al terminar, cierra la pestaña.</p><script src="/personal-key-setup/local.js" defer></script></html>`;
const script=`'use strict';
const byId=id=>document.getElementById(id);
const generate=byId('generate'),endpoint=byId('endpoint'),vapid=byId('vapid'),status=byId('status'),copyEndpoint=byId('copyEndpoint'),copyVapid=byId('copyVapid');
generate.addEventListener('click',async()=>{
 generate.disabled=true;
 try{
  const c=globalThis.crypto;
  if(!globalThis.isSecureContext||!c?.subtle)throw Error('Web Crypto unavailable');
  const bytes=c.getRandomValues(new Uint8Array(32));
  const pair=await c.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const jwk=await c.subtle.exportKey('jwk',pair.privateKey);
  const a=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const b=JSON.stringify({kty:jwk.kty,crv:jwk.crv,x:jwk.x,y:jwk.y,d:jwk.d});
  endpoint.value=a;vapid.value=b;bytes.fill(0);
  copyEndpoint.disabled=false;copyVapid.disabled=false;status.textContent='Claves preparadas. Copia una cada vez.';
 }catch{endpoint.value='';vapid.value='';generate.disabled=false;status.textContent='No se pudieron generar las claves. Abre esta página en Safari.'}
});
function copy(button,field){
 button.addEventListener('click',async()=>{
  if(!field.value)return;
  try{await navigator.clipboard.writeText(field.value);status.textContent='Copiada. Pégala en el secreto correspondiente de Cloudflare.'}
  catch{field.focus();field.select();field.setSelectionRange(0,field.value.length);status.textContent='Selecciona Copiar en el menú del dispositivo.'}
 });
}
copy(copyEndpoint,endpoint);copy(copyVapid,vapid);
`;
function personalKeySetup(request,env){
 const url=new URL(request.url),path=url.pathname===pagePath+'/'?pagePath:url.pathname;
 // Shared links may append tracking parameters. Static responses ignore them entirely.
 if(![pagePath,scriptPath].includes(path)||request.method!=='GET'||env?.LOTOSCAN_ENV!=='notifications-staging-v1'||env.PERSONAL_KEY_SETUP_PAGE!=='1'||env.PERSONAL_PILOT_ENABLED!=='0'||env.PERSONAL_DELIVERY_ENABLED!=='0')return null;
 return new Response(path===pagePath?html:script,{headers:{
  'Content-Type':path===pagePath?'text/html; charset=utf-8':'application/javascript; charset=utf-8',
  'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'
 }});
}
export {personalKeySetup};
