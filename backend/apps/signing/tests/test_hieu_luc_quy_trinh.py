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

    def test_past_date_is_rejected_on_create(self):
        with self.assertRaises(SigningError) as ctx:
            self.tao_nhap_quy_trinh(hieu_luc_den=timezone.localdate() - timedelta(days=1))
        self.assertEqual(ctx.exception.get_codes(), "hieu_luc_den_khong_hop_le")

    def test_expired_draft_process_cannot_be_activated(self):
        nhap = self.tao_nhap_quy_trinh(hieu_luc_den=timezone.localdate())
        self.dat_hieu_luc(-1, nhap)
        with self.assertRaises(ConflictError):
            process_service.kich_hoat(nhap, self.tao)

    def test_clone_drops_expired_date_and_keeps_future_date(self):
        self.dat_hieu_luc(5)
        self.assertIsNotNone(process_service.nhan_ban(self.process, self.tao).hieu_luc_den)
        self.dat_hieu_luc(-1)
        self.assertIsNone(process_service.nhan_ban(self.process, self.tao).hieu_luc_den)

    def test_api_data_reports_expiry(self):
        self.dat_hieu_luc(-1)
        data = QuyTrinhSerializer(SigningProcess.objects.get(pk=self.process.pk)).data
        self.assertTrue(data["het_han"])
