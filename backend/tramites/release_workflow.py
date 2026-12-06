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


def approval_policy():
    threshold = str(settings.SITRAH_APPROVAL_THRESHOLD_CLP)
    equality = settings.SITRAH_APPROVAL_EQUAL_ROUTE
    if re.fullmatch(r"[1-9][0-9]{0,11}", threshold) and equality in ("internal", "comptroller"):
        return int(threshold), equality
    return None


def approval_route(amount):
    policy = approval_policy()
    if policy is None:
        raise Invalid("Falta configurar el umbral de aprobación y el tratamiento del monto exacto.", 409)
    limit, equality = policy
    if not amount:
        raise Invalid("Registra el monto bruto antes de clasificar la aprobación.")
    if amount == limit:
        return equality
    return "comptroller" if amount > limit else "internal"


def payment_documents(case, installment):
    required = {"boleta", "certificado_cuota"}
    if not case.installments.filter(month__gt=installment.month).exists():
        required.add("informe")
    return required
