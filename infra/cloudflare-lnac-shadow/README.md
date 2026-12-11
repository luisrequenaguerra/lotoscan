# Piloto externo de planificación LNAC (NO desplegar en producción)

## Diseño

El planificador Python sigue siendo la referencia. Exporta un documento pequeño de
ventanas de cinco minutos, con una vigencia de 26 horas y SHA del estado de origen.
El Worker de Cloudflare solo consulta ese documento mediante GET autenticado
a GitHub y registra idle, would_wake o review. No tiene código de dispatch, no
consulta SELAE, no escribe resultados, y devuelve 404 en solicitudes públicas.
Navidad conserva su workflow independiente; modelo 114 sigue en investigación.

La exportación es deliberadamente conservadora, con estado congelado: la
reconciliación, las certificaciones y las recuperaciones pendientes pueden
provocar múltiples propuestas hasta regenerar el plan. NO equivale a una
simulación de ejecuciones reales ni a una cifra de ahorro. Los intervalos son
muestreados, no garantizan continuidad ante cambios de horario sub-minuto.
Un plan caducado o ilegible requiere revisión, nunca se considera idle.

## Antes de activar

1. Integrar exportación atómica después de cada cambio relevante del calendario,
   intentos, auditoría o publicación, y refresco de seguridad diario. Medir el
   tiempo de exportación en runners, evitar que un commit adicional dispare Pages.
   Verificar versión/frescura contra cambios concurrentes (no basta el SHA
   informativo); la ruta de lectura aún NO existe en main.
2. Desplegar piloto exclusivamente de lectura con cron cada 5 minutos, sin
   ruta pública, y medir CPU real (límite Free de 10 ms), retrasos y fiabilidad.
   Token fino, limitado al repo y Contents read, almacenado en secret
   GITHUB_READ_TOKEN; nunca en código ni datos públicos.
3. Diseñar registro durable de intentos/leases, deduplicación, cooldown, máximo
   diario, confirmación de dispatch y verificación de ejecución. Un fallo de
   red tras POST puede ocultar un dispatch exitoso; no repetir a ciegas.
4. Si se autoriza después, usar otro secreto de alcance mínimo Actions write;
   fijar workflow y ref, revalidar el plan en el runner bajo la concurrencia
   existente y conservar protección HTTP y certificación. Revisar la opción
   GitHub App frente a PAT fino. No reutilizar el token de lectura.
5. Conservar cron actual durante sombra; comparar decisiones con ejecuciones y
   resolver modelo 114, recuperación, pruebas de pérdida de cron y revisión
   manual de alertas. Solo entonces retirar crons redundantes, con un fallback
   independiente y reversible.

## Presupuesto orientativo, sin desplegar

Cada 5 minutos: 288 invocaciones y, en este piloto, hasta 288 GET a GitHub al día.
Son 8.640 invocaciones en 30 días frente al límite de 100.000 solicitudes al día
del plan Workers Free. CPU, logs, almacenamiento y uso agregado de la cuenta
se deben medir. No añadir servicios de pago. Una ejecución diaria de respaldo
y regeneración no está incluida en la simulación histórica anterior.

Referencias:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://docs.github.com/en/rest/actions/workflows
- https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api

No hay configuración de despliegue automática ni token en el repositorio.
