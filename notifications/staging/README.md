# Worker de pruebas aislado — 13/12/2026

Estado: código preparado para Workers Builds, **sin despliegue confirmado**. No es el backend funcional de notificaciones. No recibe boletos, no consulta SELAE, no llama a proveedores push, no ejecuta cron ni modifica la publicación actual.

El único endpoint es POST /internal/smoke, sin cuerpo ni parámetros. Requiere un secreto de 256 bits expresado en 64 caracteres hexadecimales, variable de entorno de staging y una base D1 con marcador específico. No se exponen secretos, identificadores ni errores internos en la respuesta. workers.dev y preview URLs están deshabilitados deliberadamente, sin rutas ni dominios. No reutilizar la base o las credenciales de producción.

La prueba crea dos instalaciones sintéticas y dos registros, intenta registrar dos veces el mismo aviso, comprueba unicidad, eliminación de pendiente/rutas, cierre de revisión y aislamiento, y elimina ambos registros. Las 12 sentencias se ejecutan mediante D1.batch con parámetros vinculados, incluida la limpieza.

## Verificación realizada
- 31 aserciones de core.test.mjs ejecutadas nuevamente desde el código recuperado de GitHub, en el entorno JavaScript de desarrollo con D1 simulado.
- El arnés sqlite.test.mjs se ha ejecutado en Node 22.16.0 con SQLite en memoria. Dos ejecuciones completas satisfactorias, las seis comprobaciones de cada ejecución correctas, cinco tablas vacías tras cada ejecución y rechazo si falta el marcador. Hashes Git de las tres fuentes SQL, core.mjs y sqlite.test.mjs coinciden exactamente con GitHub.
- verify-deploy.mjs ejecutado localmente: tres migraciones idénticas a los SQL auditados y configuración de aislamiento correcta. Hashes de configuración, verificador y migraciones coinciden con GitHub.
- No se ha ejecutado Wrangler ni el despliegue remoto; no hay resultados reales de D1, costes medidos, pruebas concurrentes o envío a proveedor.

## Alta en Workers Builds (una sola vez, desde la cuenta de Luis)
Crear un Worker NUEVO, distinto de lotoscan-lnac-observacion y de cualquier otro Worker existente. Conectar el repositorio luisrequenaguerra/lotoscan con estos parámetros:
- Nombre: lotoscan-notifications-staging
- Rama de despliegue: feature/notificaciones-personales
- Root directory: notifications/staging
- Build command: vacío
- Deploy command: npm run deploy
- Node >=22.13 (p. ej. NODE_VERSION=22.16.0 en variables de build)
- Desactivar builds de preview de otras ramas. No añadir rutas ni dominios, no activar facturación.

npm run deploy comprueba primero los tests locales y el aislamiento de la configuración. Después usa Wrangler 4 para desplegar y aprovisionar automáticamente la base D1 de este Worker (binding NOTIFICATIONS_DB sin ID). Finalmente aplica las tres migraciones ordenadas mediante el binding remoto. La documentación de Wrangler confirma la provisión automática y migraciones, pero este flujo combinado no se ha probado en la cuenta. Puede requerir permiso D1 Edit del token de Builds; si falla, revisar el log, no ampliar indiscriminadamente permisos ni repetir despliegues creando recursos duplicados. Registrar el ID de la base nueva en la configuración una vez confirmado, antes de siguientes despliegues. No activar rutas si fallan migraciones. No se necesitan credenciales de GitHub Actions ni secretos de otro Worker.

Tras el primer despliegue comprobar el nombre del Worker y de la nueva base, las tres migraciones y su plan gratuito. Solo entonces configurar STAGING_SECRET en Cloudflare y definir acceso temporal restringido para el smoke real. No compartir el secreto por chat, GitHub ni logs. Mantener el Worker sin tráfico público hasta esa verificación.

Pendientes: registro autenticado, reconciliación de boletos, publicación validada, outbox durable con leases, Web Push de prueba, pruebas de seguridad y carga en D1 real. No usar datos de usuarios reales hasta que pasen los controles de seguridad.

Fuentes: https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning ; https://developers.cloudflare.com/workers/ci-cd/builds/configuration/ ; https://developers.cloudflare.com/d1/reference/migrations/ ; https://developers.cloudflare.com/d1/worker-api/d1-database/ .

## Primer despliegue (13/12/2026)
El panel de Luis muestra la versión 6bc7cf29 activa y las siete tablas esperadas más sqlite_sequence. Se fija el UUID de D1 copiado por Luis. El nombre se deriva de la convención de aprovisionamiento de Wrangler (nombre del Worker + binding en minúsculas con guiones); confirmar en el panel o log si difiere. El verificador exige la ID exacta. La ruta workers.dev sigue deshabilitada en configuración; no se ha ejecutado aún el smoke remoto ni confirmado la nueva compilación de este cambio.
