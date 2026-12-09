# Cartera nativa — fase 1, aislada

Prototipo de persistencia que utiliza la interfaz de Capacitor Filesystem v8, en Directory.Library (no Cache), y el validador de cartera existente. La aplicación instalada aún NO usa este módulo. Sin dependencia nueva ni cambios en la PWA, V2, permisos o calendarios.

Dos archivos alternos conservan la última versión verificada y la anterior. Cada instantánea tiene revisión y SHA-256, verificados tras leerla. No se sobrescribe la última versión válida al guardar. Si se detecta daño, se bloquean escrituras; la copia válida restante se ofrece para lectura/exportación cuando se integre. Un error de lectura no se trata como cartera vacía. No se sincronizan boletos con ningún servidor.

Ejecutar: node --test native/storage/native-wallet-store.test.mjs (Node 22). Las pruebas usan un adaptador simulado, no el plugin real ni un dispositivo. No se promete durabilidad fsync, cifrado, protección contra desinstalación o copia de sistema. SHA-256 detecta corrupción accidental, no autentica datos frente a un atacante. Dos archivos ausentes se tratan como primer inicio; sin un marcador persistente independiente no se distingue de una eliminación total.

Siguiente fase: instalar el plugin compatible, incorporar el adaptador al bundle nativo, revisar su manifiesto de privacidad de Apple y política de copias del sistema, esperar a que open termine antes de mostrar la cartera y sustituir la mutación nativa por save asíncrono confirmado antes de mostrar éxito. Diseñar pantalla de recuperación y exportación con acción expresa; no restaurar ni sobrescribir datos degradados en silencio. Validar en compilaciones y dispositivos reales. Mantener la exportación/importación existente para migrar desde PWA, sin borrar datos originales.
