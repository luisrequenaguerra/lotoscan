# Integración del escáner — fase 1
Base fija: main `9e420392a937cceffbc48616c401827018ca2848` (merge PR #136). No se altera producción ni las automatizaciones.

## Auditoría inicial del código
- Ambos frontends son HTML monolíticos con JS y CSS incrustados: `index.html` (2361 líneas) y `preview-reconocimiento/index.html` (4180 líneas). Existe además `Index.html` (mayúscula), no debe confundirse con la entrada actual.
- Producción: `STORAGE_KEY=lotoscan_tickets_v010`, array de registros planos; `persistTickets`, `safeBackupTickets084` y `importTicketsBackup084`. Copia formato lotoscan-backup v1. `number/entries/extra/date/price` (euros), campos adicionales joker, elMillon, elige8, horse, reintegro, racePicks, series y fraction. La importación compara contenido sin id, lo cual puede colapsar duplicados legítimos. La migración de demos existente y la eliminación no se ejecutarán sobre datos reales en la versión de pruebas.
- Laboratorio: `drawDate/drawCode/drawCount/subscription/modality/selections/amountCents/complements/evidence`, estrellas o caballos por selección; Quiniela usa columns/pleno/elige/marked/conditions, Quinigol columns, Quíntuple usa picks, Nacional number/series/fractions/fractionCount. Los identificadores quintuple y quintuple_plus difieren. No hay almacenamiento. El precio indicado y la tarifa calculada son conceptos distintos.
- Navegación: producción `go`, detalle y editor de cartera, Balance usa `checkTicket38` y price en euros; laboratorio `setPreviewScreen` y editores propios. El QR anterior es específico de Euromillones, OCR nacional y captura manual; el laboratorio tiene reconocimiento universal, consenso temporal y Code128. La cartera plana no es capaz de representar de manera segura las modalidades avanzadas por conversión a una única apuesta.
- Motores: producción `officialUiCheck/officialUiIntegrity/checkTicket38` y `checkLNAC067`; laboratorio copia del núcleo y envoltorios `settlePrimitivaPass/settleGordo/settleDreams/settleQuiniela/settleQuinigol/settleLototurf/settleQuintuple/settleNational` además de Euromillones/Bonoloto. Comparación textual: reviewNumbers062, ticketEntries y 15 funciones nacionales coinciden en los segmentos inspeccionados; officialUiIntegrity y calcLNAC066 presentan diferencias. No escoger uno por antigüedad ni sustituir sin regresiones. El Balance actual tampoco expresa premios periódicos, varios días o todos los estados parciales nuevos.
- Datos: ambos leen resultados/selae-interfaz.json y el manifiesto LNAC con rutas relativas diferentes; laboratorio añade resultados/hipica-complementaria.json. Mantener el histórico actual; no consultar SELAE en las pruebas.

## Decisión provisional de arquitectura
Usar un registro versionado con el objeto del laboratorio íntegro (sin códigos brutos ni imágenes), fechas verificadas o null, importe en céntimos y origen/versionado de tarifa. No guardar un veredicto definitivo: recalcular al cargar los resultados oficiales. El contrato de almacenamiento exige que el llamador aplique el validador específico sobre el borrador final; no certifica modalidades, no implementa aún la liquidación. Para el legado, preservar los registros íntegros sin reinterpretación; diseñar el adaptador al motor común por juego, con estado pendiente ante conversiones no verificables. No escribir en la clave productiva.
La copia v1 se puede representar como snapshot aislado preservando incluso registros idénticos. No se implementa todavía importación/mezcla v2 ni migración real. Los candidatos a duplicado son advertencias (comparación exacta de campos, no prueba de identidad); los resguardos distintos pueden guardarse tras confirmación. Identificador interno distinto del código de seguridad. Las comparaciones entre registros de legado y nuevos se dejan pendientes. El guardado comprueba cambios de snapshot, pero localStorage no ofrece transacciones entre pestañas; resolver coordinación antes de producción.
La futura vista completa de pruebas deberá usar la clave lotoscan_integration_wallet_v1 y no ejecutar la inicialización de producción: GitHub Pages comparte origen y localStorage entre rutas. Solo copiar a petición explícita mediante exportación/importación; no incluir boletos reales en GitHub. Revisar la retención del campo qrPayload073 del legado antes de cualquier nuevo esquema de backup.

## Orden siguiente
1. Extraer núcleo de liquidación común con pruebas de paridad de los diez juegos y adaptadores de datos explícitos, conservando el fallback pendiente.
2. Montar copia completa navegable de prueba con clave aislada, enlazar el escáner y guardar/editar los registros confirmados sin perder campos. Importación de copia v1, exportación v2 y edición del legado sin pérdida; resolver duplicados y coordinación entre pestañas.
3. Probar Balance, abonos, futuros, liquidación parcial/periódica, copia/restauración, fallos de almacenamiento y regresiones. Ejecutar Node y pruebas de navegador; probar Safari/iPhone antes de PR de producción.
4. Mantener el escáner anterior y no tocar automatizaciones. Validación física y OCR nacional quedan pendientes; no declarar certificación.

Código inicial: integration/wallet-v1.js. Pruebas sintéticas: node tests/test_integration_wallet_v1.js. Sin interfaz conectada, sin migración, sin despliegue. Los ejemplos comprueban transporte/persistencia, no validez de las apuestas ni premios.

## Diferencias concretas del núcleo (comparación adicional)
- Euromillones: el laboratorio admite entryStars por apuesta, valida su longitud y utiliza las estrellas individuales; producción usa t.extra común. La proyección plana de varias apuestas puede perder premios o producir coincidencias falsas.
- Primitiva: el laboratorio acumula primera categoría a Especial (referencia a norma 40ª en el código), comprueba coherencia entre acertantes y trata el reintegro por resguardo; producción contiene una rama distinta para Especial y reintegro. Verificar documentalmente y con casos de regresión antes de decidir el motor común; no asumir que la diferencia certifica el cálculo.
- Nacional: la diferencia textual observada en el tramo calcLNAC066 es la inicialización de fixtures de producción, no el algoritmo de cálculo. El laboratorio encapsula el motor como NationalEngine, registra el sorteo al comprobar y acumula por fracción. Requiere pruebas de equivalencia de datos y de los modelos especiales.

## Fase 2a — candidato de motor común
- `integration/prize-engine.js`: extracción de reglas, validadores, expansión y liquidadores de los diez juegos desde la instantánea v136. Encapsulado en createPrizeEngine({games,hipica,national}); API validate(receipt), dates(receipt), check(receipt). No realiza peticiones ni escribe en la cartera.
- Se añadió una frontera de procedencia e identidad SELAE al histórico normalizado, con la excepción LOTU ya corroborada en el laboratorio; se conserva la lógica de contraste hípico existente. Nacional requiere datos resueltos mediante el manifiesto por el futuro cargador. Se extrajo un validador puro de Primitiva y se comprueba la concordancia del código de sorteo cuando se indica.
- `tests/test_integration_prize_engine.js`: 21 grupos ejecutados en entorno JS con escrutinios del repositorio y selecciones sintéticas. Incluyen 10 juegos, estrellas individuales, El Millón, reintegro, premio periódico, Pleno acumulado, dos fracciones, datos faltantes, procedencia, identidad, abono incompleto, fecha futura y datos inválidos. Repetir con Node en Actions. Los casos no acreditan autenticidad.
- El motor es un candidato aislado; todavía no sustituye las funciones de producción o del laboratorio. Falta comparar la paridad de todos los modelos especiales y modalidades avanzadas, resolver discrepancias frente a producción, adaptar registros legados y normalizar estados parciales y periódicos para el Balance. No considerar ninguna modalidad certificada por esta extracción.

## Fase 2b — servicio de cartera y motor
- wallet-service.js enlaza validación, fechas, precio y liquidación del mismo motor para guardar y consultar. Nacional v136 sin modality se normaliza a simple (cantidad y fracciones intactas).
- Adaptador conservador de registros planos de los diez juegos; no modifica ni sustituye el original. Conserva ceros iniciales, índices de Elige8 base cero, complementos, y alias quintuple_plus. No rellena estrellas, códigos, columnas o importes desconocidos. Bonoloto/Quiniela antiguos de una sola apuesta y Euromillones con varias apuestas y códigos ambiguos pueden requerir revisión; no se inventan apuestas. Aún no se ha conectado el editor de legado.
- Balance por fecha inicial del resguardo (misma semántica que producción), en céntimos; precio desconocido, estimado, estados pendientes y premios periódicos separados. Importes de días liquidados de abonos incompletos aparte, sin sumar al neto definitivo. Las rentas periódicas no son pago único. La asignación contable por día de abono y rentas parciales quedan pendientes.
- Copia experimental con formato propio y restauración de snapshot v1/experimental; sin mezcla ni sobrescritura de producción. Conserva incluso campos brutos anteriores en el original local; no exportar a GitHub. Revisar privacidad de copia legada antes de publicación.
- Motor añade price(receipt) con versión de tarifa, sin alterar precio manual, Nacional por manifiesto y propuesta de Navidad previamente documentada. No infiere precio pagado para legado. Falta integrar cargador de datos, interfaz, coordinación entre pestañas, importación por mezcla y pruebas de regresión completas.

## Fase 3a — interfaz experimental
- integracion-app/index.html generado desde v136 por integration/build-app.js (comprobar con --check). Conserva cámara y editores y añade inicio, navegación, cartera, resultados archivados y balance. No es un despliegue de Pages.
- integration/app-shell.js conecta la confirmación del borrador con el servicio de cartera; guardar, reabrir y editar registros nuevos por ID; recalcular desde el histórico. La clave productiva no se lee ni escribe. Importación de copia explícita solo a cartera vacía, exportación local. Bloqueo Web Locks cuando disponible, fallback experimental compare-before-write no atómico.
- El legado se muestra conservado, con cálculo si verificable; edición de legado, mezcla de copias, paridad completa y vista de sorteos Nacional aún pendientes. La estética de shell se deriva del laboratorio y no replica todavía cada detalle del frontend principal. OCR pendiente. La prueba de navegador usa Chromium, no Safari ni cámara física.

## Fase 3b — ampliar pruebas de interfaz
- La primera prueba Chromium (ejecución 47555791865) superó guardado, reapertura, edición, recarga, Balance, Sorteos y aislamiento del almacenamiento productivo.
- Se añade matriz Chromium/WebKit (Ubuntu 24.04) y pruebas de 16 resguardos sintéticos ya decodificados, incluidos múltiples, abonos, reducidas y condicionadas, además de un texto QR Bonoloto fabricado. Comprueba persistencia, edición sin pérdida de campos y ausencia de identificadores brutos. No equivale a una prueba física de cámara ni Safari iOS.
- Se corrige el código de sorteo obsoleto al cambiar fecha de Quíntuple recién reconocido, y se registra confirmación de los datos impresos de Nacional. Se evita renderizar resguardos incompatibles como si fueran válidos.
- Continúa pendiente una URL Pages de prueba: la rama de trabajo no se despliega automáticamente. No cambiar origen de Pages ni main sin autorización específica para publicar el subdirectorio independiente.

## Corrección de interfaz — conservar LotoScan original
Se genera la vista a partir del HTML y CSS reales de index.html, reutilizando cabecera, navegación, Inicio, Boletos (filtros y orden), selector de juegos, Sorteos y Balance, y sus renderizadores originales. Los datos provienen exclusivamente del nuevo servicio. Los formularios/escáner/resumen de v136 se mantienen en zona de estilos independiente. No se ejecuta la inicialización de producción; no se toca su clave local. Los textos de copia advierten de la limitación experimental. Se prueba el contrato visual básico y las regresiones de flujo en Chromium/WebKit. Falta contraste visual en iPhone y detalle de boleto frente a producción; no se declara paridad completa hasta validar.

## Corrección Lototurf en Sorteos
El filtro de la vista experimental rechazaba todos los registros LOTU por el marcador histórico `lototurf_C_R_semantics_pending_validation`. Se acepta exclusivamente este aviso conocido si los seis números, caballo y reintegro concuerdan con la combinación original y sus rangos. Otros avisos o incoherencias siguen excluidos. Etiqueta Caballo ganador en lugar de Complementario. Sin cambios en la fuente, automatización ni motor de premios.

## Tarjetas de varios pronósticos
Máximo dos filas originales; se destacan y ordenan las premiadas únicamente con desglose atribuible y resultado definitivo; el premio de resguardo (Joker, Millón, Elige8, reintegro) se indica aparte. Las múltiples muestran la selección original, no combinaciones generadas; los abonos indican número de sorteos. Se añaden metadatos de atribución por fila al cálculo ya existente de Quiniela, Quinigol y Lototurf, sin cambiar importes. La interfaz mantiene los estilos de producción y se aplica a Inicio y Boletos experimentales.

## Aciertos en el detalle del resguardo
Los números principales se destacan con el verde oliva existente para resultados comprobados, también en Primitiva, Gordo, EuroDreams y Lototurf; complementario y datos especiales conservan un tratamiento separado. En abonos se muestran las apuestas por cada fecha comprobada, sin mezclar aciertos de diferentes sorteos. No se modifican motores, importes, almacenamiento ni diseño general. Las pruebas incluyen comprobación de clases y color CSS efectivo.

## Copias y transición no destructiva
Por indicación del usuario, no se prioriza editar los resguardos antiguos de pruebas. La clave actual del escáner integrado se conserva sin cambios y no se lee ni se migra automáticamente la cartera antigua. Se permiten importaciones explícitas aditivas con confirmación, sin sustituir el contenido actual: IDs modernos iguales e idénticos se omiten, IDs diferentes se conservan incluso si sus combinaciones coinciden; un ID igual con datos diferentes cancela toda la operación. Las copias anteriores se importan como registros de consulta, con correspondencia exacta por multiplicidad para no repetir la misma copia, sin poder distinguir registros idénticos de copias antiguas independientes. El legado original queda intacto. No se habilita edición avanzada de legado; la migración de la app principal y la comprobación Safari real siguen pendientes. Los códigos privados históricos pueden estar presentes en copias anteriores y no se deben compartir. Se mantienen los Web Locks y el fallback no atómico entre pestañas.

## Auditoría de categorías, fase 1 (06/12/2026)
Se priorizan resguardos nuevos; no se desarrolla edición del legado ni migración automática. `tests/audit_integration_categories.js` construye recibos sintéticos a partir de 58 sorteos archivados y contrasta las categorías, complementos, Joker, El Millón, reintegros y determinadas múltiples contra importes del escrutinio y reglas documentadas. No utiliza el motor antiguo como oráculo ni consulta SELAE.

| Juego | Sorteos | Casos | Superados | Bloqueados | Fallos inesperados |
|---|---:|---:|---:|---:|---:|
| EMIL | 8 | 120 | 120 | 0 | 0 |
| BONO | 27 | 405 | 405 | 0 | 0 |
| LAPR | 11 | 484 | 484 | 0 | 0 |
| ELGR | 4 | 48 | 48 | 0 | 0 |
| EDMS | 8 | 112 | 98 | 14 | 0 |

Hallazgo abierto: EuroDreams 03/12/2026, primera categoría publicada 18.000.000 € y un acertante europeo; el validador solo contempla totales de 7.200.000 y 10.800.000 € en categoría 1. Bloquea el sorteo entero, incluso apuestas perdedoras o de categorías inferiores. No se asigna periodicidad ni importe de categoría excepcional sin norma oficial aplicable; los 14 casos pendientes se informan como bloqueados, no superados. Joker: importes fijos publicados pueden ser positivos con cero acertantes, no confundir con categorías de reparto sin importe. Pendiente completar abonos, todas las múltiples, promociones, deporte, hípica, Nacional, robustez ante datos alterados, y paridad con los casos históricos certificados. No se declara auditoría integral cerrada.

## Resolución EuroDreams — 06/12/2026
Fuente oficial: nota de prensa del 03/12/2026, https://www.loteriasyapuestas.es/f/loterias/documentos/EuroDrems/Notas%20de%20prensa/NOTA_DE_PRENSA_EURODREAMS_03_12_26.pdf . Confirma un acertante europeo (Suiza) y 50.000 EUR/mes durante 30 años, total nominal 18.000.000 EUR.
Normativa septiembre 2025, norma 8ª.1.bis, https://www.loteriasyapuestas.es/f/loterias/documentos/normativa/Normativa%20de%20los%20juegos/Normas_de_Eurodreams_Septiembre_2025.pdf : permite cuantías especiales acordadas a 30 años y reparto único del fondo equivalente a tres primeros premios cuando hay más de tres acertantes.
Se amplían las cuantías oficiales conocidas en el motor integrado (7,2 / 10,8 / 18 M EUR). El caso de 18 M equivale a 360 mensualidades; no se contabiliza como premio en metálico inmediato. El límite de tres primeros premios también aplica al nuevo importe especial. No se infieren nuevas promociones desconocidas ni se relajan controles de coherencia. Se elimina la excepción de los 14 casos bloqueados y se exige el resultado correcto en el corpus. Pruebas adicionales: seis aciertos sin sueño y sin acertantes, cinco aciertos, pérdida, varias apuestas con premio periódico y en metálico, reparto hipotético entre cuatro acertantes y rechazo de datos incoherentes. Los datos históricos y la automatización no se modifican. El laboratorio original v136 y el frontend de producción antiguo permanecen sin cambios; esta corrección es para el motor común.

## Auditoría fase 2 — múltiples y abonos
Referencia independiente por distribución hipergeométrica de aciertos y combinaciones, incluido sistema de cinco números fijos y número variable. Se contrastan todas las tallas de múltiples admitidas para los cinco juegos numéricos, múltiples de estrellas, Millón una vez por resguardo, Joker una vez por sorteo, reintegros, premios periódicos, importe teórico y calendario. Abonos completos y con fecha ausente; se comprueba cambio de año mediante históricos desplazados sintéticos (no representan resultados reales futuros). EuroDreams aplica las tres cuantías conocidas sin limitar a fecha concreta, pero cualquier promoción de cuantía desconocida sigue pendiente de certificación. Las tarifas futuras son estimaciones mientras no cambie la normativa.

{
  "EMIL": {
    "cases": 92,
    "passed": 92,
    "failed": 0
  },
  "BONO": {
    "cases": 72,
    "passed": 72,
    "failed": 0
  },
  "LAPR": {
    "cases": 84,
    "passed": 84,
    "failed": 0
  },
  "ELGR": {
    "cases": 80,
    "passed": 80,
    "failed": 0
  },
  "EDMS": {
    "cases": 72,
    "passed": 72,
    "failed": 0
  }
}

## Auditoría deportiva fase 3 — Quiniela y Quinigol
Se revisan normas 8, 9, 18–24 de Quiniela y Elige8 (octubre 2019, PDF oficial, pp. 7, 11–25). Elige8 premia el máximo publicado, no necesariamente 8: el motor ahora interpreta la categoría publicada, desarrolla únicamente los ocho partidos seleccionados del bloque 1, paga tantas apuestas como correspondan e impide resultados definitivos si el resguardo supera la categoría publicada. Para múltiples directas, condicionadas y las seis reducciones se contrasta el cálculo optimizado con expansión explícita. Las matrices 1,2,3,5 se revisaron contra las tablas oficiales; 4 y 6 reutilizan la transcripción previamente registrada y se contrasta su cálculo y número de columnas, no constituyen una segunda transcripción completa independiente. Quinigol: sencillas, seis columnas, múltiples por equipos y por partido, jornadas/temporadas erróneas y archivo incompleto. Casos especiales de Elige8 por debajo de ocho son sintéticos, no resultados oficiales nuevos. No se modifican la interfaz ni las automatizaciones ni los históricos. El motor de laboratorio y el frontend de producción antiguos permanecen sin cambios.
{
  "LAQU": {
    "cases": 626,
    "passed": 626,
    "failed": 0
  },
  "QGOL": {
    "cases": 288,
    "passed": 288,
    "failed": 0
  }
}

## Auditoría hípica fase 4 — Lototurf y Quíntuple Plus
Normativa de junio 2026: https://www.loteriasyapuestas.es/f/loterias/documentos/normativa/Normativa%20de%20los%20juegos/Normas_de_las_Apuestas_Hi%CC%81picas_junio_2026.pdf (normas 6–10, 17–23). Se contrasta el cálculo de las apuestas con expansión de referencia independiente y listas de participantes y retiradas congeladas del archivo ya documentado (no una nueva certificación de esas listas). Cinco jornadas por juego. Lototurf: siete categorías, reintegro, todos los dorsales 1–12, 19 dimensiones múltiples admitidas y hasta seis apuestas. Quíntuple: pronósticos por carrera, múltiples, parejas de quinta carrera, exclusión del mismo dorsal, sustitución cíclica y categoría especial pendiente de acreditar el derecho del resguardo único. Correcciones: verificar etiquetas de categoría, rechazar importes positivos inferiores al mínimo reglamentario de 1,50 EUR en categorías ordinarias y no aplicar automáticamente la sustitución a dorsales de Quíntuple que no consten ni como participantes ni como retirados. La norma 22.2 de Lototurf sí contempla dorsales fuera de relación de participantes. Pruebas de archivo incompleto, fuente final inválida y fechas futuras sintéticas. Empates y carreras suspendidas siguen requiriendo documentación específica; no se han certificado casos históricos de esas situaciones. No se toca el archivo de resultados, la interfaz ni las automatizaciones.
{
  "LOTU": {
    "cases": 1173,
    "passed": 1173,
    "failed": 0
  },
  "QUPL": {
    "cases": 1489,
    "passed": 1489,
    "failed": 0
  }
}

## Auditoría Nacional fase 5
Se construye una tabla independiente de importes para los 100.000 números de cada sorteo del manifiesto mediante distribución de premios por centenas, aproximaciones y terminaciones, con reglas de los modelos documentados previamente (88,102,82,101,105,108,112,113). La comparación con el motor común utiliza todos los números de las centenas premiadas, todas las pedreas/extracciones de cinco cifras, extremos de terminaciones, ejemplos de cada cuantía, muestreo determinista, importes oficiales transcritos en las pruebas anteriores, cantidad de décimos y todas las 100 parejas serie/fracción de cada especial. No equivale a contrastar cada número con el listado oficial ni a ejecutar el motor sobre el universo completo. Se verifican fondo Navidad, ausencia de especial ficticio y rechazo de archivos manipulados. Se refuerza el formato de número y código de sorteo, identidad del producto y validación de grupos no admitidos y reintegros. Los modelos desconocidos y el especial sin identidad suficiente quedan pendientes. Se mantienen los archivos históricos intactos. Contraste local de 13 sorteos representativos; Actions ejecutará todo el manifiesto. El código de barras impreso solo está certificado para Navidad 2025/26; no se amplía esa cobertura en esta auditoría.
{
  "82": {
    "draws": 1,
    "referenceNumbers": 100000,
    "cases": 910,
    "passed": 910,
    "failed": 0,
    "officialControls": 4
  },
  "88": {
    "draws": 2,
    "referenceNumbers": 200000,
    "cases": 1614,
    "passed": 1614,
    "failed": 0,
    "officialControls": 12
  },
  "101": {
    "draws": 1,
    "referenceNumbers": 100000,
    "cases": 910,
    "passed": 910,
    "failed": 0,
    "officialControls": 4
  },
  "102": {
    "draws": 3,
    "referenceNumbers": 300000,
    "cases": 2426,
    "passed": 2426,
    "failed": 0,
    "officialControls": 24
  },
  "105": {
    "draws": 1,
    "referenceNumbers": 100000,
    "cases": 988,
    "passed": 988,
    "failed": 0,
    "officialControls": 0
  },
  "108": {
    "draws": 1,
    "referenceNumbers": 100000,
    "cases": 3626,
    "passed": 3626,
    "failed": 0,
    "officialControls": 0
  },
  "112": {
    "draws": 3,
    "referenceNumbers": 300000,
    "cases": 2726,
    "passed": 2726,
    "failed": 0,
    "officialControls": 0
  },
  "113": {
    "draws": 1,
    "referenceNumbers": 100000,
    "cases": 901,
    "passed": 901,
    "failed": 0,
    "officialControls": 0
  }
}

### Ampliación del contraste local a todo el manifiesto
Se ejecutó el mismo script en los 27 sorteos restantes, en dos lotes, sin fallos. Total 40 sorteos y 4.000.000 números en las tablas de referencia; 35721 comparaciones efectivas del motor (incluidos estados pendientes esperados), con 44 controles de listas oficiales previamente transcritos. Desglose:

| Modelo | Sorteos | Casos superados |
|---|---:|---:|
| 82 | 1 | 910 |
| 88 | 18 | 14403 |
| 101 | 1 | 910 |
| 102 | 14 | 11257 |
| 105 | 1 | 988 |
| 108 | 1 | 3626 |
| 112 | 3 | 2726 |
| 113 | 1 | 901 |


## Auditoría transversal fase 6a — ciclo de vida (06/12/2026)
Se amplía `tests/test_integration_wallet_service.js` de 23 a 34 grupos, ejecutados con el código y los archivos históricos de la rama en un entorno JavaScript aislado. Los diez casos nuevos construyen resguardos normalizados de cada juego, comprueban paridad de datos e importes entre orígenes manual y reconocido, guardado, aviso de duplicado y aceptación de un resguardo distinto, reapertura, edición de importe sin cambiar identidad ni resultado, rechazo de fecha imposible, balance en céntimos, copia/restauración, eliminación y aislamiento de la clave de producción. El undécimo grupo comprueba conflicto de snapshot y fallo de escritura (cuota de almacenamiento simulada). La referencia para esta fase es el motor común, no una nueva auditoría matemática independiente. Las muestras hípicas pueden quedar pendientes al no inyectar el archivo complementario: se exige conservar ese estado, no convertirlo en pérdida.
Se añaden pruebas de navegador para cancelar la eliminación, cancelar una salida con cambios sin guardar, descartar cambios, eliminar y recargar sin alterar la clave original. Pendientes de confirmar en Chromium/WebKit; las pruebas de JavaScript no acreditan el funcionamiento de cámara ni Safari físico.
Hallazgo para la siguiente fase: `loadHistory`, `archivePromise`, `nManifestPromise` y `nationalRequests` mantienen promesas en memoria. Una sesión prolongada puede conservar el histórico anterior; incluso una fecha de Nacional ausente del manifiesto se cachea como null. Verificar y corregir actualización de boletos pendientes sin recarga completa y sin peticiones directas a SELAE. No se modifican motores, interfaz, datos históricos, producción ni automatizaciones en 6a.


## Auditoría transversal fase 6b — actualización en sesión (06/12/2026)
En `integration/app-shell.js` se sustituye la caché indefinida por una caché de archivos del repositorio con caducidad de 120 segundos por URL, deduplicación de peticiones concurrentes, tiempo máximo de petición de 15 segundos y conservación del último archivo recibido correctamente ante fallo de transporte. La aplicación comprueba la caducidad al navegar y, mientras esté visible en Inicio, Boletos, Sorteos, Balance o detalle guardado, cada 30 segundos y al recuperar foco/visibilidad; al recuperar conexión fuerza una nueva consulta. No se refrescan formularios ni borradores abiertos. El manifiesto de Nacional se vuelve a leer y las fechas que aún no existen no quedan bloqueadas por un null perpetuo. Se recalculan premios sin reescribir resguardos. No se consulta directamente SELAE.
Prueba aislada del código real de caché con reloj y fetch simulados: seis escenarios superados (petición concurrente única, fecha ausente, caducidad, publicación de los tres archivos, fallo de conexión con último histórico, fecha retirada del manifiesto al consultarla). Se añaden pruebas Playwright con publicación local simulada: Bonoloto premiado y no premiado, Lototurf con archivo complementario tardío, Nacional con entrada del manifiesto nueva, detalle abierto, cartera y Balance; comprobar que no se cambia el almacenamiento. Pendiente verificar Chromium/WebKit. La fase 6a anterior falló en ambos navegadores únicamente al seleccionar una fecha que correspondía a dos resguardos idénticos importados en la prueba; las 18 muestras y las copias habían pasado hasta ese punto. Se corrige el selector y se exige eliminar exactamente uno de los dos IDs, sin alterar los demás.
Limitaciones para 6c/6d: sin conexión se conserva el último histórico en memoria (no hay todavía un indicador explícito de antigüedad ni caché persistente offline). Un precio desconocido de Nacional guardado antes de publicar el sorteo no se completa automáticamente en el registro; auditar el tratamiento contable sin sustituir el importe indicado por el usuario. No se cambia producción, motores, fuentes oficiales, diseño ni automatizaciones.


## Auditoría transversal fase 6c — balance (06/12/2026)
Se amplía el servicio de cartera de 34 a 42 grupos superados en ejecución JavaScript aislada con los datos históricos de la rama. Ocho grupos adicionales contrastan importe desconocido de Nacional antes/después de publicación, prioridad del importe manual y conservación de tarifa previamente registrada, premio especial de EuroDreams de 50.000 EUR/mes por 360 meses, mensualidades de un abono parcialmente liquidado y posterior cierre, Joker/reintegro de abono parcial, siete combinaciones de Bonoloto múltiple con coste y reintegros, abono entre años, cartera mixta y coherencia de estados/filtros.
El precio inicialmente desconocido de un resguardo nuevo de Nacional se resuelve en Balance solo cuando el motor dispone del sorteo válido y su tarifa; no modifica el objeto guardado ni inventa coste para registros antiguos. Las mensualidades de días liquidados de un abono pendiente se muestran por separado, sin sumar al saldo monetario ni duplicarse al cerrar el abono. Se comprueba que los días pendientes impiden cerrar el total, se rechazan sumas fuera del rango entero seguro y se utiliza el indicador provisional por juego. Se mantiene la decisión anterior de imputar todo el abono a la fecha de su primer sorteo (no al día de cada premio ni a la fecha efectiva de pago), ahora explicada en la interfaz. Importes brutos calculados, no acreditan cobro ni descontarán impuestos. Se regenera el HTML experimental sin cambiar el diseño base.
En la ejecución 47663077336 el núcleo y las pruebas de ciclo de vida 6a pasaron; Chromium y WebKit fallaron en la muestra Lototurf de 6b porque el histórico del sorteo ya estaba presente, aun sin el archivo complementario. Se corrige el montaje de la prueba ocultando también ese sorteo hasta su publicación simulada. Se añade verificación visual del coste de Nacional recuperado y etiqueta provisional por juego. La nueva ejecución 47666116876 está pendiente de confirmación. No se toca main, automatizaciones, archivos oficiales ni motores.


## Auditoría transversal fase 6d — robustez y recuperación (06/12/2026)
En la ejecución 47666116876 se confirmó que el núcleo era correcto, pero los dos navegadores detectaron dos peticiones al manifiesto de Nacional donde se esperaba una. Causa: la vista previa de un décimo seguía consultando el manifiesto por su cargador antiguo, independiente de la cartera. Se unifican los cargadores del resumen y de la aplicación integrada; no se relaja la aserción de número de peticiones. Se añade aviso accesible de resultados sin actualizar o conexión interrumpida, se conserva el último archivo recibido correctamente en la sesión, se valida la estructura de los nueve catálogos y del manifiesto, y no se convierten escrutinios incompletos en pérdidas. Se informa explícitamente de fallos de lectura/escritura local, sin sustituir una cartera corrupta por otra vacía. La confirmación fallida deja el resguardo revisado disponible para reintento.
Pruebas reales de navegador incorporadas: interrupción de descargas con histórico en memoria, recarga de la página servida localmente sin archivos de resultados, llegada de escrutinio incompleto y posterior recuperación, fallo simulado de cuota de localStorage y reintento, cartera dañada preservada. En GitHub Actions 47667074797 se verifican los tres trabajos con conclusión success: wallet, Chromium y WebKit. Incluye toda la regresión 6a–6d, 18 muestras decodificadas sintéticas, actualización en sesión, recuperación de precio Nacional y pruebas de almacenamiento. A continuación se añaden tres grupos de pruebas del servicio (45/45 ejecutados aisladamente, frente a los 42 anteriores), incluidos los diez juegos sin histórico, categoría oficial ausente y almacenamiento inaccesible. Pruebas independientes de cartera: 14/14 superadas. Nueva ejecución 47667208795 pendiente en el momento de documentar.
Limitaciones explícitas: la prueba de recarga mantiene accesibles HTML y scripts y bloquea los archivos de resultados; no certifica el arranque en modo avión ni incluye service worker/caché persistente offline. Los resguardos confirmados sobreviven a una recarga mientras el navegador conserve localStorage; los borradores no confirmados no se guardan automáticamente. No se garantiza recuperación de datos borrados por el navegador ni sincronización entre dispositivos; la copia de seguridad es necesaria. La protección entre pestañas sin Web Locks sigue sin ser una transacción atómica. No se prueba cámara física. No se modifica producción, automatizaciones, archivos de resultados ni motores. Siguiente fase 6e: reconciliar main en una rama de integración, repetir regresión, y preparar un despliegue aislado antes de publicar producción.
