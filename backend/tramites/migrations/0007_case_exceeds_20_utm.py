from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('tramites', '0006_account_management')]

    operations = [
        migrations.AddField(
            model_name='case', name='exceeds_20_utm',
            field=models.BooleanField(null=True, blank=True),
        ),
    ]
