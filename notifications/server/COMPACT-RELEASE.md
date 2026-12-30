# Notificaciones: cierre del piloto y criterios de lanzamiento

## Qué queda cerrado
- Producción existente: registro, notificación personal agrupada, cifrado, revisión, consentimiento, recuperación y un emisor.
- Investigación #277: piloto Web Push real en iPhone de una instalación con cinco recibos, incluidos abonos; 23 ms CPU y 850 ms de tiempo de ejecución de cola. No certifica rendimiento masivo.
- Integración #294: conversión, sombra, transferencia de autoridad de una instalación y un grupo, restauración, API compatible, control de recursos y cola opt-in.
- Conciliación directa: un grupo cifrado se comprueba con el motor compartido y se transfiere atómicamente a los avisos existentes, conservando las copias cifradas para correcciones. No se recrean filas pendientes en el camino directo. Los grupos no finales o con caducidad parcial vuelven al registro existente.

## Alcance de esta entrega
El código directo sigue siendo una **prueba de integración de una instalación/un grupo**, no un servicio masivo.
Los ficheros de compact-migrations no están en migrations, no se aplican al D1 de producción.
No habilitar los flags COMPACT_BRIDGE o COMPACT_DIRECT, ni ejecutar transferencias en vivo todavía.
No desactivar el puente con un grupo compacto activo: restaurar primero y comprobar ausencia de filas compactas.
No aumentar el cupo de invitaciones, no borrar registros ni cambiar los secretos existentes.
No se ha contratado un servicio de pago.

## Criterios de activación
1. CI íntegro verde, incluyendo las dos rutas (directa y anterior) y corrección de un aviso no enviado.
2. Generalizar autoridad a varias instalaciones/grupos, alta y revisión incremental sin trasladar todos los tickets, caducidad y rollback completo bajo carga concurrente; los tipos no compatibles conservan registro anterior.
3. Medir costes de todo el recorrido integrado (incluidas las copias de corrección, registro, índices, colas, estados y recuperación); fijar margen de recursos y reanudación. Los costes de #277 no son los costes de esta integración.
4. Configuración de despliegue y migraciones auditadas, backup D1, prueba real acotada con consentimiento y verificación de reversión. Las colas usan el mismo outbox; no crear segundo emisor.
5. Aumentar admisión por tramos tras observar CPU, D1, errores, latencia y caducidad. Objetivo 10.000 instalaciones activas x 5 recibos; 40.000 como ampliación, no capacidad garantizada.

## Decisión de lanzamiento
La versión estable actual no depende de este PR. Mantenerla disponible mientras se verifican los criterios anteriores. Los usuarios fundadores #293 siguen siendo identificados por instalación; recuperación en otro dispositivo y monetización requieren política posterior. No prometer gratuidad indefinida ni capacidad de 10.000 usuarios a partir de una simulación.
