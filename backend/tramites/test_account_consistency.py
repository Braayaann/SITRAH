from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.test import Client, TestCase

from .account_management import account_state
from .models import AccountEvent, Profile


class AccountConsistencyTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.password = 'Clave-revision-segura-94178'
        cls.manager = get_user_model().objects.create_user(username='administrador',
            email='admin@example.test',password=cls.password,first_name='Persona',last_name='Administradora')
        Profile.objects.create(user=cls.manager,role='direccion_dea',can_manage_users=True)
        cls.operator = get_user_model().objects.create_user(username='operador',email='operador@example.test',
            password=cls.password,first_name='Nombre Apellido Anterior')
        Profile.objects.create(user=cls.operator,role='personas')

    def setUp(self):
        self.client.force_login(self.manager)

    def target(self):
        return Profile.objects.select_related('user').get(user=self.operator)

    def update(self, **overrides):
        return {'action':'update','before':account_state(self.target()),'role':'personas','unit':None,
                'active':True,'email':self.operator.email,**overrides}

    def change(self,data):
        return self.client.post(f'/api/manage/accounts/{self.operator.profile.pk}/',data,content_type='application/json')

    def test_creation_uses_separate_names_and_generates_internal_identity(self):
        result=self.client.post('/api/manage/accounts/',{
            'first_name':'María José','last_name':'González Pérez','email':'NUEVA@example.test',
            'role':'personas','unit':None,'password':'Temporal-segura-238417',
        },content_type='application/json')
        self.assertEqual(result.status_code,201,result.content)
        user=get_user_model().objects.get(email='nueva@example.test')
        self.assertEqual(user.first_name,'María José')
        self.assertEqual(user.last_name,'González Pérez')
        self.assertEqual(user.get_full_name(),'María José González Pérez')
        self.assertTrue(user.username.startswith('cuenta_'))
        self.assertTrue(user.profile.must_change_password)
        self.assertNotIn(user.password,result.json()['revision'])

    def test_stale_email_cannot_undo_new_email_or_overwrite_new_names(self):
        before=self.update()
        other=Client();other.force_login(self.operator)
        self.assertEqual(self.change({**before,'email':'nuevo@example.test'}).status_code,200)
        self.assertEqual(other.get('/api/account/profile/').status_code,401)
        stale=self.change(before)
        self.assertEqual(stale.status_code,409,stale.content)
        self.operator.refresh_from_db()
        self.assertEqual(self.operator.email,'nuevo@example.test')
        current=self.update(first_name='Nombre',last_name='Apellido Anterior')
        self.assertEqual(self.change(current).status_code,200)
        self.assertEqual(self.change(current).status_code,409)
        self.operator.refresh_from_db()
        self.assertEqual(self.operator.get_full_name(),'Nombre Apellido Anterior')
        self.assertFalse(self.target().user.username.startswith('cuenta_'))

    def test_profile_change_invalidates_an_open_management_editor(self):
        stale=self.update()
        own=Client();own.force_login(self.operator)
        summary=own.get('/api/account/profile/').json()
        self.assertTrue(summary['name_review_needed'])
        result=own.post('/api/account/profile/',{'first_name':'Nombre','last_name':'Apellido Anterior',
            'revision':summary['revision']},content_type='application/json')
        self.assertEqual(result.status_code,200,result.content)
        self.assertFalse(result.json()['name_review_needed'])
        self.assertEqual(self.change(stale).status_code,409)
        stale_profile=own.post('/api/account/profile/',{'first_name':'Anterior','last_name':'',
            'revision':summary['revision']},content_type='application/json')
        self.assertEqual(stale_profile.status_code,409)

    def test_manager_own_email_requires_password_and_keeps_only_current_session(self):
        other=Client();other.force_login(self.manager)
        token=default_token_generator.make_token(self.manager)
        summary=self.client.get('/api/account/profile/').json()
        self.assertTrue(summary['can_change_email'])
        data={'email':'NUEVO.ADMIN@example.test','revision':summary['revision'],'current_password':'incorrecta'}
        self.assertEqual(self.client.post('/api/account/email/',data,content_type='application/json').status_code,403)
        data['current_password']=self.password
        result=self.client.post('/api/account/email/',data,content_type='application/json')
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(result.json()['email'],'nuevo.admin@example.test')
        self.assertEqual(self.client.get('/api/account/profile/').status_code,200)
        self.assertEqual(other.get('/api/account/profile/').status_code,401)
        self.manager.refresh_from_db()
        self.assertFalse(default_token_generator.check_token(self.manager,token))
        self.assertEqual(self.manager.profile.role,'direccion_dea')
        event=AccountEvent.objects.get(action='Correo de acceso actualizado',account=self.manager)
        self.assertNotIn('password',str(event.changes))
        self.assertEqual(self.client.post('/api/account/email/',data,content_type='application/json').status_code,409)
        for email,status in [('admin@example.test',401),('nuevo.admin@example.test',200)]:
            result=Client().post('/api/login/',{'email':email,'password':self.password},content_type='application/json')
            self.assertEqual(result.status_code,status,result.content)

    def test_self_email_rejects_duplicate_email_and_nonmanager_accounts(self):
        summary=self.client.get('/api/account/profile/').json()
        result=self.client.post('/api/account/email/',{'email':self.operator.email,'revision':summary['revision'],
            'current_password':self.password},content_type='application/json')
        self.assertEqual(result.status_code,409)
        self.manager.refresh_from_db()
        self.assertEqual(self.manager.email,'admin@example.test')
        self.client.force_login(self.operator)
        self.assertFalse(self.client.get('/api/account/profile/').json()['can_change_email'])
        self.assertEqual(self.client.post('/api/account/email/',{},content_type='application/json').status_code,403)
