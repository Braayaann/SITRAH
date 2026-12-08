from django.db import migrations, models
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [('tramites', '0007_case_exceeds_20_utm')]
    operations = [migrations.CreateModel(
        name='RecoveryThrottle',
        fields=[('key', models.CharField(max_length=64, primary_key=True, serialize=False)),
                ('started_at', models.DateTimeField(default=django.utils.timezone.now)),
                ('attempts', models.PositiveIntegerField(default=0))],
    )]
