from datetime import datetime, timezone as tz
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import Case, Event, Profile, Unit


def day(month, date):
    return datetime(2026,month,date,15,tzinfo=tz.utc)


class StatisticsTests(TestCase):
    url = "/api/manage/statistics/"

    @classmethod
    def setUpTestData(cls):
        cls.unit = Unit.objects.create(name="Unidad de prueba")
        cls.manager = get_user_model().objects.create_user("direccion_dea_estadisticas")
        Profile.objects.create(user=cls.manager,role="direccion_dea",can_manage_users=True)
        cls.economic = get_user_model().objects.create_user("direccion_dea_sin_permiso")
        Profile.objects.create(user=cls.economic,role="direccion_dea")
        cls.academic = get_user_model().objects.create_user("academica_permiso_anterior")
        Profile.objects.create(user=cls.academic,role="academica",can_manage_users=True)

    def make_case(self,created,stage,stage_since,**kwargs):
        case = Case.objects.create(unit=self.unit,created_by=self.manager,stage=stage,
                                   stage_since=stage_since,**kwargs)
        Case.objects.filter(pk=case.pk).update(created_at=created)
        return case

    def transition(self,case,origin,destination,when,action="Etapa completada",note=""):
        event = Event.objects.create(case=case,actor=self.manager,origin=origin,destination=destination,
                                     action=action,note=note)
        Event.objects.filter(pk=event.pk).update(created_at=when)

    def test_only_authorized_direccion_dea_account_can_read_statistics(self):
        self.assertEqual(self.client.get(self.url).status_code,401)
        self.client.force_login(self.academic)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.client.force_login(self.economic)
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.client.force_login(self.manager)
        self.assertEqual(self.client.get(self.url,{"year":"0"}).status_code,400)
        empty = self.client.get(self.url).json()
        self.assertEqual(empty["returns"]["count"],0)
        self.assertIsNone(empty["durations"]["closed"]["median_days"])
        self.assertTrue(all(row["count"]==0 and row["oldest_days"] is None for row in empty["backlog"]))

    @patch("django.utils.timezone.now",return_value=day(12,6))
    def test_backlog_durations_and_returns_use_their_own_time_scope(self,_):
        closed = self.make_case(day(11,10),"closed",day(11,25),closed_at=day(11,25),
                                approval_route="internal")
        self.transition(closed,"intake","documental",day(11,10),"Solicitud ingresada")
        self.transition(closed,"documental","intake",day(11,12),"Solicitud devuelta a la unidad","Actualizar glosa")
        self.transition(closed,"intake","documental",day(11,13),"Solicitud corregida")
        self.transition(closed,"documental","presupuesto",day(11,15))
        self.transition(closed,"presupuesto","contraloria",day(11,20))
        self.transition(closed,"contraloria","boletas",day(11,22),"Convenio aprobado · Aprobación interna")

        cancelled = self.make_case(day(11,1),"intake",day(11,14),cancelled_at=day(11,15))
        self.transition(cancelled,"intake","documental",day(11,1),"Solicitud ingresada")
        self.transition(cancelled,"documental","intake",day(11,10),"Solicitud devuelta a la unidad"," ACTUALIZAR  GLOSA ")
        self.transition(cancelled,"intake","documental",day(11,12),"Solicitud corregida")
        self.transition(cancelled,"documental","intake",day(11,14),"Solicitud devuelta a la unidad","Revisar documentos")

        self.make_case(day(11,2),"documental",day(11,2))
        self.make_case(day(12,1),"documental",day(12,1))
        old = self.make_case(day(9,1),"academica",day(9,5))
        self.transition(old,"documental","intake",day(9,4),"Solicitud devuelta a la unidad","Anterior al período")
        self.transition(old,"intake","academica",day(9,5),"Solicitud corregida")
        self.transition(old,"academica","academica",day(12,4),"Consulta a Pregrado","Revisar docencia")

        self.client.force_login(self.manager)
        response = self.client.get(self.url)
        self.assertEqual(response.status_code,200,response.content)
        result = response.json()
        self.assertEqual(result["from_date"],"2026-01-01")
        self.assertEqual(result["to_date"],"2026-12-06")

        active = {row["stage"]:row for row in result["backlog"]}
        self.assertEqual(active["intake"]["count"],0)
        self.assertEqual(active["documental"]["count"],2)
        self.assertEqual(active["documental"]["oldest_days"],34)
        self.assertEqual(active["academica"]["count"],1)

        times = result["durations"]
        stages = {row["stage"]:row for row in times["stages"]}
        self.assertEqual(stages["documental"],{
            "stage":"documental","count":4,"median_days":2.0,"p90_days":9.0,
        })
        self.assertEqual(stages["academica"]["count"],0)
        self.assertEqual(times["closed"],{"count":1,"median_days":15,"p90_days":15})
        split = {row["route"]:row for row in times["routes"]}
        self.assertEqual(split["internal"]["approval"]["median_days"],2)
        self.assertEqual(split["comptroller"]["approval"]["count"],0)
        self.assertEqual(split["internal"]["closed"]["median_days"],15)

        returns = result["returns"]
        self.assertEqual(returns["count"],4)
        self.assertEqual(returns["cases"],3)
        self.assertEqual(returns["stages"],[{"stage":"documental","count":4}])
        self.assertEqual(returns["reasons"][0],{"stage":"documental","reason":"Actualizar glosa","count":2})
        self.assertEqual(result["years"],[2026])

    @patch("django.utils.timezone.now",return_value=day(12,6))
    def test_legacy_history_and_accounting_returns_are_counted_without_guessing(self,_):
        case = self.make_case(day(10,1),"boletas",day(12,5))
        self.transition(case,"contraloria","boletas",day(11,20))
        self.transition(case,"boletas","contabilidad",day(12,1))
        self.transition(case,"contabilidad","boletas",day(12,5),"Respaldos devueltos a la unidad",
                        "Corregir certificado")
        self.client.force_login(self.manager)
        result = self.client.get(self.url).json()
        durations = {row["stage"]:row for row in result["durations"]["stages"]}
        self.assertEqual(durations["contraloria"]["count"],0)
        self.assertEqual(durations["boletas"]["median_days"],11)
        self.assertEqual(durations["contabilidad"]["median_days"],4)
        self.assertEqual(result["returns"]["reasons"],[
            {"stage":"contabilidad","reason":"Corregir certificado","count":1},
        ])

    @patch("django.utils.timezone.now",return_value=day(12,6))
    def test_separates_comptroller_from_unclassified_closed_cases(self,_):
        case = self.make_case(day(11,20),"closed",day(12,5),closed_at=day(12,5),
                              approval_route="comptroller")
        self.transition(case,"firma_autoridad","contraloria",day(11,28))
        self.transition(case,"contraloria","boletas",day(12,1),"Convenio aprobado · Contraloría")
        legacy = self.make_case(day(11,21),"closed",day(12,1),closed_at=day(12,1))
        self.transition(legacy,"firma_autoridad","contraloria",day(11,25))
        self.transition(legacy,"contraloria","boletas",day(11,27))
        self.client.force_login(self.manager)
        data = self.client.get(self.url).json()["durations"]
        routes = {row["route"]:row for row in data["routes"]}
        self.assertEqual(data["closed"]["median_days"],12.5)
        self.assertEqual(routes["comptroller"]["approval"]["median_days"],3)
        self.assertEqual(routes["comptroller"]["closed"]["median_days"],15)
        self.assertEqual(routes["legacy"]["approval"]["median_days"],2)
        self.assertEqual(routes["legacy"]["closed"]["median_days"],10)

    @patch("django.utils.timezone.now",return_value=day(12,6))
    def test_prior_year_restores_stage_and_cancellation_as_of_local_year_end(self,_):
        december = datetime(2025,12,28,15,tzinfo=tz.utc)
        december_end = datetime(2026,1,1,2,59,tzinfo=tz.utc)
        january_start = datetime(2026,1,1,3,tzinfo=tz.utc)
        closed = self.make_case(december,"closed",day(1,2),closed_at=day(1,2))
        self.transition(closed,"intake","documental",december,"Solicitud ingresada")
        self.transition(closed,"documental","presupuesto",january_start)
        self.transition(closed,"presupuesto","closed",day(1,2))
        recovered = self.make_case(december,"documental",december)
        self.transition(recovered,"intake","documental",december,"Solicitud ingresada")
        self.transition(recovered,"documental","documental",december_end,"Expediente cancelado")
        self.transition(recovered,"documental","documental",day(1,3),"Expediente recuperado")
        fallback = self.make_case(december,"academica",december,cancelled_at=day(1,3))
        self.transition(fallback,"academica","academica",day(1,3),"Expediente cancelado")
        self.make_case(january_start,"documental",january_start)
        returned = self.make_case(december,"intake",december_end)
        self.transition(returned,"intake","documental",december,"Solicitud ingresada")
        self.transition(returned,"documental","intake",december_end,"Solicitud devuelta a la unidad","Corregir glosa")

        self.client.force_login(self.manager)
        past = self.client.get(self.url,{"year":"2025"}).json()
        self.assertEqual(past["year"],2025)
        self.assertEqual(past["years"],[2026,2025])
        self.assertEqual((past["from_date"],past["to_date"]),("2025-01-01","2025-12-31"))
        backlog = {row["stage"]:row["count"] for row in past["backlog"]}
        self.assertEqual(backlog["documental"],1)
        self.assertEqual(backlog["academica"],1)
        self.assertEqual(backlog["intake"],1)
        self.assertEqual(past["durations"]["closed"]["count"],0)
        self.assertEqual(past["returns"]["count"],1)

        present = self.client.get(self.url).json()
        self.assertEqual(present["year"],2026)
        self.assertEqual(present["durations"]["closed"]["count"],1)
        self.assertEqual(present["returns"]["count"],0)
        self.assertEqual(self.client.get(self.url,{"year":"2027"}).status_code,400)
