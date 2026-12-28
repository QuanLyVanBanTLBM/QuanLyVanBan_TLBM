from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [("signing", "0031_don_vi_phoi_hop_va_chuyen_don_vi")]

    operations = [
        migrations.AddField(
            model_name="signingprocess",
            name="hieu_luc_den",
            field=models.DateField(blank=True, null=True),
        ),
    ]
