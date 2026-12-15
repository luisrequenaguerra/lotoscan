# Alojamiento estático de prueba (no desplegado)

Se prepara una versión separada de LotoScan utilizando Workers Static Assets sin script, cron, bases de datos, funciones ni credenciales. Solo la carpeta public se expondría. La configuración y el inventario permanecen fuera. El dominio del Worker es provisional; no se modifica GitHub Pages ni el endpoint nativo.

Generar desde un checkout limpio:

    python3 distribution/scripts/prepare_cloudflare_preview.py --output /ruta/nueva/preview

El artefacto de CI contiene la configuración de Wrangler, inventario y los archivos públicos. El nombre propuesto del Worker es lotoscan-web-preview; verificar que no coincide con un servicio existente antes de cualquier despliegue. No conectar esta rama a los Workers de sondeo o notificaciones. No se incluye comando automático de despliegue, ni token.

Antes de publicar:

- Verificar el proyecto estático separado y que las rutas / y /index.html funcionan, incluidos service worker y arranque offline en Safari. Probar también el acceso a todos los JSON desde otro origen sin cookies.
- Verificar que faltantes e internos devuelven 404, que se revalidan los JSON y que no se indexa la prueba. Noindex no es control de acceso.
- Revisar metadatos de los dos calendarios públicos antes de migrar comercialmente.
- Comparar las combinaciones y escrutinios con el origen antiguo en los diez juegos; probar cartera con boletos ficticios.
- Migración de cartera: exportar desde la PWA de github.io, importar en el nuevo origen y comprobar conteo/identidad. No borrar el origen anterior. El almacenamiento de navegador y la suscripción push están aislados por origen. Las notificaciones requieren su propia transición.
- Endpoint nativo: actualmente apunta a GitHub Pages; no cambiar hasta validar HTTPS, CORS y compatibilidad real en iOS/Android.
- Publicación inteligente: comparar contra la última versión realmente desplegada, no contra el último commit; reintentar fallos, impedir que una versión antigua desplace a una más reciente y preservar avisos personales. El auditor de PR #207 solo mide cambios, no autoriza saltos.
- Mantener la web anterior, las credenciales y los respaldos productivos durante toda la prueba.

Referencias: https://developers.cloudflare.com/workers/static-assets/ y https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/

## Compatibilidad con el service worker

Desactivar la normalización automática de HTML (`html_handling: none`) y reescribir exclusivamente `/` hacia `/index.html` con estado 200 mediante `_redirects`. Las dos rutas deben devolver el mismo HTML directamente, sin 307; las rutas desconocidas conservan 404. La prueba anterior reprodujo una respuesta redirigida en la caché que bloqueó la recarga tanto en Chromium como en WebKit. No se altera el service worker de producción ni el contenido de los archivos públicos.

## Primer despliegue de prueba

La ejecución 49631558326 certificó la migración local en Chromium y WebKit, incluyendo recarga sin redirecciones, importación idempotente y conservación de la cartera original. La ejecución 49631558308 validó el paquete. El Worker independiente lotoscan-web-preview se ha configurado desde el panel con rama de producción optimizacion/cloudflare-web-preview y compilaciones de otras ramas desactivadas. Este cambio documental activa la primera compilación de esa rama sin modificar el paquete validado. Verificar el resultado y la URL real en el panel antes de considerar superado el despliegue. No cambiar main, DNS ni los Workers operativos.
