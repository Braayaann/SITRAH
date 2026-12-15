from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import Client, TestCase

from .models import AccountEvent, Profile, Unit
from .account_management import account_state


class AccountManagementTests(TestCase):
    url = "/api/manage/accounts/"
    temp_password = "Cauce-libre-75-loto"
    personal_password = "Valle-azul-37-abril"

    @classmethod
    def setUpTestData(cls):
        cls.unit = Unit.objects.create(name="Unidad ficticia")
        cls.manager = cls.make_user("direccion_dea_autorizada","direccion_dea",can_manage_users=True)
        cls.economic = cls.make_user("direccion_dea_ordinaria","direccion_dea")
        cls.academic = cls.make_user("direccion_academica","academica",can_manage_users=True)
        cls.operator = cls.make_user("operador","requirente",unit=cls.unit)
        cls.staff = cls.make_user("soporte","personas")
        cls.staff.is_staff=True
        cls.staff.save(update_fields=["is_staff"])

    @classmethod
    def make_user(cls,username,role,**extra):
        user = get_user_model().objects.create_user(username=username,password="Puesta-en-marcha-85")
        Profile.objects.create(user=user,role=role,**extra)
        return user

    def create_data(self):
        return {"username":"cuenta_piloto","name":"Nombre Ficticio","email":"piloto@example.test",
                "role":"requirente","unit":self.unit.pk,"password":self.temp_password}

    def update_data(self,**overrides):
        return {"action":"update","before":account_state(self.operator.profile),
                "role":"requirente","unit":self.unit.pk,"active":True,**overrides}

    def test_permission_is_explicit_and_limited_to_direccion_dea(self):
        self.assertEqual(self.client.get(self.url).status_code,401)
        self.client.force_login(self.academic)
        self.assertFalse(self.client.get("/api/session/").json()["user"]["can_manage_users"])
        self.assertEqual(self.client.get(self.url).status_code,403)
        self.assertEqual(self.client.post(self.url,self.create_data(),content_type="application/json").status_code,403)
        with self.assertRaisesMessage(CommandError,"Dirección DEA"):
            call_command("manage_user_access",self.academic.username)
        self.client.force_login(self.economic)
        self.assertFalse(self.client.get("/api/session/").json()["user"]["can_manage_users"])
        self.assertEqual(self.client.get(self.url).status_code,403)
        call_command("manage_user_access",self.economic.username)
        self.assertTrue(self.client.get("/api/session/").json()["user"]["can_manage_users"])
        self.assertEqual(self.client.get(self.url).status_code,200)
        call_command("manage_user_access",self.economic.username,revoke=True)
        self.assertEqual(self.client.get(self.url).status_code,403)
        Profile.objects.filter(user=self.operator).update(can_manage_users=True)
        self.client.force_login(self.operator)
        self.assertEqual(self.client.get(self.url).status_code,403)

    def test_operational_role_reassignment_does_not_transfer_management(self):
        self.client.force_login(self.manager)
        call_command("access",self.manager.username,"direccion_dea")
        self.assertEqual(self.client.get(self.url).status_code,200)
        call_command("access",self.manager.username,"academica")
        call_command("access",self.manager.username,"direccion_dea")
        self.assertEqual(self.client.get(self.url).status_code,403)

    def test_creation_requires_unit_and_forces_password_change_before_operating(self):
        self.client.force_login(self.manager)
        self.assertEqual(self.client.post(self.url,{**self.create_data(),"unit":None},content_type="application/json").status_code,400)
        r = self.client.post(self.url,{**self.create_data(),"can_manage_users":True,"is_staff":True},
                             content_type="application/json")
        self.assertEqual(r.status_code,201,r.content)
        self.assertNotIn("password",r.json())
        user = get_user_model().objects.get(username="cuenta_piloto")
        self.assertFalse(user.is_staff)
        self.assertFalse(user.profile.can_manage_users)
        self.assertEqual(user.profile.unit,self.unit)

        new = Client()
        response = new.post("/api/login/",{"email":user.email,"password":self.temp_password},content_type="application/json")
        self.assertTrue(response.json()["user"]["must_change_password"])
        self.assertEqual(new.get("/api/cases/").status_code,403)
        response = new.post("/api/account/password/",{"current_password":self.temp_password,"password":self.personal_password},
                            content_type="application/json")
        self.assertEqual(response.status_code,200,response.content)
        self.assertFalse(new.get("/api/session/").json()["user"]["must_change_password"])
        self.assertEqual(new.get("/api/cases/").status_code,200)
        self.assertEqual(AccountEvent.objects.get(account=user,action="Cuenta creada").actor,self.manager)

    def test_privileged_accounts_are_protected_even_with_a_direct_request(self):
        self.client.force_login(self.manager)
        accounts = self.client.get(self.url).json()["accounts"]
        self.assertNotIn(self.manager.username,{account["username"] for account in accounts})
        self.assertNotIn(self.staff.username,{account["username"] for account in accounts})
        for user in (self.manager,self.staff):
            response = self.client.post(f"{self.url}{user.profile.pk}/",self.update_data(active=False),content_type="application/json")
            self.assertEqual(response.status_code,404)

    def test_disabling_keeps_the_account_and_ends_existing_sessions(self):
        operator_session = Client()
        operator_session.force_login(self.operator)
        self.assertEqual(operator_session.get("/api/cases/").status_code,200)

        self.client.force_login(self.manager)
        url = f"{self.url}{self.operator.profile.pk}/"
        r = self.client.post(url,self.update_data(active=False),content_type="application/json")
        self.assertEqual(r.status_code,200,r.content)
        self.assertFalse(get_user_model().objects.get(pk=self.operator.pk).is_active)
        self.assertEqual(operator_session.get("/api/cases/").status_code,401)
        stale = self.client.post(url,self.update_data(role="personas"),content_type="application/json")
        self.assertEqual(stale.status_code,409)
        inactive_state = account_state(Profile.objects.select_related('user').get(user=self.operator))
        r = self.client.post(url,self.update_data(before=inactive_state,role="personas"),content_type="application/json")
        self.assertEqual(r.status_code,200,r.content)
        self.assertEqual(r.json()["role"],"personas")
        self.assertIsNone(r.json()["unit"])
        self.assertEqual(operator_session.get("/api/cases/").status_code,401)
        self.assertEqual(AccountEvent.objects.filter(account=self.operator,actor=self.manager).count(),2)

    def test_password_reset_revokes_old_credentials_and_audits_without_password(self):
        self.client.force_login(self.manager)
        url = f"{self.url}{self.operator.profile.pk}/"
        data = {"action":"reset_password","before":self.update_data()["before"],"password":self.temp_password}
        r = self.client.post(url,data,content_type="application/json")
        self.assertEqual(r.status_code,200,r.content)
        self.assertTrue(r.json()["password_pending"])
        event = AccountEvent.objects.get(account=self.operator)
        self.assertEqual(event.changes,{})
        self.assertFalse(Client().login(username=self.operator.username,password="Puesta-en-marcha-85"))
        self.assertTrue(Client().login(username=self.operator.username,password=self.temp_password))
