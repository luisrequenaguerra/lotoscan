# LotoScan experimental: modo sin conexión
Base: main 475a87f0c2468591b0d8a8a4e561f2770a9873ca. Se conservan las versiones actuales de los motores, automatizaciones y resultados.
- Iconos: se reutilizan literalmente GAME_ICON_PATHS y gameIcon de index.html, aprobados en PR #141. Se aplican a Inicio, Boletos, Balance, Sorteos y ambos selectores. Se conserva la paleta de los selectores y el celeste de Quinigol.
- El service worker se registra exclusivamente en integracion-app/. Instala el HTML, cuatro scripts propios y CSS como un conjunto. Para cada publicación de cualquiera de esos seis recursos hay que incrementar RELEASE en sw.js en el mismo commit. No se fuerza la activación mientras queden pestañas con la versión anterior; cerrar y abrir cuando se actualice. No altera el service worker ni la aplicación principal.
- Almacenamiento público separado: Cache Storage e IndexedDB independientes (cada uno con máximo 64 archivos, 5 millones de caracteres por archivo). Se recupera la copia válida más reciente: los archivos de resultados se guardan tras validar su estructura, se revalidan por red con TTL en memoria y se recuperan de caché al fallar la conexión. Los motores mantienen sus validaciones y no se cambia el histórico oficial. No se guardan fotos, QR ni boletos en Cache Storage ni en IndexedDB de resultados. La cartera sigue en localStorage.
- Los lectores JS externos existentes solo se guardan cuando se cargan correctamente con CORS; no se precargan ni se garantiza que estén disponibles en una primera sesión offline. No se modifica la lógica de reconocimiento. OCR y cámara física siguen pendientes de certificación.
- El primer arranque requiere conexión y una instalación exitosa del service worker. Se pueden usar offline los resultados previamente consultados, no todos los archivos del histórico nacional. Safari puede eliminar datos por cuota o políticas de almacenamiento. Sin resultados, el boleto sigue pendiente.
- Se añade prueba aislada en Chromium/WebKit: arranque nuevo documento con conexión bloqueada y caché pública eliminada deliberadamente (la copia IndexedDB debe sobrevivir), consulta de boleto premiado, Sorteos, Balance, guardar otro pendiente, reconectar, verificar persistencia y scope. No se consulta SELAE ni se usa un boleto real.

## Prueba de aceptación en iPhone (sin cámara ni boletos físicos)
Realizar después de publicar únicamente la ruta experimental `/lotoscan/integracion-app/`. No probar sobre la cartera principal ni borrar los datos de Safari.
1. Con internet, abrir la ruta experimental en Safari, visitar Sorteos y Boletos y esperar a que finalice la carga. Si se usa el icono de inicio, comprobar también ese modo por separado.
2. Introducir un boleto ficticio de Bonoloto con dos apuestas y reintegro, para un sorteo futuro. Debe quedar pendiente. Exportar una copia en Archivos y conservarla.
3. Activar modo avión y desactivar Wi-Fi. Cerrar la pestaña y abrir de nuevo la ruta experimental. Debe arrancar y mostrar el mismo boleto, los últimos sorteos descargados y el balance. Los resultados sin descargar deben permanecer pendientes.
4. Introducir un segundo boleto ficticio de cualquier juego, guardar y cerrar. Reabrir sin red: ambos deben estar presentes.
5. Recuperar internet, visitar Sorteos y comprobar que desaparece el aviso de conexión al cargar correctamente los datos. No debe cambiar la identidad ni el contenido de los boletos.
6. Importar la copia del paso 2: debe reconocer el boleto existente, sin duplicarlo ni eliminar el segundo.
7. Si se comprueba la instalación desde la pantalla de inicio, repetir apertura offline y restauración en ese contexto; no asumir que Safari y una web instalada comparten almacenamiento.

## Criterios de publicación
- Chromium y WebKit deben completar la batería con cero errores JavaScript no capturados, incluidos los cambios de versión y la restauración.
- La PR debe conservar los datos oficiales y los cambios de interfaz de main. Publicar primero solo la ruta experimental; no sustituir la aplicación de la raíz.
- La prueba física en iPhone es necesaria antes de promover la raíz. El entorno de CI usa WebKit de escritorio y no certifica por sí solo Safari iOS.
- La copia de seguridad es un archivo local no cifrado: no enviarlo a servidores ni compartirlo públicamente. No existe sincronización automática entre dispositivos.
- No migrar automáticamente la cartera original ni borrar su clave. Antes de promover, definir una importación verificable y reversible y mantener el respaldo original; los registros históricos incompatibles no se deben presentar como premios verificados.
