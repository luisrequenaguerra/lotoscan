# Adaptadores QR: Bonoloto y Euromillones

Se utiliza la estructura descrita en Anexo B.IX, páginas 218, 223, 225–226: https://www.azarplus.com/wp-content/uploads/2026/01/DOC20251223094338Anexo_B-Requisitos-tecnicos-2025-12-18.pdf#page=218 . El identificador RI=11 proviene del ejemplo histórico; falta contrastarlo con resguardos actuales. El documento también muestra fechas distintas para el sorteo relacionado. Dado que el motor actual indexa El Millón por fecha principal, se bloquean fechas distintas en lugar de atribuir premios erróneamente.

Adaptador con dependencias explícitas: los validadores de preview #110 y su expansión de rangos son la autoridad interna, sin duplicar reglas. Solo un sorteo diario; rechaza grupos mixtos, códigos faltantes, rangos solapados o con cambio de prefijo y otras modalidades no cubiertas. La validación de una copia temporal comprueba integridad, pero la salida conserva evidencia reconocida, pendiente de confirmación, sin precio pagado ni identificadores originales. El número de sorteo relacionado se conserva por separado.

Pruebas sintéticas basadas en la sintaxis documentada, incluyendo todas las modalidades numéricas admitidas por los validadores actuales y el caso de 756 códigos. No se afirma que todas las variantes físicas estén verificadas. No se ha conectado aún a la cámara ni se ha reemplazado ningún lector publicado. Próximo paso: adaptación de estado y edición de intervalos, contraste físico y política de compatibilidad sin fallback ambiguo.

Ejecutar: node tests/test_recognition_selae_qr_adapters.js
