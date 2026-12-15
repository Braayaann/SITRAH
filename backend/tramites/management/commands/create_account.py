from getpass import GetPassWarning, getpass
from pathlib import Path
from warnings import catch_warnings, simplefilter

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from tramites.flow import ROLES, USER_MANAGER_ROLE
from tramites.models import AnnualSequence, Case, Profile, Unit
from tramites.identity import account_email
from tramites.validation import Invalid
from tramites.unit_catalog import REQUESTING_UNITS, canonical_unit_name


class Command(BaseCommand):
    help = "Crea una cuenta personal operativa sin permisos de administrador."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("role", choices=ROLES)
        parser.add_argument("--unit")
        parser.add_argument("--name", help="Nombre completo, compatible con instalaciones anteriores.")
        parser.add_argument("--first-name", help="Nombres de la persona.")
        parser.add_argument("--last-name", default="", help="Apellidos de la persona.")
        parser.add_argument("--email", required=True)
        parser.add_argument("--administrador-inicial", action="store_true",
                            help="Crea la primera cuenta de Dirección DEA en una instalación vacía.")

    def verify_initial_installation(self, User):
        if settings.SITRAH_DEMO:
            raise CommandError("El alta inicial de la Facultad requiere el modo de demostración desactivado.")
        if (any(model.objects.exists() for model in (User, Profile, Case, AnnualSequence))
                or Unit.objects.exclude(name__in=REQUESTING_UNITS).exists()):
            raise CommandError("El alta inicial requiere una base vacía. Se conservaron todas las cuentas y datos.")
        if any(path.is_file() for path in Path(settings.MEDIA_ROOT).rglob("*")):
            raise CommandError("El almacenamiento de documentos debe estar vacío para el alta inicial.")

    @transaction.atomic
    def handle(self, *args, **options):
        User = get_user_model()
        if bool(options['first_name']) == bool(options['name']):
            raise CommandError('Indica --first-name y --last-name, o usa --name para compatibilidad.')
        first_name = (options['first_name'] or options['name']).strip()
        last_name = options['last_name'].strip()
        initial = options["administrador_inicial"]
        if initial:
            if options["role"] != USER_MANAGER_ROLE or options["unit"]:
                raise CommandError("La cuenta inicial debe ser de Dirección DEA y sin unidad requirente.")
            self.verify_initial_installation(User)
        if User.objects.filter(username=options["username"]).exists():
            raise CommandError("El usuario ya existe; no se modificó su cuenta.")
        if options["role"] == "requirente" and not options["unit"]:
            raise CommandError("Indica la unidad requirente con --unit.")
        try:
            with catch_warnings():
                simplefilter("error", GetPassWarning)
                password = getpass("Contraseña: ")
                if password != getpass("Repite la contraseña: "):
                    raise CommandError("Las contraseñas no coinciden.")
        except (GetPassWarning, EOFError) as error:
            raise CommandError("Abre una terminal interactiva para ingresar la contraseña en forma oculta.") from error
        try:
            email=account_email(options["email"])
        except Invalid as error:
            raise CommandError(error.message) from error
        user = User(username=options["username"], first_name=first_name, last_name=last_name, email=email)
        try:
            user.full_clean(exclude=["password"])
            validate_password(password, user, password_validators=None)
        except ValidationError as error:
            raise CommandError("; ".join(error.messages))
        if len(password) < 12:
            raise CommandError("Usa al menos 12 caracteres.")
        if initial:
            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", ["tramites.initial_faculty_account"])
            self.verify_initial_installation(User)
        user.set_password(password)
        user.save()
        unit = None
        if options["role"] == "requirente":
            unit, _ = Unit.objects.get_or_create(name=canonical_unit_name(options["unit"]))
        Profile.objects.create(user=user, role=options["role"], unit=unit, can_manage_users=initial)
        self.stdout.write(self.style.SUCCESS(
            "Cuenta inicial de Dirección DEA creada con acceso a Gestión de usuarios y Estadísticas."
            if initial else "Cuenta personal creada."
        ))
