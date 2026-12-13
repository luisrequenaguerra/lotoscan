# Prueba integrada de registro en staging — 13/12/2026

El usuario confirmó la primera prueba D1 por HTTP 200 tras el cambio 465b1ea. Nueva ruta interna POST /internal/registry-smoke, protegida por el mismo STAGING_SECRET, sin parámetros ni cuerpo. No expone alta pública ni permite recibir una suscripción externa. No envía notificaciones ni consulta SELAE.

La prueba utiliza los módulos existentes de autenticación y cifrado, Web Crypto real (ECDH P-256 para generar una clave de suscripción sintética y verificar su importación, AES-256-GCM y credenciales aleatorias), y el adaptador D1 de registro/revocación. Registra dos instalaciones ficticias con caducidad de 10 minutos, comprueba los ocho indicadores y limpia sus filas mediante IDs y hashes específicos. La clave de cifrado es efímera y solo se usa con datos ficticios. La prueba no acredita todavía la custodia/rotación de claves permanentes ni protección frente a concurrencia. Una interrupción abrupta podría dejar una fila ficticia caducada; no se deben utilizar datos reales.

Se ejecutaron 49 aserciones del núcleo HTTP en el entorno JS de desarrollo. Se añade al build de Cloudflare el arnés registry-smoke.test.mjs, que usa Web Crypto y SQLite real, repite el flujo y comprueba la limpieza y el marcador. En el momento del commit no se ha ejecutado ese arnés ni la nueva ruta remota. Se requiere confirmación del build y una petición autenticada desde el editor HTTP de Cloudflare.

Siguiente: preparar laboratorio PWA con origen aislado, VAPID y transporte Web Push compatible con RFC 8291/8292, prueba con un dispositivo autorizado, persistencia de suscripciones y deduplicación, y conexión a resultados validados. Sin cambios en producción ni facturación.
