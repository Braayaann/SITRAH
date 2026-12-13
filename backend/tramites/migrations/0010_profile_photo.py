import uuid

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('tramites', '0009_dea_user_management')]

    operations = [
        migrations.CreateModel(
            name='ProfilePhoto',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('image', models.BinaryField(editable=False)),
                ('version', models.UUIDField(default=uuid.uuid4, editable=False)),
                ('profile', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, to='tramites.profile')),
            ],
        ),
    ]
