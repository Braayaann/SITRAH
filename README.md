# SITRAH · Sistema de Tramitación de Honorarios

Primera versión local para la Facultad de Filosofía y Humanidades de la Universidad de Chile. Incluye frontend React, API Django, PostgreSQL y un proxy Nginx. El código usa los materiales de la segunda reunión como referencia y el correo de Roberto como confirmación del orden. Los datos de demostración son ficticios.

Si te estás incorporando al equipo, empieza por la [guía de incorporación](GUIA-INCORPORACION.md): contexto, acuerdos, flujo, perfiles y pasos para probar la versión actual.

## Versión candidata · Reunión DEA de diciembre

- [Manual de usuario y capacitación](docs/MANUAL-USUARIO.md)
- [Acceso por correo y actualización de cuentas existentes](docs/ACCESO-POR-CORREO.md)
- [Recuperación por Gmail y Mi perfil](docs/RECUPERACION-Y-PERFIL.md)
- [Pruebas de aceptación con funcionarios](docs/UAT-DEA.md)
- [Manual técnico, despliegue y rollback](docs/DESPLIEGUE-FACULTAD.md)

## Cambios del 12 de noviembre

- **Docencia por jerarquía:** la unidad indica las horas lectivas y no lectivas y envía sin monto ni cuotas. En Disponibilidad presupuestaria, el perfil Dirección DEA registra el cálculo que realizó la DEA y luego visa. Las tarifas no se calculan automáticamente.
- **Docencia por curso y otras actividades:** la unidad registra el bruto y las cuotas por mes. Las fechas deben quedar dentro del mismo año; se eliminó el límite automático de seis meses. En febrero se bloquean solo las solicitudes nuevas.
- **Devoluciones:** la unidad corrige y reenvía. El sistema vuelve al área que devolvió y repite las revisiones anteriores afectadas: presupuesto si cambian horas, monto, cuotas o financiamiento; Académica si cambia la pertinencia o el respaldo académico; Secretaría DEA si cambian documentos o antecedentes administrativos. Una devolución de Contabilidad exige adjuntar un PDF corregido y vuelve directamente a Contabilidad.
- **Formulario bancario firmado.** La unidad requirente puede adjuntar el PDF al crear o corregir una solicitud. Durante la tramitación, la unidad, Secretaría DEA y Dirección DEA pueden adjuntarlo o reemplazarlo. Contabilidad puede consultarlo a partir del decreto y debe verificarlo antes de registrar el pago. El PDF bancario queda fuera del ZIP de antecedentes.
- **Gestión de Personas:** tras las visaciones se habilita la descarga conjunta de antecedentes y un analista puede tomar el expediente. Las declaraciones juradas se adjuntan en elaboración y se devuelven firmadas junto con el convenio; no se exigen al crear la solicitud.

Para actualizar una instalación de demostración anterior, conserva la misma carpeta o el mismo nombre de proyecto de Compose, copia los archivos nuevos y ejecuta `docker compose up --build`. Las migraciones agregan los campos sin reiniciar los volúmenes. Los expedientes anteriores conservan su tipo de docencia. Los valores bancarios históricos se conservan en la base de datos, fuera de la interfaz y de la API. Para pagar se requiere el PDF firmado.

## Levantar con Docker

Requiere Docker Desktop en ejecución (contenedores Linux) o Docker Engine con Compose. Abre PowerShell dentro de la carpeta `sitrah` y ejecuta:

```powershell
docker compose up --build
```

Una vez iniciados los servicios, abre **http://localhost:8080**. Solo se expone el frontend en la interfaz local; PostgreSQL y Django están en la red interna de Compose. Las migraciones se aplican al iniciar. La base de datos y los documentos persisten en volúmenes distintos.

```powershell
docker compose ps
docker compose logs -f backend
docker compose exec backend python manage.py test
docker compose down
```

`docker compose down` conserva los volúmenes. La API de salud está en `/api/health/`. Si no carga enseguida, revisa el estado de los servicios y el registro del backend.

## Probar una solicitud

El formulario del requirente conserva las siete secciones del prototipo revisado el 12 de noviembre. En docencia por jerarquía se omite Financiamiento: la unidad informa horas y antecedentes, y Dirección DEA registra posteriormente el monto, centro de costo y cuotas. En docencia por curso o diplomado y otras actividades se informa el monto en CLP y se distribuye manualmente en una grilla mensual; los meses sin pago quedan vacíos y se muestran cantidad de cuotas, total y diferencia. Se mantienen las reglas del piloto sobre montos distintos y suma exacta.

