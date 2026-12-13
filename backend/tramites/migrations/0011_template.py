from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('tramites', '0010_profile_photo')]

    operations = [
        migrations.CreateModel(
            name='Template',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=160)),
                ('filename', models.CharField(max_length=255)),
                ('content_type', models.CharField(max_length=110)),
                ('content', models.BinaryField(editable=False)),
                ('version', models.PositiveIntegerField(default=1)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('removed_at', models.DateTimeField(blank=True, null=True)),
            ],
        ),
    ]
