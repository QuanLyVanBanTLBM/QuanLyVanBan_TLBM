from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [("signing", "0032_ma_ho_so_theo_ho_so_goc")]

    operations = [
        migrations.AddField(
            model_name="signingprocess",
            name="hieu_luc_den",
            field=models.DateField(blank=True, null=True),
        ),
    ]
