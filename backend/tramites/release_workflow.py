import re

from django.conf import settings
from django.db.models import F
from django.utils import timezone

from .models import AnnualSequence
from .validation import Invalid


TEMPLATES = {
    "memo": "Memorando",
    "experticia": "Certificado de experticia",
    "cuota-unica-final": "Certificado de boleta para cuota única o final",
    "cuota-intermedia": "Certificado de boleta para cuota intermedia",
    "informe-final": "Informe final de labores",
    "formulario-bancario": "Formulario bancario",
}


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


def payment_documents(case, installment):
    required = {"boleta", "certificado_cuota"}
    if not case.installments.filter(month__gt=installment.month).exists():
        required.add("informe")
    return required
