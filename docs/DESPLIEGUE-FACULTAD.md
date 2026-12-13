# Manual técnico y despliegue de SITRAH en la Facultad

**Ventana propuesta** Del lunes 14 al viernes 18 de diciembre de 2026. Fecha, responsables y autorización a confirmar con TI y DEA.

## Instalación nueva en la Facultad

La instalación de AWS queda como demostración. El servidor universitario usa el proyecto Docker `sitrah-facultad`, una base y un volumen de PDF nuevos, secretos propios y el modo demo desactivado. El alta inicial crea una sola cuenta nominativa de Dirección DEA con acceso a Gestión de usuarios y Estadísticas. Las cuentas y documentos de la capacitación corresponden al entorno de AWS o a otro piloto separado.

### Qué llevar preparado

- La revisión aprobada y el paquete de código. En un equipo con Docker y Buildx, preparar también las imágenes para la arquitectura del servidor. Si TI aún no confirmó la arquitectura y se quieren cubrir ambos casos, preparar `amd64` y `arm64` por separado.
- El manual por rol, los PDF ficticios para la capacitación y el acceso a AWS probado. Mantener ese material fuera de la instalación de la Facultad.
- Los valores institucionales que DEA confirme. Sin Word aprobados, las plantillas correspondientes aparecen pendientes de publicación.

Desde un checkout de la revisión aprobada, generar el paquete de respaldo para una instalación sin conexión a los repositorios de imágenes.

```sh
./scripts/preparar-facultad.sh amd64
./scripts/preparar-facultad.sh arm64
```

Si se usa el código entregado en otro equipo, extraerlo y ejecutar desde esa carpeta `./scripts/preparar-facultad.sh amd64 /RUTA/ABSOLUTA/codigo-entregado.tar.gz`, sustituyendo la arquitectura y la ruta.

