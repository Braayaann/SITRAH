# SITRAH en Railway

El Dockerfile de la raíz compila React y sirve la aplicación con Django, WhiteNoise y Gunicorn. La configuración de Docker Compose continúa utilizando los Dockerfile de cada carpeta.

## Instalación limpia

1. Crear un proyecto en el espacio de trabajo de la Facultad. Agregar PostgreSQL y un servicio de aplicación SITRAH. Mantener PostgreSQL en la red privada.
2. Montar un volumen persistente exclusivo del servicio SITRAH en `/app/media`. Usar una réplica. El arranque comprueba la ruta antes de migrar y ejecuta Django como usuario sin privilegios.
3. Configurar las variables de la tabla en la aplicación. Ajustar el nombre de referencia si el servicio de base de datos se llama de otra manera.
4. Desplegar desde la raíz usando `railway.toml`. Asociar el dominio propio al puerto de la aplicación. Copiar los registros que indique Railway en el proveedor de DNS sin sustituir registros de correo. Esperar a que se emita el certificado HTTPS.
5. Comprobar la portada y `/api/health/` por HTTPS. Verificar que el inicio de sesión se muestre sin cuentas de demostración.
6. Desde una sesión interactiva con `railway ssh` en la aplicación, crear la cuenta inicial. Confirmar previamente el titular y su correo con la Facultad. El comando solicita la clave de forma oculta y solo admite una instalación vacía.

```sh
python manage.py create_account identificador direccion_dea --first-name "Nombres" --last-name "Apellidos" --email "correo@institucion.cl" --administrador-inicial
```

| Variable | Valor |
|---|---|
| DJANGO_SECRET_KEY | Secreto aleatorio único de al menos 50 caracteres, estable entre despliegues |
| SITRAH_PUBLIC_URL | Origen HTTPS del dominio propio, sin ruta |
| SITRAH_DEMO | 0 |
| PGHOST | ${{Postgres.RAILWAY_PRIVATE_DOMAIN}} |
| PGPORT | 5432 |
| PGDATABASE | ${{Postgres.PGDATABASE}} |
| PGUSER | ${{Postgres.PGUSER}} |
| PGPASSWORD | ${{Postgres.PGPASSWORD}} |
| PORT | Puerto asignado por Railway o valor explícito que coincida con el dominio |

## Antes de cargar información real

- Verificar con la Facultad las políticas de acceso y alojamiento. Configurar copias de seguridad de PostgreSQL y del volumen de PDF y ensayar la restauración en un entorno aislado.
- Configurar EMAIL_HOST_USER y EMAIL_HOST_PASSWORD mediante variables privadas para habilitar la recuperación por Gmail. Probar el enlace con una cuenta autorizada.
- Probar una carga con un archivo ficticio, su descarga autorizada y su persistencia después de un nuevo despliegue en un entorno de ensayo separado.
- El servicio ejecuta las migraciones en cada arranque. Respaldar ambos almacenes antes de aplicar cambios de esquema. Un despliegue desde la CLI no configura por sí solo las actualizaciones automáticas desde GitHub.
