"""Hạn ký theo giờ làm việc và báo cấp trên khi quá hạn lâu."""

from datetime import datetime, timedelta

from django.test import SimpleTestCase
from django.utils import timezone

from signing import enums
from signing.models import SigningNotification, SigningRequest, SigningRequestStep, SigningRequestStepSigner
from signing.services import lich_lam_viec, thong_bao

from .test_chuyen_don_vi import DonViBase
from .test_hoan_thien_nghiep_vu import vao_nhom

LOAI = "QUA_HAN_CAP_TREN"


def luc(*thanh_phan):
    return timezone.make_aware(datetime(*thanh_phan))


class LichLamViecTests(SimpleTestCase):
    def cong(self, tu, gio):
        return lich_lam_viec.cong_thoi_gian(tu, timedelta(hours=gio))

    def test_skips_lunch_night_and_weekend(self):
        self.assertEqual(self.cong(luc(2026, 12, 21, 11), 2), luc(2026, 12, 21, 14))
        self.assertEqual(self.cong(luc(2026, 12, 21, 16), 2), luc(2026, 12, 22, 9))
        self.assertEqual(self.cong(luc(2026, 12, 25, 16), 2), luc(2026, 12, 28, 9))  # thứ Sáu -> thứ Hai

    def test_starts_from_next_shift_when_outside_hours(self):
        self.assertEqual(self.cong(luc(2026, 12, 26, 10), 1), luc(2026, 12, 28, 9))
        self.assertEqual(self.cong(luc(2026, 12, 21, 20), 1), luc(2026, 12, 22, 9))

    def test_full_day_ends_at_closing_time(self):
        self.assertEqual(lich_lam_viec.cong_ngay(luc(2026, 12, 21, 8), 1), luc(2026, 12, 21, 17))
        self.assertEqual(lich_lam_viec.cong_ngay(luc(2026, 12, 21, 10), 5), luc(2026, 12, 28, 10))

    def test_skips_fixed_and_lunar_holidays(self):
        self.assertEqual(self.cong(luc(2026, 12, 31, 16), 2), luc(2027, 1, 4, 9))  # 01/01/2027 là thứ Sáu
        self.assertEqual(self.cong(luc(2027, 2, 3, 16), 2), luc(2027, 2, 11, 9))  # Tết Nguyên đán

    def test_elapsed_working_time(self):
        self.assertEqual(lich_lam_viec.khoang_cach(luc(2026, 12, 25, 16), luc(2026, 12, 28, 9)), timedelta(hours=2))
        self.assertEqual(lich_lam_viec.khoang_cach(luc(2026, 12, 26), luc(2026, 12, 27)), timedelta(0))
        self.assertEqual(lich_lam_viec.khoang_cach(luc(2026, 12, 28), luc(2026, 12, 25)), timedelta(0))


class BaoCapTrenTests(DonViBase):
    HAN = luc(2026, 12, 21, 10)
    TOI_NGUONG = luc(2026, 12, 23, 10)

    def setUp(self):
        super().setUp()
        SigningRequest.objects.filter(pk=self.pk).update(don_vi=self.ban_a)
        self.cap = SigningRequestStep.objects.get(luot_trinh__trinh_ky=self.pk,
                                                  trang_thai=enums.TrangThaiCapKy.DANG_KY)
        self.cap.han_xu_ly = self.HAN
        self.cap.save(update_fields=["han_xu_ly"])
        self.dong = list(SigningRequestStepSigner.objects.filter(buoc_ky=self.cap).select_related("nguoi_ky"))
        for d in self.dong:
            d.nguoi_ky.don_vi = self.ban_a
            d.nguoi_ky.save()
        self.truong = self.lanh_dao("truong_a", self.ban_a, "TP")
        self.giam_doc = self.lanh_dao("giam_doc_x", self.ban_c, "BGD")

    def lanh_dao(self, ten, ban, ma):
        nguoi = self.nguoi_dung(ten, ban, "view_all_trinhky")
        vao_nhom(nguoi, ma)
        return nguoi

    def nguoi_nhan(self):
        return sorted(SigningNotification.objects.filter(loai_thong_bao=LOAI, trinh_ky_id=self.pk, kenh="IN_APP")
                      .values_list("nguoi_nhan__username", flat=True))

    def test_unit_head_is_told_once_after_two_working_days(self):
        self.lanh_dao("truong_b", self.ban_b, "TP")
        thong_bao.nhac_han(self.TOI_NGUONG - timedelta(minutes=1))
        self.assertEqual(self.nguoi_nhan(), [])
        thong_bao.nhac_han(self.TOI_NGUONG)
        thong_bao.nhac_han(self.TOI_NGUONG + timedelta(days=3))
        self.assertEqual(self.nguoi_nhan(), ["truong_a"])

    def test_directors_are_told_when_unit_head_is_the_late_signer(self):
        vao_nhom(self.dong[0].nguoi_ky, "TP")
        self.truong.is_active = False
        self.truong.save()
        thong_bao.nhac_han(self.TOI_NGUONG)
        self.assertEqual(self.nguoi_nhan(), ["giam_doc_x"])

    def test_notice_names_late_signers_and_disappears_when_level_closes(self):
        thong_bao.nhac_han(self.TOI_NGUONG)
        tb = thong_bao.cua_toi(self.truong, loai=(LOAI,)).get()
        self.assertEqual(thong_bao.thao_tac(tb)[0], ", ".join(d.ten_nguoi_ky for d in self.dong))
        self.assertIn("quá hạn ký", thong_bao.noi_dung(tb)[0])
        self.assertIn("Người chưa ký", thong_bao.noi_dung(tb)[1])
        self.ky_xong()
        self.assertFalse(thong_bao.cua_toi(self.truong, loai=(LOAI,)).exists())
