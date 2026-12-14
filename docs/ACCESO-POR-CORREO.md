# Acceso por correo electrónico

El acceso web solicita `email` y `password`. No admite el identificador interno como alternativa. Se conserva `User.username` como identificador de administración y para los comandos de TI; las cuentas, contraseñas, permisos y vínculos con expedientes no cambian.

## Antes del despliegue

1. Confirmar que cada cuenta operativa tenga un correo registrado y que no esté compartido con otra cuenta. Se comparan correos sin distinguir mayúsculas y minúsculas.
2. Roberto puede actualizar los correos de las cuentas gestionables desde Gestión de usuarios. Si su propia cuenta no tiene correo y no puede entrar, TI puede asignarlo desde el servidor:

```powershell
docker compose exec backend python manage.py set_account_email identificador_interno correo_verificado@uchile.cl
```

El comando exige una cuenta existente y un correo válido que no esté utilizado por otra cuenta. Conserva la contraseña y los permisos y registra la actualización en la auditoría. Verificar la dirección con su titular antes de utilizarlo. El mismo correo queda disponible para recuperación de contraseña cuando el envío esté configurado.

3. Desplegar backend y frontend juntos. No se requiere una migración de base de datos por este cambio. Las API de creación de cuentas, edición de correo y el comando `create_account` validan correos duplicados; las escrituras en PostgreSQL se serializan para evitar altas simultáneas con la misma dirección.
4. Si hay correos históricos duplicados, el acceso con esa dirección se rechaza aunque una de las contraseñas coincida. Corregir las direcciones mediante administración; el sistema no elimina cuentas ni elige una arbitrariamente.

## Demostración

Al arrancar con `SITRAH_DEMO=1`, el comando `demo` asigna direcciones ficticias como `personas@demo.sitrah.test` a las cuentas demo que no tengan correo. Los correos ya registrados se conservan. Los botones del acceso obtienen la dirección actual de cada cuenta demo desde el servidor, incluyendo direcciones personalizadas. Las cuentas demo no habilitadas o sin correo no se pueden seleccionar.

Las direcciones demo son ficticias y no reciben correos. En producción (`SITRAH_DEMO=0`) el acceso no publica el catálogo de direcciones de las cuentas.

## Verificación

- Ingreso por correo, incluyendo variantes de mayúsculas y espacios alrededor.
- Rechazo de usuario interno, correo desconocido, contraseña errónea y cuenta desactivada.
- Conservación de las restricciones de cambio de contraseña temporal, CSRF y permisos por perfil.
- Rechazo de correos repetidos en alta o edición y de direcciones históricas ambiguas.
- Botones demo y correos personalizados sin restablecer contraseñas existentes.
