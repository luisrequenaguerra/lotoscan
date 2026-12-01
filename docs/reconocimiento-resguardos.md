# Contrato de reconocimiento de resguardos (borrador 1)

Alcance inicial: una apuesta sencilla, varias apuestas sencillas en un resguardo y múltiples convencionales. Varios sorteos, reducidas y modalidades no contrastadas quedan fuera. No modificar producción, calendarios ni fuentes.

## Modelo intermedio
- game, drawDate (ISO), drawCode opcional, modality: simple / several / multiple.
- selections: lista de objetos con main y extra propios de cada apuesta; una múltiple conserva las selecciones originales, no se confunde con varias sencillas.
- amountCents: entero no negativo o null; nunca inferir un precio de una lectura incompleta.
- complements: datos de alcance del resguardo o de apuesta según reglas verificadas; no duplicar El Millón/Joker automáticamente.
- evidence: por campo, origen manual/QR/OCR/barras, estado recognized/ambiguous/missing/confirmed; no guardar payload privado ni imágenes.
- review: la confirmación no certifica autenticidad. Un dato esencial ausente o ambiguo impide el cálculo definitivo.
- Una modalidad no implementada no se convierte a sencilla.

## Compatibilidad
El modelo es un borrador independiente del almacenamiento existente. El formulario actual guarda entries y un extra común, insuficiente para estrellas diferentes por apuesta. El motor alternativo checkTicket38 bloquea varias apuestas en el camino de respaldo; el motor oficial requiere auditoría separada. scripts/calcular_resguardo.py ya contempla apuestas ordinarias y complementarios a nivel de resguardo, pero no demuestra compatibilidad de la interfaz web ni de múltiples. No conectar el nuevo modelo hasta comprobar equivalencia y evitar duplicación de premios.

## Criterios de aceptación
1. No perder estrellas propias de cada apuesta ni ceros iniciales de LN.
2. Diferenciar cantidad de líneas, combinaciones y precio abonado.
3. No calcular pérdida con datos esenciales ambiguos o modalidad desconocida.
4. Confirmación manual antes de persistir; mismo validador para entrada manual y escaneo.
5. QR incompatible permite continuar a OCR; no conservar códigos privados completos.
6. Pruebas sintéticas y muestras anonimizadas, sin llamadas SELAE.
7. Cámara y formularios actuales se conservan hasta validar la sustitución.
