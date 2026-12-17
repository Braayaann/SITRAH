import json
import logging
from contextlib import ExitStack
from shutil import copyfileobj
from tempfile import SpooledTemporaryFile
from zipfile import ZipFile
from functools import wraps
from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.core.exceptions import RequestDataTooBig, TooManyFilesSent
from django.db import IntegrityError, connection, transaction
from django.db.models import Count, F, Prefetch, Q
from django.http import FileResponse, JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from .flow import STAGES, SPECIALTIES, ROLES, REVIEW, STAGE_DOCS, INITIAL_DOCS
from .release_workflow import approval_route, next_folio, payment_dates, payment_documents
from .models import Case, Consultation, Document, Event, Installment, Profile, Unit
from .validation import Invalid, string, read_date, validate_payload, intake_files, check_file, validate_finance, TEACHING, TEACHING_HOURS

logger = logging.getLogger(__name__)

INDEX = {s[0]: i for i,s in enumerate(STAGES)}
STAGE_ROLES = {key: role for key, _, role in STAGES}
BANK_FORM_STAFF = {"secretaria_dea","direccion_dea"}
BANK_FORM = "formulario_bancario"
APPROVAL_LABELS = {"internal":"Aprobación interna", "comptroller":"Contraloría"}
FINANCIAL = {"amount","cost_center","start","end","category","weekly_hours","total_hours","travel","travel_reason",*TEACHING_HOURS}
ACADEMIC = {"category","start","end","work","justification","supervisor","supervisor_identifier","service_location","provider","identifier","identity_type","workload","weekly_hours","total_hours",*TEACHING_HOURS}

def api(*methods, auth=True, allow_temporary=False):
    def decorate(fn):
        @wraps(fn)
        def call(request, *args, **kwargs):
            try:
                if request.method not in methods:
                    raise Invalid("Método no permitido.",405)
                if auth:
                    p = profile(request)
                    if not p:
                        raise Invalid("Inicia sesión para continuar.",401)
                    if p.must_change_password and not allow_temporary:
                        raise Invalid("Cambia la contraseña temporal para continuar.",403)
                result=fn(request,*args,**kwargs)
                result["Cache-Control"]="private, no-store"
                return result
            except Invalid as e:
                return JsonResponse({"error":e.message},status=e.status)
            except (json.JSONDecodeError, UnicodeDecodeError):
                return JsonResponse({"error":"Solicitud JSON inválida."},status=400)
            except (RequestDataTooBig, TooManyFilesSent):
                return JsonResponse({"error":"La solicitud supera el límite de carga."},status=413)
            except IntegrityError:
                return JsonResponse({"error":"El registro ya existe o cambió. Actualiza el expediente."},status=409)
        return call
    return decorate

def profile(request):
    if not request.user.is_authenticated:
        return None
    try:
        p = request.user.profile
        return p if p.role in ROLES else None
    except Profile.DoesNotExist:
        return None

def body(request, multipart=False):
    data = json.loads(request.POST.get("data","{}") if multipart else request.body or b"{}")
    if not isinstance(data,dict):
        raise Invalid("Formato inválido.")
    return data

@api("GET",auth=False)
def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status":"ok"})

def context(request):
    p = profile(request)
    return {"user": {"name":request.user.get_full_name() or request.user.username, "email":request.user.email, "role":p.role, "unit":p.unit_id,
            "can_manage_users":p.manages_users,"must_change_password":p.must_change_password,"photo_url":p.photo_url} if p else None,
        "roles":ROLES,"stages":STAGES,"specialties":SPECIALTIES,"demo":settings.SITRAH_DEMO,
        "demo_accounts":{u.username:u.email for u in get_user_model().objects.filter(
            username__in=ROLES,is_active=True,profile__role__in=ROLES).exclude(email='').select_related('profile')
            if u.username==u.profile.role} if settings.SITRAH_DEMO else {},
        "csrf":get_token(request), "intake_open":timezone.localdate().month!=2,
        "units":list(Unit.objects.filter(Q(active=True)|Q(pk=p.unit_id)).values("id","name")) if p else []}

@api("GET",auth=False)
def session(request):
    return JsonResponse(context(request))

