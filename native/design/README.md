# Integración del arranque aprobado, fase 1

El generador incorpora al bundle nativo la animación de la propuesta 03 con periodo de 10 s, barras geométricas y colores #495738/#f5f3ed. Extrae las nueve barras y traza el contorno fijo del PNG aprobado. SVG estático y animación comparten la misma geometría; la PWA no cambia. El arranque se retira al inicializar la interfaz, sin esperar datos remotos. Se desvanece durante 280 ms, con salida de seguridad y sin bloquear pulsaciones; si el sistema solicita reducir movimiento, no gira. No se repite al navegar entre pantallas.

El verde oliva sobre marfil se aplica exclusivamente a la pantalla de lanzamiento, estática y animada. Por indicación expresa del usuario se conserva íntegramente el diseño de la interfaz principal de producción, incluidos fondo, cabecera, tarjeta de escaneo, tipografía, títulos, colores, iconos y navegación. Las pruebas comparan estilos calculados del bundle nativo con la PWA de referencia. CI prueba la geometría y apertura del bundle web nativo en Chromium/WebKit, incluida la ausencia de red, y genera capturas de Inicio. No equivale a una captura de dispositivo.

Pendiente: aplicar el mismo primer fotograma y fondo a las pantallas estáticas reales de iOS/Android, conectar los recursos gráficos del PR #158, y validar la transición en un dispositivo firmado. No se cambia el icono instalado de la PWA. 
