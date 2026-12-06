# Manual técnico y despliegue de SITRAH en la Facultad

**Ventana propuesta** Del lunes 14 al viernes 18 de diciembre de 2026. Fecha, responsables y autorización a confirmar con TI y DEA.

## Calendario y responsables

| Día | Actividad | Responsable propuesto |
| --- | --- | --- |
| Antes del 14 | Confirmar decisiones pendientes, servidor y dominio, publicar la versión de piloto y cerrar UAT | DEA, Contabilidad, prácticas y TI |
| Lunes 14 | Verificar acceso, TLS, volúmenes, respaldos y restauración aislada. Confirmar ventana y autorización | TI y prácticas |
| Martes 15 | Desplegar versión aprobada, migrar y verificar desde el dominio institucional | TI con prácticas |
| Miércoles 16 | Capacitación y simulación por rol en el piloto | DEA, Contabilidad y prácticas |
| Jueves 17 | Revisar incidencias, resolver bloqueos y repetir casos afectados | DEA, TI y prácticas |
| Viernes 18 | Aceptar entrega, designar soporte y transferir operación | Facultad y prácticas |

## Decisiones y criterios de salida

- DEA confirma el prefijo definitivo. El valor inicial configurable es `CH` y el formato de los nuevos folios es `CH/0001/2026`. Cambiar el prefijo afecta solo futuros folios. Los anteriores conservan `SIT-año-id`.
- DEA y Gestión de Personas confirman la regla de referencia de la UTM, fecha o mes aplicable, redondeo, fuente y tratamiento de la igualdad. TI recibe el equivalente autorizado en CLP y la vía para el monto exacto. La aplicación compara el monto bruto contra el umbral configurado. El equivalente se administra con el procedimiento que la Facultad apruebe y la ruta queda registrada al clasificar el expediente. Si la regla exige un valor distinto para cada expediente histórico, es necesario ajustar la configuración por período antes de activar esa operatoria.
- DEA y Contabilidad entregan los Word aprobados y validan el respaldo de transferencia por cuota, el momento en que se habilita su trámite y el uso de un formulario actualizado. El flujo actual tramita en orden de mes y conserva un formulario firmado a nivel de expediente. Contabilidad confirma el límite operativo de cancelación antes del primer pago y el procedimiento institucional para rectificaciones posteriores.
- DEA confirma cómo se cubrirán licencias y cambios de responsables. El acceso del requirente se vincula a la cuenta que creó la solicitud. La visibilidad de un expediente de otra cuenta requiere un procedimiento institucional.
- TI confirma cuentas nominativas, acceso administrativo, dominio, TLS, autenticación institucional o excepción de piloto autorizada, monitoreo, respaldos y restauración ensayada. DEA y Contabilidad firman UAT sobre la misma revisión que se va a desplegar. TI aprueba explícitamente cualquier intervención sobre el servidor o sus datos.

## Preparar entornos

1. Partir de la revisión validada de la rama `dev-Jhosep`, registrar el hash e identificar las imágenes y configuración de la versión previa. La rama `deploy/aws-config` es un antecedente y requiere su propia revisión antes de usar su configuración.
2. Instalar Docker y Compose en el host autorizado. Preparar **piloto** con proyecto, puerto, base y medios separados. Usar solo expedientes ficticios. El `compose.yaml` liga el frontend a `127.0.0.1:8080`. Configurar el proxy institucional HTTPS hacia ese puerto y hacer que sobrescriba `X-Forwarded-Proto` y preserve el host. Mantener PostgreSQL, Django y los medios fuera del acceso público.
3. Crear un `.env` restringido a TI a partir de `.env.example`. Definir secretos aleatorios para `DJANGO_SECRET_KEY` y `POSTGRES_PASSWORD`, preservando el valor operativo del usuario de PostgreSQL si se reutiliza un volumen existente. Fijar `SITRAH_DEMO=0`, `DJANGO_HTTPS=1`, `DJANGO_ALLOWED_HOSTS` con el nombre institucional y `CSRF_TRUSTED_ORIGINS` con el origen HTTPS. Confirmar sincronización horaria y espacio de disco.
4. Definir `SITRAH_FOLIO_PREFIX`, `SITRAH_APPROVAL_THRESHOLD_CLP` como entero positivo en pesos y `SITRAH_APPROVAL_EQUAL_ROUTE` como `internal` o `comptroller`, con los valores autorizados. Los expedientes pendientes de clasificar requieren ambos parámetros.
5. Aprovisionar la carpeta de Word indicada por `SITRAH_TEMPLATES_DIR` y montarla en modo lectura. Nombres habilitados: `memo.docx`, `experticia.docx`, `cuota-unica-final.docx`, `cuota-intermedia.docx`, `informe-final.docx` y `formulario-bancario.docx`. Verificar que el usuario del servicio pueda leer archivos aprobados. La aplicación muestra Pendiente de publicación mientras el archivo no exista.
6. Aprovisionar cuentas con `docker compose exec backend python manage.py create_account <usuario> <rol> --name "<nombre completo>" --email "<correo>"`. Agregar `--unit "<unidad>"` al perfil requirente. Para una cuenta existente, TI puede asignar el perfil con `python manage.py access <usuario> <rol>` dentro del contenedor e incluir la unidad cuando corresponda. Confirmar los perfiles con sus titulares. Aplicada la migración de gestión de cuentas, TI puede dar permiso de gestión únicamente a la cuenta nominativa de Roberto con `docker compose exec backend python manage.py manage_user_access <usuario_academica>`. Su cuenta debe estar activa y conservar el perfil `academica`. Usar `--revoke` para retirar el permiso. Las cuentas operativas creadas o restablecidas desde la web requieren cambiar la contraseña temporal en el próximo ingreso.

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

3. Revisar `/api/health/` por HTTPS, cookies seguras y acceso con cuentas autorizadas. Comparar conteos de expedientes, cuotas y documentos con el respaldo, y comprobar que las migraciones `0005_dea_release` y `0006_account_management` estén aplicadas. Probar descarga autorizada y denegación de un expediente ajeno con datos de prueba en el piloto. En producción, usar exclusivamente las verificaciones y los datos que TI autorice.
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
