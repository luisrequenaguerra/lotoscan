# LotoScan — base nativa (fase 1)

Este directorio es independiente de la PWA publicada. El HTML y los motores se generan desde las fuentes comunes del repositorio; no se mantiene una segunda interfaz.

- Capacitor 8.6.3, versión de mantenimiento fijada en los cuatro paquetes.
- Identificador provisional: com.lotoscan.app. Confirmar disponibilidad e identidad de desarrollador antes de registrar las apps.
- `npm install`, `npm run build`, `npm test` desde native/.
- `npm run add:android` o `npm run add:ios` para crear las plataformas; `npm run sync` para sincronizar. iOS requiere macOS/Xcode; Android requiere JDK/SDK.
- El bundle local no incluye históricos ni archivos de operación V2; consulta los JSON públicos de GitHub Pages por HTTPS. La caché de resultados existente permanece, pero queda por verificar CORS y persistencia real de WKWebView y Android WebView.
- Los decodificadores QR y códigos de barras van empaquetados con sus licencias para no depender de CDN.
- No se ejecuta service worker de la PWA en el bundle nativo. Las futuras versiones instalables se distribuirán mediante las tiendas.
- Pendiente: proyectos nativos definitivos, permisos de cámara, zonas seguras, copia/recuperación nativa robusta, política de privacidad, AdMob y pruebas reales. La cartera PWA y la nativa tienen orígenes distintos; no migran automáticamente.
- No usar logotipos oficiales de terceros sin verificar autorización. Mantener los actuales.

## Fase 2: primeras compilaciones de comprobación

El workflow `build-capacitor.yml` genera Android debug (APK de pruebas, no de producción) en Ubuntu/JDK 21 y compila iOS para simulador en macOS 26/Xcode sin firma. No se publica nada en las tiendas ni se usan credenciales de desarrollador. El APK queda como artefacto temporal de GitHub Actions; el binario de simulador no se puede instalar en un iPhone físico.

Las plataformas se generan en cada ejecución desde el bundle común. La compilación no valida todavía permisos, iconos nativos, cámara real, conectividad ni persistencia en dispositivos; estas tareas preceden a TestFlight y Google Play.
