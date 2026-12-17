import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest.mock import patch
from zipfile import ZipFile
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, connections, transaction
from django.test import Client, TestCase, TransactionTestCase, override_settings
from django.utils import timezone
from .models import AnnualSequence, Case, Consultation, Document, Event, Profile, Unit
from .unit_catalog import REQUESTING_UNITS
from .release_workflow import next_folio
from .validation import NO_ACADEMIC_CERTIFICATE, TEACHING

BANK = {"bank_name":"Banco ficticio","account_type":"Corriente","account_number":"000123456","holder":"Persona Ficticia"}

def pdf():
    return SimpleUploadedFile("respaldo-prueba.pdf",b"%PDF-1.4\n%%EOF",content_type="application/pdf")

class WorkflowTest(TestCase):
    def test_two_users_same_role_preserve_requests_and_reject_stale_action(self):
        second=get_user_model().objects.create_user(username="segunda_secretaria")
        Profile.objects.create(user=second,role="secretaria_dea")
        first=self.create()
        another=self.create({**self.payload,"provider":"Segundo prestador"})
        self.assertEqual(first.status_code,201)
        self.assertEqual(another.status_code,201)
        self.assertNotEqual(first.json()["id"],another.json()["id"])
        self.url=f"/api/cases/{first.json()['id']}/"
        self.login_as("secretaria_dea")
        version=self.detail()["version"]
        other=Client()
        other.force_login(second)
        self.assertEqual(len(other.get("/api/cases/").json()["cases"]),2)
        self.do("advance")
        result=other.post(self.url+"action/",{"action":"advance","version":version},content_type="application/json")
        self.assertIn(result.status_code,(403,409))
        self.assertEqual(Case.objects.get(pk=first.json()["id"]).stage,"presupuesto")

    @classmethod
    def setUpTestData(cls):
        cls.unit=Unit.objects.create(name="Unidad A")
        other=Unit.objects.create(name="Unidad B")
        for role in ("requirente","secretaria_dea","direccion_dea","academica","decanato","personas","contabilidad","extension","pregrado","postgrado"):
            u=get_user_model().objects.create_user(username=role,email=f"{role}@example.test")
            Profile.objects.create(user=u,role=role,unit=cls.unit if role=="requirente" else None)
        u=get_user_model().objects.create_user(username="otra_unidad")
        Profile.objects.create(user=u,role="requirente",unit=other)

    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(override_settings(MEDIA_ROOT=tmp.name))
        year=timezone.localdate().year
        self.payload={"requester":"Responsable","position":"Secretaría","contact":"contacto@example.test","request_date":timezone.localdate().isoformat(),
          "provider":"Persona Ficticia","identifier":"12.345.678-5","identity_type":"rut","email":"persona@example.test","address":"Domicilio de prueba","nationality":"Chilena",
          "public_employee":False,"category":"Docencia","work":"Preparación de clases","cost_center":"123","start":f"{year}-08-01","end":f"{year}-12-31","amount":310000,
          "installments":[{"month":f"{year}-08","amount":160000},{"month":f"{year}-10","amount":150000}]}
        self.c=Client()

    def login_as(self,username):
        self.c.force_login(get_user_model().objects.get(username=username))

    def create(self,data=None):
        self.login_as("requirente")
        return self.c.post("/api/cases/",{"data":json.dumps(data or self.payload),**{k:pdf() for k in ("memo","identidad","cv","titulo","experticia")}})

    def detail(self):
        return self.c.get(self.url).json()

    def do(self,operation,expected=200,**data):
        if operation=="advance" and self.detail()["stage"]=="presupuesto":
            data.setdefault("exceeds_20_utm",False)
        r=self.c.post(self.url+"action/",{"action":operation,"version":self.detail()["version"],**data},content_type="application/json")
        self.assertEqual(r.status_code,expected,r.content)

    def attach(self,kind,installment=None):
        data={"kind":kind,"version":self.detail()["version"],"file":pdf()}
        if installment:
            data["installment"]=installment
        r=self.c.post(self.url+"documents/",data)
        self.assertEqual(r.status_code,201,r.content)

    def submit_documents(self,operation,attachments,**data):
        payload={"action":operation,"version":self.detail()["version"],**data}
        return self.c.post(self.url+"action/",{"data":json.dumps(payload),**attachments})

    def test_stage_attachments_are_rolled_back_with_a_failed_action(self):
        case=Case.objects.get(pk=self.create().json()["id"])
        self.url=f"/api/cases/{case.pk}/"
        case.stage="contraloria"
        case.approval_route="internal"
        case.save(update_fields=["stage","approval_route"])
        self.login_as("personas")
        version=self.detail()["version"]
        media=Path(settings.MEDIA_ROOT)
        before=set(media.rglob("*.pdf"))
        documents={"decreto":pdf()}
        self.assertEqual(self.submit_documents("advance",documents,version=version-1,decree="D-01").status_code,409)
        self.assertEqual(self.submit_documents("advance",{"decreto":pdf(),"boleta":pdf()},decree="D-01").status_code,400)
        result=self.submit_documents("advance",{"decreto":pdf()})
        self.assertEqual(result.status_code,400,result.content)
        self.assertEqual(self.detail()["version"],version)
        self.assertFalse(case.documents.filter(kind="decreto").exists())
        self.assertEqual(set(media.rglob("*.pdf")),before)
        result=self.submit_documents("advance",{"decreto":pdf()},decree="D-01")
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(self.detail()["stage"],"boletas")
        self.assertEqual(case.documents.filter(kind="decreto").count(),1)

    def test_elaboration_saves_files_and_advances_atomically(self):
        created=self.create().json()
        self.url=f"/api/cases/{created['id']}/"
        case=Case.objects.get(pk=created["id"])
        case.stage="elaboracion"
        case.save(update_fields=["stage"])
        kinds=("convenio","declaracion_simple","declaracion_consanguinidad")
        media=Path(settings.MEDIA_ROOT)

        def submit(agreement="C-PRUEBA",version=None,**overrides):
            data={"version":self.detail()["version"] if version is None else version,
                  "agreement":agreement,"note":"Legajo listo"}
            attachments={kind:pdf() for kind in kinds}
            attachments.update(overrides)
            return self.c.post(self.url+"elaboration/",{
                "data":json.dumps(data),**{kind:file for kind,file in attachments.items() if file is not None},
            })

        self.assertEqual(submit().status_code,403)
        self.login_as("personas")
        self.do("assign",analyst_id=get_user_model().objects.get(username="personas").pk)
        self.attach("convenio")
        files_before=set(media.rglob("*.pdf"))
        version=self.detail()["version"]
        self.assertEqual(submit(version=version-1).status_code,409)
        self.assertEqual(submit(declaracion_simple=None).status_code,400)
        forged=SimpleUploadedFile("declaracion.pdf",b"no es PDF",content_type="application/pdf")
        self.assertEqual(submit(declaracion_consanguinidad=forged).status_code,400)
        self.assertEqual(submit(declaracion_simple=[pdf(),pdf()]).status_code,400)

        other=Case.objects.create(unit=self.unit,created_by=case.created_by,agreement="C-OCUPADO")
        self.assertEqual(submit(agreement=other.agreement).status_code,409)
        self.assertEqual(set(media.rglob("*.pdf")),files_before)
        unchanged=self.detail()
        self.assertEqual(unchanged["stage"],"elaboracion")
        self.assertEqual(unchanged["version"],version)
        self.assertEqual(unchanged["valid_stage_document_kinds"],["convenio"])
        self.assertFalse(unchanged["agreement"])

        response=submit(convenio=None)
        self.assertEqual(response.status_code,200,response.content)
        result=self.detail()
        self.assertEqual(result["stage"],"firma_prestador")
        self.assertEqual(result["agreement"],"C-PRUEBA")
        self.assertEqual(result["analyst"],"personas")
        self.assertEqual(result["events"][0]["note"],"Legajo listo")
        self.assertEqual({d["kind"] for d in result["documents"] if d["kind"] in kinds},set(kinds))
        self.assertEqual(len(set(media.rglob("*.pdf"))-files_before),2)
        self.assertEqual(submit(version=version).status_code,403)

    def test_workflow_roles_consultations_documents_and_two_payments(self):
        r=self.create()
        self.assertEqual(r.status_code,201,r.content)
        self.url=f"/api/cases/{r.json()['id']}/"
        identity=next(d["id"] for d in self.detail()["documents"] if d["kind"]=="identidad")
        self.login_as("otra_unidad")
        self.assertEqual(self.c.get(self.url).status_code,404)
        self.assertEqual(self.c.get(f"/api/documents/{identity}/").status_code,404)

        self.login_as("secretaria_dea")
        self.do("return",note="Revisar glosa.")
        self.login_as("requirente")
        self.assertEqual(self.detail()["stage"],"intake")
        r=self.c.post(self.url+"correct/",{"data":json.dumps({**self.payload,"version":self.detail()["version"],"work":"Dictar y evaluar clases."})})
        self.assertEqual(r.status_code,200,r.content)

        self.login_as("secretaria_dea")
        stale=self.detail()["version"]
        self.do("advance")
        self.login_as("academica")
        self.do("advance",403)
        self.login_as("direccion_dea")
        self.do("advance",409,version=stale)
        self.do("advance")

        self.login_as("academica")
        self.do("consult",specialty="pregrado",note="¿Corresponde a la asignatura?")
        self.do("consult",specialty="pregrado",note="Duplicada.",expected=409)
        self.do("advance",409)
        self.login_as("postgrado")
        self.assertEqual(self.c.get(self.url).status_code,404)
        self.login_as("pregrado")
        d=self.detail()
        self.assertNotIn("identifier",d["data"])
        self.assertEqual(self.c.get(f"/api/documents/{identity}/").status_code,404)
        self.do("return",400,note="No tiene permiso para devolver.")
        self.do("reply",consultation=d["consultations"][0]["id"],decision="observed",note="Aclarar el resultado de aprendizaje.")
        self.login_as("academica")
        row=self.c.get("/api/cases/").json()["cases"][0]
        self.assertEqual(row["current_consultations"],{"pregrado":"observed"})
        self.do("advance",400)
        self.do("advance",note="Resultado aclarado con la unidad.")
        self.login_as("decanato")
        self.do("advance")
        self.login_as("personas")
        self.do("assign",analyst_id=get_user_model().objects.get(username="personas").pk)
        self.assertEqual(self.detail()["analyst"],"personas")
        self.do("advance",400,agreement="C-01")
        self.attach("convenio")
        self.attach("declaracion_simple")
        self.attach("declaracion_consanguinidad")
        bundle=self.c.get(self.url+"bundle/")
        self.assertEqual(bundle.status_code,200)
        self.assertTrue(b"".join(bundle.streaming_content).startswith(b"PK"))
        self.do("advance",agreement="C-01")
        self.login_as("requirente")
        self.assertEqual(self.detail()["analyst"],"personas")
        self.attach("firma_prestador")
        self.do("advance",400)
        result=self.submit_documents("advance",{"declaracion_simple_firmada":pdf(),
            "declaracion_consang_firmada":pdf()})
        self.assertEqual(result.status_code,200,result.content)
        self.login_as("personas")
        self.assertEqual(self.detail()["required_stage_document_kinds"],[])
        self.assertEqual(self.c.post(self.url+"documents/",{"version":self.detail()["version"],
            "kind":"firma_autoridad","file":pdf()}).status_code,400)
        self.assertEqual(self.submit_documents("advance",{"firma_autoridad":pdf()}).status_code,400)
        self.do("advance")
        self.assertEqual(self.detail()["approval_route"],"internal")
        self.attach("decreto")
        self.do("advance",decree="D-01")
        self.login_as("requirente")
        self.assertTrue(self.detail()["approved_at"])
        self.do("advance",400)
        parts=[i["id"] for i in self.detail()["installments"]]
        bad=self.c.post(self.url+"documents/",{"kind":"boleta","version":self.detail()["version"],"installment":parts[1],"file":pdf()})
        self.assertEqual(bad.status_code,400)
        self.attach("boleta",parts[0])
        self.do("advance",400)
        self.attach("certificado_cuota",parts[0])
        self.do("advance")
        self.login_as("contabilidad")
        self.do("return",note="Falta corregir la boleta.")
        self.login_as("requirente")
        self.assertEqual(self.detail()["stage"],"boletas")
        self.do("advance",400)
        result=self.submit_documents("advance",{"boleta":pdf()})
        self.assertEqual(result.status_code,200,result.content)
        self.login_as("contabilidad")
        self.do("advance")
        self.do("pay",400,installment=parts[0],paid_on=timezone.localdate().isoformat())
        self.login_as("secretaria_dea")
        self.attach("formulario_bancario")
        bank_pdf=next(d["id"] for d in self.detail()["documents"] if d["kind"]=="formulario_bancario")
        self.login_as("academica")
        self.assertEqual(self.c.get(f"/api/documents/{bank_pdf}/").status_code,404)
        self.login_as("contabilidad")
        self.assertNotIn("bank",self.detail())
        self.assertTrue(self.detail()["bank_form_present"])
        self.assertEqual(self.c.get(f"/api/documents/{bank_pdf}/").status_code,200)
        self.assertEqual(self.detail()["required_stage_document_kinds"],[])
        window=self.detail()["payment_window"]
        before_payment=self.detail()
        self.assertEqual(self.submit_documents("pay",{"comprobante":pdf()},installment=parts[0],
            paid_on=window["max"]).status_code,400)
        self.assertEqual(self.c.post(self.url+"documents/",{"version":before_payment["version"],
            "kind":"comprobante","file":pdf(),"installment":parts[0]}).status_code,400)
        self.do("pay",400,installment=parts[0],paid_on="")
        for value in (date.fromisoformat(window["min"])-timedelta(days=1),
                      date.fromisoformat(window["max"])+timedelta(days=1)):
            self.do("pay",400,installment=parts[0],paid_on=value.isoformat())
        after_rejection=self.detail()
        for field in ("stage","version","installments","documents","events"):
            self.assertEqual(after_rejection[field],before_payment[field])
        self.do("pay",installment=parts[0],paid_on=window["min"])
        self.assertEqual(self.detail()["stage"],"boletas")
        self.login_as("requirente")
        row=self.c.get("/api/cases/").json()["cases"][0]
        self.assertEqual((row["paid_installment_count"],row["installment_count"]),(1,2))
        self.do("advance",400)
        result=self.submit_documents("advance",{"boleta":pdf(),"certificado_cuota":pdf(),"informe":pdf(),
            "formulario_bancario":pdf()})
        self.assertEqual(result.status_code,200,result.content)
        self.assertTrue(any(doc["kind"]=="formulario_bancario" and doc["installment_id"] is None
            for doc in self.detail()["documents"]))
        self.login_as("contabilidad")
        self.do("advance")
        self.do("pay",installment=parts[1],paid_on=window["max"])
        self.assertFalse(any(d["kind"]=="comprobante" for d in self.detail()["documents"]))
        self.assertEqual(self.detail()["stage"],"closed")
        row=self.c.get("/api/cases/").json()["cases"][0]
        self.assertEqual((row["status"],row["paid_installment_count"]),("closed",2))
        self.assertEqual(self.detail()["agreement"],"C-01")
        self.assertEqual(self.detail()["decree"],"D-01")
        self.assertTrue(Event.objects.filter(action="Respuesta de Pregrado").exists())

    def test_calendar_month_payment_window(self):
        from .release_workflow import payment_dates
        for today,expected in ((date(2026,12,17),date(2026,10,17)),
                               (date(2027,1,31),date(2026,11,30)),
                               (date(2028,4,30),date(2028,2,29)),
                               (date(2027,4,30),date(2027,2,28))):
            with self.subTest(today=today), patch("django.utils.timezone.localdate",return_value=today):
                self.assertEqual(payment_dates(date(2025,1,1)),(expected,today))
                self.assertEqual(payment_dates(today),(today,today))

    def test_accounting_rejects_dates_before_contract_or_outside_window(self):
        case=Case.objects.get(pk=self.create().json()["id"])
        self.url=f"/api/cases/{case.pk}/"
        case.stage="pago"
        case.decree="D-PRUEBA"
        case.payload["start"]="2026-12-16"
        case.save()
        self.login_as("requirente")
        self.attach("formulario_bancario")
        self.login_as("contabilidad")
        part=case.installments.order_by("month").first().pk
        with patch("django.utils.timezone.localdate",return_value=date(2026,12,17)):
            self.assertEqual(self.detail()["payment_window"],{"min":"2026-12-16","max":"2026-12-17"})
            self.do("pay",400,installment=part,paid_on="2026-12-15")
            self.do("pay",400,installment=part,paid_on="2026-12-18")
            case.payload["start"]="2026-07-01"
            case.save(update_fields=["payload"])
            self.assertEqual(self.detail()["payment_window"]["min"],"2026-10-17")
            self.do("pay",400,installment=part,paid_on="2026-10-16")
            self.do("pay",installment=part,paid_on="2026-10-17")

    def test_rejects_bad_totals_and_accepts_passport_with_initial_documents(self):
        bad={**self.payload,"amount":999999}
        self.assertEqual(self.create(bad).status_code,400)
        passport={**self.payload,"identity_type":"passport","identifier":"PRUEBA001"}
        r=self.create(passport)
        self.assertEqual(r.status_code,201,r.content)
        self.assertEqual(Case.objects.count(),1)

    def updated_payload(self,category="Docencia por curso o diplomado"):
        year=timezone.localdate().year
        return {**self.payload,"form_version":2,"category":category,"honorarium_type":"Persona Natural",
            "workload":"Parcial","provider_phone":"222222222","locality":"Santiago",
            "supervisor":"Supervisor Ficticio","supervisor_identifier":"12.345.678-5",
            "service_location":"Santiago","justification":"Actividad de prueba","certificate_type":"Título profesional",
            "weekly_hours":2.5,"total_hours":10.5,"lective_hours":8,"non_lective_hours":2.5,
            "travel":"no","start":f"{year}-11-20","end":f"{year}-12-31",
            "installments":[{"month":f"{year}-11","amount":160000},{"month":f"{year}-12","amount":150000}]}

    @patch("django.utils.timezone.localdate",return_value=date(2026,11,20))
    def test_updated_form_preserves_details_and_uses_server_date(self,_):
        data={**self.updated_payload(),"request_date":"2020-01-01","bank":{"pending":True}}
        r=self.create(data)
        self.assertEqual(r.status_code,201,r.content)
        case=Case.objects.get(pk=r.json()["id"])
        self.assertEqual(case.payload["request_date"],"2026-11-20")
        for key in ("honorarium_type","workload","weekly_hours","total_hours","supervisor_identifier","certificate_type","lective_hours","non_lective_hours"):
            self.assertEqual(case.payload[key],data[key] if key!="supervisor_identifier" else "12345678-5")
        self.assertEqual(case.bank,{})
        self.assertEqual(case.installments.count(),2)

    @patch("django.utils.timezone.localdate",return_value=date(2026,11,20))
    def test_academic_attachment_is_optional_and_expertise_stays_required(self,_):
        self.login_as("requirente")
        payload=self.updated_payload()
        def submit(certificate,kinds):
            data={**payload,"certificate_type":certificate}
            return self.c.post("/api/cases/",{"data":json.dumps(data),**{kind:pdf() for kind in kinds}})
        initial=("memo","identidad","cv")
        for certificate in ("Título profesional","Grado académico","Alumno regular","Otro certificado afín",NO_ACADEMIC_CERTIFICATE):
            with self.subTest(certificate=certificate):
                self.assertEqual(submit(certificate,initial).status_code,400)
                response=submit(certificate,(*initial,"experticia"))
                self.assertEqual(response.status_code,201,response.content)
                self.assertFalse(Case.objects.get(pk=response.json()["id"]).documents.filter(kind="titulo").exists())
        result=submit(NO_ACADEMIC_CERTIFICATE,(*initial,"experticia"))
        self.assertEqual(result.status_code,201,result.content)
        case=Case.objects.get(pk=result.json()["id"])
        self.assertEqual(case.payload["certificate_type"],NO_ACADEMIC_CERTIFICATE)
        self.assertFalse(case.documents.filter(kind="titulo").exists())

    @patch("django.utils.timezone.localdate",return_value=date(2026,11,20))
    def test_updated_hierarchy_skips_finance_and_supports_internal_calculation(self,_):
        data={**self.updated_payload(TEACHING),"cost_center":"","amount":None,"installments":[]}
        r=self.create(data)
        self.assertEqual(r.status_code,201,r.content)
        self.url=f"/api/cases/{r.json()['id']}/"
        self.login_as("secretaria_dea")
        self.do("advance")
        self.login_as("direccion_dea")
        self.do("finance",400,amount=310000,installments=self.updated_payload()["installments"])
        self.do("finance",cost_center="CC-123",amount=310000,installments=self.updated_payload()["installments"])
        self.assertEqual(self.detail()["data"]["cost_center"],"CC-123")
        self.do("advance")

    @patch("django.utils.timezone.localdate",return_value=date(2026,11,20))
    def test_updated_form_rejects_invalid_hours_supervisor_and_missing_certificate(self,_):
        for change in ({"non_lective_hours":2},{"supervisor_identifier":"12.345.678-0"},{"certificate_type":""},{"start":"2026-11-19"},{"public_employee":True,"public_entity":"Otra institución","public_contract":"Contrata","public_hours":"2.5","public_duties":"Docencia"}):
            with self.subTest(change=change):
                self.assertEqual(self.create({**self.updated_payload(),**change}).status_code,400)
        self.assertEqual(Case.objects.count(),0)

    @patch("django.utils.timezone.localdate",return_value=date(2026,3,1))
    def test_updated_form_allows_more_than_six_months_in_same_year(self,_):
        data={**self.updated_payload(),"start":"2026-03-01","end":"2026-12-31"}
        self.assertEqual(self.create(data).status_code,201)

    def test_teaching_calculation_and_hours_return(self):
        payload={**self.payload,"category":TEACHING,"lective_hours":20,"non_lective_hours":5}
        r=self.create({**payload,"amount":None,"installments":[]})
        self.assertEqual(r.status_code,201,r.content)
        self.url=f"/api/cases/{r.json()['id']}/"
        self.assertIsNone(self.detail()["amount"])
        self.login_as("secretaria_dea")
        self.do("advance")
        self.login_as("direccion_dea")
        self.do("advance",400)
        self.do("finance",amount=payload["amount"],installments=payload["installments"])
        self.do("advance")
        self.login_as("academica")
        self.do("return",note="Revisar horas.")
        self.login_as("requirente")
        response=self.c.post(self.url+"correct/",{"data":json.dumps({**payload,"lective_hours":25,"version":self.detail()["version"]})})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.detail()["stage"],"presupuesto")
        self.assertIsNone(self.detail()["amount"])
        self.assertFalse(self.detail()["installments"])
        self.login_as("direccion_dea")
        self.do("finance",amount=payload["amount"],installments=payload["installments"])
        self.do("advance")
        self.assertEqual(self.detail()["stage"],"academica")

    def test_amount_only_from_decanato_rechecks_budget_then_decanato(self):
        r=self.create()
        self.assertEqual(r.status_code,201,r.content)
        self.url=f"/api/cases/{r.json()['id']}/"
        for role in ("secretaria_dea","direccion_dea","academica"):
            self.login_as(role)
            self.do("advance")
        self.assertIs(self.detail()["exceeds_20_utm"],False)
        self.login_as("decanato")
        self.do("return",note="Corregir el monto informado.")
        self.login_as("requirente")
        parts=[{**i,"amount":i["amount"]+10000} for i in self.payload["installments"]]
        response=self.c.post(self.url+"correct/",{"data":json.dumps({**self.payload,"amount":330000,"installments":parts,"version":self.detail()["version"]})})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.detail()["stage"],"presupuesto")
        self.assertIsNone(self.detail()["exceeds_20_utm"])
        self.assertFalse(self.detail()["approval_route"])
        self.login_as("direccion_dea")
        self.do("advance",exceeds_20_utm=True)
        self.assertEqual(self.detail()["stage"],"decanato")
        self.assertEqual(self.detail()["approval_route"],"comptroller")

    def test_bank_pdf_only_and_legacy_privacy(self):
        rejected=self.create({**self.payload,"bank":BANK})
        self.assertContains(rejected,"PDF",status_code=400)
        self.assertFalse(Case.objects.exists())
        files={kind:pdf() for kind in ("memo","identidad","cv","experticia","formulario_bancario")}
        r=self.c.post("/api/cases/",{"data":json.dumps(self.payload),**files})
        self.assertEqual(r.status_code,201,r.content)
        case=Case.objects.get(pk=r.json()["id"])
        self.assertEqual(case.bank,{})
        self.url=f"/api/cases/{case.pk}/"
        case.bank=BANK
        case.save(update_fields=["bank"])
        doc=case.documents.get(kind="formulario_bancario")
        for role in ("requirente","secretaria_dea","direccion_dea","academica","decanato","contabilidad","personas"):
            self.login_as(role)
            visible=role in ("requirente","secretaria_dea","direccion_dea")
            detail=self.detail()
            self.assertNotIn("bank",detail)
            self.assertNotIn("can_edit_bank",detail)
            self.assertNotIn(BANK["account_number"],json.dumps(detail))
            self.assertEqual(detail["bank_form_present"],visible)
            self.assertEqual(doc.pk in [d["id"] for d in detail["documents"]],visible)
            self.assertEqual(self.c.get(f"/api/documents/{doc.pk}/").status_code,200 if visible else 404)
        self.login_as("secretaria_dea")
        self.do("bank",400,bank={**BANK,"account_number":"000789"})
        version=self.detail()["version"]
        self.login_as("direccion_dea")
        self.attach("formulario_bancario")
        stale=self.c.post(self.url+"documents/",{"version":version,"kind":"formulario_bancario","file":pdf()})
        self.assertEqual(stale.status_code,409)
        case.refresh_from_db()
        self.assertEqual(case.bank,BANK)
        self.assertEqual(case.stage,"documental")
        self.assertEqual(case.documents.filter(kind="formulario_bancario").count(),2)

    def test_february_intake(self):
        with patch("tramites.views.timezone.localdate",return_value=date(2026,2,15)):
            r=self.create()
            self.assertEqual(r.status_code,400)
            self.assertIn("febrero",r.json()["error"])

    def test_csrf_and_session_lifecycle(self):
        u=get_user_model().objects.get(username="academica")
        u.set_password("una-clave-prueba")
        u.save()
        c=Client(enforce_csrf_checks=True)
        self.assertEqual(c.get("/api/cases/").status_code,401)

        data={"email":u.email,"password":"una-clave-prueba"}
        self.assertEqual(c.post("/api/login/",data,content_type="application/json").status_code,403)
        token=c.get("/api/session/").json()["csrf"]
        login=c.post("/api/login/",data,content_type="application/json",HTTP_X_CSRFTOKEN=token)
        self.assertEqual(login.status_code,200)
        self.assertEqual(login.json()["user"]["role"],"academica")
        self.assertEqual(c.post("/api/logout/",{},content_type="application/json",HTTP_X_CSRFTOKEN=login.json()["csrf"]).status_code,200)
        self.assertEqual(c.get("/api/cases/").status_code,401)

    def budget_case(self):
        case=Case.objects.get(pk=self.create().json()["id"])
        self.url=f"/api/cases/{case.pk}/"
        self.login_as("secretaria_dea")
        self.do("advance")
        self.login_as("direccion_dea")
        return case

    def test_extension_routes_to_dean_and_other_consultations_return_to_academica(self):
        for area in ("extension","pregrado","postgrado"):
            case=self.budget_case()
            self.do("advance")
            self.login_as("academica")
            self.do("consult",specialty=area,note="Revisar antecedentes.")
            self.login_as(area)
            self.do("reply",consultation=case.consultations.get().pk,decision="approved")
            case.refresh_from_db()
            self.assertEqual(case.stage,"decanato" if area=="extension" else "academica")
            self.assertEqual(case.events.latest("id").destination,case.stage)
            self.login_as("academica")
            if area=="extension":
                self.do("advance",403)
            else:
                self.do("advance")
            self.assertEqual(self.detail()["stage"],"decanato")
            self.login_as("personas")
            self.assertFalse(self.detail()["pending"])
            self.assertFalse(self.detail()["can_assign"])
            self.do("assign",403,analyst_id=get_user_model().objects.get(username="personas").pk)
            self.login_as("decanato")
            self.assertTrue(self.detail()["pending"])
            self.do("advance")
            self.login_as("personas")
            detail=self.detail()
            self.assertEqual(detail["stage"],"elaboracion")
            self.assertTrue(detail["can_assign"])
            self.assertFalse(detail["skipped_dean"])
            self.assertEqual(detail["events"][0]["origin"],"decanato")

    def test_dean_can_return_after_extension_approval(self):
        case=self.budget_case()
        self.do("advance")
        self.login_as("academica")
        self.do("consult",specialty="extension",note="Revisar la actividad.")
        self.login_as("extension")
        self.do("reply",consultation=case.consultations.get().pk,decision="approved")
        self.login_as("decanato")
        self.do("return",note="Corregir la glosa.")
        self.login_as("requirente")
        self.assertEqual(self.detail()["stage"],"intake")
        self.assertEqual(self.detail()["returned_from"],"decanato")

    def test_extension_does_not_override_another_observation(self):
        case=self.budget_case()
        self.do("advance")
        self.login_as("academica")
        for area in ("pregrado","extension"):
            self.do("consult",specialty=area,note="Revisar.")
        self.login_as("pregrado")
        self.do("reply",consultation=case.consultations.get(specialty="pregrado").pk,
                decision="observed",note="Aclarar horas.")
        self.login_as("extension")
        self.do("reply",consultation=case.consultations.get(specialty="extension").pk,decision="approved")
        self.assertEqual(self.detail()["stage"],"academica")
        self.login_as("academica")
        self.do("advance",400)
        self.do("advance",note="Horas revisadas.")
        self.assertEqual(self.detail()["stage"],"decanato")

    def test_assignment_restricted_to_active_personas_and_audited(self):
        case=self.budget_case()
        users=get_user_model().objects
        colleague=users.create_user(username="colega",first_name="Analista",last_name="Dos")
        Profile.objects.create(user=colleague,role="personas")
        inactive=users.create_user(username="inactivo",is_active=False)
        Profile.objects.create(user=inactive,role="personas")
        personas=users.get(username="personas")
        self.do("advance")
        self.login_as("academica")
        self.do("advance")
        self.login_as("decanato")
        self.do("advance")
        self.assertEqual(self.detail()["analysts"],[])
        self.do("assign",403,analyst_id=colleague.pk)
        self.login_as("personas")
        self.assertEqual({u["id"] for u in self.detail()["analysts"]},{personas.pk,colleague.pk})
        self.do("claim",400)
        for target in (inactive.pk,case.created_by_id,None,True):
            self.do("assign",400,analyst_id=target)
        self.do("advance",409,agreement="C")
        self.do("assign",analyst_id=colleague.pk)
        self.assertEqual(self.detail()["analyst"],"Analista Dos")
        self.assertFalse(self.detail()["can_elaborate"])
        self.assertTrue(self.detail()["can_assign"])
        self.assertFalse(self.detail()["pending"])
        self.assertFalse(self.c.get("/api/cases/").json()["cases"][0]["pending"])
        colleague.is_active=False
        colleague.save(update_fields=["is_active"])
        self.assertTrue(self.c.get("/api/cases/").json()["cases"][0]["pending"])
        colleague.is_active=True
        colleague.save(update_fields=["is_active"])
        self.do("advance",403,agreement="C")
        self.assertEqual(self.c.post(self.url+"elaboration/",{"data":json.dumps({"version":self.detail()["version"]})}).status_code,403)
        self.assertEqual(self.c.post(self.url+"documents/",{"kind":"convenio","file":pdf(),"version":self.detail()["version"]}).status_code,403)
        self.login_as("colega")
        self.assertTrue(self.detail()["pending"])
        self.assertTrue(self.detail()["can_elaborate"])
        self.do("assign",analyst_id=personas.pk)
        self.assertIn("Analista Dos",self.detail()["events"][0]["note"])
        self.assertEqual(self.detail()["analyst"],"personas")
        self.login_as("personas")
        self.assertTrue(self.detail()["can_elaborate"])

    def test_extension_pregrado_and_postgrado_receive_optional_consultations(self):
        from .flow import ROLES, SPECIALTIES
        self.assertEqual(set(SPECIALTIES),{"extension","pregrado","postgrado"})
        self.assertNotIn("admin",ROLES)
        self.assertIn("extension",ROLES)
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        for role in ("secretaria_dea","direccion_dea"):
            self.login_as(role)
            self.do("advance")
        self.login_as("academica")
        self.do("consult",specialty="extension",note="Revisar pertinencia de extensión.")
        self.do("consult",400,specialty="desconocida",note="Dirección inexistente.")
        self.do("consult",specialty="pregrado",note="Revisar pertinencia de pregrado.")
        self.login_as("postgrado")
        self.assertEqual(self.c.get(self.url).status_code,404)
        self.login_as("academica")
        self.do("consult",specialty="postgrado",note="Revisar pertinencia de postgrado.")
        self.do("advance",409)
        for role in ("extension","pregrado","postgrado"):
            self.login_as(role)
            detail=self.detail()
            self.assertEqual([q["specialty"] for q in detail["consultations"]],[role])
            self.assertNotIn("bank",detail)
            self.assertNotIn("identifier",detail["data"])
            self.do("reply",consultation=detail["consultations"][0]["id"],decision="approved")
            self.assertEqual(self.detail()["stage"],"decanato" if role=="postgrado" else "academica")
        self.login_as("academica")
        self.do("advance",403)

    def test_retired_roles_cannot_sign_in_or_keep_session_access(self):
        for role in ("admin",):
            user=get_user_model().objects.create_user(username=role,email=f"{role}@example.test",password="retired-test-only")
            Profile.objects.create(user=user,role=role)
            self.c.logout()
            response=self.c.post("/api/login/",{"email":user.email,"password":"retired-test-only"},content_type="application/json")
            self.assertEqual(response.status_code,401)
            self.c.force_login(user)
            self.assertIsNone(self.c.get("/api/session/").json()["user"])
            self.assertEqual(self.c.get("/api/cases/").status_code,401)

    def test_existing_extension_account_can_login_and_see_only_assigned_cases(self):
        user=get_user_model().objects.get(username="extension")
        user.set_password("extension-test-only")
        user.save()
        self.c.logout()
        response=self.c.post("/api/login/",{"email":user.email,"password":"extension-test-only"},content_type="application/json")
        self.assertEqual(response.status_code,200)
        self.assertEqual(response.json()["user"]["role"],"extension")
        self.assertEqual(self.c.get("/api/cases/").json()["cases"],[])

    def test_cancelled_extension_consultation_stays_cancelled_and_can_be_reissued(self):
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        case=Case.objects.get(pk=r.json()["id"])
        case.stage="academica"
        case.save()
        self.login_as("academica")
        actor=get_user_model().objects.get(username="academica")
        old=Consultation.objects.create(case=case,specialty="extension",question="Consulta histórica",requested_by=actor,decision="cancelled",answer="Retirada en actualización anterior.")
        self.do("consult",specialty="extension",note="Nueva consulta de extensión.")
        self.do("advance",409)
        old.refresh_from_db()
        self.assertEqual(old.decision,"cancelled")
        self.assertEqual(old.answer,"Retirada en actualización anterior.")
        self.login_as("extension")
        question=next(q for q in self.detail()["consultations"] if q["decision"]=="pending")
        self.do("reply",consultation=question["id"],decision="observed",note="Revisar actividad.")
        self.do("advance",403)
        self.login_as("academica")
        self.do("advance",400)
        self.do("advance",note="Observación revisada y resuelta con la unidad.")
        self.assertEqual(self.detail()["stage"],"decanato")

    def test_migration_cancels_only_pending_extension_consultations(self):
        from importlib import import_module
        from django.apps import apps
        from django.db import connection
        migrate=import_module("tramites.migrations.0004_retire_extension_consultations").retire_pending_consultations
        r=self.create()
        case=Case.objects.get(pk=r.json()["id"])
        case.stage="academica"
        case.save()
        actor=get_user_model().objects.get(username="academica")
        pending=Consultation.objects.create(case=case,specialty="extension",requested_by=actor,question="Consulta antigua")
        resolved=Consultation.objects.create(case=case,specialty="extension",requested_by=actor,question="Consulta resuelta",decision="approved",answer="Respuesta anterior")
        current=Consultation.objects.create(case=case,specialty="pregrado",requested_by=actor,question="Consulta vigente")
        initial_version=case.version
        from types import SimpleNamespace
        editor=SimpleNamespace(connection=connection)
        migrate(apps,editor)
        migrate(apps,editor)
        pending.refresh_from_db();resolved.refresh_from_db();current.refresh_from_db();case.refresh_from_db()
        self.assertEqual(pending.decision,"cancelled")
        self.assertEqual(resolved.answer,"Respuesta anterior")
        self.assertEqual(current.decision,"pending")
        self.assertEqual(case.stage,"academica")
        self.assertEqual(case.version,initial_version+1)
        self.assertEqual(Event.objects.filter(case=case,action="Consulta retirada por actualización del sistema").count(),1)

    def test_creator_scope_covers_list_detail_file_and_mutation_within_same_unit(self):
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        doc=self.detail()["documents"][0]["id"]
        user=get_user_model().objects.create_user(username="misma_unidad")
        Profile.objects.create(user=user,role="requirente",unit=self.unit)
        self.c.force_login(user)
        self.assertEqual(self.c.get("/api/cases/").json()["cases"],[])
        self.assertEqual(self.c.get(self.url).status_code,404)
        self.assertEqual(self.c.get(f"/api/documents/{doc}/").status_code,404)
        self.assertEqual(self.c.post(self.url+"action/",{"action":"advance"},content_type="application/json").status_code,404)

    def test_independent_expertise_and_annual_folio_preserve_previous_assignment(self):
        self.login_as("requirente")
        request={"data":json.dumps(self.payload),**{k:pdf() for k in ("memo","identidad","cv","titulo")}}
        error=self.c.post("/api/cases/",request)
        self.assertEqual(error.status_code,400)
        self.assertIn("experticia",error.json()["error"])
        self.assertFalse(AnnualSequence.objects.exists())
        with patch("django.utils.timezone.localdate",return_value=date(2026,12,31)):
            first=self.create({**self.payload,"start":"2026-08-01","end":"2026-12-31",
                "installments":[{"month":"2026-12","amount":310000}]})
            self.assertEqual(first.json()["number"],"CH/0001/2026")
            with self.settings(SITRAH_FOLIO_PREFIX="HO"):
                second=self.create({**self.payload,"start":"2026-08-01","end":"2026-12-31",
                    "installments":[{"month":"2026-12","amount":310000}]})
                self.assertEqual(second.json()["number"],"HO/0002/2026")
        with patch("django.utils.timezone.localdate",return_value=date(2027,1,1)):
            third=self.create({**self.payload,"start":"2027-08-01","end":"2027-12-31",
                "installments":[{"month":"2027-12","amount":310000}]})
            self.assertEqual(third.json()["number"],"CH/0001/2027")
        self.assertEqual(Case.objects.get(pk=first.json()["id"]).number,"CH/0001/2026")

    def test_cancellation_is_audited_versioned_and_recoverable(self):
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        self.do("cancel",403,note="Sin permiso.",confirmed=True)
        self.login_as("personas")
        user=get_user_model().objects.get(username="personas")
        user.first_name="Analista original"
        user.save()
        self.do("cancel",400,note="   ",confirmed=True)
        self.do("cancel",400,note="Solicitud de la unidad.")
        previous=self.detail()["version"]
        self.do("cancel",note="Solicitud de la unidad.",confirmed=True)
        user.first_name="Nombre actualizado"
        user.save()
        self.assertEqual(self.detail()["events"][0]["actor"],"Analista original")
        self.assertEqual(self.detail()["status"],"cancelled")
        self.assertEqual(self.detail()["stage"],"documental")
        self.assertEqual(Case.objects.get(cancelled_at__isnull=False).documents.count(),5)
        self.login_as("secretaria_dea")
        self.assertFalse(self.detail()["pending"])
        self.do("advance",403)
        self.login_as("personas")
        self.do("recover",409,note="Error de ingreso.",version=previous)
        self.do("recover",note="Error de ingreso.")
        self.assertIsNone(self.detail()["cancelled_at"])
        self.assertEqual(self.detail()["status"],"active")
        self.assertEqual(self.detail()["stage"],"documental")
        self.assertEqual(len(self.detail()["documents"]),5)

    def test_approval_waits_for_dea_and_observations_keep_stage_until_return(self):
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        case=Case.objects.get(pk=r.json()["id"])
        case.stage="firma_autoridad"
        case.save()
        self.login_as("personas")
        self.do("advance",409)
        self.assertEqual(self.detail()["stage"],"firma_autoridad")
        self.do("classify_approval",403,exceeds_20_utm=True)
        self.login_as("direccion_dea")
        self.assertTrue(self.detail()["can_classify_approval"])
        self.do("classify_approval",409,exceeds_20_utm="sí")
        self.do("classify_approval",409,version=0,exceeds_20_utm=True)
        self.do("classify_approval",exceeds_20_utm=True)
        self.assertEqual(self.detail()["stage"],"firma_autoridad")
        self.login_as("personas")
        self.do("advance")
        self.assertEqual(self.detail()["approval_route"],"comptroller")
        self.do("return",400,note="Aún no hay observación externa.")
        self.do("observe_approval",400,note="")
        self.do("observe_approval",note="Precisar glosa.")
        self.assertEqual(self.detail()["stage"],"contraloria")
        self.attach("decreto")
        self.do("advance",400,decree="D-99")
        self.do("return",note="Modificar glosa en origen.")
        self.login_as("requirente")
        self.assertEqual(self.detail()["stage"],"intake")
        response=self.c.post(self.url+"correct/",{"data":json.dumps({**self.payload,"version":self.detail()["version"],"work":"Glosa corregida."})})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.detail()["stage"],"documental")
        self.assertFalse(self.detail()["approval_route"])
        self.assertTrue(self.detail()["documents"])
        self.assertFalse(case.documents.filter(kind="firma_autoridad",created_at__gte=Case.objects.get(pk=case.pk).documents_valid_since).exists())

    def test_manual_approval_requires_explicit_boolean_and_routes_both_answers(self):
        from .release_workflow import approval_route
        from .validation import Invalid
        self.assertEqual(approval_route(False),"internal")
        self.assertEqual(approval_route(True),"comptroller")
        for value in (None,"false","no",0,1,310000):
            with self.subTest(value=value), self.assertRaises(Invalid):
                approval_route(value)

    def test_budget_classification_is_required_and_audited(self):
        for answer,route in ((False,"internal"),(True,"comptroller")):
            r=self.create()
            self.url=f"/api/cases/{r.json()['id']}/"
            self.login_as("secretaria_dea")
            self.do("advance")
            self.login_as("direccion_dea")
            for value in ({},{"exceeds_20_utm":"no"}):
                result=self.c.post(self.url+"action/",{"action":"advance","version":self.detail()["version"],**value},content_type="application/json")
                self.assertEqual(result.status_code,409)
                self.assertEqual(self.detail()["stage"],"presupuesto")
            self.do("advance",exceeds_20_utm=answer)
            self.assertEqual(self.detail()["approval_route"],route)
            self.assertIs(self.detail()["exceeds_20_utm"],answer)
            self.assertIn("20 UTM",self.detail()["events"][0]["note"])

    def test_existing_route_is_preserved_and_classification_cannot_override_it(self):
        r=self.create()
        self.url=f"/api/cases/{r.json()['id']}/"
        case=Case.objects.get(pk=r.json()['id'])
        case.stage="firma_autoridad"
        case.approval_route="internal"
        case.save()
        self.login_as("direccion_dea")
        self.assertFalse(self.detail()["can_classify_approval"])
        self.do("classify_approval",403,exceeds_20_utm=True)
        self.login_as("personas")
        self.do("advance",exceeds_20_utm=True)
        self.assertEqual(self.detail()["approval_route"],"internal")
        self.assertEqual(self.detail()["stage"],"contraloria")

    def test_template_catalog_is_empty_and_only_personas_can_publish_edit_and_remove(self):
        catalog="/api/templates/"
        self.assertEqual(self.c.get(catalog).status_code,401)
        self.login_as("requirente")
        self.assertEqual(self.c.get(catalog).json(),{"templates":[]})
        self.assertEqual(self.c.post(catalog,{"title":"Plantilla","file":pdf()}).status_code,403)
        self.login_as("personas")
        invalid=SimpleUploadedFile("falso.docx",b"no es un documento Word")
        self.assertEqual(self.c.post(catalog,{"title":"Plantilla","file":invalid}).status_code,400)
        created=self.c.post(catalog,{"title":"Memorando","file":pdf()})
        self.assertEqual(created.status_code,201,created.content)
        item=created.json()
        url=f"{catalog}{item['id']}/"
        self.login_as("requirente")
        self.assertEqual(self.c.get(catalog).json()["templates"],[item])
        self.assertTrue(b"".join(self.c.get(url).streaming_content).startswith(b"%PDF-"))
        self.assertEqual(self.c.post(url,{"title":"Sin permiso","version":item["version"]}).status_code,403)
        self.assertEqual(self.c.delete(url,{"version":item["version"]},content_type="application/json").status_code,403)
        self.login_as("personas")
        with BytesIO() as file:
            with ZipFile(file,"w") as word:
                word.writestr("[Content_Types].xml",b'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')
                word.writestr("_rels/.rels",b"<Relationships/>")
                word.writestr("word/document.xml",b"<document/>")
            word_file=SimpleUploadedFile("nuevo.docx",file.getvalue())
        updated=self.c.post(url,{"title":"Memorando actualizado","version":item["version"],"file":word_file})
        self.assertEqual(updated.status_code,200,updated.content)
        self.assertEqual(updated.json()["filename"],"nuevo.docx")
        self.assertIn("nuevo.docx",self.c.get(url)["Content-Disposition"])
        self.assertEqual(self.c.post(url,{"title":"Cambio atrasado","version":item["version"]}).status_code,409)
        self.assertEqual(self.c.delete(url,{"version":updated.json()["version"]},content_type="application/json").status_code,200)
        self.assertEqual(self.c.get(url).status_code,404)
        self.assertEqual(self.c.get(catalog).json(),{"templates":[]})


