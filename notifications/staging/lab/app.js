'use strict';
(async()=>{
 const $=id=>document.getElementById(id),status=$('status'),prepare=$('prepare'),activate=$('activate'),remove=$('remove'),input=$('invite');
 const say=s=>{status.textContent=s};
 if(!isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){say('Añade el laboratorio a la pantalla de inicio y ábrelo desde su icono.');return}
 if(!matchMedia('(display-mode: standalone)').matches&&!navigator.standalone){say('Instala el laboratorio en la pantalla de inicio antes de continuar.');return}
 let reg,invite,key,busy=false;
 async function api(path,body){const r=await fetch('/lab/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error'});const d=await r.json();if(!r.ok||!d.ok)throw Error('request rejected');return d}
 async function receiverVersion(){return new Promise(resolve=>{const channel=new MessageChannel();const timer=setTimeout(()=>{channel.port1.close();resolve(false)},1500);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data==='grouped-v1')};reg.active?.postMessage('lab-version',[channel.port2]);})}
 try{await navigator.serviceWorker.register('/lab/sw.js',{scope:'/lab/',updateViaCache:'none'});reg=await navigator.serviceWorker.ready;remove.disabled=false;await reg.update();if(!await receiverVersion()){say('Actualizando receptor. Cierra y vuelve a abrir el laboratorio.');return}prepare.disabled=false;say('Receptor agrupado preparado. Introduce el código privado de invitación.')}catch{say('No se pudo preparar el receptor.');return}
 prepare.onclick=async()=>{if(busy)return;busy=true;prepare.disabled=true;activate.disabled=true;
  try{const code=input.value.trim();if(!/^[a-f0-9]{32}$/.test(code))throw Error();const d=await api('config',{invite:code});const b=d.publicKey.replace(/-/g,'+').replace(/_/g,'/');key=Uint8Array.from(atob(b),c=>c.charCodeAt(0));if(key.length!==65||key[0]!==4)throw Error();invite=code;input.value='';input.disabled=true;activate.disabled=false;say('Invitación válida. Pulsa Activar notificaciones.')}
  catch{say('Invitación no válida o caducada.');prepare.disabled=false}finally{busy=false}};
 activate.onclick=async()=>{if(busy||!invite||!key)return;busy=true;activate.disabled=true;remove.disabled=true;
  try{
   // subscribe called directly in the user gesture, without awaiting another action.
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   await api('enroll',{invite,subscription:sub.toJSON()});
   invite=null;key=null;say('Dispositivo registrado. Cierra el laboratorio. El aviso se enviará desde Cloudflare.');
  }catch{say('No se pudo confirmar el registro. Si ya existía una suscripción, desactívala y prepara otra invitación.');invite=null;key=null}
  finally{busy=false;remove.disabled=false}};
 remove.onclick=async()=>{if(busy)return;busy=true;remove.disabled=true;try{const sub=await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe();say('Receptor desactivado. Limpia la prueba en Cloudflare antes de repetir.');activate.disabled=true;input.disabled=false;prepare.disabled=false;invite=null;key=null}catch{say('No se pudo desactivar.')}finally{busy=false;remove.disabled=false}};
})();
