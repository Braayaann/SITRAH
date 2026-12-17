import re
from calendar import monthrange

from django.conf import settings
from django.db.models import F
from django.utils import timezone

from .models import AnnualSequence
from .validation import Invalid


def next_folio():
    prefix = settings.SITRAH_FOLIO_PREFIX
    if not re.fullmatch(r"[A-Z][A-Z0-9-]{0,11}", prefix):
        raise Invalid("El prefijo de folio requiere configuración institucional.", 409)
    year = timezone.localdate().year
    AnnualSequence.objects.get_or_create(year=year)
    AnnualSequence.objects.filter(year=year).update(last=F("last") + 1)
    serial = AnnualSequence.objects.get(year=year).last
    return f"{prefix}/{serial:04d}/{year}"


def approval_route(exceeds_20_utm):
    if type(exceeds_20_utm) is not bool:
        raise Invalid("Dirección DEA debe indicar si el monto bruto total es mayor a 20 UTM.", 409)
    return "comptroller" if exceeds_20_utm else "internal"


def payment_dates(start):
    """Ventana inclusiva en hora de Santiago, limitada por el inicio de la prestación."""
    today = timezone.localdate()
    year, month_index = divmod(today.year * 12 + today.month - 1 - 2, 12)
    month = month_index + 1
    day = min(today.day, monthrange(year, month)[1])
    cutoff = today.replace(year=year, month=month, day=day)
    return max(start, cutoff), today


def payment_documents(case, installment):
    required = {"boleta", "certificado_cuota"}
    if not case.installments.filter(month__gt=installment.month).exists():
        required.add("informe")
    return required
