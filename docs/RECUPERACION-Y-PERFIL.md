# Recuperación de contraseña por Gmail y Mi perfil

## Qué cambia para los usuarios

- El inicio de sesión incorpora **Olvidé mi contraseña**. Se introduce el correo registrado y se recibe un enlace para definir una nueva contraseña. El correo destinatario puede ser institucional, Gmail u otro proveedor: Gmail es el servicio remitente.
- La respuesta no confirma si existe una cuenta con esa dirección. Los enlaces vencen en una hora, quedan invalidados al cambiar la contraseña o el correo registrado y no contienen contraseñas.
- Recuperar la contraseña cierra las sesiones anteriores y permite volver a iniciar sesión sin una contraseña temporal.
- **Mi perfil**, en el encabezado, permite editar nombres y apellidos, consultar el correo de acceso y recuperación, perfil y unidad, y cambiar la contraseña usando la actual. El cambio de contraseña conserva la sesión utilizada y cierra las demás.
- El correo de acceso y recuperación, perfil y unidad de las cuentas operativas se administran desde Gestión de usuarios. El administrador debe verificar la identidad y el correo correcto antes de actualizarlo; cambiarlo cierra las sesiones de esa cuenta. La cuenta autorizada de Dirección DEA puede cambiar su propio correo desde Mi perfil confirmando su contraseña actual; conserva esa sesión y cierra las demás. Nadie puede otorgarse permisos desde Mi perfil.

## Configuración en Amazon

1. Elegir la cuenta Gmail o Google Workspace remitente. Habilitar la verificación en dos pasos y generar una **contraseña de aplicación**, si la política de esa cuenta lo permite. No usar la contraseña personal ni guardarla en Git.
2. Configurar en el entorno del servidor:

```dotenv
EMAIL_HOST_USER=clavesdeaffh@uchile.cl
EMAIL_HOST_PASSWORD=contraseña-de-aplicación
SITRAH_PUBLIC_URL=https://3.141.41.9
```

La cuenta remitente definida es `clavesdeaffh@uchile.cl` (Google Workspace). La contraseña y la URL son valores de ejemplo: completarlos en el `.env` privado o gestor de secretos del despliegue. Modificar `.env.example` no activa el correo del servidor. Si la política de Workspace no permite contraseñas de aplicación, solicitar a TI una alternativa autorizada; la integración actual usa SMTP con usuario y contraseña de aplicación. `SITRAH_PUBLIC_URL` debe ser el origen público exacto, sin parámetros ni fragmentos. Con dominio institucional, usar ese dominio. Solo localhost admite HTTP para desarrollo.

3. El backend conecta a `smtp.gmail.com`, puerto 587, usando STARTTLS. Verificar que Amazon permita esa salida de red. El remitente corresponde a `EMAIL_HOST_USER`.
4. Desplegar el código y recrear el backend con su nueva configuración. El arranque Docker aplica la migración `0008_recovery_throttle`; el despliegue debe esperar la salud del backend antes de habilitar el frontend.
5. Verificar que las cuentas tengan un correo real y accesible. Desde **Gestión de usuarios > Gestionar**, el administrador puede actualizar el correo de recuperación. Cambiarlo invalida enlaces de recuperación pendientes.
6. Con una cuenta de prueba autorizada, comprobar recepción y Spam, abrir el enlace, cambiar la contraseña, volver a iniciar sesión y confirmar que el enlace utilizado ya no sirve. No probar contraseñas reales en cuentas compartidas de demostración.

Sin la URL pública o las credenciales SMTP, la solicitud informa que el servicio aún no está configurado. Los errores de entrega se registran en el backend con un mensaje genérico, sin correo ni token. Una respuesta de solicitud aceptada no garantiza la entrega; comprobar los registros y la bandeja de destino.

## Controles y mantenimiento

- Tokens firmados de Django con uso único tras el cambio, caducidad de una hora y comprobación de cuenta activa.
- El enlace usa el fragmento de URL para que el token no se envíe en la petición HTTP; la interfaz lo retira del historial visible al abrir la pantalla de recuperación. No copiar enlaces a tickets o registros.
- CSRF en solicitudes y confirmaciones; contraseñas de al menos 12 caracteres con validación de contraseñas comunes y similitud con datos personales.
- Límites compartidos por los procesos del backend: 5 solicitudes por dirección cada 15 minutos, 30 solicitudes por IP, 30 comprobaciones y 20 confirmaciones por IP. Se guardan claves HMAC, sin direcciones de correo ni IP en claro.
- Se usa `REMOTE_ADDR`; no se confía en encabezados de IP arbitrarios. Revisar el límite por IP con TI si el proxy agrupa a varios usuarios bajo una misma dirección.
- Se puede purgar periódicamente `RecoveryThrottle` con `started_at` anterior a un día, mediante mantenimiento de base de datos autorizado. Los registros de auditoría de cuenta se conservan según la política institucional.
- No se enviaron correos reales durante el desarrollo. Las pruebas usan la bandeja en memoria de Django.

Referencias técnicas: [Django: recuperación de contraseña](https://docs.djangoproject.com/en/5.2/topics/auth/default/), [Google: Gmail SMTP](https://developers.google.com/workspace/gmail/imap/imap-smtp), [Google Workspace: envío desde una aplicación](https://knowledge.workspace.google.com/admin/gmail/send-email-from-a-printer-scanner-or-app).
