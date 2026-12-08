from django.contrib.auth import SESSION_KEY, get_user_model, update_session_auth_hash
from django.contrib.auth.password_validation import (
    CommonPasswordValidator,
    NumericPasswordValidator,
    UserAttributeSimilarityValidator,
    validate_password,
)
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.http import JsonResponse
from django.utils import timezone

from .flow import ROLES
from .models import AccountEvent, Profile, Unit
from .validation import Invalid, string
from .views import api, body, profile

User = get_user_model()
PASSWORD_VALIDATORS = [
    CommonPasswordValidator(),
    NumericPasswordValidator(),
    UserAttributeSimilarityValidator(),
]


def new_password(data, user):
    password = string(data, "password", "contraseña", 200)
    if len(password) < 12 or data["password"] != password:
        raise Invalid("Usa al menos 12 caracteres y evita espacios al inicio o al final.")
    try:
        validate_password(password, user, PASSWORD_VALIDATORS)
    except ValidationError as error:
        raise Invalid(" ".join(error.messages)) from error
    return password


def managed_profiles():
    return Profile.objects.filter(
        role__in=ROLES,
        can_manage_users=False,
        user__is_staff=False,
        user__is_superuser=False,
    ).alias(
        has_groups=Exists(User.groups.through.objects.filter(user_id=OuterRef("user_id"))),
        has_permissions=Exists(User.user_permissions.through.objects.filter(user_id=OuterRef("user_id"))),
    ).filter(has_groups=False, has_permissions=False).select_related("user")


def require_manager(request, lock=False):
    manager = profile(request)
    if lock:
        manager = Profile.objects.select_for_update().get(pk=manager.pk)
    if not manager.manages_users:
        raise Invalid("Tu cuenta no tiene permisos para gestionar usuarios.",403)


def account_state(p):
    return {"role":p.role,"unit":p.unit_id,"active":p.user.is_active}


def account_summary(p):
    return account_state(p) | {
        "id":p.pk,"username":p.user.username,"name":p.user.get_full_name() or p.user.username,
        "email":p.user.email,"password_pending":p.must_change_password,
    }


def role_and_unit(data, existing=None):
    role = string(data,"role","perfil",30)
    if role not in ROLES:
        raise Invalid("Selecciona un perfil operativo.")
    if role != "requirente":
        return role, None
    unit_id = data.get("unit")
    if type(unit_id) is not int or unit_id < 1:
        raise Invalid("Selecciona una unidad para la cuenta requirente.")
    if existing and existing.role == role and existing.unit_id == unit_id:
        return role, unit_id
    if not Unit.objects.filter(pk=unit_id,active=True).exists():
        raise Invalid("Selecciona una unidad de trabajo activa.")
    return role, unit_id


def revoke_sessions(user):
    active = Session.objects.filter(expire_date__gt=timezone.now()).only("session_key","session_data")
    keys = [session.session_key for session in active.iterator()
            if session.get_decoded().get(SESSION_KEY) == str(user.pk)]
    Session.objects.filter(session_key__in=keys).delete()


@api("GET","POST")
@transaction.atomic
def accounts(request):
    if request.method == "GET":
        require_manager(request)
        entries = AccountEvent.objects.exclude(account=request.user).select_related("actor","account").order_by("-id")[:30]
        events = [{
            "id":entry.pk,"account":entry.account.username,"actor":entry.actor.get_full_name() or entry.actor.username,
            "action":entry.action,"date":entry.created_at,"changes":entry.changes,
        } for entry in entries]
        return JsonResponse({
            "accounts":[account_summary(p) for p in managed_profiles().order_by("user__username")],
            "units":list(Unit.objects.order_by("name").values("id","name","active")),
            "events":events,
        })

    require_manager(request, lock=True)
    data = body(request)
    role, unit = role_and_unit(data)
    user = User(
        username=string(data,"username","usuario",150),
        first_name=string(data,"name","nombre",150),
        email=string(data,"email","correo",254),
    )
    try:
        user.full_clean(exclude=["password"])
    except ValidationError as error:
        raise Invalid(" ".join(error.messages)) from error
    user.set_password(new_password(data,user))
    user.save()
    target = Profile.objects.create(user=user,role=role,unit_id=unit,must_change_password=True)
    AccountEvent.objects.create(actor=request.user,account=user,action="Cuenta creada",changes={"after":account_state(target)})
    return JsonResponse(account_summary(target),status=201)


@api("POST")
@transaction.atomic
def edit_account(request,pk):
    require_manager(request, lock=True)
    target = managed_profiles().select_for_update(of=("self","user")).filter(pk=pk).first()
    if target is None:
        raise Invalid("La cuenta no está disponible para gestión.",404)

    data = body(request)
    before = account_state(target)
    if data.get("before") != before:
        raise Invalid("La cuenta cambió. Actualiza la lista antes de guardar.",409)
    operation = data.get("action")
    if operation == "update":
        role, unit = role_and_unit(data, target)
        active = data.get("active")
        if type(active) is not bool:
            raise Invalid("Indica si la cuenta debe quedar habilitada.")
        target.role, target.unit_id = role, unit
        if "email" in data:
            email=string(data,"email","correo registrado",254)
            from django.core.validators import validate_email
            try:
                validate_email(email)
            except ValidationError:
                raise Invalid("Ingresa un correo válido.")
            if email!=target.user.email:
                previous_email=target.user.email
                target.user.email=email
                target.user.save(update_fields=["email"])
                AccountEvent.objects.create(actor=request.user,account=target.user,action="Correo de recuperación actualizado",
                    changes={"before":{"email":previous_email},"after":{"email":email}})
        if target.user.is_active != active:
            target.user.is_active = active
            target.user.save(update_fields=["is_active"])
            revoke_sessions(target.user)
        if account_state(target) != before:
            target.save(update_fields=["role","unit"])
            AccountEvent.objects.create(actor=request.user,account=target.user,action="Acceso actualizado",
                changes={"before":before,"after":account_state(target)})
    elif operation == "reset_password":
        password = new_password(data,target.user)
        if target.user.check_password(password):
            raise Invalid("Elige una contraseña temporal nueva.")
        target.user.set_password(password)
        target.user.save(update_fields=["password"])
        target.must_change_password=True
        target.save(update_fields=["must_change_password"])
        revoke_sessions(target.user)
        AccountEvent.objects.create(actor=request.user,account=target.user,action="Contraseña temporal restablecida")
    else:
        raise Invalid("Selecciona una operación válida.")
    return JsonResponse(account_summary(target))


@api("POST",allow_temporary=True)
@transaction.atomic
def change_password(request):
    current = Profile.objects.select_related("user").select_for_update(of=("self","user")).get(user=request.user)
    user = current.user
    data = body(request)
    previous = string(data,"current_password","contraseña actual",200)
    if not user.is_active or not user.check_password(previous):
        raise Invalid("La contraseña actual no es correcta.",403)
    password = new_password(data,user)
    if "confirmation" in data and password!=data["confirmation"]:
        raise Invalid("Las contraseñas nuevas no coinciden.")
    if previous == password:
        raise Invalid("Elige una contraseña distinta de la anterior.")
    user.set_password(password)
    user.save(update_fields=["password"])
    current.must_change_password=False
    current.save(update_fields=["must_change_password"])
    revoke_sessions(user)
    update_session_auth_hash(request,user)
    AccountEvent.objects.create(actor=user,account=user,action="Contraseña personal actualizada")
    return JsonResponse({"changed":True})