@api("POST",auth=False)
def sign_in(request):
    data = body(request)
    error="Correo o contraseña incorrectos."
    email=data.get('email')
    if not isinstance(email,str) or len(email.strip())>254:
        raise Invalid(error,401)
    email=email.strip().lower()
    try:
        validate_email(email)
    except ValidationError:
        raise Invalid(error,401)
    password=string(data,"password","contraseña",200)
    candidates=list(get_user_model().objects.filter(email__iexact=email)[:2])
    # Nunca elegir una cuenta arbitrariamente si existen correos históricos duplicados.
    if len(candidates)!=1:
        get_user_model()().set_password(password)
        raise Invalid(error,401)
    user = authenticate(request, username=candidates[0].username,password=password)
    if not user or not Profile.objects.filter(user=user,role__in=ROLES).exists():
        raise Invalid(error,401)
    login(request,user)
    return JsonResponse(context(request))

@api("POST",auth=False)
def sign_out(request):
    logout(request)
    return JsonResponse(context(request))

def scope(p, user):
    if p.role=="requirente":
        return Case.objects.filter(created_by=user)
    if p.role in SPECIALTIES:
        return Case.objects.filter(consultations__specialty=p.role).distinct()
    return Case.objects.all()

def fetch(request, pk, lock=False):
    visible = scope(profile(request),request.user).filter(pk=pk)
    if not visible.exists():
        raise Invalid("Expediente no encontrado.",404)
    qs = Case.objects.select_for_update() if lock else Case.objects
    return qs.get(pk=pk)

def can_act(c,p):
    if c.closed_at or c.cancelled_at:
        return False
    if p.role in SPECIALTIES:
        return c.stage=="academica" and c.consultations.filter(specialty=p.role,decision="pending").exists()
    return STAGE_ROLES.get(c.stage)==p.role

def can_classify_approval(c,p):
    # Permite completar expedientes anteriores que ya superaron presupuesto.
    return (p.role=="direccion_dea" and not (c.cancelled_at or c.closed_at or c.approved_at or c.approval_route)
            and c.stage in ("academica","decanato","elaboracion","firma_prestador","firma_autoridad","contraloria"))

def classify_approval(c,value):
    c.approval_route=approval_route(value)
    c.exceeds_20_utm=value
    return "Monto bruto total mayor a 20 UTM: "+("Sí" if value else "No (menor o igual)")+" · "+APPROVAL_LABELS[c.approval_route]

def can_view_bank_form(c,p):
    return p.role in BANK_FORM_STAFF | {"requirente"} or (p.role=="contabilidad" and bool(c.decree))

def can_upload_bank(c,p):
    return p.role in BANK_FORM_STAFF | {"requirente"} and not (c.closed_at or c.cancelled_at)

def relevant_documents(c):
    docs=c.documents.all()
    if c.documents_valid_since:
        docs=docs.filter(created_at__gte=c.documents_valid_since)
    return docs

def active_installment(c):
    return c.installments.filter(paid_on__isnull=True).order_by("month").first()

def required_advance_documents(c, part=None):
    required=STAGE_DOCS.get(c.stage,{})
    if c.stage=="firma_prestador":
        # Los expedientes que salieron de elaboración conservan sus requisitos originales.
        originals={"declaracion_simple_firmada":"declaracion_simple","declaracion_consang_firmada":"declaracion_consanguinidad"}
        saved=set(c.documents.filter(kind__in=originals.values()).values_list("kind",flat=True))
        return {kind:label for kind,label in required.items() if kind not in originals or originals[kind] in saved}
    if c.stage=="boletas":
        kinds=payment_documents(c,part) if part else set()
        return {kind:label for kind,label in required.items() if kind in kinds}
    return required

def active_analysts():
    return get_user_model().objects.filter(is_active=True, profile__role="personas")


def analyst_name(user):
    return user.get_full_name() or user.username


def summary(c,p):
    pending=can_act(c,p)
    if pending and c.stage=="elaboracion" and c.analyst_id and c.analyst_id!=p.user_id:
        # Si el responsable pierde su perfil o se desactiva, el equipo debe poder reasignar.
        pending=not (c.analyst.is_active and getattr(getattr(c.analyst,"profile",None),"role",None)=="personas")
    return {"id":c.pk,"number":c.number,"unit":c.unit.name,"provider":c.payload["provider"],"category":c.payload["category"],
        "analyst":analyst_name(c.analyst) if c.analyst_id and p.role=="personas" else None,
        "amount":c.payload["amount"],"stage":c.stage,"stage_since":c.stage_since,"returned_from":c.returned_from,
        "closed_at":c.closed_at,"cancelled_at":c.cancelled_at,"status":c.status,
        "approval_route":c.approval_route,"approval_observed":c.approval_observed,"approved_at":c.approved_at,"agreement":c.agreement,"decree":c.decree,"pending":pending}

