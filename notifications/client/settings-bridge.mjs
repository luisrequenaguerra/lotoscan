// Production PWA only. The caller must explicitly enable the rollout after
// the independent server and real published checkpoint have been verified.
import {createPushEnrollment} from './push-enrollment.mjs';
import {createNotificationTransport} from './transport.mjs';
import {createWalletNotifications} from './wallet-notifications.mjs';
const APP_SCOPES=Object.freeze(['https://luisrequenaguerra.github.io/lotoscan/','https://lotoscan-web-preview.luis-requena-guerra.workers.dev/']);
const API_ORIGIN='https://lotoscan-notifications-production.luis-requena-guerra.workers.dev';
const closed='Las notificaciones todavía no están disponibles.';
function bindSettings({enrollment,button,status,cancel,testButton,testStatus,askInvite,online=()=>true,visible=()=>true,now=()=>Date.now()}){
 let running=false,queued=true,lastSync=-Infinity,detail='';
 function render(){
  const s=enrollment.view();
  const active=s.state==='enabled';
  button.setAttribute('aria-checked',String(active));
  button.disabled=running||s.busy||!online()||s.state==='unavailable';
  cancel.hidden=s.state!=='enrollment_pending';
  cancel.disabled=running||s.busy;
  if(testButton){testButton.hidden=!active;testButton.disabled=running||s.busy||!online()||!active;testStatus.hidden=!active;}
  const labels={unavailable:closed,disabled:'Acceso inicial mediante invitación privada.',revoked:'Desactivadas. Necesitas una nueva invitación.',revoking:'Baja pendiente de confirmar. Pulsa para reintentar.',enabled:'Activadas.',enrollment_pending:'Activación pendiente. Pulsa para continuar.'};
  status.textContent=running?'Procesando…':!online()?'Sin conexión. Los cambios pendientes se reintentarán al conectar.':detail||(s.ready?'Pulsa el interruptor para permitir las notificaciones.':labels[s.state]||closed);
 }
 async function sync(force=false){
  if(running){queued=true;return;}
  if(!online()||!visible()||enrollment.view().state!=='enabled'||(!force&&((!queued&&!enrollment.view().renewalDue)||now()-lastSync<30000))){render();return;}
  running=true;queued=false;lastSync=now();render();
  try{
   const r=await enrollment.reconcile();
   queued=queued||r.state==='interrupted'||r.pending>0;
   detail=r.state==='needs_reenrollment'?'La suscripción ya no es válida. Desactiva y vuelve a activar las notificaciones.':r.state==='needs_subscription'?'Permiso de notificaciones no disponible. Desactiva y vuelve a activar.':r.state==='capacity'?'Se ha alcanzado el límite de boletos de la fase inicial.':r.state==='interrupted'||r.pending>0?'Activadas. Sincronización pendiente.':r.needsAttention>0||r.unsupported>0?'Activadas. Algunos boletos requieren revisión.':'';
  }catch{queued=true;detail='Sincronización pendiente.'}
  finally{running=false;render();}
 }
 async function toggle(){
  if(running||!online())return;
  const s=enrollment.view();if(s.state==='unavailable')return;
  running=true;detail='';render();
  let activateSync=false;
  try{
   let r;
   // Call activate synchronously during this click, before any await. The
   // permission gesture is required on installed iOS web apps.
   if(s.state==='enabled'||s.state==='revoking')r=await enrollment.deactivate();
   else if(s.ready)r=await enrollment.activate();
   else if(s.state==='enrollment_pending'){
    r=await enrollment.recover();
    if(r.state==='needs_permission')r=await enrollment.prepareStored();
   }else{
    const code=askInvite();
    if(code===null)return;
    if(!/^[a-f0-9]{32}$/.test(code.trim())){detail='Código de activación no válido.';return;}
    r=await enrollment.prepare(code.trim());
   }
   if(r.state==='enabled'){activateSync=true;queued=true;}
   else if(r.state==='ready')detail='Pulsa el interruptor para permitir las notificaciones.';
   else if(r.state==='enrollment_pending')detail='Activación sin confirmar. Revisa los permisos y vuelve a pulsar.';
   else if(r.state==='unavailable'||r.state==='subscription_exists')detail='No se ha podido preparar la activación. Comprueba que la invitación sea válida y no haya caducado.';
   else if(r.state==='recover')detail='Pulsa para recuperar el registro.';
  }catch{detail='No se ha podido completar la operación.'}
  finally{running=false;render();}
  if(activateSync)void sync(true);
 }
 async function cancelPending(){
  if(running||enrollment.view().state!=='enrollment_pending')return;
  running=true;detail='';render();
  try{await enrollment.deactivate()}catch{detail='Baja pendiente de confirmar.'}finally{running=false;render()}
 }
 async function test(){
  if(running||!online()||enrollment.view().state!=='enabled'||!testButton)return;
  running=true;testStatus.textContent='Enviando prueba…';render();
  try{
   const r=await enrollment.testPush();
   const labels={accepted:'Envío aceptado por el servicio push. Comprueba si aparece el aviso.',limited:'Límite de pruebas: una por minuto y tres al día.',subscription_changed:'La suscripción del teléfono no coincide con la del servidor.',needs_subscription:'No hay suscripción push en este teléfono.',unauthorized:'Registro no autorizado o caducado.',invalid_endpoint:'El servicio push rechaza la suscripción.',configuration:'El servicio push rechaza la configuración.',unknown:'No se ha podido confirmar el envío.',unavailable:'Prueba no disponible.',transient:'El servicio push solicita reintentar más tarde.',permanent:'El servicio push ha rechazado el envío.',not_authorized:'Registro cambiado antes del envío.'};
   testStatus.textContent=(labels[r.state]||labels.unknown)+(r.device?' Dispositivo: '+r.device+'.':'')+(Number.isInteger(r.status)?' HTTP '+r.status+'.':'');
  }catch{testStatus.textContent='No se ha podido confirmar el envío.'}finally{running=false;render();if(queued)void sync(false)}
 }
 button.onclick=()=>void toggle();cancel.onclick=()=>void cancelPending();
 if(testButton)testButton.onclick=()=>void test();
 render();
 return Object.freeze({
  toggle,cancelPending,render,test,
  changed(){queued=true;void sync(true);},
  refresh(){void sync(false);},
  resumed(){queued=true;void sync(false);}
 });
}
function mountProductionSettings({rollout,registration,scope,storage,wallet,makeEngine,button,status,document,window,navigator}){
 if(rollout!==true||!APP_SCOPES.includes(scope)||registration?.scope!==scope||!registration.active||registration.active.state!=='activated'||!registration.pushManager||document.documentElement.dataset.lotoscanNative==='true'||!(navigator.standalone===true||window.matchMedia?.('(display-mode: standalone)').matches))return null;
 const current=()=>navigator.serviceWorker.controller?.scriptURL===new URL('sw.js',scope).href;
 if(!current())return null;
 const transportFor=credentials=>createNotificationTransport({apiOrigin:API_ORIGIN,owner:()=>credentials});
 const makeWallet=opts=>{
  let fresh=makeEngine();
  const engine=Object.fromEntries(['validate','check','dates'].map(k=>[k,(...args)=>fresh[k](...args)]));
  const adapter=createWalletNotifications({...opts,storage,engine,readWallet:()=>wallet.read(storage).wallet});
  return {activate:r=>adapter.activate(r),reconcile:()=>{fresh=makeEngine();return adapter.reconcile()}};
 };
 // Ask the actually controlling worker, not merely the loaded JS version.
 const supportsTargets=async()=>{
  const worker=navigator.serviceWorker.controller;
  if(!current()||!worker||registration.active!==worker||worker.state!=='activated'||typeof MessageChannel!=='function')return false;
  return new Promise(resolve=>{
   const channel=new MessageChannel();
   let done=false;
   const finish=ok=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(ok)};
   const timer=setTimeout(()=>finish(false),1200);
   channel.port1.onmessage=e=>finish(e.data?.targetedVersion===2&&navigator.serviceWorker.controller===worker&&registration.active===worker&&worker.state==='activated');
   try{worker.postMessage({type:'LOTOSCAN_QUERY_NOTIFICATION_CAPABILITY'},[channel.port2]);}catch{finish(false)}
  });
 };
 const enrollment=createPushEnrollment({storage,registration,expectedScope:scope,transportFor,makeWallet,available:current,supportsTargets});
 const cancel=document.createElement('button');cancel.type='button';cancel.className='textbtn';cancel.textContent='Cancelar activación';cancel.hidden=true;
 const testButton=document.createElement('button');testButton.type='button';testButton.className='textbtn';testButton.textContent='Enviar notificación de prueba';testButton.hidden=true;
 const testStatus=document.createElement('p');testStatus.setAttribute?.('role','status');testStatus.hidden=true;status.after(cancel,testButton,testStatus);
 const bridge=bindSettings({enrollment,button,status,cancel,testButton,testStatus,askInvite:()=>window.prompt('Introduce el código de activación de LotoScan.'),online:()=>navigator.onLine!==false,visible:()=>document.visibilityState==='visible'});
 bridge.refresh();
 return bridge;
}
export {bindSettings,mountProductionSettings};
