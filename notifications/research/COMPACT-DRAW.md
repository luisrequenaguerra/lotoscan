# Laboratorio: registro compacto por dispositivo y sorteo

**No apto para producción.** No se conecta a D1, Cloudflare Queues, Apple, SELAE ni datos reales. No reemplaza el PR #275.

Hipótesis: agrupar las cinco participaciones de un dispositivo en una instantánea cifrada por sorteo, y usar una fila como registro de trabajo y marcador de entrega. Con la base de datos actual, 50.000 boletos produjeron 554.002 cambios de fila locales durante comprobación y envío. El experimento busca tres cambios de estado por dispositivo (preparado, reservado, terminal) además del alta. La época compartida permite invalidar una preparación obsoleta sin reescribir todo el conjunto.

El ensayo utiliza texto opaco sintético, una decisión de comprobación simulada, una entrega simulada y un único sorteo por ejecución. No mide cobro D1, coste de índices, filas leídas, criptografía, latencia ni CPU real. La cuota gratuita es por cuenta, no por base.

Antes de implementar: diseño y prueba de autenticación de cada dispositivo, cifrado real, expiración y borrado, varios sorteos y abonos, cambios y alta de nuevos boletos después de un envío (el prototipo bloquea el registro después de un estado terminal), recuperación de cancelaciones previas al envío, persistencia de identificadores notificados por revisión, reintentos explícitos 429, migración reversible y compatibilidad con los boletos ya registrados. La reserva ambigua expira sin reenviar. Probar concurrencia real y límites de Cloudflare con carga controlada. Sin telemetría individual de recepción o clic.

El prototipo no considera que un resultado aceptado implique que el iPhone recibió el aviso.
