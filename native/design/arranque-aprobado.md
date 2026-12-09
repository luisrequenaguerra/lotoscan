# Dirección gráfica de arranque aprobada

Decisión del usuario: usar la animación de la propuesta 03, a 10 segundos por vuelta, en verde oliva (#495738) sobre marfil (#f5f3ed). Tapa y pedestal inmóviles, barras geométricas nítidas de diferente grosor, hueco central negativo. Mantener el icono instalado original con degradado; no sustituirlo.

- La pantalla estática nativa debe compartir fondo y silueta con el primer fotograma de la animación, sin destellos ni saltos de tamaño.
- El arranque animado debe enlazar con Inicio en la misma gama oliva/marfil. Mantener la distribución, tipografía, navegación y colores identificativos de los juegos. No rediseñar ni cambiar la PWA de producción sin previsualizar y validar.
- 10 segundos es el periodo de una rotación completa, no la duración de la pantalla de arranque. Mostrar solo el tramo que corresponda a la carga real; no esperar una vuelta completa ni bloquear el acceso artificialmente.
- Respetar la preferencia del sistema de reducir movimiento, usando el primer fotograma estático.
- Revisar la composición real en iOS y Android; las limitaciones de las pantallas de lanzamiento de los sistemas pueden requerir soluciones distintas. La maqueta de navegador no es una captura nativa.

En este cambio solo se fijan las preferencias en la maqueta existente. Quedan pendientes adaptación de los recursos nativos, transición real y revisión visual de Inicio.