def record(c,user,action,note="",dest=None):
    Event.objects.create(case=c,actor=user,actor_name=user.get_full_name() or user.username,action=action,note=note,origin=c.stage,destination=dest or c.stage)
    if dest and dest!=c.stage:
        c.stage,c.stage_since=dest,timezone.now()
    c.version+=1
    c.save()

def add_file(c,user,kind,f,part=None):
    Document.objects.create(case=c,kind=kind,name=f.name,file=f,uploaded_by=user,installment=part)

@api("GET","POST")
def cases(request):
    p=profile(request)
    if request.method=="GET":
        visible=scope(p,request.user).select_related("unit","analyst__profile").order_by("-created_at")
        if p.role in SPECIALTIES:
            return JsonResponse({"cases":[summary(c,p) for c in visible]})
        visible=visible.annotate(
            installment_count=Count("installments",distinct=True),
            paid_installment_count=Count("installments",filter=Q(installments__paid_on__isnull=False),distinct=True),
        )
        if p.role=="academica":
            consultations=Consultation.objects.filter(case__stage="academica", created_at__gte=F("case__stage_since")
                ).exclude(decision="cancelled").only("case","specialty","decision").order_by("id")
            visible=visible.prefetch_related(Prefetch("consultations",queryset=consultations,to_attr="current_consultations"))
        return JsonResponse({"cases":[{
            **summary(c,p),"installment_count":c.installment_count,"paid_installment_count":c.paid_installment_count,
            "current_consultations":{q.specialty:q.decision for q in getattr(c,"current_consultations",[])},
        } for c in visible]})
    if p.role!="requirente" or not p.unit_id or not p.unit.active:
        raise Invalid("Tu perfil no puede crear solicitudes para esta unidad.",403)
    if timezone.localdate().month==2:
        raise Invalid("En febrero no se reciben solicitudes nuevas.")
    data=body(request,multipart=True)
    data["request_date"]=timezone.localdate().isoformat()
    clean,parts=validate_payload(data)
    intake_files(request,clean)
    with transaction.atomic():
        c=Case.objects.create(folio=next_folio(),unit=p.unit,created_by=request.user,payload=clean,stage="intake")
        Installment.objects.bulk_create([Installment(case=c,**x) for x in parts])
        for kind,f in request.FILES.items():
            add_file(c,request.user,kind,f)
        record(c,request.user,"Solicitud ingresada",dest="documental")
    return JsonResponse({"id":c.pk,"number":c.number},status=201)

@api("GET")
def detail(request,pk):
    c,p=fetch(request,pk),profile(request)
    special=p.role in SPECIALTIES
    payload={k:v for k,v in c.payload.items() if k in {"provider","category","work","start","end","amount"}} if special else c.payload
    docs=c.documents.all()
    if special:
        docs=docs.filter(kind__in=("memo","titulo","experticia"))
    if not can_view_bank_form(c,p):
        docs=docs.exclude(kind=BANK_FORM)
    cons=c.consultations.all()
    if special:
        cons=cons.filter(specialty=p.role)
    part=active_installment(c) if not special and c.stage in ("boletas","contabilidad","pago") else None
    required_payment = sorted(payment_documents(c,part)) if part else []
    may_act=can_act(c,p)
    stage_documents=STAGE_DOCS.get(c.stage,{})
    route=c.approval_route
    last_transition=c.events.exclude(origin=F("destination")).order_by("-id").first() if c.stage=="boletas" else None
    assigning=may_act and c.stage=="elaboracion" and p.role=="personas"
    payment_window=None
    if may_act and c.stage=="pago" and c.payload.get("start"):
        earliest,today=payment_dates(read_date(c.payload["start"],"inicio del convenio"))
        payment_window={"min":earliest,"max":today}
    # Los expedientes tramitados con la ruta anterior conservan su recorrido real.
    skipped_dean=False
    if c.stage=="closed" or INDEX[c.stage]>=INDEX["elaboracion"]:
        last_entry=c.events.filter(destination="elaboracion").exclude(origin="elaboracion").order_by("-id").first()
        skipped_dean=bool(last_entry and last_entry.origin=="academica")
    out=summary(c,p)|{"data":payload,"version":c.version,"review_queue":c.review_queue,
        "analyst":analyst_name(c.analyst) if c.analyst_id and not special else None,
        "can_assign":assigning,
        "analyst_id":c.analyst_id if assigning else None,
        "analysts":[{"id":u.pk,"name":analyst_name(u),"email":u.email} for u in
                    active_analysts().order_by("first_name","last_name","username")] if assigning else [],
        "can_elaborate":assigning and c.analyst_id==request.user.pk,
        "payment_window":payment_window,"skipped_dean":skipped_dean,
        "can_upload_bank":can_upload_bank(c,p),"bank_form_present":docs.filter(kind=BANK_FORM).exists(),
        "can_cancel":p.role=="personas" and not (c.cancelled_at or c.closed_at) and not c.installments.filter(paid_on__isnull=False).exists(),
        "can_recover":p.role=="personas" and bool(c.cancelled_at),
        "exceeds_20_utm":c.exceeds_20_utm,"approval_route":route,
        "can_classify_approval":can_classify_approval(c,p),
        "payment_return_note":last_transition.note if last_transition and last_transition.action=="Respaldos devueltos a la unidad" else None,
        "valid_stage_document_kinds":list(relevant_documents(c).filter(
            installment__isnull=True,kind__in=stage_documents,
        ).values_list("kind",flat=True).distinct()) if may_act and stage_documents and not part else [],
        "required_stage_document_kinds":list(required_advance_documents(c,part)) if may_act else [],
        "active_installment":part.pk if part else None,"required_payment_documents":required_payment,
        "legacy_payment":c.legacy_payment,
        "can_download_bundle":p.role=="personas" and (c.stage=="closed" or INDEX[c.stage]>=INDEX["elaboracion"]),
        "consultations":list(cons.order_by("id").values("id","specialty","question","decision","answer","created_at","answered_at")),
        "documents":list(docs.order_by("-id").values("id","kind","name","installment_id","created_at")),
        "installments":list(c.installments.order_by("month").values("id","month","amount","paid_on")) if not special else [],
        "events":[{"actor":e.actor_name or e.actor.get_full_name() or e.actor.username,"action":e.action,"origin":e.origin,"destination":e.destination,"note":e.note,"created_at":e.created_at} for e in c.events.select_related("actor").order_by("-id")] if not special else []}
    return JsonResponse(out)

