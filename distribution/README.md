# Distribución pública aislada — fase 1

La carpeta generada contiene solo el shell PWA de producción, sus iconos, las cinco entradas JSON públicas necesarias y los resultados LN referenciados por su manifiesto. No incluye scripts de extracción, históricos internos, diagnósticos HTTP, workflows, pruebas, laboratorios, herramientas nativas ni configuración privada. Los motores que el navegador ejecuta localmente siguen siendo descargables; esta separación no equivale a cifrar u ocultar el frontend.

## Generación

Desde un checkout limpio de un commit de main, con Python 3.10+:

    python3 tests/test_public_bundle.py -v
    python3 distribution/scripts/build_public.py --output /ruta/nueva/public --report /ruta/inventario.json

La carpeta destino no debe existir. El informe de hashes queda fuera del directorio público. Los archivos se conservan byte a byte; los JSON públicos no se transforman ni se inventan resultados. Se validan estructura básica, referencias y presencia, no premios ni exactitud deportiva (competencia del V2). Los calendarios actuales pueden incluir metadatos de operación; revisar/minimizar sus campos antes de la migración comercial. Si se amplía el contrato de datos hípicos/deportivos, incorporar de forma explícita los nuevos archivos públicos y sus pruebas.

## Migración futura (no ejecutada)

1. Validar el paquete en entorno temporal, incluidos los diez juegos, lectura de JSON por iOS/Android, CORS y funcionamiento offline.
2. Elegir dominio y alojamiento comercial; configurar solo el directorio generado como raíz pública. Revisar límites de despliegue, caché y actualización de resultados, y coste del V2 en privado. Nunca vincular el checkout completo al alojamiento.
3. Probar un sistema de publicación automatizado con credenciales de alcance mínimo almacenadas como secretos. Publicar conjuntos coherentes desde un único commit; conservar versión anterior y no sobrescribir resultados válidos con incompletos.
4. Adaptar el endpoint nativo y la PWA de prueba, verificar paridad y exportación/importación de cartera entre orígenes.
5. Tras validar la nueva distribución y la continuidad del V2, cambiar la visibilidad del repositorio y retirar GitHub Pages según corresponda. No eliminar la URL actual antes de tener plan de transición y recuperación.

La CI de esta fase solo genera un artefacto temporal de revisión. No crea cuentas, no toca DNS, no publica en Cloudflare y no cambia visibilidad, workflows de sondeo ni aplicación actual.
