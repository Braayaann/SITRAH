"""Valores guardados por la propia cuenta; no expone antecedentes de terceros."""
import unicodedata

from django.http import JsonResponse

from .models import Case
from .validation import Invalid
from .views import api

FIELDS = {
    'requester', 'position', 'contact', 'requester_phone', 'provider', 'identifier',
    'email', 'address', 'locality', 'provider_phone', 'nationality', 'supervisor',
    'supervisor_identifier', 'service_location', 'cost_center', 'public_entity',
    'public_duties', 'public_schedule', 'public_period',
}


def normalized(value):
    return ''.join(c for c in unicodedata.normalize('NFD', value.casefold())
                   if not unicodedata.combining(c)).strip()


@api('GET')
def suggestions(request):
    field = request.GET.get('field', '')
    query = request.GET.get('q', '').strip()
    if field not in FIELDS or len(query) > 1000:
        raise Invalid('Campo o búsqueda inválidos.')
    if len(query) < 2:
        return JsonResponse({'values': []})
    needle, seen, values = normalized(query), set(), []
    # La historia ya está persistida en Case.payload; no se guardan pulsaciones.
    rows = Case.objects.filter(created_by=request.user).order_by('-created_at', '-pk')
    for value in rows.values_list(f'payload__{field}', flat=True).iterator():
        if not isinstance(value, str) or not value.strip() or len(value) > 1000:
            continue
        value = value.strip()
        key = normalized(value)
        if needle in key and key not in seen:
            values.append(value)
            seen.add(key)
            if len(values) == 20:
                break
    return JsonResponse({'values': values})