def require_current(request,c,data):
    if not can_act(c,profile(request)):
        raise Invalid("Tu perfil no puede actuar en esta etapa.",403)
    if data.get("version")!=c.version:
        raise Invalid("El expediente cambió. Actualiza antes de continuar.",409)

@api("POST")
@transaction.atomic
def correct(request,pk):
    c,data=fetch(request,pk,lock=True),body(request,multipart=True)
    require_current(request,c,data)
    if c.stage!="intake" or not c.returned_from:
        raise Invalid("No hay una devolución pendiente.")
    data["request_date"]=c.payload["request_date"]
    clean,parts=validate_payload(data)
    intake_files(request,clean,c.documents.values_list("kind",flat=True))
    old_parts=list(c.installments.order_by("month").values("month","amount"))
    # Conservar el cálculo interno cuando la corrección no cambia sus insumos.
    teacher_unchanged=clean["category"]==c.payload["category"]==TEACHING and all(
        clean.get(k)==c.payload.get(k) for k in ("start","end","weekly_hours","total_hours",*TEACHING_HOURS))
    if teacher_unchanged:
        clean["amount"],parts=c.payload["amount"],old_parts
    changed={k for k in set(clean)|set(c.payload) if clean.get(k)!=c.payload.get(k)}
    finance_changed=bool(changed & FINANCIAL) or parts!=old_parts
    academic_changed=bool(changed & ACADEMIC) or bool(set(request.FILES)&{"titulo","memo","identidad","experticia"})
    previous={c.returned_from,*(k for k in c.review_queue if k in REVIEW)}
    redo=set(previous)
    if finance_changed:
        redo.add("presupuesto")
        c.exceeds_20_utm=None
        c.approval_route=""
    if academic_changed:
        redo.add("academica")
    if request.FILES or changed - (FINANCIAL|ACADEMIC) or changed & {"provider","identifier","identity_type"}:
        redo.add("documental")
    # Después de la última revisión previamente alcanzada se retoma el flujo normal.
    # Los pasos posteriores al punto de devolución aún no estaban aprobados.
    end=max(INDEX[k] for k in previous)
    queue=sorted((k for k in redo if INDEX[k]<=end),key=INDEX.__getitem__)
    queue.append(STAGES[end+1][0])
    if c.returned_from=="contraloria":
        # Un expediente observado que requiere corrección del originador vuelve a
        # visaciones y firmas, conservando los respaldos anteriores en el historial.
        queue=[STAGES[1][0]]
        c.documents_valid_since=timezone.now()
        c.approval_route=""
        c.exceeds_20_utm=None
        c.approval_observed=False
        c.approved_at=None
        c.decree=None
    c.payload=clean
    if parts!=old_parts:
        c.installments.all().delete()
        Installment.objects.bulk_create([Installment(case=c,**x) for x in parts])
    for kind,f in request.FILES.items():
        add_file(c,request.user,kind,f)
    c.returned_from=""
    dest,*c.review_queue=queue
    record(c,request.user,"Solicitud corregida",dest=dest)
    return JsonResponse({"id":c.pk})

