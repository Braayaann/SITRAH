import logging
from datetime import timedelta
from io import BytesIO
from urllib.parse import urlencode, urlsplit
from uuid import uuid4

from PIL import Image, ImageOps

from django.conf import settings
from django.contrib.auth import get_user_model, update_session_auth_hash
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from .account_management import account_revision, new_password, revoke_sessions
from .identity import account_email
from .flow import ROLES
from .models import AccountEvent, Profile, ProfilePhoto, RecoveryThrottle
from .validation import Invalid, string
from .views import api, body

logger = logging.getLogger(__name__)
User = get_user_model()
GENERIC_MESSAGE = 'Si el correo corresponde a una cuenta habilitada, recibirás un enlace para recuperar tu contraseña. Revisa también Spam.'
INVALID_LINK = 'El enlace no es válido o venció. Solicita uno nuevo.'


def throttle(scope, identity, limit):
    key = salted_hmac('sitrah-recovery', scope+':'+identity, algorithm='sha256').hexdigest()
    now = timezone.now()
    with transaction.atomic():
        RecoveryThrottle.objects.get_or_create(key=key)
        row = RecoveryThrottle.objects.select_for_update().get(pk=key)
        if now-row.started_at >= timedelta(minutes=15):
            row.started_at, row.attempts = now, 0
        if row.attempts >= limit:
            raise Invalid('Demasiados intentos. Espera 15 minutos antes de volver a intentar.',429)
        row.attempts += 1
        row.save()


def public_url():
    base = settings.SITRAH_PUBLIC_URL.rstrip('/')
    parsed = urlsplit(base)
    if (parsed.scheme not in ('http','https') or not parsed.netloc or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path not in ('','/')):
        raise Invalid('La recuperación por correo aún no está configurada. Contacta al administrador.',503)
    if parsed.scheme!='https' and parsed.hostname not in ('localhost','127.0.0.1'):
        raise Invalid('La recuperación por correo requiere la dirección HTTPS del sistema.',503)
    if not settings.DEFAULT_FROM_EMAIL or (settings.EMAIL_BACKEND=='django.core.mail.backends.smtp.EmailBackend'
            and not (settings.EMAIL_HOST_USER and settings.EMAIL_HOST_PASSWORD)):
        raise Invalid('La recuperación por correo aún no está configurada. Contacta al administrador.',503)
    return base


@api('POST',auth=False)
def request_recovery(request):
    base = public_url()
    throttle('request-ip',request.META.get('REMOTE_ADDR',''),30)
    data = body(request)
    email = string(data,'email','correo registrado',254).lower()
    try:
        validate_email(email)
    except ValidationError:
        raise Invalid('Ingresa un correo válido.')
    throttle('request-email',email,5)
    users = User.objects.filter(is_active=True,email__iexact=email,profile__role__in=ROLES)
    for user in users:
        if not user.has_usable_password():
            continue
        link = base+'/#recuperar?'+urlencode({'uid':urlsafe_base64_encode(force_bytes(user.pk)),
                                             'token':default_token_generator.make_token(user)})
        message = (f'Hola {user.get_full_name() or user.username}:\n\n'
                   f'Recibimos una solicitud para recuperar la contraseña de tu cuenta SITRAH ({user.email}).\n\n'
                   f'Abre este enlace para elegir una nueva contraseña:\n{link}\n\n'
                   'El enlace vence en una hora y deja de servir después de cambiar la contraseña.\n'
                   'Si no realizaste esta solicitud, puedes ignorar este correo. Tu contraseña no ha cambiado.\n\n'
                   'SITRAH - Facultad de Filosofía y Humanidades, Universidad de Chile')
        try:
            send_mail('SITRAH - Recuperación de contraseña',message,settings.DEFAULT_FROM_EMAIL,[user.email],fail_silently=False)
        except Exception:
            # No revelar direcciones, tokens ni si existe la cuenta al solicitante.
            logger.error('No se pudo enviar un correo de recuperación de SITRAH. Revisar el servicio SMTP.')
    return JsonResponse({'message':GENERIC_MESSAGE})


def recovery_user(data, lock=False):
    uid, token = data.get('uid'), data.get('token')
    if not isinstance(uid,str) or not isinstance(token,str) or len(uid)>100 or len(token)>200:
        raise Invalid(INVALID_LINK)
    try:
        pk = urlsafe_base64_decode(uid).decode()
        if not pk.isdecimal() or len(pk)>20:
            raise ValueError()
        users = User.objects.select_for_update() if lock else User.objects
        user = users.get(pk=pk,is_active=True,profile__role__in=ROLES)
    except (ValueError,UnicodeDecodeError,OverflowError,User.DoesNotExist):
        raise Invalid(INVALID_LINK)
    if not default_token_generator.check_token(user,token):
        raise Invalid(INVALID_LINK)
    return user


@api('POST',auth=False)
def check_recovery(request):
    throttle('check-ip',request.META.get('REMOTE_ADDR',''),30)
    recovery_user(body(request))
    return JsonResponse({'valid':True})


