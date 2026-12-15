from importlib import import_module
from types import SimpleNamespace

from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase

from .models import Case, Profile, Unit
from .unit_catalog import REQUESTING_UNITS, canonical_unit_name

populate = import_module('tramites.migrations.0012_requesting_unit_catalog').populate


class UnitCatalogTest(TestCase):
    def test_complete_catalog_is_idempotent(self):
        self.assertEqual(len(REQUESTING_UNITS), 16)
        self.assertEqual(Unit.objects.filter(name__in=REQUESTING_UNITS, active=True).count(), 16)
        count = Unit.objects.count()
        populate(apps, SimpleNamespace(connection=connection))
        self.assertEqual(Unit.objects.count(), count)

    def test_previous_history_unit_retains_accounts_and_cases(self):
        previous = Unit.objects.create(name='Departamento de Historia')
        user = get_user_model().objects.create_user(username='unidad_historia')
        p = Profile.objects.create(user=user, role='requirente', unit=previous)
        case = Case.objects.create(created_by=user, unit=previous, payload={'provider': 'Persona ficticia'})
        populate(apps, SimpleNamespace(connection=connection))
        p.refresh_from_db(); case.refresh_from_db(); previous.refresh_from_db()
        self.assertEqual(p.unit.name, 'Departamento de Ciencias Históricas')
        self.assertEqual(case.unit_id, p.unit_id)
        self.assertEqual(p.role, 'requirente')
        self.assertEqual(case.payload, {'provider': 'Persona ficticia'})
        self.assertFalse(previous.active)
        self.assertTrue(Unit.objects.filter(pk=previous.pk).exists())

    def test_existing_units_and_disabled_access_are_preserved(self):
        custom = Unit.objects.create(name='Unidad anterior de prueba')
        unit = Unit.objects.get(name='Departamento de Literatura')
        unit.active = False; unit.save()
        populate(apps, SimpleNamespace(connection=connection))
        custom.refresh_from_db(); unit.refresh_from_db()
        self.assertTrue(custom.active)
        self.assertFalse(unit.active)
        self.assertEqual(canonical_unit_name('Depto. de Filosofia'), 'Departamento de Filosofía')
        self.assertEqual(canonical_unit_name('Departamento de Historia'), 'Departamento de Ciencias Históricas')

    def test_single_previous_name_keeps_its_identifier(self):
        Unit.objects.get(name='Departamento de Ciencias Históricas').delete()
        previous = Unit.objects.create(name='Departamento de Historia')
        populate(apps, SimpleNamespace(connection=connection))
        previous.refresh_from_db()
        self.assertEqual(previous.name, 'Departamento de Ciencias Históricas')
        self.assertTrue(previous.active)
