import re
from datetime import timedelta
from io import BytesIO
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

from PIL import Image
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings

from .models import AccountEvent, Profile, RecoveryThrottle, Unit
from .account_management import account_state


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend',
                   DEFAULT_FROM_EMAIL='sitrah@example.test',SITRAH_PUBLIC_URL='https://sitrah.example.test')
class SelfServiceTest(TestCase):
    def setUp(self):
        self.user=get_user_model().objects.create_user(username='persona',email='persona@example.test',
            first_name='Persona',last_name='Ficticia',password='Clave-anterior-28374')
        unit=Unit.objects.create(name='Unidad ficticia')
        Profile.objects.create(user=self.user,role='requirente',unit=unit)
        self.password='Nueva-clave-segura-76492'

    def post(self,path,data,client=None):
        return (client or self.client).post('/api/account/'+path+'/',data,content_type='application/json')

    def link(self):
        r=self.post('recovery',{'email':self.user.email})
        self.assertEqual(r.status_code,200,r.content)
        url=re.search(r'https://[^\s]+',mail.outbox[-1].body).group()
        return {key:values[0] for key,values in parse_qs(urlsplit(url).fragment.split('?',1)[1]).items()}

    def test_generic_response_for_unknown_inactive_and_unusable_accounts(self):
        known=self.post('recovery',{'email':self.user.email})
        unknown=self.post('recovery',{'email':'unknown@example.test'})
        self.assertEqual(known.json(),unknown.json())
        self.assertEqual(len(mail.outbox),1)
        self.user.is_active=False;self.user.save()
        self.assertEqual(self.post('recovery',{'email':self.user.email}).json(),known.json())
        self.assertEqual(len(mail.outbox),1)
        self.user.is_active=True;self.user.set_unusable_password();self.user.save()
        self.post('recovery',{'email':self.user.email})
        self.assertEqual(len(mail.outbox),1)

    def test_reset_single_use_revokes_sessions_and_clears_temporary_flag(self):
        other=Client();other.force_login(self.user)
        Profile.objects.filter(user=self.user).update(must_change_password=True)
        token=self.link()
        self.assertEqual(self.post('recovery/check',token).status_code,200)
        self.assertNotIn(self.password,mail.outbox[0].body)
        result=self.post('recovery/confirm',{**token,'password':self.password,'confirmation':self.password})
        self.assertEqual(result.status_code,200,result.content)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.password))
        self.assertFalse(self.user.profile.must_change_password)
        self.assertEqual(other.get('/api/cases/').status_code,401)
        self.assertEqual(self.post('recovery/confirm',{**token,'password':self.password,'confirmation':self.password}).status_code,400)
        self.assertEqual(self.post('recovery/check',token).status_code,400)
        self.assertTrue(self.client.login(username=self.user.username,password=self.password))
        self.assertEqual(AccountEvent.objects.get().changes,{})

    def test_expiry_invalid_tokens_and_inactive_users(self):
        token=self.link()
        with patch.object(default_token_generator,'_now',return_value=default_token_generator._now()+timedelta(hours=2)):
            self.assertEqual(self.post('recovery/check',token).status_code,400)
        for data in ({},{'uid':'bad','token':'bad'},{**token,'token':'tampered'}):
            self.assertEqual(self.post('recovery/check',data).status_code,400)
        self.user.is_active=False;self.user.save()
        self.assertEqual(self.post('recovery/check',token).status_code,400)

    def test_weak_or_mismatching_password_keeps_link_usable(self):
        token=self.link()
        for password,confirmation in (('123','123'),(self.password,'different')):
            self.assertEqual(self.post('recovery/confirm',{**token,'password':password,'confirmation':confirmation}).status_code,400)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('Clave-anterior-28374'))
        self.assertEqual(self.post('recovery/check',token).status_code,200)

    def test_throttle_is_shared_persistent_and_does_not_store_email_or_ip(self):
        for _ in range(5):
            self.assertEqual(self.post('recovery',{'email':'unknown@example.test'}).status_code,200)
        self.assertEqual(self.post('recovery',{'email':'unknown@example.test'}).status_code,429)
        self.assertTrue(RecoveryThrottle.objects.exists())
        self.assertTrue(all(len(key)==64 for key in RecoveryThrottle.objects.values_list('key',flat=True)))

    def test_no_config_returns_same_error_and_host_header_is_not_used_in_email(self):
        with override_settings(SITRAH_PUBLIC_URL=''):
            for email in (self.user.email,'unknown@example.test'):
                self.assertEqual(self.post('recovery',{'email':email}).status_code,503)
        with override_settings(ALLOWED_HOSTS=['evil.test','testserver']):
            self.client.post('/api/account/recovery/',{'email':self.user.email},content_type='application/json',HTTP_HOST='evil.test')
        self.assertIn('https://sitrah.example.test/#recuperar?',mail.outbox[0].body)
        self.assertNotIn('evil.test',mail.outbox[0].body)
        with patch('tramites.self_service.send_mail',side_effect=OSError('SMTP unavailable')),self.assertLogs('tramites.self_service',level='ERROR'):
            self.assertEqual(self.post('recovery',{'email':self.user.email}).status_code,200)

    def test_profile_is_own_only_and_privileged_fields_cannot_be_changed(self):
        self.assertEqual(self.client.get('/api/account/profile/').status_code,401)
        self.client.force_login(self.user)
        revision=self.client.get('/api/account/profile/').json()['revision']
        result=self.post('profile',{'first_name':'Nombre nuevo','last_name':'Apellidos nuevos','revision':revision})
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(result.json()['username'],'persona')
        self.assertEqual(result.json()['unit'],'Unidad ficticia')
        for key in ('email','role','unit','user_id','is_staff'):
            self.assertEqual(self.post('profile',{'first_name':'Intento',key:'otro'}).status_code,400)
        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name,'Nombre nuevo')
        self.assertEqual(self.user.email,'persona@example.test')
        self.assertFalse(self.user.is_staff)

    def test_profile_photo_is_private_and_gets_a_new_url_on_replacement(self):
        url='/api/account/photo/'
        self.assertEqual(self.client.get(url).status_code,401)
        self.client.force_login(self.user)
        self.assertIsNone(self.client.get('/api/session/').json()['user']['photo_url'])
        rejected=SimpleUploadedFile('fake.png',b'<svg></svg>',content_type='image/png')
        self.assertEqual(self.client.post(url,{'photo':rejected}).status_code,400)
        with BytesIO() as content:
            Image.new('RGBA',(640,480),'blue').save(content,format='PNG')
            pixels=content.getvalue()
        def upload():
            return self.client.post(url,{'photo':SimpleUploadedFile('portrait.png',pixels,content_type='image/png')})
        first=upload()
        self.assertEqual(first.status_code,200,first.content)
        photo_url=first.json()['photo_url']
        self.assertEqual(self.client.get('/api/account/profile/').json()['photo_url'],photo_url)
        response=self.client.get(photo_url)
        self.assertEqual(response['Content-Type'],'image/webp')
        self.assertEqual(response['Cache-Control'],'private, no-store')
        with Image.open(BytesIO(response.content)) as saved:
            self.assertEqual(saved.size,(384,288))
        other=get_user_model().objects.create_user(username='otro_perfil')
        Profile.objects.create(user=other,role='direccion_dea',can_manage_users=True)
        other_client=Client()
        other_client.force_login(other)
        self.assertEqual(other_client.get(photo_url).status_code,404)
        replacement=upload()
        self.assertNotEqual(replacement.json()['photo_url'],photo_url)
        self.assertIsNone(self.client.delete(url).json()['photo_url'])
        self.assertEqual(self.client.get(url).status_code,404)

    def test_password_change_keeps_current_session_and_revokes_other_sessions(self):
        self.client.force_login(self.user)
        other=Client();other.force_login(self.user)
        self.assertEqual(self.post('password',{'current_password':'bad','password':self.password}).status_code,403)
        response=self.post('password',{'current_password':'Clave-anterior-28374','password':self.password,'confirmation':self.password})
        self.assertEqual(response.status_code,200,response.content)
        self.assertEqual(self.client.get('/api/account/profile/').status_code,200)
        self.assertEqual(other.get('/api/cases/').status_code,401)

    def test_recovery_requires_csrf_and_logout_works_after_revocation(self):
        client=Client(enforce_csrf_checks=True)
        self.assertEqual(self.post('recovery',{'email':self.user.email},client).status_code,403)
        response=client.get('/api/session/')
        token=response.json()['csrf']
        r=client.post('/api/account/recovery/',{'email':self.user.email},content_type='application/json',HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code,200,r.content)
        self.assertEqual(self.client.post('/api/logout/',{},content_type='application/json').status_code,200)

    def test_manager_updates_recovery_email_and_invalidates_old_links(self):
        token=self.link()
        manager=get_user_model().objects.create_user(username='gestor',password='Gestor-seguro-4729')
        Profile.objects.create(user=manager,role='direccion_dea',can_manage_users=True)
        self.client.force_login(manager)
        result=self.client.post(f'/api/manage/accounts/{self.user.profile.pk}/',{
            'action':'update','before':account_state(self.user.profile),
            'role':'requirente','unit':self.user.profile.unit_id,'active':True,'email':'nuevo@example.test',
        },content_type='application/json')
        self.assertEqual(result.status_code,200,result.content)
        self.assertEqual(result.json()['email'],'nuevo@example.test')
        self.assertEqual(self.post('recovery/check',token).status_code,400)