La fecha se asigna en el servidor y la unidad proviene de la cuenta. El formulario incorpora jornada, horas semanales y totales, supervisión con RUT, viáticos condicionales y tipo de certificado. El formulario bancario firmado se adjunta únicamente en PDF y puede quedar pendiente hasta antes del pago. Se solicitan al inicio memorando, CV, identificación y certificado de experticia independiente obligatorio; el PDF de título o afín es opcional; las declaraciones juradas se incorporan al elaborar el convenio. Un pasaporte no exige automáticamente un permiso laboral: los respaldos adicionales y la procedencia del circuito los revisa DEA. Estos ajustes reproducen la propuesta del formulario y no constituyen una aprobación institucional de los puntos pendientes.

Para verificar las reglas del formulario: `npm --prefix frontend test`. La compilación sigue usando `npm --prefix frontend run build`; las pruebas de la API se ejecutan con `python manage.py test` desde `backend/`.

Las cuentas aparecen en la pantalla de acceso con `SITRAH_DEMO=1`. Todas usan la clave de ejemplo **Sitrah-Demo-2026**.

1. Ingresa como `requirente`. Completa el formulario por pasos y adjunta PDF ficticios. Usa por ejemplo el RUT de prueba `12.345.678-5`. Para probar una solicitud sin monto, selecciona «Docencia por jerarquía».
2. Ingresa como `secretaria_dea` y abre la solicitud de tu bandeja. Puedes devolver con un motivo o visar. Después, ingresa como `direccion_dea` y visa la disponibilidad presupuestaria.
3. Ingresa como `academica`. En «Acción» puedes solicitar aprobación a Extensión (`extension`), Pregrado (`pregrado`) o Postgrado (`postgrado`). Cambia a la cuenta correspondiente para responder y luego vuelve a `academica`. Puedes usar el expediente académico de demostración para probar esta rama sin completar el formulario.
4. Tras la visación de Académica y `decanato`, `personas` adjunta el convenio y ambas declaraciones, y registra el número de convenio. `requirente` devuelve los tres PDF firmados; `personas` registra la firma de autoridad, el resultado de la aprobación interna o de Contraloría y el decreto. Dirección DEA responde «¿Es mayor a 20 UTM?» al visar presupuesto: Sí deriva a Contraloría y No a aprobación interna. La clasificación manual queda en el historial y no depende de un umbral en pesos configurado en el servidor.
5. La unidad adjunta boleta y certificado de la cuota en trámite, más el informe de labores en la última. `contabilidad` revisa o devuelve los respaldos a la unidad. Tras verificar el formulario bancario firmado, registra el comprobante y la fecha de pago. Se abre la cuota siguiente o se cierra el expediente.

**Consultas opcionales:** Dirección Académica puede visar directamente o consultar a Extensión, Pregrado o Postgrado, según el caso. Puede abrir consultas simultáneas a distintas direcciones, con una pendiente como máximo por dirección. Cada dirección responde en SITRAH y ve sus propias consultas y un resumen con acceso limitado a documentos. La respuesta queda registrada como antecedente. Mientras haya consultas pendientes, el expediente permanece en Dirección Académica. Una vez respondidas, **solo el visto bueno de Dirección Académica envía el expediente a Decanato**, donde se requiere la visación propia de Decanato. Si una respuesta trae observaciones, Académica puede devolver la solicitud o dejar constancia de cómo las resolvió antes de visar. Esta es la regla acordada para el piloto.

## Alcance y decisiones por validar

Las consultas opcionales se asignan a Extensión, Pregrado y Postgrado. Los tres perfiles comparten la vista de consultas y solo responden las que se les asignaron. El rol Administración de seguimiento continúa retirado. Se conserva sin cambios la migración histórica 0004: las consultas a Extensión canceladas por aquella actualización siguen canceladas y Académica puede emitir una nueva si corresponde. No se reabren consultas ni se alteran respuestas automáticamente.

