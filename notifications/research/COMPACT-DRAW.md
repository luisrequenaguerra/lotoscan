# Laboratorio: registro compacto por dispositivo y sorteo

**No apto para producción.** No se conecta a D1, Cloudflare Queues, Apple, SELAE ni datos reales. No reemplaza el PR #275.

Hipótesis: agrupar las cinco participaciones de un dispositivo en una instantánea cifrada por sorteo, y usar una fila como registro de trabajo y marcador de entrega. Con la base de datos actual, 50.000 boletos produjeron 554.002 cambios de fila locales durante comprobación y envío. El experimento busca tres cambios de estado por dispositivo (preparado, reservado, terminal) además del alta. La época compartida permite invalidar una preparación obsoleta sin reescribir todo el conjunto.

El ensayo utiliza texto opaco sintético, una decisión de comprobación simulada, una entrega simulada y un único sorteo por ejecución. No mide cobro D1, coste de índices, filas leídas, criptografía, latencia ni CPU real. La cuota gratuita es por cuenta, no por base.

Antes de implementar: diseño y prueba de autenticación de cada dispositivo, cifrado real, expiración y borrado, varios sorteos y abonos, cambios y alta de nuevos boletos después de un envío (el prototipo bloquea el registro después de un estado terminal), recuperación de cancelaciones previas al envío, persistencia de identificadores notificados por revisión, reintentos explícitos 429, migración reversible y compatibilidad con los boletos ya registrados. La reserva ambigua expira sin reenviar. Probar concurrencia real y límites de Cloudflare con carga controlada. Sin telemetría individual de recepción o clic.

El prototipo no considera que un resultado aceptado implique que el iPhone recibió el aviso.

## Segunda fase: datos de Navidad y cifrado real
Se añade un adaptador de instantánea con el proyector y rutas de producción, AES-GCM con clave de laboratorio separada, y el motor de premios compartido sobre el fichero de Navidad 2026 del repositorio. Los décimos y propietarios son ficticios. El contexto criptográfico vincula sorteo, dispositivo y revisión del grupo. Cada miembro retiene ID y revisión. Sólo se admiten rutas de un sorteo por fecha y un máximo experimental de diez miembros (límite de 16 KB de texto claro, sin truncamiento). El ensayo comprueba 100 y 1000 dispositivos, pero no mide Web Push, límites Worker ni cuotas D1. No se resuelven todavía altas posteriores a una entrega, abonos, agrupación entre sorteos, autenticación de alta ni migración. El resultado incompleto no autoriza el aviso.