class InitialFacultyAccountTest(TestCase):
    def setUp(self):
        media = self.enterContext(TemporaryDirectory())
        self.enterContext(override_settings(SITRAH_DEMO=False, MEDIA_ROOT=Path(media)))

    def create_initial(self, username="direccion-dea", role="direccion_dea"):
        with patch("tramites.management.commands.create_account.getpass", return_value="Prueba-local-2026"):
            call_command("create_account", username, role, name="Persona de prueba",
                         email="direccion-dea@example.test", administrador_inicial=True)

    def test_initial_account_is_the_only_user_and_manages_accounts(self):
        self.create_initial()
        user = get_user_model().objects.get()
        self.assertEqual(user.username, "direccion-dea")
        self.assertTrue(user.check_password("Prueba-local-2026"))
        self.assertFalse(user.is_superuser)
        self.assertTrue(user.profile.manages_users)
        for model in (Case, Document, AnnualSequence):
            self.assertFalse(model.objects.exists())
        self.assertEqual(set(Unit.objects.values_list('name', flat=True)), set(REQUESTING_UNITS))
        with self.assertRaisesMessage(CommandError, "base vacía"):
            self.create_initial("otra-dea")
        self.assertEqual(get_user_model().objects.count(), 1)

    def test_initial_account_refuses_demo_and_nonempty_storage(self):
        with self.assertRaisesMessage(CommandError, "Dirección DEA"):
            self.create_initial(role="academica")
        with self.settings(SITRAH_DEMO=True):
            with self.assertRaisesMessage(CommandError, "modo de demostración desactivado"):
                self.create_initial()
        (settings.MEDIA_ROOT / "archivo-preexistente.pdf").touch()
        with self.assertRaisesMessage(CommandError, "almacenamiento de documentos debe estar vacío"):
            self.create_initial()
        self.assertFalse(get_user_model().objects.exists())


