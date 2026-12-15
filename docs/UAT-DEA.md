# Aceptación funcional de SITRAH con DEA

**Entorno** Piloto aislado con PostgreSQL, cuentas nominativas y expedientes ficticios.

**Registro** Anotar versión, URL del piloto, fecha, rol y folio ficticio en cada sesión.

**Resultado con funcionarios** Pendiente. Las pruebas automatizadas no sustituyen la aceptación institucional.

## Preparación

- Habilitar dos requirentes de la misma unidad y uno de otra, más Secretaría DEA, Dirección DEA, Académica, una dirección consultada, Decanato, Gestión de Personas y Contabilidad.
- Preparar PDF ficticios con nombres distintos y un archivo de otro tipo. Usar un formulario bancario con números ficticios y etiquetas de prueba. Publicar desde Formularios un PDF y un Word ficticios con el perfil Gestión de Personas.
- Preparar las respuestas Sí y No a «¿Es mayor a 20 UTM?» y un expediente anterior sin clasificación en firma de autoridad. La valoración corresponde a Dirección DEA; no se introduce una UTM ficticia en la configuración.
- Crear por lo menos un convenio de cuota única y otro de dos cuotas. Preparar un expediente previo a la actualización con un folio antiguo y otro que ya esté en pago.

| Caso | Ejecuta | Resultado esperado |
| --- | --- | --- |
| U01. Ingreso por los tres tipos de actividad | Requirente, Dirección DEA | El PDF de experticia se exige en todos los casos. El PDF de título, grado, alumno regular o afín es opcional en todas las categorías de respaldo; seleccionar Sin respaldo académico sigue disponible. Un archivo que incumple tipo o tamaño se rechaza. La docencia por jerarquía llega a cálculo interno. |
| U02. Folio y búsqueda | Requirente y Secretaría DEA | El folio nuevo muestra prefijo, correlativo y año. Dos ingresos concurrentes reciben correlativos distintos. El cambio de año en una base de prueba reinicia la numeración. Los folios anteriores siguen disponibles al buscar. |
| U03. Aislamiento entre cuentas | Tres requirentes | Cada cuenta ve solo lo que ingresó, incluso dentro de su unidad. Las solicitudes, adjuntos y acciones de otra cuenta son inaccesibles usando enlaces directos. En su expediente se ven las 12 etapas. |
| U04. Devolución ordinaria | Secretaría, presupuesto, Académica o Decanato y requirente | Se exige motivo. El expediente vuelve al originador. Un cambio de monto reabre presupuesto y un cambio académico reabre Académica cuando ya correspondían. Una pestaña desactualizada no sobrescribe avances. |
| U05. Elaboración y firmas | Personas y requirente | Se ven tres espacios y una cuenta de 0 a 3 PDF. Cada archivo preparado tiene un indicador verde. Al pulsar Quitar PDF se retira la selección y se actualiza el contador sin aviso. Al completar se guardan juntos los PDF, el número y la observación. Un archivo inválido impide guardar el grupo. El requirente descarga y adjunta los firmados que correspondan. Después interviene la firma de autoridad en ambas rutas. |
| U06. Aprobación | Dirección DEA y Personas | En presupuesto se exige Sí o No. Sí clasifica Contraloría; No clasifica aprobación interna, incluyendo igualdad a 20 UTM. El historial registra la respuesta. Personas no puede completar ni alterar la clasificación. DEA puede completar expedientes anteriores sin clasificación, sin avanzar su etapa. Un cambio financiero invalida la respuesta y requiere revisión presupuestaria. Se conservan las rutas ya registradas y el decreto sigue siendo obligatorio. |
| U07. Observación externa | Personas y requirente | Registrar el motivo deja el convenio en Contraloría y lo hace visible. Una subsanación interna exige explicar la resolución. Una devolución que requiere corrección del originador reinicia las visaciones y exige nuevos respaldos de elaboración, firmas y decreto. |
| U08. Cancelación y recuperación | Personas, requirente y DEA | El requirente comunica la cancelación por el canal institucional. Solo Personas puede cancelar, indicando motivo y confirmando. El expediente permanece consultable, sus acciones quedan bloqueadas y Personas puede recuperarlo en su etapa anterior. Verificar historial con nombre y fecha. |
| U09. Banco y privacidad | Requirente, DEA, Académica y Contabilidad | El ingreso puede quedar pendiente. El requirente o DEA puede adjuntar más adelante el PDF firmado. Un perfil académico no puede descargarlo por enlace directo. Contabilidad lo verifica antes de registrar pago. |
| U10. Dos cuotas y devolución contable | Requirente y Contabilidad | La primera cuota admite boleta y certificado intermedio. Si se devuelve, el motivo es visible y se pide un PDF corregido de esa cuota. Registrarla con comprobante abre la siguiente. La última exige boleta, certificado final e informe. El listado muestra 1 de 2 cuotas pagadas y luego Finalizado con 2 de 2. |
| U11. Cuota única | Requirente y Contabilidad | El mismo expediente exige boleta, certificado de cuota única e informe final. Sin comprobante o sin verificación del formulario firmado no se registra el pago. |
| U12. Plantillas e historial | Gestión de Personas y demás perfiles | La biblioteca comienza vacía. Gestión de Personas crea, edita, reemplaza y retira plantillas. Los demás perfiles descargan las publicadas. El enlace a una plantilla retirada deja de funcionar. El historial del expediente sigue identificando al funcionario y la acción. |
| U13. Expedientes en trámite | TI y Contabilidad | Un expediente previo conserva folio, usuario, documentos e historial. Si ya estaba en revisión contable o pago, se puede continuar con los respaldos existentes y el formulario bancario firmado. Validar el seguimiento de expedientes originados por una cuenta inactiva. |
| U14. Gestión de usuarios | Dirección DEA autorizada, TI y titular de la cuenta de prueba | El menú aparece solo a la cuenta autorizada. Probar creación desde el modal y el filtro por unidad, cambio obligatorio de contraseña, asignación de perfil y unidad, desactivación con cierre de sesión, reactivación, restablecimiento de contraseña y auditoría. Confirmar acceso denegado para Dirección Académica y para una cuenta de Dirección DEA sin permiso explícito. |
| U15. Estadísticas | Dirección DEA autorizada | Comparar pendientes y antigüedad por etapa con expedientes de prueba. Hacer una devolución con motivo conocido, aprobar convenios por ambas vías y cerrar un caso. Verificar que abre en el año actual y que elegir un año anterior muestra pendientes al 31 de diciembre y cifras de ese año. Cambiar la medida del gráfico y cotejar las barras y sus etiquetas con la tabla. Comprobar que los cancelados salen de pendientes y que Dirección Académica y una cuenta de Dirección DEA sin permiso explícito reciben acceso denegado. |
| U16. Respuestas a consultas | Dirección Académica y direcciones consultadas | La bandeja muestra si la dirección respondió. Acciones de la etapa muestra la respuesta vigente antes de visar. |
| U17. Formulario bancario en PDF | Unidad requirente, Secretaría DEA, Dirección DEA y Contabilidad | Crear y corregir una solicitud sin campos bancarios manuales. Pasar de Declaraciones a Documentos. Probar el envío sin PDF bancario y su incorporación posterior. Verificar que el pago exige el PDF y su revisión incluso si existen valores históricos. Reemplazar el PDF y comprobar que Dirección Académica no lo ve ni lo descarga. |

## Registro de hallazgos

| Caso | Versión / fecha | Rol / folio ficticio | Resultado | Pasos para repetir y evidencia | Gravedad | Responsable / reprueba |
| --- | --- | --- | --- | --- | --- | --- |
| U01–U17 | Por completar | Por completar | Pendiente | Captura sin datos personales, resultado esperado y obtenido | Por clasificar | Por asignar |

DEA y Gestión de Personas validan el flujo y sus decisiones. Contabilidad valida los respaldos y la continuidad de las cuotas. TI valida privacidad, recuperación y soporte. La aprobación de la versión queda registrada con fecha, versión y responsables. Bloquean la salida los problemas de acceso indebido, pérdida de expedientes, clasificación equivocada o pago sin respaldo.
