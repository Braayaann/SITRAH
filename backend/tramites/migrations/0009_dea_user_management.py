from django.db import migrations


def revoke_management_outside_dea(apps, schema_editor):
    Profile = apps.get_model('tramites', 'Profile')
    Profile.objects.using(schema_editor.connection.alias).filter(can_manage_users=True).exclude(
        role='direccion_dea',
    ).update(can_manage_users=False)


class Migration(migrations.Migration):
    dependencies = [('tramites', '0008_recovery_throttle')]
    operations = [migrations.RunPython(revoke_management_outside_dea, migrations.RunPython.noop)]
