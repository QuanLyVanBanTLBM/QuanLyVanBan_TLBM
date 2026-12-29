import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("signing", "0033_quy_trinh_hieu_luc_den"),
    ]

    operations = [
        migrations.AddField(
            model_name="signingrequest",
            name="tao_tu",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="+",
                to="signing.signingrequest",
            ),
        ),
    ]