@api('POST',auth=False)
def confirm_recovery(request):
    throttle('confirm-ip',request.META.get('REMOTE_ADDR',''),20)
    with transaction.atomic():
        data = body(request)
        user = recovery_user(data,lock=True)
        password = new_password(data,user)
        if password!=data.get('confirmation'):
            raise Invalid('Las contraseñas nuevas no coinciden.')
        if user.check_password(password):
            raise Invalid('Elige una contraseña distinta de la anterior.')
        user.set_password(password)
        user.save(update_fields=['password'])
        Profile.objects.filter(user=user).update(must_change_password=False)
        revoke_sessions(user)
        AccountEvent.objects.create(actor=user,account=user,action='Contraseña recuperada por correo')
    return JsonResponse({'changed':True})


def own_summary(p):
    user = p.user
    return {'username':user.username,'first_name':user.first_name,'last_name':user.last_name,
            'email':user.email,'role':p.role,'unit':p.unit.name if p.unit_id else None,'photo_url':p.photo_url,
            'revision':account_revision(p),'can_change_email':p.manages_users,
            'name_review_needed':not user.last_name and ' ' in user.first_name.strip()}


@api('GET','POST')
@transaction.atomic
def own_profile(request):
    p = Profile.objects.select_related('user','unit').select_for_update(of=('self','user')).get(user=request.user)
    if request.method=='POST':
        data = body(request)
        if set(data)-{'first_name','last_name','revision'}:
            raise Invalid('Solo puedes actualizar tu nombre y apellidos desde Mi perfil.')
        if data.get('revision') != account_revision(p):
            raise Invalid('Tus datos cambiaron. Recarga Mi perfil antes de guardar.',409)
        first = string(data,'first_name','nombre',150)
        last = string(data,'last_name','apellidos',150,False)
        if (first,last)!=(p.user.first_name,p.user.last_name):
            p.user.first_name,p.user.last_name=first,last
            p.user.save(update_fields=['first_name','last_name'])
            AccountEvent.objects.create(actor=p.user,account=p.user,action='Perfil personal actualizado')
    return JsonResponse(own_summary(p))


@api('POST')
@transaction.atomic
def own_email(request):
    p = Profile.objects.select_related('user','unit').select_for_update(of=('self','user')).get(user=request.user)
    if not p.manages_users:
        raise Invalid('Solicita el cambio de correo al administrador de cuentas.',403)
    data = body(request)
    if set(data)-{'email','current_password','revision'}:
        raise Invalid('Solo puedes actualizar tu propio correo desde esta opción.')
    if data.get('revision') != account_revision(p):
        raise Invalid('Tus datos cambiaron. Recarga Mi perfil antes de guardar.',409)
    password = string(data,'current_password','contraseña actual',200)
    if not p.user.is_active or not p.user.check_password(password):
        raise Invalid('La contraseña actual no es correcta.',403)
    email = account_email(data.get('email'),exclude_user=p.user_id)
    if email != p.user.email:
        previous = p.user.email
        p.user.email = email
        p.user.save(update_fields=['email'])
        revoke_sessions(p.user)
        update_session_auth_hash(request,p.user)
        AccountEvent.objects.create(actor=p.user,account=p.user,action='Correo de acceso actualizado',
            changes={'before':{'email':previous},'after':{'email':email}})
    return JsonResponse(own_summary(p))


def encode_photo(file):
    if not file or file.size > 5 * 1024 * 1024:
        raise Invalid('Selecciona una foto JPG, PNG o WebP de hasta 5 MB.')
    try:
        with Image.open(file, formats=('JPEG', 'PNG', 'WEBP')) as source:
            if source.width * source.height > 16_000_000 or getattr(source, 'is_animated', False):
                raise Invalid('Selecciona una imagen fija de hasta 16 megapíxeles.')
            source.thumbnail((384, 384))
            photo = ImageOps.exif_transpose(source).convert('RGBA')
            output = BytesIO()
            photo.save(output, format='WEBP', quality=85)
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise Invalid('Selecciona una foto JPG, PNG o WebP válida.')


@api('GET','POST','DELETE')
def own_photo(request):
    if request.method=='GET':
        photo = ProfilePhoto.objects.filter(profile__user=request.user).values_list('image', flat=True).first()
        if photo is None:
            raise Invalid('La cuenta no tiene una foto de perfil.',404)
        return HttpResponse(bytes(photo), content_type='image/webp')

    image = None
    if request.method=='POST':
        uploads = request.FILES.getlist('photo')
        if set(request.FILES)!={'photo'} or len(uploads)!=1:
            raise Invalid('Selecciona una sola foto.')
        image = encode_photo(uploads[0])

    with transaction.atomic():
        p = Profile.objects.select_for_update().get(user=request.user)
        if image is None:
            removed, _ = ProfilePhoto.objects.filter(profile=p).delete()
            if removed:
                AccountEvent.objects.create(actor=request.user,account=request.user,action='Foto de perfil retirada')
        else:
            ProfilePhoto.objects.update_or_create(profile=p,defaults={'image':image,'version':uuid4()})
            AccountEvent.objects.create(actor=request.user,account=request.user,action='Foto de perfil actualizada')
        return JsonResponse({'photo_url':p.photo_url})