def advance_stage(c,user,event,note):
    destination=c.review_queue.pop(0) if c.review_queue else STAGES[INDEX[c.stage]+1][0]
    record(c,user,event,note,destination)


def require_analyst(c,user):
    if not c.analyst_id:
        raise Invalid("Asigna el expediente antes de elaborar el convenio.",409)
    if c.analyst_id!=user.pk:
        raise Invalid("Solo el analista asignado puede elaborar el convenio.",403)


def finish_elaboration(c,user,agreement,note):
    c.agreement=agreement
    advance_stage(c,user,"Etapa completada",note)


def remove_failed_upload(storage,path):
    try:
        storage.delete(path)
    except OSError:
        logger.exception("No se pudo limpiar un PDF de una acción fallida.")


def save_action_documents(c,user,files,allowed,failed_uploads,part=None):
    if set(files)-set(allowed) or any(len(files.getlist(kind))!=1 for kind in files):
        raise Invalid("Adjunta un PDF por cada documento que corresponda a la etapa.")
    for file in files.values():
        check_file(file)
    for kind,file in files.items():
        installment=part if kind!=BANK_FORM else None
        doc=Document(case=c,kind=kind,name=file.name,uploaded_by=user,installment=installment)
        doc.file.save(file.name,file,save=False)
        failed_uploads.callback(remove_failed_upload,doc.file.storage,doc.file.name)
        doc.save()
        suffix=" · "+installment.month if installment else ""
        record(c,user,"Documento adjuntado: "+allowed[kind]+suffix)


@api("POST")
def elaborate(request,pk):
    with ExitStack() as failed_uploads:
        with transaction.atomic():
            c=fetch(request,pk,lock=True)
            data=body(request,multipart=True)
            require_current(request,c,data)
            if c.stage!="elaboracion":
                raise Invalid("El expediente ya no está en elaboración.",409)
            require_analyst(c,request.user)
            agreement=string(data,"agreement","número de convenio",80)
            note=string(data,"note","observación",2000,False)
            required=STAGE_DOCS["elaboracion"]
            files=request.FILES
            saved=set(relevant_documents(c).filter(
                installment__isnull=True,kind__in=required,
            ).values_list("kind",flat=True))
            missing=set(required)-saved-set(files)
            if missing:
                raise Invalid("Faltan PDF: "+", ".join(required[kind] for kind in required if kind in missing)+".")
            save_action_documents(c,request.user,files,required,failed_uploads)
            finish_elaboration(c,request.user,agreement,note)
        failed_uploads.pop_all()
    return JsonResponse({"id":c.pk,"version":c.version})


@api("POST")
def action(request,pk):
    with ExitStack() as failed_uploads:
        with transaction.atomic():
            response=apply_action(request,pk,failed_uploads)
        failed_uploads.pop_all()
    return response


