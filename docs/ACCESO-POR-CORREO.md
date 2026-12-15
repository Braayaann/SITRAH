# Acceso por correo electrónico

El acceso web solicita `email` y `password`. No admite el identificador interno como alternativa. Se conserva `User.username` como identificador de administración y para los comandos de TI; las cuentas, contraseñas, permisos y vínculos con expedientes no cambian.

## Antes del despliegue

1. Confirmar que cada cuenta operativa tenga un correo registrado y que no esté compartido con otra cuenta. Se comparan correos sin distinguir mayúsculas y minúsculas.
2. Roberto puede actualizar los correos de las cuentas gestionables desde Gestión de usuarios, y su propio correo desde Mi perfil confirmando su contraseña actual. Si su propia cuenta no tiene correo y no puede entrar, TI puede asignarlo desde el servidor:

```powershell
docker compose exec backend python manage.py set_account_email identificador_interno correo_verificado@uchile.cl
```

El comando exige una cuenta existente y un correo válido que no esté utilizado por otra cuenta. Conserva la contraseña y los permisos y registra la actualización en la auditoría. Verificar la dirección con su titular antes de utilizarlo. El mismo correo queda disponible para recuperación de contraseña cuando el envío esté configurado.

3. Desplegar backend y frontend juntos. No se requiere una migración de base de datos por este cambio. Las API de creación de cuentas, edición de correo y el comando `create_account` validan correos duplicados; las escrituras en PostgreSQL se serializan para evitar altas simultáneas con la misma dirección.
4. Si hay correos históricos duplicados, el acceso con esa dirección se rechaza aunque una de las contraseñas coincida. Corregir las direcciones mediante administración; el sistema no elimina cuentas ni elige una arbitrariamente.

## Consistencia de las cuentas

- La interfaz pide Nombres y Apellidos por separado. Las nuevas cuentas creadas desde la web reciben un identificador interno automático; no se pide un nombre de usuario para ingresar. Los identificadores anteriores y las relaciones con expedientes se conservan.
- Las cuentas antiguas que tienen el nombre completo en un solo campo muestran una recomendación de revisión en Gestión de usuarios y Mi perfil. Se corrigen manualmente, sin inferir apellidos. El administrador puede editar ambos campos al gestionar una cuenta.
- El correo se identifica en ambas pantallas como «Correo de acceso y recuperación». El mismo dato se usa para ingresar y solicitar recuperación.
- Cada editor recibe una revisión firmada de los datos actuales. Un cambio de nombre, correo, acceso o contraseña invalida las pantallas anteriores. Un formulario desactualizado recibe un conflicto y no sobrescribe datos; actualizar la lista o usar Actualizar datos en Mi perfil.
- Al cambiar un correo, los enlaces de recuperación anteriores dejan de ser válidos y se cierran las sesiones anteriores. El cambio propio del administrador conserva su sesión actual. Los administradores y usuarios privilegiados continúan protegidos contra cambios de perfil o desactivación desde Gestión de usuarios.
- Desplegar backend y frontend juntos y recargar las pestañas abiertas. No se requiere migración de datos ni cambios de contraseña masivos. El envío de recuperación continúa dependiendo de la configuración SMTP.
- Para crear desde TI con nombres separados, usar `create_account identificador perfil --first-name "María José" --last-name "González Pérez" --email "correo@uchile.cl"`. El argumento anterior `--name` sigue disponible por compatibilidad.

## Demostración

Al arrancar con `SITRAH_DEMO=1`, el comando `demo` asigna direcciones ficticias como `personas@demo.sitrah.test` a las cuentas demo que no tengan correo. Los correos ya registrados se conservan. Los botones del acceso obtienen la dirección actual de cada cuenta demo desde el servidor, incluyendo direcciones personalizadas. Las cuentas demo no habilitadas o sin correo no se pueden seleccionar.

Las direcciones demo son ficticias y no reciben correos. En producción (`SITRAH_DEMO=0`) el acceso no publica el catálogo de direcciones de las cuentas.

## Verificación

- Ingreso por correo, incluyendo variantes de mayúsculas y espacios alrededor.
- Rechazo de usuario interno, correo desconocido, contraseña errónea y cuenta desactivada.
- Conservación de las restricciones de cambio de contraseña temporal, CSRF y permisos por perfil.
- Rechazo de correos repetidos en alta o edición y de direcciones históricas ambiguas.
- Botones demo y correos personalizados sin restablecer contraseñas existentes.
