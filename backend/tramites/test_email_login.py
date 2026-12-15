from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings

from .flow import USER_MANAGER_ROLE
from .models import Profile
from .account_management import account_state

User=get_user_model()


class EmailLoginTest(TestCase):
    def setUp(self):
        self.password='Prueba-de-correo-57294'
        self.user=User.objects.create_user(username='identificador_interno',email='Persona@Example.test',password=self.password)
        Profile.objects.create(user=self.user,role='personas')

    def login(self,data):
        return self.client.post('/api/login/',data,content_type='application/json')

    def test_email_login_is_case_insensitive_and_preserves_identity(self):
        result=self.login({'email':'  PERSONA@example.TEST  ','password':self.password})
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(result.json()['user']['role'],'personas')
        self.assertEqual(self.client.get('/api/account/profile/').json()['username'],'identificador_interno')

    def test_username_unknown_inactive_and_wrong_password_are_rejected(self):
        expected=None
        for data in ({'username':self.user.username,'password':self.password},
                     {'email':'unknown@example.test','password':self.password},
                     {'email':self.user.email,'password':'incorrecta'},
                     {'email':'not-an-email','password':self.password}):
            response=self.login(data)
            self.assertEqual(response.status_code,401)
            expected=expected or response.json()
            self.assertEqual(response.json(),expected)
        self.user.is_active=False;self.user.save()
        self.assertEqual(self.login({'email':self.user.email,'password':self.password}).json(),expected)

    def test_historical_duplicates_are_not_resolved_using_a_password(self):
        duplicate=User.objects.create_user(username='otra',email=self.user.email.lower(),password='Otra-clave-37581')
        Profile.objects.create(user=duplicate,role='contabilidad')
        response=self.login({'email':self.user.email,'password':self.password})
        self.assertEqual(response.status_code,401)
        self.assertIsNone(self.client.get('/api/session/').json()['user'])

    def test_creating_or_editing_accounts_cannot_duplicate_an_email(self):
        original_email=self.user.email
        manager=User.objects.create_user(username='gestor',email='gestor@example.test')
        Profile.objects.create(user=manager,role=USER_MANAGER_ROLE,can_manage_users=True)
        self.client.force_login(manager)
        response=self.client.post('/api/manage/accounts/',{
            'username':'nuevo','email':'persona@EXAMPLE.TEST','name':'Prueba','role':'personas','unit':None,'password':self.password,
        },content_type='application/json')
        self.assertEqual(response.status_code,409,response.content)
        self.assertFalse(User.objects.filter(username='nuevo').exists())
        result=self.client.post(f'/api/manage/accounts/{self.user.profile.pk}/',{
            'action':'update','before':account_state(self.user.profile),
            'email':manager.email,'role':'personas','unit':None,'active':True,
        },content_type='application/json')
        self.assertEqual(result.status_code,409,result.content)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email,original_email)

    def test_technical_assignment_normalizes_email_without_changing_password_or_permissions(self):
        original_password=self.user.password
        call_command('set_account_email',self.user.username,' NUEVO@EXAMPLE.TEST ',stdout=StringIO())
        self.user.refresh_from_db()
        self.assertEqual(self.user.email,'nuevo@example.test')
        self.assertEqual(self.user.password,original_password)
        self.assertEqual(self.user.profile.role,'personas')
        User.objects.create_user(username='cuenta_con_correo',email='usado@example.test')
        with self.assertRaises(CommandError):
            call_command('set_account_email',self.user.username,'USADO@example.test',stdout=StringIO())
        self.user.refresh_from_db()
        self.assertEqual(self.user.email,'nuevo@example.test')

    @override_settings(SITRAH_DEMO=True)
    def test_demo_populates_only_empty_emails_and_buttons_get_current_email(self):
        demo=User.objects.create_user(username='personas',email='')
        Profile.objects.create(user=demo,role='personas')
        custom=User.objects.create_user(username='academica',email='correo-personalizado@example.test')
        Profile.objects.create(user=custom,role='academica')
        call_command('demo',stdout=StringIO())
        demo.refresh_from_db();custom.refresh_from_db()
        self.assertEqual(demo.email,'personas@demo.sitrah.test')
        self.assertEqual(custom.email,'correo-personalizado@example.test')
        self.assertEqual(self.client.get('/api/session/').json()['demo_accounts']['academica'],custom.email)
        self.assertEqual(self.client.get('/api/session/').json()['demo_accounts']['personas'],demo.email)
        call_command('demo',stdout=StringIO())
        demo.refresh_from_db()
        self.assertEqual(demo.email,'personas@demo.sitrah.test')

    @override_settings(SITRAH_DEMO=False)
    def test_real_account_email_is_not_published_on_login_screen(self):
        self.assertEqual(self.client.get('/api/session/').json()['demo_accounts'],{})