def apply_action(request,pk,failed_uploads):
    multipart=request.content_type=="multipart/form-data"
    c,data,p=fetch(request,pk,lock=True),body(request,multipart=multipart),profile(request)
    operation = data.get("action")
    if request.FILES and operation!="advance":
        raise Invalid("Esta acción no admite archivos adjuntos.")
    if operation=="classify_approval":
        if not can_classify_approval(c,p):
            raise Invalid("Solo Dirección DEA puede completar una clasificación pendiente antes de la aprobación.",403)
        if data.get("version")!=c.version:
            raise Invalid("El expediente cambió. Actualiza antes de continuar.",409)
        note=classify_approval(c,data.get("exceeds_20_utm"))
        record(c,request.user,"Clasificación de 20 UTM registrada",note)
        return JsonResponse({"id":c.pk,"version":c.version})
    if operation in ("cancel","recover"):
        if p.role!="personas":
            raise Invalid("Solo Gestión de Personas puede cancelar o recuperar expedientes.",403)
        if data.get("version")!=c.version:
            raise Invalid("El expediente cambió. Actualiza antes de continuar.",409)
        note=string(data,"note","motivo",2000)
        if operation=="cancel":
            if c.cancelled_at or c.closed_at or c.installments.filter(paid_on__isnull=False).exists():
                raise Invalid("Solo se puede cancelar un expediente activo sin pagos registrados.",409)
            if data.get("confirmed") is not True:
                raise Invalid("Confirma la cancelación del expediente.")
            c.cancelled_at=timezone.now()
            record(c,request.user,"Expediente cancelado",note)
        else:
            if not c.cancelled_at:
                raise Invalid("El expediente no está cancelado.",409)
            c.cancelled_at=None
            record(c,request.user,"Expediente recuperado",note)
        return JsonResponse({"id":c.pk,"version":c.version})
    require_current(request,c,data)
    note=string(data,"note","observación",2000,False)
    if operation=="assign":
        if c.stage!="elaboracion" or p.role!="personas":
            raise Invalid("Solo Gestión de Personas puede asignar durante la elaboración.",403)
        target=data.get("analyst_id")
        if type(target) is not int or not 0<target<2**63:
            raise Invalid("Selecciona un analista de Gestión de Personas.")
        analyst=active_analysts().select_for_update().filter(pk=target).first()
        if not analyst:
            raise Invalid("Selecciona una cuenta activa de Gestión de Personas.")
        if c.analyst_id==target:
            raise Invalid("El expediente ya está asignado a esa persona.",409)
        previous=c.analyst
        c.analyst=analyst
        change=analyst_name(analyst)+" ("+analyst.username+")"
        if previous:
            change=analyst_name(previous)+" ("+previous.username+") → "+change
        record(c,request.user,"Analista reasignado" if previous else "Analista asignado",change)
    elif operation=="finance":
        if c.stage!="presupuesto" or c.payload["category"]!=TEACHING:
            raise Invalid("El cálculo docente corresponde a la revisión presupuestaria.",403)
        amount,parts=validate_finance(data,read_date(c.payload["start"],"inicio"),read_date(c.payload["end"],"término"))
        if amount!=c.payload.get("amount"):
            c.exceeds_20_utm=None
            c.approval_route=""
        if "cost_center" in data or not c.payload.get("cost_center"):
            c.payload["cost_center"]=string(data,"cost_center","centro de costo",200)
        c.payload["amount"]=amount
        c.installments.all().delete()
        Installment.objects.bulk_create([Installment(case=c,**x) for x in parts])
        record(c,request.user,"Cálculo docente registrado")
    elif operation=="consult":
        if c.stage!="academica" or p.role!="academica":
            raise Invalid("Solo Dirección Académica puede solicitar consultas.",403)
        specialty=data.get("specialty")
        if not isinstance(specialty,str) or specialty not in SPECIALTIES or not note:
            raise Invalid("Selecciona una dirección e indica qué debe revisar.")
        if c.consultations.filter(specialty=specialty,decision="pending").exists():
            raise Invalid("Ya existe una consulta pendiente para esta dirección.",409)
        Consultation.objects.create(case=c,specialty=specialty,question=note,requested_by=request.user)
        record(c,request.user,"Consulta a "+SPECIALTIES[specialty],note)
    elif operation=="reply":
        decision=data.get("decision")
        if p.role not in SPECIALTIES or decision not in ("approved","observed") or (decision=="observed" and not note):
            raise Invalid("Elige el resultado. Las observaciones requieren un motivo.")
        q=c.consultations.filter(pk=data.get("consultation") if type(data.get("consultation")) is int else None,specialty=p.role,decision="pending").first()
        if not q:
            raise Invalid("Consulta pendiente no encontrada.",404)
        q.decision,q.answer,q.answered_at,q.answered_by=decision,note,timezone.now(),request.user
        q.save()
        # Solo la ronda actual cuenta. Esperar las demás respuestas evita abandonar
        # consultas pendientes o ignorar observaciones si se consulta a varias áreas.
        current=c.consultations.filter(created_at__gte=c.stage_since).exclude(decision="cancelled").order_by("id")
        latest={area:result for area,result in current.values_list("specialty","decision")}
        send_to_dean=latest.get("extension")=="approved" and set(latest.values())=={"approved"}
        if send_to_dean:
            c.review_queue=[]
        record(c,request.user,"Respuesta de "+SPECIALTIES[p.role],
               ("Visto bueno. " if decision=="approved" else "Con observaciones. ")+note,
               "decanato" if send_to_dean else None)
    elif operation=="observe_approval":
        if c.stage!="contraloria" or not note:
            raise Invalid("Registra el motivo de la observación en la etapa de aprobación.")
        route=c.approval_route or approval_route(c.exceeds_20_utm)
        if route!="comptroller":
            raise Invalid("La observación externa corresponde a expedientes en Contraloría.")
        c.approval_route=route
        c.approval_observed=True
        record(c,request.user,"Observación de Contraloría",note)
    elif operation=="return":
        approval_return = c.stage=="contraloria" and c.approval_observed
        if p.role in SPECIALTIES or (c.stage not in REVIEW and not approval_return) or not note:
            raise Invalid("La devolución requiere una etapa de revisión y un motivo.")
        c.consultations.filter(decision="pending").update(decision="cancelled",answered_at=timezone.now())
        if c.stage=="contabilidad":
            record(c,request.user,"Respaldos devueltos a la unidad",note,"boletas")
        else:
            c.returned_from=c.stage
            record(c,request.user,"Solicitud devuelta a la unidad",note,"intake")
    elif operation=="pay":
        if c.stage!="pago":
            raise Invalid("El expediente no está en pago.")
        if not c.documents.filter(kind=BANK_FORM).exists():
            raise Invalid("Se requiere el formulario bancario firmado en PDF antes de registrar el pago.")
        part=c.installments.filter(pk=data.get("installment") if type(data.get("installment")) is int else None).first()
        if not part or part.paid_on or (not c.legacy_payment and part!=active_installment(c)):
            raise Invalid("Selecciona la cuota pendiente que corresponde al pago.")
        day=read_date(data.get("paid_on"),"pago")
        start=read_date(c.payload.get("start"),"inicio del convenio")
        earliest,today=payment_dates(start)
        if day>today:
            raise Invalid("La fecha de pago no puede ser futura.")
        if day<start:
            raise Invalid("La fecha de pago no puede ser anterior al inicio del convenio.")
        if day<earliest:
            raise Invalid(f"La fecha de pago debe estar dentro de los últimos dos meses, desde el {earliest:%d/%m/%Y}.")
        part.paid_on=day
        part.save(update_fields=["paid_on"])
        if not c.installments.filter(paid_on__isnull=True).exists():
            c.closed_at=timezone.now()
        dest="closed" if c.closed_at else ("pago" if c.legacy_payment else "boletas")
        record(c,request.user,"Cuota pagada: "+part.month,day.isoformat()+(" · "+note if note else ""),dest)
    elif operation=="advance":
        if p.role in SPECIALTIES or c.stage in ("intake","pago"):
            raise Invalid("No se puede avanzar con esta acción.",403)
        if c.stage=="elaboracion":
            require_analyst(c,request.user)
        if c.stage=="academica":
            if c.consultations.filter(decision="pending").exists():
                raise Invalid("Espera las respuestas de las direcciones consultadas.",409)
            if c.consultations.filter(decision="observed",created_at__gte=c.stage_since).exists() and not note:
                raise Invalid("Indica cómo se resolvieron las observaciones antes de visar.")
        if c.stage=="presupuesto" and (not c.payload["amount"] or not c.installments.exists()):
            raise Invalid("Registra el monto y las cuotas antes de aprobar el presupuesto.")
        if c.stage=="presupuesto":
            classification=classify_approval(c,data.get("exceeds_20_utm"))
            note=classification+(" · "+note if note else "")
        part=active_installment(c) if c.stage=="boletas" else None
        required=required_advance_documents(c,part)
        if request.FILES:
            if c.stage=="boletas" and not part:
                raise Invalid("Selecciona una cuota pendiente.")
            allowed=required if c.stage=="boletas" else STAGE_DOCS.get(c.stage,{})
            if can_upload_bank(c,p):
                allowed=allowed | {BANK_FORM:"Formulario bancario firmado"}
            save_action_documents(c,request.user,request.FILES,allowed,failed_uploads,part)
        if c.stage=="boletas":
            part=active_installment(c)
            docs=c.documents.filter(installment=part)
            if not part or not set(required)<=set(docs.values_list("kind",flat=True)):
                raise Invalid("Adjunta la boleta, el certificado de la cuota y el informe final cuando corresponda.")
            last=c.events.order_by("-id").exclude(origin=F("destination")).first()
            if last and last.action=="Respaldos devueltos a la unidad" and not docs.filter(
                kind__in=required,created_at__gte=c.stage_since
            ).exists():
                raise Invalid("Adjunta el respaldo corregido antes de reenviar a Contabilidad.")
            c.legacy_payment=False
        elif not set(required)<=set(relevant_documents(c).filter(installment__isnull=True).values_list("kind",flat=True)):
            raise Invalid("Falta adjuntar el PDF requerido para esta etapa.")
        if c.stage=="elaboracion":
            finish_elaboration(c,request.user,string(data,"agreement","número de convenio",80),note)
            return JsonResponse({"id":c.pk,"version":c.version})
        event="Etapa completada"
        if c.stage=="firma_autoridad":
            c.approval_route=c.approval_route or approval_route(c.exceeds_20_utm)
        if c.stage=="contraloria":
            c.approval_route=c.approval_route or approval_route(c.exceeds_20_utm)
            c.decree=string(data,"decree","número de decreto",80)
            if c.approval_observed and not note:
                raise Invalid("Indica cómo se resolvió la observación antes de aprobar.")
            c.approval_observed=False
            c.approved_at=timezone.now()
            event="Convenio aprobado · "+APPROVAL_LABELS[c.approval_route]
        advance_stage(c,request.user,event,note)
    else:
        raise Invalid("Acción desconocida.")
    return JsonResponse({"id":c.pk,"version":c.version})

