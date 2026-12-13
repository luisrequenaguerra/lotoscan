# Registro de dispositivos Web Push — primera fase
13/12/2026: prueba real de staging confirmada por Luis mediante HTTP 200 en el panel HTTP de Cloudflare tras la corrección del POST vacío. El endpoint solo devuelve 200 si las seis condiciones de D1 son verdaderas. No se ha recibido ningún push.

registry.mjs implementa el contrato de registro/revocación con autenticación y cifrado inyectados, validación de suscripciones Apple HTTPS y adaptador D1 parametrizado. El primer ensayo se restringe a *.push.apple.com; los demás proveedores se incorporarán con pruebas independientes. La validación exige tamaños de claves y una importación criptográfica P-256 efectiva; el test actual simula esa importación, no acredita Web Crypto. Ninguna ruta HTTP invoca este módulo todavía. No guarda datos reales, no solicita permisos de notificación ni envía tráfico push.

Caducidad provisional de siete días en staging; en producción se definirá renovación y limpieza. El registro requiere un control de admisión autenticado; no se habilita alta pública. Pendiente: evitar altas duplicadas por endpoint, límites, caducidad/limpieza, adaptador de claves reales y pruebas D1, VAPID, cifrado Web Push, envío sin redirecciones y PWA de laboratorio con su propio service worker. Mantener el Worker sin rutas públicas y no modificar main. 

40 aserciones ejecutadas en el entorno JS de desarrollo con dependencias simuladas. El script de pruebas de staging incorpora el test de registro en el siguiente build. No se ha verificado ese build remoto.

Referencias: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers ; https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription .
