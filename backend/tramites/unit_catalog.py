"""Catálogo acordado con la Facultad; independiente de los perfiles de acceso."""
import unicodedata

REQUESTING_UNITS = (
    'Decanato',
    'Dirección Académica',
    'Dirección de Escuela de Pregrado',
    'Dirección de Postgrado',
    'Dirección de Investigación',
    'Dirección Económica y Administrativa',
    'Departamento de Filosofía',
    'Departamento de Ciencias Históricas',
    'Departamento de Literatura',
    'Departamento de Lingüística',
    'Departamento de Ciencias del Lenguaje',
    'Centro de Estudios Culturales Latinoamericanos',
    'Escuela de Postgrado',
    'Secretaría de Estudios',
    'Unidad de Personal',
    'Otra unidad',
)


def unit_key(name):
    name = ''.join(c for c in unicodedata.normalize('NFD', name.casefold())
                   if not unicodedata.combining(c))
    return ' '.join(name.replace('depto.', 'departamento').split())


def canonical_unit_name(name):
    key = unit_key(name)
    if key == 'departamento de historia':
        return 'Departamento de Ciencias Históricas'
    return next((value for value in REQUESTING_UNITS if unit_key(value) == key), name.strip())
