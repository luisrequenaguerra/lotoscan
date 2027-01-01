# Notificaciones bajo demanda — investigación aislada
No se conecta ninguna cola, cron, binding ni base de datos de producción en esta rama.

## Objetivo
Eliminar el intervalo fijo de diez minutos entre grupos disponibles. D1 sigue siendo la fuente de verdad; una Queue sólo despierta al consumidor. La entrega duplicada de mensajes de Queue no equivale a reenviar una notificación: las reservas y el control final de identidad existentes siguen siendo obligatorios.

## Primer prototipo
Una señal sin datos personales, con hora de creación, activa hasta cuatro grupos por invocación. Si hay más grupos elegibles, emite una continuación; si aún no terminó la ventana de agrupación de 120 segundos o hay un 429 con fecha futura, programa el instante disponible. No hay sondeo cuando no hay trabajo. La publicación activa impide el envío. El disparador actual es la recuperación cuando la cola no está disponible, falla una operación, se alcanza el límite de antigüedad o no se confirma una reserva.

## Antes de conectar Cloudflare
- Instrumentar consultas D1, filas leídas/escritas, tiempo CPU, memoria, solicitudes externas y estados agregados por ciclo; contrastar contra los límites Free.
- Ensayar concurrencia real y redelivery con SQLite y Wrangler local; probar carrera entre cron y consumidor, interrupción después de enviar y antes de confirmar, publicación que invalida avisos, fallos de handoff.
- Evitar señales redundantes entre productor y recuperación mediante una reserva durable o un outbox. No confiar en que Queue entregue exactamente una vez.
- Inicialmente configurar max_batch_size=1, max_batch_timeout=1 y concurrencia acotada. Mantener el mecanismo anterior sin cambios hasta verificar el piloto. No hay compromiso de tiempo de entrega.
- Para 50 grupos por 10 segundos estudiar planificación por grupos independientes, reservas masivas y varios consumidores con presupuesto individual, en vez de ejecutar 50 envíos dentro de un único Worker. Medir a 3, 10, 50, 100, 1000 dispositivos. La velocidad objetivo no se considera validada hasta una prueba de carga.
- Validar cuota diaria de Queue y D1; separar grupos de boletos por usuario de mensajes técnicos. Cada señal consumida usa normalmente tres operaciones. No activar planes de pago.

Referencias: https://developers.cloudflare.com/queues/platform/limits/ ; https://developers.cloudflare.com/queues/platform/pricing/ ; https://developers.cloudflare.com/d1/platform/limits/ .
