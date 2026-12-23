"""Configuración exclusiva del contenedor de producción de Railway."""
import os
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F403

def required(key):
    value = os.getenv(key, "").strip()
    if not value:
        raise ImproperlyConfigured(f"Falta {key}")
    return value


if SITRAH_DEMO or len(SECRET_KEY) < 50:
    raise ImproperlyConfigured("Desactiva la demostración y configura una clave segura de Django.")

site = urlsplit(required("SITRAH_PUBLIC_URL"))
if (site.scheme != "https" or not site.hostname or site.hostname != site.netloc
        or site.path not in ("", "/") or site.query or site.fragment or "*" in site.hostname):
    raise ImproperlyConfigured("SITRAH_PUBLIC_URL debe ser un origen HTTPS sin ruta.")

ALLOWED_HOSTS = [site.hostname, "healthcheck.railway.app"]
CSRF_TRUSTED_ORIGINS = [f"https://{site.hostname}"]
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = True
DATABASES = {"default": {
    "ENGINE": "django.db.backends.postgresql",
    "HOST": required("PGHOST"),
    "PORT": required("PGPORT"),
    "NAME": required("PGDATABASE"),
    "USER": required("PGUSER"),
    "PASSWORD": required("PGPASSWORD"),
    "CONN_MAX_AGE": 60,
    "CONN_HEALTH_CHECKS": True,
    "OPTIONS": {"connect_timeout": 10},
}}
MEDIA_ROOT = BASE_DIR / "media"
WHITENOISE_ROOT = BASE_DIR / "public"
WHITENOISE_INDEX_FILE = True
STATIC_URL = "/static/"
MIDDLEWARE = [
    MIDDLEWARE[0],
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    *MIDDLEWARE[1:],
]