@api("POST")
@transaction.atomic
def upload(request,pk):
    c=fetch(request,pk,lock=True)
    try:
        version=int(request.POST.get("version",""))
    except ValueError:
        raise Invalid("Actualiza el expediente.")
    kind=request.POST.get("kind","")
    if kind==BANK_FORM:
        if not can_upload_bank(c,profile(request)):
            raise Invalid("Tu perfil no puede adjuntar el formulario bancario.",403)
        if version!=c.version:
            raise Invalid("El expediente cambió. Actualiza antes de continuar.",409)
    else:
        require_current(request,c,{"version":version})
        if c.stage=="elaboracion":
            require_analyst(c,request.user)
    stage_documents=STAGE_DOCS.get(c.stage,{}) | {BANK_FORM:"Formulario bancario firmado"}
    if kind not in stage_documents:
        raise Invalid("Este documento no corresponde a la etapa.")
    part=None
    if kind!=BANK_FORM and c.stage=="boletas":
        try:
            part=c.installments.get(pk=int(request.POST.get("installment","")),paid_on__isnull=True)
        except (ValueError,Installment.DoesNotExist):
            raise Invalid("Selecciona una cuota pendiente.")
        if part!=active_installment(c):
            raise Invalid("Selecciona la cuota que se está tramitando.")
        if kind not in payment_documents(c,part):
            raise Invalid("El informe de labores corresponde a la última cuota.")
    f=request.FILES.get("file")
    if not f or len(request.FILES.getlist("file"))!=1:
        raise Invalid("Selecciona un PDF.")
    check_file(f)
    add_file(c,request.user,kind,f,part)
    record(c,request.user,"Documento adjuntado: "+stage_documents[kind]+(" · "+part.month if part else ""))
    return JsonResponse({"id":c.pk},status=201)

