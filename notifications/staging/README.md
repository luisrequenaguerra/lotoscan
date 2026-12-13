# Worker de pruebas aislado — 13/12/2026

Estado: código preparado, **sin despliegue**. Este Worker no es todavía el backend funcional de notificaciones. No recibe boletos, no consulta SELAE, no llama a proveedores push, no ejecuta cron y no modifica la publicación actual.

El único endpoint es POST /internal/smoke, sin cuerpo ni parámetros. Requiere un secreto de 256 bits expresado en 64 caracteres hexadecimales, variable de entorno de staging y una base D1 con marcador específico. No se exponen secretos, identificadores ni errores internos en la respuesta. La configuración de ejemplo deshabilita workers.dev y preview URLs; no contiene un UUID real y no se debe desplegar tal cual. No reutilizar la base o las credenciales de producción.

La prueba crea dos instalaciones sintéticas y dos registros, intenta registrar dos veces el mismo aviso, comprueba unicidad, eliminación de pendiente/rutas, cierre de revisión y aislamiento, y elimina ambos registros. Las 12 sentencias se ejecutan mediante D1.batch con parámetros vinculados, incluida la limpieza. No constituye una prueba de concurrencia, cifrado, entrega real ni capacidad de producción.

## Verificación realizada
- 31 aserciones de core.test.mjs ejecutadas en el entorno JavaScript de desarrollo con D1 simulado: autorización, rutas, ausencia de cuerpo, marcador, resultado y errores.
- 6 condiciones del mismo flujo SQL comprobadas en SQLite en memoria con una reproducción equivalente de las tablas y triggers (sin D1 ni red). Resultado: un aviso, cero pendientes/rutas del primer dispositivo, revisión cerrada, segundo dispositivo intacto y cero registros residuales.
- sqlite.test.mjs añade un arnés reproducible que ejecuta el core contra el SQL exacto del repositorio con node:sqlite; aún no se ha ejecutado ese archivo en esta sesión.
- Pendientes: ejecutar el arnés exacto, ejecutar Wrangler local, crear una base D1 independiente, verificar el smoke en Cloudflare y medir CPU/filas reales. No se ha habilitado facturación.

## Pasos de staging (sin producción)
1. Ejecutar node notifications/staging/core.test.mjs y node notifications/staging/sqlite.test.mjs desde la raíz con Node 22.13+.
2. En un checkout local aislado, copiar wrangler.example.toml a wrangler.toml dentro de notifications/staging, asignar una base exclusivamente de pruebas y configurar un secreto aleatorio fuera de GitHub. No enviar el secreto por chat ni incluirlo en código, logs o commits.
3. Aplicar storage.sql, revision.sql y guard.sql en ese orden a una base local vacía mediante Wrangler, ejecutar wrangler dev y llamar a /internal/smoke con POST y Authorization Bearer. Verificar los seis indicadores y repetir. No abrir una ruta pública sin control de acceso.
4. Si pasa, autorizar una base D1 remota nueva y un Worker de staging independiente. Mantener el acceso restringido y sin cron ni servicios de pago. Verificar en D1 real antes de conectar cliente o transporte.
5. Implementar posteriormente registro autenticado, reconciliación de boletos, publicación validada, outbox durable con leases y envío Web Push de prueba. No usar datos de usuarios reales hasta que pasen los controles de seguridad.

Fuentes: https://developers.cloudflare.com/d1/worker-api/d1-database/ ; https://developers.cloudflare.com/workers/wrangler/configuration/ ; https://developers.cloudflare.com/workers/configuration/secrets/ .
