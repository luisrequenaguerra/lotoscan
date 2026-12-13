# Minimización y revisiones persistentes — 13/12/2026

Estado: prototipo aislado, sin despliegue. No hay datos ni credenciales de usuarios reales.

## Proyección de resguardos
receipt-projection.js construye una copia con campos permitidos por juego, validación de tipos, límites de tamaño y validación antes y después con el motor compartido. Excluye ID local, origen del registro, fecha de alta, objeto de precio, metadatos de cámara, fotos y QR bruto. Conserva amountCents cuando está presente por compatibilidad con el motor, y el origen/estado de evidencia imprescindible para la validación (no texto libre). Los códigos de Joker y El Millón son selecciones necesarias, no códigos de seguridad de cobro. Falta justificar si se pueden eliminar más campos sin alterar la comprobación. La ID remota deberá ser aleatoria y distinta de la ID local; el vínculo se conserva en el dispositivo.

35 aserciones ejecutadas en el entorno JavaScript de desarrollo: proyección, ausencia de metadatos ficticios, equivalencia de estado/premio con el motor para un resguardo sintético de cada uno de los 10 juegos sobre resultados publicados del repositorio, y rechazo de cinco entradas inválidas. No es cobertura exhaustiva de modalidades. El límite provisional de 15.000 caracteres puede excluir resguardos grandes válidos; deben permanecer comprobables localmente y la interfaz debe informar que no se ha activado su aviso remoto. No enviar el resguardo completo como alternativa.

## Revisiones persistentes
revision.sql se aplica después de storage.sql únicamente en base vacía de staging. Mantiene una cabecera por boleto durante la vida de la instalación, con revisión creciente. Retirar o liquidar el pendiente cierra la revisión; limpiar el aviso no reabre una revisión cerrada. Una edición o baja elimina ciphertext/rutas antiguas y cancela avisos todavía en cola. La eliminación de la instalación borra las cabeceras y los demás datos asociados. La inscripción y actualización requieren una operación atómica desde un endpoint autenticado. No autorizar cambios basados en un ID arbitrario suministrado por el cliente.

21 aserciones ejecutadas en SQLite local sobre los archivos storage.sql, revision.sql y revision.test.py; sus hashes Git coinciden con los archivos del repositorio. Cobertura: revisiones antiguas, liquidación, caducidad/eliminación, edición, cancelación, separación de dos instalaciones y limpieza. No incluye concurrencia de D1 ni envíos a proveedor. No garantiza eliminar una notificación ya aceptada por el proveedor.

## Pendiente antes de Cloudflare
Adaptador de acceso autenticado y transacciones reales, validación de suscripciones, contrato de publicación autenticado, persistencia de grupos/leases e intentos con IDs estables, pruebas de concurrencia y protección contra abusos. Probar despliegue de staging con datos sintéticos, sin facturación ni cambios de producción.
