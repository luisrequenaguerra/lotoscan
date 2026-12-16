# Investigación hípica universal — 16 diciembre 2026

Solo investigación. No publicar premios ni modificar los archivos de producción.

## Galope

- Ejecución 49898281914: cinco respuestas HTML HTTP 200, 26 carreras, 15 contrastadas contra el archivo complementario sin diferencias. Una página por hipódromo. Sin consultas SELAE ni PDF.
- Ejecución 49900947240: 17 pruebas anteriores + 4 pruebas candidatas; 40.320 combinaciones simples de Pineda; los cuatro motores aceptan el programa GHA histórico de Drive y rechazan cinco mutaciones cada uno. El nuevo parser se probó con HTML reconstruido del histórico, no con las respuestas originales de la primera ejecución.
- Lasarte (13/09/2026): JCE https://jockey-club.es/datos-de-jornada/?date=20260913&id=3 ; ganadores 2,3,5,4,1 y segundo de quinta 4. Contraste externo RTVE https://www.rtve.es/rtve/20260914/sorteo-lototurf-quintuple-plus-del-domingo-13-septiembre/17223607.shtml (también caballo Lototurf 4).
- Sanlúcar (21/08/2026): JCE https://jockey-club.es/datos-de-jornada/?date=20260821&id=10 ; ganadores 1,2,1,1,3 y segundo de quinta 7. Contraste externo https://www.todoslossorteos.com/quintuple-plus/resultados/resultados-quintuple-plus-sorteo-del-viernes-21-de-agosto-de-2026.html ; Lototurf oficial https://www.loteriasyapuestas.es/es/lototurf/resultados/lototurf-resultados-del-21-de-agosto-de-2026 caballo 1. No se han importado resultados históricos ni se han certificado retirados de estas dos reuniones de manera independiente.
- Pendiente: contraste directo QUPL de SELAE para las dos jornadas ausentes del histórico, evidencia independiente de asignación de carreras, pruebas con HTML original, estabilidad de acceso, rectificaciones y empates que afectan premios.

## Trote

Calendario público: https://federaciobaleardetrot.com/calendarioCarreras.php?anyo=0
Páginas de carrera con programa (idTipo=1), clasificación (idTipo=3) y acta (idTipo=4). Los enlaces de muestra son solo puntos de partida de investigación, no asignaciones SELAE.
La jornada de Son Pardo 12/11/2026 utiliza las carreras físicas 2–6. No deducir IDs por consecutividad, ni selección por ganadores, ni asumir que las primeras cinco carreras pertenecen a SELAE.
La prueba FBT tiene un máximo de cinco peticiones al host, espaciadas y sin reintentos ante fallo; no descarga PDF ni consulta SELAE. Examina enlaces anunciados y cabeceras de tablas. La muestra Manacor no implica que la reunión forme parte de las apuestas SELAE.

### Evidencia FBT posterior

- Ejecución 49904552105: cinco HTTP 200; calendario general sin tabla de eventos en HTML visible; enlaces de carrera, horarios y páginas de reunión `jornada.php?idPrograma=57496` (Son Pardo) y `57507` (Manacor).
- Ejecución 49906587954: tres pruebas unitarias aprobadas; ocho peticiones FBT, cero PDF y cero SELAE. Las cinco carreras de Son Pardo coinciden con el histórico y con los ganadores oficiales; dos retirados y 24 participantes no clasificados (15 abandonos, 9 descalificaciones). La primera carrera de Manacor coincide con su programa, sin certificación SELAE. Se descubren 18 carreras físicas en esa reunión.
- El nuevo extractor FBT valida identidad, ordinal, reunión y enlaces anunciados; conserva estados de abandono y descalificación por separado. La asignación SELAE debe provenir de una fuente independiente; no se deduce por el nombre PREMIUM, los ganadores ni los ordinales por sí solos.
- Siguiente prueba: inspeccionar el HTML del calendario, enlaces de reunión y scripts públicos de eventos, y el índice JCE. Cuatro consultas como máximo, sin ejecución de scripts externos ni seguimiento de endpoints no inspeccionados.
