'use strict';
// Deliberately disabled until the authenticated enrollment API exists.
// No subscription or permission prompts before explicit user interaction.
(async()=>{
 const status=document.getElementById('status');
 if(!isSecureContext||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
  status.textContent='Abre el laboratorio instalado desde la pantalla de inicio en un navegador compatible.';
  return;
 }
 try{
  await navigator.serviceWorker.register('/lab/sw.js',{scope:'/lab/'});
  status.textContent='Receptor preparado. El registro seguro aún no está habilitado.';
 }catch{status.textContent='No ha sido posible preparar el receptor.'}
})();
