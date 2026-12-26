"""Thống kê thời gian ký và tỷ lệ trễ hạn theo từng cấp."""

from signing.models import SigningRequest, SigningRequestStep
from signing.services import thong_ke

from .test_chuyen_don_vi import DonViBase
from .test_han_lam_viec import luc


class ThoiGianKyTests(DonViBase):
    def dat(self, thu_tu, **gia_tri):
        SigningRequestStep.objects.filter(luot_trinh__trinh_ky=self.pk, thu_tu=thu_tu).update(**gia_tri)

    def tinh(self, bay_gio=None):
        return thong_ke.thoi_gian_ky(SigningRequest.objects.all(), bay_gio)

    def test_average_uses_working_hours_and_slowest_level_comes_first(self):
        self.ky_xong()
        self.dat(1, thoi_diem_mo=luc(2026, 12, 21, 9), thoi_diem_hoan_thanh=luc(2026, 12, 21, 11),
                 han_xu_ly=luc(2026, 12, 21, 12))
        # Thứ Sáu 16:00 tới thứ Hai 10:00 là ba giờ làm việc
        self.dat(2, thoi_diem_mo=luc(2026, 12, 25, 16), thoi_diem_hoan_thanh=luc(2026, 12, 28, 10),
                 han_xu_ly=luc(2026, 12, 28, 9))
        kq = self.tinh()
        self.assertEqual([(c["thu_tu"], c["gio_trung_binh"], c["tre_han"], c["ty_le_tre"]) for c in kq["theo_cap"]],
                         [(2, 3.0, 1, 100.0), (1, 2.0, 0, 0.0)])
        self.assertEqual((kq["da_ky"], kq["gio_trung_binh"], kq["ty_le_tre"]), (2, 2.5, 50.0))

    def test_waiting_level_counts_as_late_only_after_deadline(self):
        self.dat(1, thoi_diem_mo=luc(2026, 12, 21, 9), han_xu_ly=luc(2026, 12, 22, 9))
        dung_han, tre = self.tinh(luc(2026, 12, 22, 8)), self.tinh(luc(2026, 12, 22, 10))
        self.assertEqual((dung_han["dang_cho"], dung_han["tre_han"], dung_han["gio_trung_binh"]), (1, 0, None))
        self.assertEqual((tre["dang_cho"], tre["tre_han"], tre["ty_le_tre"]), (1, 1, 100.0))

    def test_api_follows_visibility_and_filters(self):
        nam = SigningRequest.objects.get(pk=self.pk).created_at.year
        url = f"/api/v1/signing/thong-ke-ban/?nam={nam}"
        self.assertEqual(self.client_cua(self.tao).get(url).data["thoi_gian_ky"]["dang_cho"], 1)
        self.assertEqual(self.client_cua(self.nguoi_c).get(url).data["thoi_gian_ky"]["theo_cap"], [])
        self.assertEqual(self.client_cua(self.tao).get(f"/api/v1/signing/thong-ke-ban/?nam={nam - 1}")
                         .data["thoi_gian_ky"]["theo_cap"], [])
