# Bonoloto: primera muestra QR (anonimizada)

Se observó en una fotografía real una estructura de siete campos separados por punto y coma: `A=<identificador>`, `P=2`, `S=<sorteo y fecha>:1`, `W=0`, `.1=<12 dígitos>.2=<12 dígitos>`, `T=<identificador>`, `R=<dígito>`.

Las dos selecciones están concatenadas sin punto y coma intermedio. Cada una tiene seis números de dos dígitos; R coincide con el reintegro impreso, común al resguardo. S coincide con la fecha y número de sorteo impresos. La muestra contiene dos apuestas ordinarias y un único sorteo. El precio impreso es 1,00 EUR. No se ha identificado un campo de importe. P=2 y W=0 son valores observados, no especificaciones oficiales confirmadas.

Se admite únicamente esta familia por ahora. No se infiere que P sea por sí solo un identificador de juego; no se interpreta W ni T. Se rechazan múltiples, otras cantidades de apuestas, otros valores de P/W, campos inesperados y varios sorteos. No se publican fotografía, QR original, selecciones reales ni identificadores. Las pruebas usan datos ficticios. El parser entrega datos para revisión y no calcula premios ni precio; el importe queda desconocido. Falta integrar el modelo compartido, contrastar reintegro a nivel de resguardo, tarifas y motor de premios antes de desplegar.