- Se usa la misma ruta para docencia y otras actividades; no se han confirmado rutas alternativas. Las consultas opcionales no dependen automáticamente del tipo de convenio.
- Orden: solicitud → Secretaría DEA → presupuesto (Dirección DEA) → Académica → Decanato → elaboración → firma del prestador → firma de autoridad → aprobación interna o Contraloría → boleta e informe → Contabilidad → pago y cierre. Cada unidad registra su visto bueno para habilitar el avance. Contraloría se registra internamente desde Gestión de Personas.
- La unidad se toma del perfil del usuario. Los departamentos ficticios son ejemplos; reemplazar con el catálogo institucional. Los perfiles internos se asignan por rol; las acciones se verifican en la API.
- El piloto valida RUT, fechas dentro de un año, monto total y cuotas mensuales de monto distinto. Quedan por ratificar el catálogo documental y las excepciones de docencia o proyectos. La tarifa docente, el cálculo por antigüedad, el catálogo institucional de unidades y el PDF en formato institucional quedan pendientes.
- El convenio se elabora fuera de SITRAH. Se registran documentos y números, sin integración con el sistema universitario, firma electrónica, Contraloría ni tesorería. El requirente recibe un aviso de aprobación en Solicitudes y en el expediente. El correo automático está pendiente.
- Los PDF del piloto son de acceso autenticado, con validación básica de tipo y tamaño, sin análisis antimalware. El control de acceso a datos bancarios es por perfil en la API; antes de cargar datos reales, configurar el almacenamiento seguro de la base y de los respaldos.
- La autenticación local es para evaluación. Antes de usar expedientes reales se requiere SSO institucional, configuración segura de producción, revisión de roles y privacidad, almacenamiento y respaldos, monitoreo y política de conservación. Cambiar `SITRAH_DEMO=0` y secretos antes de iniciar un entorno nuevo; esa opción no elimina cuentas de una base ya sembrada.

## Estructura

- `frontend/`: React, Vite, interfaz y proxy Nginx de origen único.
- `backend/`: Django, migración, lógica de etapas, auditoría, almacenamiento privado de PDF y pruebas.
- `compose.yaml`: PostgreSQL, backend, frontend y volúmenes.

Para crear una cuenta de prueba en una base sin demo, usa `docker compose exec backend python manage.py createsuperuser` y después `docker compose exec backend python manage.py access NOMBRE ROL`. Para el rol `requirente` agrega `--unit "Nombre de la unidad"`. La creación como superusuario es solo un medio local para probar la asignación; los permisos de SITRAH se rigen por el perfil.

## Despliegue automático

Preparación del piloto: Compose desactiva los ejemplos por defecto (`SITRAH_DEMO=0`), conserva los volúmenes y todas las solicitudes existentes. Si AWS ya define `SITRAH_DEMO=1`, esa configuración tiene prioridad y debe cambiarse en el servidor. No se ejecuta ninguna limpieza de datos.

Cada persona debe tener su propia cuenta; varias cuentas pueden compartir rol. Cada requirente accede a los expedientes que creó con su cuenta. Las operaciones sobre expedientes usan bloqueo de fila y versión para rechazar cambios desactualizados. El formulario bloquea envíos repetidos mientras hay una operación pendiente. Para crear cuentas sin permisos de superusuario: `docker compose exec backend python manage.py create_account USUARIO ROL --name "Nombre" --email "correo@institucion.cl"`; agrega `--unit "Unidad"` para requirentes. La contraseña se solicita de forma oculta en la terminal.

El backend usa dos procesos con cuatro hilos cada uno, conexiones PostgreSQL reutilizadas con comprobación de salud y reinicio de procesos tras un número acotado de peticiones. Los servicios se reinician si terminan; el frontend espera a que la API y la base respondan antes de iniciar. Estas medidas no garantizan una capacidad concreta: antes de convocar usuarios debe verificarse el despliegue, los recursos de EC2 y una prueba de carga en un entorno de ensayo con PostgreSQL. Las pruebas locales verifican persistencia, permisos y rechazo de una segunda acción desactualizada; no equivalen a una prueba simultánea de carga en AWS.

SITRAH se encuentra alojado en AWS EC2 y cuenta con
despliegue automático desde la rama main de GitHub.

## Reincorporación de Extensión · 2 de diciembre de 2026

Extensión vuelve a estar disponible en el selector de consultas de Académica, en la vista del flujo y como rol operativo. Las cuentas activas que ya tenían el perfil `extension` pueden volver a ingresar con su contraseña existente. No se restablecen contraseñas ni se reactivan usuarios deshabilitados. En un entorno de demostración, el comando `demo` crea la cuenta de ejemplo faltante usando el catálogo actualizado; en el piloto sin demo debe asignarse o crearse una cuenta personal mediante `access` o `create_account`.

El despliegue debe reconstruir backend y frontend. No se requiere una nueva migración. Académica solicita una consulta nueva si la anterior quedó cancelada; Extensión responde y Académica da el visto bueno final antes de Decanato. Las consultas pendientes de cualquiera de las tres direcciones impiden el avance.