Cada carpeta contiene `codigo.tar.gz`, `imagenes.tar.gz` y `SHA256SUMS` para su arquitectura. Los archivos de configuración se generan en el servidor. Llevar los archivos del paquete elegido y verificar con `sha256sum -c SHA256SUMS` en Linux. [Docker Buildx](https://docs.docker.com/reference/cli/docker/buildx/build/) · [Carga de imágenes](https://docs.docker.com/reference/cli/docker/image/load/)

### Qué pedirle a Roberto y a TI al llegar

1. Acceso al servidor autorizado con Docker Compose y su arquitectura. `uname -m` devuelve normalmente `x86_64` para `amd64` y `aarch64` para `arm64`.
2. Dominio HTTPS, puerto interno libre y proxy institucional. La configuración incluida supone que el proxy llega a `127.0.0.1:PUERTO` en el mismo host, conserva el encabezado `Host` y sobrescribe `X-Forwarded-Proto`. Si TI usa un proxy remoto o PostgreSQL administrado, TI debe adaptar esa conexión antes de abrir el acceso.
3. Usuario, nombre completo y correo institucional de Dirección DEA. La persona autorizada ingresa la contraseña dos veces en la terminal, con entrada oculta. No se copia a archivos, comandos ni mensajes.

### Arranque y alta inicial

En una carpeta nueva del servidor autorizado, extraer el código. Si se preparó el paquete de imágenes, cargarlo en el mismo Docker local antes de iniciar.

```sh
mkdir -p /RUTA/NUEVA
tar -xzf codigo.tar.gz -C /RUTA/NUEVA
docker load -i imagenes.tar.gz
cd /RUTA/NUEVA
./scripts/facultad.sh iniciar DOMINIO PUERTO --sin-compilar
./scripts/facultad.sh cuenta USUARIO "NOMBRE COMPLETO" CORREO
```

Reemplazar los valores en mayúsculas por los que entregue TI o Dirección DEA. Si aún no se cargaron imágenes y el servidor puede descargarlas y compilar, ejecutar `iniciar` sin `--sin-compilar`. El arranque aplica las migraciones y conserva la configuración privada en `.env.facultad`. El alta inicial exige una base y un almacenamiento vacíos. Para revisar servicios usar `./scripts/facultad.sh estado`.

Desde un equipo de la Facultad, abrir la URL HTTPS y comprobar que `/api/health/` devuelve `{"status":"ok"}`. Ingresar con Dirección DEA y verificar que aparezcan Gestión de usuarios y Estadísticas. La bandeja de expedientes y el listado de cuentas gestionables deben estar vacíos. Cerrar sesión tras verificar. Cada prueba con un expediente ficticio se hace en AWS o en el piloto separado. Consultar el [manual de usuario por rol](MANUAL-USUARIO.md) para la sesión.

Proteger `.env.facultad` y respaldarlo junto con la base y los documentos. Los pasos de [ventana autorizada](#ventana-autorizada) y [reversión](#rollback-y-recuperación) se aplican a las futuras actualizaciones de la instalación universitaria.

## Calendario y responsables

| Día | Actividad | Responsable propuesto |
| --- | --- | --- |
| Antes del 14 | Preparar paquetes, confirmar decisiones con DEA y ensayar en el piloto de AWS | DEA, Contabilidad, prácticas y TI |
| Lunes 14 | Recibir los datos del servidor, confirmar autorización y aplicar el arranque limpio | TI y prácticas |
| Martes 15 | Verificar la cuenta inicial y la URL institucional si queda pendiente | TI con prácticas |
| Miércoles 16 | Capacitación y simulación por rol en AWS o en el piloto separado | DEA, Contabilidad y prácticas |
| Jueves 17 | Revisar incidencias, resolver bloqueos y repetir casos afectados | DEA, TI y prácticas |
| Viernes 18 | Aceptar entrega, designar soporte y transferir operación | Facultad y prácticas |

## Decisiones y criterios de salida

- DEA confirma el prefijo definitivo. El valor inicial configurable es `CH` y el formato de los nuevos folios es `CH/0001/2026`. Cambiar el prefijo afecta solo futuros folios. Los anteriores conservan `SIT-año-id`.
- Dirección DEA responde obligatoriamente «¿Es mayor a 20 UTM?» al visar presupuesto. Sí determina Contraloría; No incluye el monto exactamente igual a 20 UTM y determina aprobación interna. Es una clasificación manual del monto bruto total, registrada con funcionario y fecha en el historial. No se calcula ni consulta la UTM desde el sistema.
- DEA y Contabilidad entregan los Word aprobados y validan el respaldo de transferencia por cuota, el momento en que se habilita su trámite y el uso de un formulario actualizado. El flujo actual tramita en orden de mes y conserva un formulario firmado a nivel de expediente. Contabilidad confirma el límite operativo de cancelación antes del primer pago y el procedimiento institucional para rectificaciones posteriores.
- DEA confirma cómo se cubrirán licencias y cambios de responsables. El acceso del requirente se vincula a la cuenta que creó la solicitud. La visibilidad de un expediente de otra cuenta requiere un procedimiento institucional.
- TI confirma cuentas nominativas, acceso administrativo, dominio, TLS, autenticación institucional o excepción de piloto autorizada, monitoreo, respaldos y restauración ensayada. DEA y Contabilidad firman UAT sobre la misma revisión que se va a desplegar. TI aprueba explícitamente cualquier intervención sobre el servidor o sus datos.

## Preparar entornos

1. Partir del commit aprobado para el despliegue, actualmente gestionado en `dev-Jhosep` e integrado en `main`. Registrar el hash e identificar las imágenes y configuración de la versión previa. La rama `deploy/aws-config` es un antecedente y requiere su propia revisión antes de usar su configuración.
2. Instalar Docker y Compose en el host autorizado. Preparar **piloto** con proyecto, puerto, base y medios separados. Usar solo expedientes ficticios. El `compose.yaml` liga el frontend a `127.0.0.1:8080`. Configurar el proxy institucional HTTPS hacia ese puerto y hacer que sobrescriba `X-Forwarded-Proto` y preserve el host. Mantener PostgreSQL, Django y los medios fuera del acceso público.
3. Crear un `.env` restringido a TI a partir de `.env.example`. Definir secretos aleatorios para `DJANGO_SECRET_KEY` y `POSTGRES_PASSWORD`, preservando el valor operativo del usuario de PostgreSQL si se reutiliza un volumen existente. Fijar `SITRAH_DEMO=0`, `DJANGO_HTTPS=1`, `DJANGO_ALLOWED_HOSTS` con el nombre institucional y `CSRF_TRUSTED_ORIGINS` con el origen HTTPS. Confirmar sincronización horaria y espacio de disco.
4. Definir `SITRAH_FOLIO_PREFIX`. Aplicar la migración `0007_case_exceeds_20_utm` antes de servir el nuevo código (el arranque Docker ejecuta migrate). Los parámetros anteriores de umbral en pesos dejan de utilizarse. Las rutas ya registradas se conservan. En expedientes que superaron presupuesto sin clasificación, Dirección DEA abre Solicitudes y completa «Clasificación pendiente de 20 UTM» sin cambiar la etapa.
5. Aprovisionar la carpeta de Word indicada por `SITRAH_TEMPLATES_DIR` y montarla en modo lectura. Nombres habilitados: `memo.docx`, `experticia.docx`, `cuota-unica-final.docx`, `cuota-intermedia.docx`, `informe-final.docx` y `formulario-bancario.docx`. Verificar que el usuario del servicio pueda leer archivos aprobados. La aplicación muestra Pendiente de publicación mientras el archivo no exista.
6. Aprovisionar cuentas con `docker compose exec backend python manage.py create_account <usuario> <rol> --name "<nombre completo>" --email "<correo>"`. Agregar `--unit "<unidad>"` al perfil requirente. Para una cuenta existente, TI puede asignar el perfil con `python manage.py access <usuario> <rol>` dentro del contenedor e incluir la unidad cuando corresponda. Confirmar los perfiles con sus titulares. Aplicada la migración `0009_dea_user_management`, TI habilita ambos apartados para la cuenta nominativa de Roberto con `docker compose exec backend python manage.py manage_user_access <usuario_direccion_dea>`. Su cuenta debe estar activa y conservar el perfil `direccion_dea`. La migración retira permisos anteriores de cuentas ajenas a Dirección DEA y deja la nueva asignación a cargo de TI. Usar `--revoke` para retirar el permiso. Las cuentas operativas creadas o restablecidas desde la web requieren cambiar la contraseña temporal en el próximo ingreso.

## Ventana autorizada

Ejecutar desde la revisión validada y usando el mismo proyecto Compose y volúmenes que se hayan inventariado. Para una instalación existente, construir imágenes con anticipación bajo etiquetas de candidato o guardar referencia por digest de las imágenes actuales para el rollback.

1. Poner el proxy en mantenimiento y detener los servicios de escritura. Verificar que no queden otros escritores. Desde el proyecto existente, generar una copia de DB y del volumen de medios en una carpeta protegida y conservar configuración y manifiestos.

   ```sh
   umask 077
   docker compose stop frontend backend
   docker compose exec -T db pg_dump -U sitrah -Fc sitrah > sitrah-pre-release.dump
   docker compose run --rm --no-deps -T backend tar -C /app/media -czf - . > sitrah-media-pre-release.tar.gz
   sha256sum sitrah-pre-release.dump sitrah-media-pre-release.tar.gz
   ```

   Verificar contenido, tamaño y permisos y ensayar la restauración en otro proyecto. En una instalación inicial, documentar los volúmenes vacíos y el procedimiento de recuperación.
2. Levantar el candidato. El comando de arranque de Django aplica las migraciones. Conservar los volúmenes existentes.

   ```sh
   docker compose up -d --build
   docker compose ps
   docker compose logs --tail=100 backend
   docker compose exec -T backend python manage.py showmigrations tramites
   ```

3. Revisar `/api/health/` por HTTPS, cookies seguras y acceso con cuentas autorizadas. Comparar conteos de expedientes, cuotas y documentos con el respaldo, y comprobar que las migraciones hasta `0009_dea_user_management` estén aplicadas. Probar descarga autorizada y denegación de un expediente ajeno con datos de prueba en el piloto. En producción, usar exclusivamente las verificaciones y los datos que TI autorice.
4. Habilitar el proxy tras la aceptación de TI y DEA. Registrar revisión, hora, responsable, resultados y canal de soporte. Monitorear fallos de ingreso, subida, migración, clasificación y registro de pagos.

## Rollback y recuperación

1. Si falla la migración, existe acceso indebido, faltan datos o queda bloqueado un flujo crítico, mantener o reactivar mantenimiento, detener escrituras y guardar logs. Registrar la incidencia y la última mutación válida.
2. Conservar copia de la base y los PDF del intento. Si hubo escrituras después del corte, TI y DEA deben reconciliar esos cambios antes de sustituir datos. La versión antigua desconoce cancelaciones lógicas y el flujo nuevo de cuotas, por lo que volver solo a la imagen anterior con la base actual puede exponer estados incorrectos.
3. Restaurar el respaldo previo de PostgreSQL y medios como par, primero en una instancia aislada con la revisión e imágenes anteriores. Usar una base vacía y un volumen vacío para verificar sin sobrescribir datos.

   ```sh
   docker compose exec -T db pg_restore -U sitrah --exit-on-error -d sitrah < sitrah-pre-release.dump
   docker compose run --rm --no-deps -T backend tar -C /app/media -xzf - < sitrah-media-pre-release.tar.gz
   ```

4. Validar `/api/health/`, conteos, expedientes y apertura de adjuntos, y dar seguimiento al trabajo posterior al corte. TI aplica la restauración o el cambio de instancia autorizado y reabre el acceso después de validar con DEA. Registrar hora y responsables. Conservar el intento fallido según la política institucional.

## Alcance operativo

Las firmas y los intercambios con Contraloría se gestionan en los canales institucionales. SITRAH registra su resultado, conserva los PDF y muestra la aprobación al requirente. Quedan por programar el correo automático y una eventual integración con el firmador si la Facultad los solicita.
