"""Đổi mã `HS-...` của các phiên bản chuyển đơn vị đã tạo sang mã của hồ sơ gốc (#953). Chỉ sửa dữ liệu."""

from django.db import migrations
from django.utils import timezone


def _ghi_ma(apps, lay_goc):
    SigningRequest = apps.get_model("signing", "SigningRequest")
    ds = SigningRequest.objects.filter(chuoi_goc__isnull=False, so_hieu_van_ban__startswith="HS-")
    for h in ds.select_related("chuoi_goc"):
        nguon = h.chuoi_goc if lay_goc else h
        ma = f"HS-{timezone.localtime(nguon.created_at).year}-{nguon.pk:06d}"
        SigningRequest.objects.filter(pk=h.pk).update(so_hieu_van_ban=ma)


def dung_ma_goc(apps, schema_editor):
    _ghi_ma(apps, True)


def dung_ma_rieng(apps, schema_editor):
    _ghi_ma(apps, False)


class Migration(migrations.Migration):
    dependencies = [("signing", "0031_don_vi_phoi_hop_va_chuyen_don_vi")]

    operations = [migrations.RunPython(dung_ma_goc, dung_ma_rieng)]
