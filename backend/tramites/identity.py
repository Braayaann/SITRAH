from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import connection

from .validation import Invalid


def account_email(value, exclude_user=None):
    """Validar bajo la transacción de alta/edición y serializar cambios de correo."""
    if not isinstance(value,str) or len(value.strip())>254:
        raise Invalid('Ingresa un correo válido.')
    email=value.strip().lower()
    try:
        validate_email(email)
    except ValidationError:
        raise Invalid('Ingresa un correo válido.')
    if connection.vendor=='postgresql':
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',['sitrah.account_email'])
    matches=get_user_model().objects.filter(email__iexact=email)
    if exclude_user is not None:
        matches=matches.exclude(pk=exclude_user)
    if matches.exists():
        raise Invalid('Ese correo ya está asociado a otra cuenta. Usa un correo diferente.',409)
    return email
