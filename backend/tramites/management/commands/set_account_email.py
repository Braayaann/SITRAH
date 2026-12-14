from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from tramites.identity import account_email
from tramites.models import AccountEvent
from tramites.validation import Invalid


class Command(BaseCommand):
    help='Asigna el correo de acceso a una cuenta existente, sin cambiar contraseña ni permisos.'

    def add_arguments(self,parser):
        parser.add_argument('username',help='Identificador interno de la cuenta existente.')
        parser.add_argument('email',help='Correo de acceso verificado por el administrador.')

    @transaction.atomic
    def handle(self,*args,**options):
        user=get_user_model().objects.filter(username=options['username']).first()
        if user is None:
            raise CommandError('La cuenta indicada no existe.')
        try:
            email=account_email(options['email'],exclude_user=user.pk)
        except Invalid as error:
            raise CommandError(error.message) from error
        before=user.email
        if before!=email:
            user.email=email
            user.save(update_fields=['email'])
            AccountEvent.objects.create(actor=user,account=user,action='Correo asignado por administración técnica',
                changes={'source':'set_account_email','before':{'email':before},'after':{'email':email}})
        self.stdout.write(self.style.SUCCESS('Correo de acceso actualizado; contraseña y permisos conservados.'))
