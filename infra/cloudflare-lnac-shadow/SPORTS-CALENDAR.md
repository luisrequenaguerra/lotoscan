# Activación Cloudflare del calendario deportivo
- Reutiliza el cron de 5 minutos y el Durable Object existente, con instancia lógica independiente. Sin nuevo Worker, sin ruta pública y sin consultas a SELAE desde Cloudflare.
- Una orden como máximo por día local, entre 08:15 y 09:00 Madrid. El margen absorbe pequeños retrasos. Aceptación HTTP 200/204 de GitHub no equivale a ejecución o publicación.
- Reserva persistente antes del POST. Ante error o respuesta incierta, no se reintenta ese día; se conserva respaldo de GitHub. El runner debe rechazar una fecha de orden distinta de la fecha local real, además de su ventana y presupuesto compartido.
- El interruptor SPORTS_CALENDAR_ENABLED permanece a "0" por defecto. No activar hasta verificar la protección de entrada en main y el despliegue. Mantener todos los horarios de respaldo actuales hasta observar ejecuciones reales.
- No se modifica la cadencia LNAC/V2, secretos ni recuperación de notificaciones. Pruebas exclusivamente offline. No presupone éxito de una credencial real.
