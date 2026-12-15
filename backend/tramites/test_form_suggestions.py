from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import Case, Profile, Unit


class FormSuggestionsTest(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username='requester')
        Profile.objects.create(user=self.user, role='requirente')
        unit = Unit.objects.create(name='Unidad de prueba')
        other = get_user_model().objects.create_user(username='other')
        Case.objects.create(unit=unit, created_by=self.user,
                            payload={'locality': 'Ñuñoa', 'provider': 'María Pérez',
                                     'identifier': '21278881-3', 'provider_phone': '+56 9 1111 2222'})
        Case.objects.create(unit=unit, created_by=self.user,
                            payload={'provider': 'MARÍA PÉREZ'})
        Case.objects.create(unit=unit, created_by=other,
                            payload={'provider': 'María Confidencial'})

    def test_requires_session_and_rejects_unapproved_fields(self):
        url = '/api/form-suggestions/'
        self.assertEqual(self.client.get(url).status_code, 401)
        self.client.force_login(self.user)
        for field in ['bank', 'account_number', 'password', 'created_by', '']:
            self.assertEqual(self.client.get(url, {'field': field, 'q': 'ma'}).status_code, 400)

    def test_history_survives_new_session_and_never_crosses_accounts(self):
        self.client.force_login(self.user)
        response = self.client.get('/api/form-suggestions/', {'field': 'provider', 'q': 'maria'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['values'], ['MARÍA PÉREZ'])
        self.assertIn('no-store', response['Cache-Control'])
        result = self.client.get('/api/form-suggestions/', {'field': 'locality', 'q': 'nunoa'})
        self.assertEqual(result.json()['values'], ['Ñuñoa'])

    def test_formatted_queries_find_canonical_rut_and_phones(self):
        self.client.force_login(self.user)
        for field, query, expected in [('identifier', '21.278.881', '21278881-3'),
                                       ('provider_phone', '9 1111', '+56 9 1111 2222')]:
            result = self.client.get('/api/form-suggestions/', {'field': field, 'q': query})
            self.assertEqual(result.json()['values'], [expected])

    def test_short_query_is_empty_and_history_is_bounded(self):
        self.client.force_login(self.user)
        for query in ['', 'm']:
            result = self.client.get('/api/form-suggestions/', {'field': 'provider', 'q': query})
            self.assertEqual(result.json()['values'], [])
        unit = Unit.objects.first()
        Case.objects.bulk_create([Case(unit=unit, created_by=self.user,
                                      payload={'provider': f'Persona {i}'}) for i in range(30)])
        result = self.client.get('/api/form-suggestions/', {'field': 'provider', 'q': 'persona'})
        self.assertEqual(len(result.json()['values']), 20)
