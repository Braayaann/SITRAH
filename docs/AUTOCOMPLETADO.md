# Comunas y valores anteriores

El formulario ofrece opciones desde dos caracteres. Se pueden elegir con clic o con las flechas y Enter; Escape cierra la lista. La búsqueda ignora mayúsculas y tildes. Elegir una opción no envía el formulario ni modifica otros campos.

El catálogo local contiene 346 comunas de las 16 regiones. Se muestra la región para distinguir nombres. El campo conserva el nombre «Comuna y ciudad» y admite escritura libre para domicilios extranjeros y antecedentes históricos.

Los campos de texto de identificación, prestador, supervisor, centro de costo y vínculo vigente consultan los valores guardados en solicitudes de la misma cuenta. La información se guarda al enviar correctamente una solicitud o corrección, mediante el mecanismo existente de PostgreSQL. No se almacenan pulsaciones ni borradores automáticamente, ni se comparte el historial entre usuarios. Las sugerencias siguen disponibles al volver a iniciar sesión o cambiar de computador.

No se sugieren contraseñas, cuentas bancarias, montos, fechas ni documentos. Una caída del servicio de sugerencias no bloquea la escritura ni el envío del formulario. No se requieren migraciones.

Los campos incluyen ejemplos y ayudas dentro de las entradas vacías. Los RUT de prestador y supervisor se presentan con puntos y guion (ejemplo: `12.345.678-5`), conservando la validación del dígito verificador. El pasaporte no se formatea como RUT. Los teléfonos tienen un selector de país con bandera SVG local y prefijo; Chile está seleccionado por defecto. Los celulares chilenos se presentan como `9 1111 2222`. El prefijo se guarda junto con el teléfono, y al pegar o seleccionar un teléfono internacional se reconoce su país cuando es identificable. Los datos anteriores se conservan: los números nacionales sin prefijo se interpretan como chilenos. En el contacto del requirente se puede seleccionar «Anexo interno (sin prefijo)». Las búsquedas de antecedentes ignoran la puntuación de RUT y teléfonos para encontrar los registros anteriores. El catálogo de prefijos y formato usa `libphonenumber-js`, y las banderas `country-flag-icons`, ambos con licencia MIT y versiones fijadas en package-lock.json. No se consulta un servicio externo al escribir.

Catálogo: https://github.com/juanbrujo/chile-regiones-comunas, archivo `data/benitogonzalezh-abbreviations.json`, descargado el 15 de diciembre de 2026. Se distribuye bajo licencia MIT, conservada en `frontend/src/chile-communes.LICENSE`. El formato original-simple del mismo proyecto se descartó porque contiene solo 342 comunas.
