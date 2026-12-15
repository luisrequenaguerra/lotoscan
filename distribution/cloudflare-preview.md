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

## Publicación selectiva con Workers Builds

Usar las rutas de vigilancia de compilación de Cloudflare, sin introducir cron, secretos adicionales ni nuevos mecanismos de escritura en main. El contrato de rutas está en distribution/scripts/cloudflare_watch_paths.py. El filtro cubre todos los archivos del paquete actual, futuros resultados LN y los scripts que generan el paquete. No publicar por cambios exclusivos de control HTTP, intentos, históricos internos o notificaciones. Cloudflare puede compilar excepcionalmente ante pushes vacíos o masivos; las rutas no son una garantía de deduplicación por contenido ni de recuperación de despliegues fallidos.

En el Worker separado, configurar las inclusiones que imprime el script, sustituir el comodín global *, y dejar exclusiones vacías (sin introducir exclusiones que tapen entradas públicas). Conservar las compilaciones de otras ramas desactivadas. Por ahora la rama de prueba sigue siendo independiente de main y no recibe sorteos automáticamente. Tras coordinar el piloto de notificaciones, integrar el empaquetador validado y sus pruebas en main, verificar que Cloudflare recibe commits de automatizaciones y solo entonces cambiar la rama y la guarda del comando de compilación de este Worker. Validar una publicación de sorteo real, comparar los JSON contra main y comprobar un push interno omitido. Si falla la compilación, conservar versión anterior y reintentar desde el último main válido; no retirar GitHub Pages hasta probar recuperación y paridad. No instalar nuevas credenciales ni tocar los Workers de sondeo/notificaciones en esta fase.

## Control negativo de compilación (15/12)

Se limitan también los dos workflows de validación de la rama a sus archivos de entrada y sus propias pruebas, evitando volver a generar artefactos o instalar navegadores por una mera edición documental. Este commit cambia únicamente los dos YAML de CI y este documento, todos fuera de las 11 rutas vigiladas en Cloudflare. Debe ejecutar la CI correspondiente al cambio de configuración, pero no crear una compilación del Worker. Confirmar en el panel antes de dar por validado el filtro real. No cambia ningún archivo del paquete ni la versión de producción.

## Control positivo (15/12)

El panel mostró 571b9eb5 como última versión activa (compilación «Validar rutas selectivas», 45 s) después del control negativo: no se observó nueva compilación de Cloudflare por el cambio exclusivo de CI/documentación. Los dos workflows CI correspondientes terminaron correctamente. Este nuevo commit cambia el empaquetador vigilado para validar la cobertura de rutas antes de generar el paquete; si falta una entrada, no se genera salida. No altera los bytes públicos ni los datos de sorteos. Debe provocar una nueva compilación real del Worker de prueba. Verificarla en el panel. No cambia main ni los Workers operativos. La validación comprueba la política del repositorio, no lee automáticamente la configuración del panel.

El control positivo quedó activo en Cloudflare con versión 48b5c76e, según el panel a las 22:12 del 15/12. Ambas pruebas de navegador y el paquete de GitHub (49648379853 y 49648379881) terminaron correctamente. Se actualiza la rama de prueba con el main faf4d419: sus cuatro nuevos commits modifican exclusivamente control HTTP y pendientes V2; no se cambia ningún archivo público ni el empaquetador. Mantener el despliegue actual hasta coordinar el piloto de notificaciones. La sincronización automática desde main aún no está activada.

## Prueba de actualización real de resultados

Se incorpora main 211118ccb1a4aee0ceda7b4285d92fe3d235a121 con los resultados oficiales de Bonoloto y Euromillones del 15/12, sin editar ni reconstruir manualmente esos datos. Esta sincronización puntual de la rama de prueba debe activar la publicación selectiva del JSON público. Verificar los dos sorteos en el Worker y las pruebas CI antes de pasar el alojamiento a seguimiento directo de main. No modifica main ni la recuperación de notificaciones.
