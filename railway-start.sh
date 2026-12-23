#!/bin/sh
set -eu
: "${PORT:?Falta PORT}"
test "${RAILWAY_VOLUME_MOUNT_PATH:-}" = /app/media || { echo 'Se requiere el volumen privado /app/media'; exit 1; }
chown sitrah:sitrah /app/media
chmod 700 /app/media
exec su -s /bin/sh sitrah -c '
  set -eu
  umask 077
  test -w /app/media
  python manage.py migrate --noinput
  exec gunicorn config.wsgi:application --bind "0.0.0.0:$PORT" --workers 2 --threads 4 --timeout 90 --graceful-timeout 30 --max-requests 1000 --max-requests-jitter 100
'
