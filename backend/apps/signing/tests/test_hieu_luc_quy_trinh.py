"""Thời hạn hiệu lực của quy trình ký: khai khi tạo quy trình; hết hạn thì không trình ký mới."""

from datetime import timedelta

from django.utils import timezone

from signing.errors import ConflictError, SigningError
from signing.models import SigningProcess
from signing.serializers import QuyTrinhSerializer
from signing.services import process as process_service

from .test_trinh_ky_phase7 import TrinhKyBase


class HieuLucQuyTrinhTests(TrinhKyBase):
    def dat_hieu_luc(self, so_ngay, process=None):
        ngay = timezone.localdate() + timedelta(days=so_ngay)
        SigningProcess.objects.filter(pk=(process or self.process).pk).update(hieu_luc_den=ngay)

    def tao_nhap_quy_trinh(self, **kw):
        return process_service.tao_quy_trinh(
            self.tao, ma_quy_trinh="QT_HL", ten_quy_trinh="Có thời hạn", pham_vi="CONG_TY",
            cap_ky=[{"cap_ky": 1, "ten_cap_ky": "Duyệt", "thu_tu": 1,
                     "nguoi_ky": [{"nguoi_ky": self.ky1, "thu_tu": 1}]}], **kw)

    def test_last_valid_day_still_accepts_new_requests(self):
        self.dat_hieu_luc(0)
        self.assertEqual(self.tao_nhap().status_code, 201)

    def test_expired_process_rejects_new_request(self):
        self.dat_hieu_luc(-1)
        r = self.tao_nhap()
        self.assertEqual((r.status_code, r.data["code"]), (409, "quy_trinh_het_han"))

    def test_draft_cannot_be_sent_after_expiry(self):
        pk = self.tao_nhap().data["id"]
        self.dat_hieu_luc(-1)
        r = self.gui(pk)
        self.assertEqual((r.status_code, r.data["code"]), (409, "quy_trinh_het_han"))

    def test_day_count_is_counted_from_creation_date(self):
        nhap = self.tao_nhap_quy_trinh(so_ngay_hieu_luc=12)
        self.assertEqual(nhap.hieu_luc_den, timezone.localdate() + timedelta(days=12))
        self.assertEqual(nhap.so_ngay_hieu_luc, 12)

    def test_edit_keeps_counting_from_creation_date(self):
        nhap = self.tao_nhap_quy_trinh(so_ngay_hieu_luc=12)
        SigningProcess.objects.filter(pk=nhap.pk).update(created_at=timezone.now() - timedelta(days=20))
        with self.assertRaises(SigningError) as ctx:
            process_service.sua_quy_trinh(
                nhap, self.tao, ten_quy_trinh="Có thời hạn", pham_vi="CONG_TY", so_ngay_hieu_luc=12)
        self.assertEqual(ctx.exception.get_codes(), "so_ngay_hieu_luc_khong_hop_le")

    def test_expired_draft_process_cannot_be_activated(self):
        nhap = self.tao_nhap_quy_trinh(so_ngay_hieu_luc=1)
        self.dat_hieu_luc(-1, nhap)
        with self.assertRaises(ConflictError):
            process_service.kich_hoat(nhap, self.tao)

    def test_clone_counts_the_same_days_from_today(self):
        nhap = self.tao_nhap_quy_trinh(so_ngay_hieu_luc=12)
        SigningProcess.objects.filter(pk=nhap.pk).update(
            created_at=timezone.now() - timedelta(days=30), hieu_luc_den=timezone.localdate() - timedelta(days=18))
        moi = process_service.nhan_ban(SigningProcess.objects.get(pk=nhap.pk), self.tao)
        self.assertEqual(moi.hieu_luc_den, timezone.localdate() + timedelta(days=12))

    def test_api_data_reports_expiry(self):
        self.dat_hieu_luc(-1)
        data = QuyTrinhSerializer(SigningProcess.objects.get(pk=self.process.pk)).data
        self.assertTrue(data["het_han"])
