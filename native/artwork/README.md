# Recursos gráficos nativos — preparación aislada

Origen único: icons/icon-512.png, el icono aprobado de la PWA. Se conserva sin modificar. El generador produce un icono opaco de 1024 px para iOS y Android clásico (reescalado del original de 512 px), dos capas para icono adaptativo Android y una pantalla de arranque de 2732 px con fondo marfil y el icono centrado. Se propone la misma apariencia en modo oscuro para conservar identidad. Los tamaños, color del fondo y máscara adaptativa requieren revisión visual en dispositivos; no son una aprobación de diseño definitiva.

    python -m pip install Pillow==12.0.0
    python native/artwork/test_assets.py -v
    python native/artwork/generate_assets.py --output /ruta/temporal/assets

La CI produce un artefacto con los cinco PNG, sin cambiar PWA ni proyectos compilados. Tras validar, conectar los recursos a la generación de plataformas usando la herramienta de assets de Capacitor únicamente con --ios o --android; nunca --pwa. Comprobar los recursos dentro del APK y el producto iOS, no solo el directorio fuente. Android 12+ limita el arranque del sistema a icono y fondo; no se garantiza una imagen a pantalla completa. El icono de 1024 px está interpolado; si se necesita más nitidez, recuperar o reconstruir el original de alta resolución aprobado antes de publicar. No se utilizan marcas oficiales de SELAE.

Documentación: https://capacitorjs.com/docs/v8/guides/splash-screens-and-icons
