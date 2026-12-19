# Notificaciones LotoScan: despliegue de producción

Estado: código preparado, no desplegado. Nombre propuesto: `lotoscan-notifications-production`. No reutilizar el Worker ni la D1 de LotoScan Personal.

- Entrada: `notifications/server/worker.mjs`, desde la raíz del repositorio. Empaquetar las dependencias con Wrangler y verificar el bundle antes de desplegar.
- Base D1 nueva: binding `NOTIFICATIONS_DB`. Aplicar las migraciones de `notifications/server/migrations/` en orden; no aplicarlas a staging. El guard queda vacío deliberadamente.
- Variables: `LOTOSCAN_ENV=notifications-production-v1`, `NOTIFICATIONS_API_ORIGIN` (origen HTTPS exacto real del Worker, sin ruta), `NOTIFICATIONS_MAX_DEVICES=10`, `NOTIFICATIONS_VAPID_SUBJECT`.
- Secretos independientes: ENDPOINT_ENCRYPTION_KEY, RECEIPT_ENCRYPTION_KEY, ENDPOINT_FINGERPRINT_KEY, PUBLICATION_SIGNING_KEY, PUBLICATION_INTAKE_KEY (cinco valores aleatorios distintos de 32 bytes en hexadecimal), NOTIFICATIONS_VAPID_JWK (par privado P-256 nuevo). No versionarlos ni compartirlos.
- Interruptores iniciales: NOTIFICATIONS_API_ENABLED, NOTIFICATIONS_ENROLLMENT_ENABLED, NOTIFICATIONS_TICKETS_ENABLED, NOTIFICATIONS_PUBLICATION_ENABLED, NOTIFICATIONS_DELIVERY_ENABLED, NOTIFICATIONS_CLEANUP_ENABLED = 0. No programar cron adicional.
- Inicialización: autorizar la base nueva de forma explícita, establecer un checkpoint base verificado y vacío, publicar y comprobar una transición real de main acreditada antes de registrar boletos. No crear un checkpoint terminado artificial ni reutilizar el staging.
- Publicador: integrar el productor existente con la firma HMAC de dominio `lotoscan-production-publication-intake-v1` y la clave exclusiva de producción. Rutas firmadas status, submit y tick. Un tick procesa una página y, si está habilitado, un envío. La limpieza tiene su operación firmada separada. Reutilizar el planificador existente, incluyendo recuperación después de los 120 s de agrupación; aún no conectado. No consultar SELAE desde este Worker.
- Origen web autorizado actual: https://luisrequenaguerra.github.io. Cambiar explícitamente al migrar la app. No habilitar otros orígenes sin revisar. Las primeras altas requieren invitación.
- Antes de activar la entrega: verificar la ruta del Service Worker de la app, permisos, sincronización, recuperación, revocación, expiración y ausencia de duplicados. Esta implementación inicial admite Apple Web Push; Android y nativas necesitan sus transportes específicos.

## Adaptador del publicador

Preparado `notifications/server/publisher-general-cli.mjs`, todavía sin automatización activa. Solo funciona con `LOTOSCAN_PRODUCTION_PUBLISHER=1` y `PRODUCTION_PUBLICATION_INTAKE_KEY` (secreto de GitHub distinto del piloto). Usa la URL propuesta exacta del Worker; comprobarla antes de activar. El estado firmado indica si hay una entrega vencida, de modo que un ciclo de recuperación no necesita reconstruir los resultados cuando no cambia el checkpoint. La conexión con el planificador y el despliegue real siguen pendientes.

## Preparación del Worker (fase cerrada)

La plantilla `wrangler.example.toml` no contiene identificadores reales ni secretos y no abre rutas. El workflow `test-notifications-worker-bundle.yml` usa una D1 desechable local y un empaquetado `--dry-run` con Wrangler fijado; no despliega ni requiere token de Cloudflare. Antes de crear una configuración real, verificar las doce migraciones y el bundle. Para la primera configuración en el panel: crear **lotoscan-notifications-production-db**, distinta de staging; copiar su UUID no secreto y confirmar el origen exacto del nuevo Worker **lotoscan-notifications-production**. No copiar los secretos, la D1 o las variables del piloto. Mantener todos los interruptores a cero, los previews desactivados y ninguna programación adicional. El acceso workers.dev se habilitará únicamente para el endpoint cerrado tras comprobar el binding. La autorización del guard, el checkpoint real y la emisión de invitaciones son pasos separados y posteriores. No activar el interruptor de la PWA hasta comprobar todo lo anterior.

## Base de datos creada por el titular (19/12/2026)

Se ha confirmado el nombre y UUID de la D1 de producción, con jurisdicción Unión Europea y región Europa oriental, replicación desactivada. `wrangler.toml` vincula la base mediante `NOTIFICATIONS_DB` (no el nombre sugerido DB). El endpoint workers.dev se habilita para comprobar únicamente la respuesta cerrada; las seis funciones siguen desactivadas, sin cron ni secretos. Conectar exclusivamente el nuevo Worker a la rama `feature/notificaciones-lotoscan`, directorio raíz `notifications/server`, desactivar builds de preview. Primer despliegue: `npx --yes wrangler@4.173.1 deploy`. Aplicar las migraciones a la base remota en un paso separado tras verificar el binding y los permisos. No autorizar guard ni checkpoint todavía. El ensayo local conserva el UUID sintético y no accede a D1 remota.

19/12/2026: rama de producción confirmada en el panel de Cloudflare; iniciar primer despliegue cerrado desde esta rama. No ejecutar migraciones remotas ni activar servicios en este paso.

## Private production recovery (prepared, not deployed)
Existing production runtime values are panel-managed: `keep_vars = true` and no `[vars]` block in live configuration; local template remains closed. New named RPC `ProductionRecovery.cycle(slot)` is disabled unless `NOTIFICATIONS_SCHEDULER_ENABLED=1`. No additional cron. Validates fresh ten-minute slot, reads signed status, performs at most one tick if active or delivery due, and optional bounded hourly cleanup only when its separate flag is enabled. Returns only cursor and coarse statuses. Before deployment verify live flags and D1 binding, then verify again after deployment; do not activate enrollment, tickets, delivery or cleanup here. No staging access.
