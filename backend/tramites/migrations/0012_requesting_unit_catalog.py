import unicodedata

from django.db import migrations


# Lista fijada en esta migración para que futuros cambios no alteren su ejecución.
CATALOG = (
    'Decanato', 'Dirección Académica', 'Dirección de Escuela de Pregrado',
    'Dirección de Postgrado', 'Dirección de Investigación', 'Dirección Económica y Administrativa',
    'Departamento de Filosofía', 'Departamento de Ciencias Históricas', 'Departamento de Literatura',
    'Departamento de Lingüística', 'Departamento de Ciencias del Lenguaje',
    'Centro de Estudios Culturales Latinoamericanos', 'Escuela de Postgrado',
    'Secretaría de Estudios', 'Unidad de Personal', 'Otra unidad',
)


def key(value):
    value = ''.join(c for c in unicodedata.normalize('NFD', value.casefold())
                    if not unicodedata.combining(c))
    value = ' '.join(value.replace('depto.', 'departamento').split())
    return 'departamento de ciencias historicas' if value == 'departamento de historia' else value


def populate(apps, schema_editor):
    Unit = apps.get_model('tramites', 'Unit')
    Profile = apps.get_model('tramites', 'Profile')
    Case = apps.get_model('tramites', 'Case')
    alias = schema_editor.connection.alias
    for name in CATALOG:
        matches = [unit for unit in Unit.objects.using(alias).order_by('pk') if key(unit.name) == key(name)]
        if not matches:
            Unit.objects.using(alias).create(name=name)
            continue
        target = next((unit for unit in matches if unit.name == name), matches[0])
        # Se conserva la clave del registro cuando no hay duplicados.
        if target.name != name:
            target.name = name
            target.save(using=alias, update_fields=['name'])
        for duplicate in matches:
            if duplicate.pk == target.pk:
                continue
            Profile.objects.using(alias).filter(unit_id=duplicate.pk).update(unit_id=target.pk)
            Case.objects.using(alias).filter(unit_id=duplicate.pk).update(unit_id=target.pk)
            # Conservar el registro anterior, pero no ofrecerlo para nuevas cuentas.
            duplicate.active = False
            duplicate.save(using=alias, update_fields=['active'])


class Migration(migrations.Migration):
    dependencies = [('tramites', '0011_template')]
    operations = [migrations.RunPython(populate, migrations.RunPython.noop)]
