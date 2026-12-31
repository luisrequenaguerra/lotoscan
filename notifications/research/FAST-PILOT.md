# Piloto de latencia — uso exclusivo del laboratorio existente

Rama `despliegue/latencia-pilot`, Worker `lotoscan-compact-pilot`, D1 `lotoscan-compact-pilot-db` (cb904d74-4832-4439-b32b-5506a0dfd385) y cola `lotoscan-compact-pilot`. No contiene los secretos de producción ni rutas administrativas reales. No se conecta a SELAE, GitHub Pages o V2: los artefactos acreditados del ensayo están fijados localmente.

## Preparación
1. Verificar que la prueba anterior terminó: su guard está empty/sent/failed y no conserva ciphertext de endpoint. El nuevo código no puede enrolar si no cumple. No resetear el guard antiguo.
2. Mantener `PILOT_ENABLED=0`. Cambiar exclusivamente la rama de Builds del Worker de laboratorio, mantener root `notifications/research` y deploy command `bash pilot-deploy.sh`. El script valida rama, nombre y UUID. Las migraciones anteriores se conservan; las nuevas son copias exactas del esquema integrado, sólo para este D1 dedicado.
3. Verificar CI verde y despliegue. Mantener secretos del piloto existentes; no copiarlos a GitHub/chat. Añadir `FAST_PILOT_ENABLED=1` sólo al Worker de laboratorio, tras verificar la configuración. No activar producción ni contratar un plan por esta vía.

## Prueba real
Abrir el icono del piloto (actualizar la PWA), introducir su token privado, activar notificaciones y pulsar Iniciar publicación ficticia. La demora inicial de 10 s sólo permite cerrar la app; el reloj de latencia empieza al publicar el resultado sintético. Se registran 4 instalaciones x 5 boletos, tres destinatarios simulados y uno consentido Apple. Un único intento real como máximo, TTL 300 s, agrupación 15 s, cuatro carriles. Uno de los tres destinatarios ficticios recibe un 429 controlado y se recupera mediante la cola tras al menos 60 s sin detener el carril del iPhone.

`publishedMs` y `acceptedMs` son relojes de servidor. `acceptanceLatencyMs` mide desde publicación simulada hasta aceptación del proveedor, no recepción física. Al tocar el aviso se muestra la hora del evento push en el reloj del teléfono, que puede tener desfase. `completedMs` incluye el reintento deliberado. Esperado: done, attempts=1, simulated=3, injected429=1. Al terminar se borra el ciphertext del endpoint real. Si falla, usar Cancelar y borrar suscripción y verificar estado antes de deshabilitar FAST_PILOT_ENABLED. El piloto es de una sola ejecución; no resetear para repetir.

La prueba local del commit eafb7c6 pasó: tiempo simulado 15 s a aceptación, 75 s a cierre, un intento real sustituido por transporte mock, tres simulados y recuperación 429. No es una medición de Cloudflare ni del iPhone. Se requiere operación manual del panel para desplegar; no hay conector Cloudflare en este chat. Si la cuenta está en Free, no se puede certificar el perfil Paid real hasta que el operador confirme que lo ha contratado.