class AnnualSequenceConcurrencyTest(TransactionTestCase):
    @override_settings(SITRAH_FOLIO_PREFIX="CH")
    def test_concurrent_first_issuance_is_unique_and_contiguous(self):
        if connection.vendor != "postgresql":
            self.skipTest("Prueba de concurrencia de PostgreSQL.")
        workers = 5
        barrier = Barrier(workers)

        def issue():
            try:
                barrier.wait(timeout=10)
                with transaction.atomic():
                    return next_folio()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=workers) as pool:
            numbers = list(pool.map(lambda _: issue(), range(workers)))

        self.assertEqual(len(set(numbers)), workers)
        self.assertEqual({int(number.split("/")[1]) for number in numbers}, set(range(1, workers+1)))
        self.assertEqual(AnnualSequence.objects.get().last, workers)


class ReleaseMigrationTest(TransactionTestCase):
    def test_existing_folio_and_payment_survive_release_migration(self):
        from django.db.migrations.executor import MigrationExecutor

        before = [("tramites","0004_retire_extension_consultations")]
        current = [("tramites","0008_recovery_throttle")]
        executor = MigrationExecutor(connection)
        executor.migrate(before)
        try:
            apps = executor.loader.project_state(before).apps
            unit = apps.get_model("tramites","Unit").objects.create(name="Unidad previa")
            actor = apps.get_model("auth","User").objects.create(username="usuario_previo")
            old_case = apps.get_model("tramites","Case").objects.create(
                unit=unit,created_by=actor,stage="pago",decree="D-PREVIO",
            )
            apps.get_model("tramites","Installment").objects.create(
                case=old_case,month="2026-12",amount=5000,paid_on=date(2026,12,1),
            )
            apps.get_model("tramites","Event").objects.create(
                case=old_case,actor=actor,action="Evento anterior",origin="pago",destination="pago",
            )
        finally:
            MigrationExecutor(connection).migrate(current)

        case = Case.objects.get(pk=old_case.pk)
        self.assertEqual(case.number,f"SIT-{timezone.localtime(case.created_at).year}-{case.pk:05d}")
        self.assertEqual(case.stage,"pago")
        self.assertTrue(case.legacy_payment)
        self.assertEqual(case.decree,"D-PREVIO")
        self.assertEqual(case.installments.get().paid_on,date(2026,12,1))
        self.assertEqual(case.events.get().actor.username,"usuario_previo")