@api("GET")
def bundle(request,pk):
    c=fetch(request,pk)
    if profile(request).role!="personas" or (c.stage!="closed" and INDEX[c.stage]<INDEX["elaboracion"]):
        raise Invalid("La descarga conjunta se habilita a Gestión de Personas tras las visaciones.",403)
    allowed=set(INITIAL_DOCS)|{"permiso","declaracion","otros"}
    archive=SpooledTemporaryFile(max_size=1024*1024)
    try:
        with ZipFile(archive,"w") as out:
            seen=set()
            for doc in c.documents.filter(kind__in=allowed).order_by("-id"):
                if doc.kind not in seen:
                    with doc.file.open("rb") as source, out.open(doc.kind+".pdf","w") as dest:
                        copyfileobj(source,dest)
                    seen.add(doc.kind)
        if not seen:
            raise Invalid("No hay antecedentes adjuntos para descargar.",404)
        archive.seek(0)
    except FileNotFoundError:
        archive.close()
        raise Invalid("Uno de los antecedentes ya no está disponible.",404)
    except Exception:
        archive.close()
        raise
    return FileResponse(archive,as_attachment=True,filename=c.number+"-antecedentes.zip",content_type="application/zip")

@api("GET")
def download(request,pk):
    p=profile(request)
    d=Document.objects.filter(pk=pk,case__in=scope(p,request.user)).select_related("case").first()
    if not d or (p.role in SPECIALTIES and d.kind not in ("memo","titulo","experticia")):
        raise Invalid("Documento no encontrado.",404)
    if d.kind==BANK_FORM and not can_view_bank_form(d.case,p):
        raise Invalid("Documento no encontrado.",404)
    try:
        return FileResponse(d.file.open("rb"),as_attachment=True,filename=d.name,content_type="application/pdf",headers={"Cache-Control":"private, no-store"})
    except FileNotFoundError:
        raise Invalid("El archivo no está disponible.",404)
