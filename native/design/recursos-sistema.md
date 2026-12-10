# Recursos de lanzamiento del sistema operativo

Después de cap add/sync, `python design/configure-artwork.py android` o `ios` (Pillow 12.0.0) instala los recursos de marca en las plataformas generadas. `--check` verifica tamaños, contenido y configuración. Las compilaciones CI ejecutan ambos pasos. No altera archivos de la PWA.

El icono instalado se deriva del PNG original de 512 px (iOS reescalado a 1024). El marco estático del arranque toma las mismas rutas geométricas de startup.mjs que la animación aprobada. iOS centra un recurso de 150pt sobre fondo marfil; Android usa el icono vectorial y fondo marfil de Theme.SplashScreen, más imágenes de respaldo. El tamaño real en Android depende de las reglas del sistema y la máscara del dispositivo; no se garantiza continuidad píxel a píxel en todos los tamaños. Se conserva el degradado del icono instalado. No se usa un generador que pueda modificar el manifest PWA.

Pruebas pendientes: compilación de recursos por Gradle/Xcode, comparación visual estática/animada, tiempo de transición y comprobación en teléfono real. Las verificaciones de archivos fuente no sustituyen una captura del sistema. La rama consolidada incluye la declaración de permisos de cámara, pero no integra aún el almacenamiento. El color oliva/marfil se limita al lanzamiento; la interfaz interior permanece idéntica a producción.
