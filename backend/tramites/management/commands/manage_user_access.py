from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from tramites.flow import USER_MANAGER_ROLE
from tramites.models import Profile


class Command(BaseCommand):
    help = "Habilita o revoca la gestión de usuarios para una cuenta nominativa de Dirección DEA."

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument("--revoke", action="store_true")

    @transaction.atomic
    def handle(self, *args, **options):
        profile = Profile.objects.select_for_update().filter(user__username=options["username"]).first()
        if profile is None:
            raise CommandError("No se encontró un perfil operativo para ese usuario.")
        enable = not options["revoke"]
        if enable and (profile.role != USER_MANAGER_ROLE or not profile.user.is_active):
            raise CommandError("La cuenta debe estar activa y tener el perfil Dirección DEA.")
        profile.can_manage_users = enable
        profile.save(update_fields=["can_manage_users"])
        self.stdout.write(self.style.SUCCESS("Gestión de usuarios habilitada." if enable else "Gestión de usuarios revocada."))
