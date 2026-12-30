"""Thời hạn quy trình ký đã bỏ: ngày đã lưu trước đó không còn chặn trình ký."""

from datetime import timedelta

from django.utils import timezone

from signing.models import SigningProcess

from .test_trinh_ky_phase7 import TrinhKyBase


class ThoiHanDaLuuTests(TrinhKyBase):
    def test_saved_past_date_no_longer_blocks_new_requests(self):
        SigningProcess.objects.filter(pk=self.process.pk).update(
            hieu_luc_den=timezone.localdate() - timedelta(days=1))
        r = self.tao_nhap()
        self.assertEqual(r.status_code, 201, r.data)
        r = self.gui(r.data["id"])
        self.assertEqual(r.status_code, 200, r.data)
