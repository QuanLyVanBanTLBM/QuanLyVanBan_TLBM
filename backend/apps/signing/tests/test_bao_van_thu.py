"""Báo văn thư khi hồ sơ ký xong để chuyển sang văn bản đi."""

from django.contrib.auth import get_user_model

from signing.models import SigningNotification, SigningRequest
from signing.services import thong_bao

from .test_chuyen_don_vi import DonViBase
from .test_trinh_ky_phase7 import BASE

LOAI = "CAN_CHUYEN_VAN_BAN_DI"


class BaoVanThuTests(DonViBase):
    def setUp(self):
        super().setUp()
        SigningRequest.objects.filter(pk=self.pk).update(don_vi=self.ban_a, document_type=None, van_ban_id=None,
                                                          trich_yeu_van_ban="Tờ trình chưa vào sổ")

    def van_thu(self, ten, ban):
        return self.nguoi_dung(ten, ban, "view_all_trinhky", "add_vanbandi", "view_vanbandi")

    def nguoi_nhan(self):
        return set(SigningNotification.objects.filter(loai_thong_bao=LOAI, trinh_ky_id=self.pk, kenh="IN_APP")
                   .values_list("nguoi_nhan__username", flat=True))

    def test_only_clerk_of_the_unit_is_notified(self):
        self.van_thu("vt_a", self.ban_a)
        self.van_thu("vt_b", self.ban_b)
        self.nguoi_dung("chi_xem", self.ban_a, "view_all_trinhky")  # không tạo được văn bản đi
        self.assertEqual(self.nguoi_nhan(), set())
        self.ky_xong()
        self.assertEqual(self.nguoi_nhan(), {"vt_a"})

    def test_falls_back_to_other_clerks_when_unit_has_none(self):
        self.van_thu("vt_b", self.ban_b)
        self.van_thu("vt_c", self.ban_c)
        self.ky_xong()
        self.assertEqual(self.nguoi_nhan(), {"vt_b", "vt_c"})

    def test_notice_disappears_once_moved_or_transferred(self):
        vt = self.van_thu("vt_a", self.ban_a)
        self.ky_xong()
        tb = thong_bao.cua_toi(vt, loai=(LOAI,)).get()
        self.assertIn("cần chuyển sang văn bản đi", thong_bao.noi_dung(tb)[0])
        self.assertEqual(self.chuyen(self.tao, self.pk, self.ban_b).status_code, 201)
        self.assertFalse(thong_bao.cua_toi(vt, loai=(LOAI,)).exists())
        self.assertEqual(self.client_cua(self.tao).delete(f"{BASE}/{self.pk}/chuyen-don-vi/").status_code // 100, 2)
        self.assertTrue(thong_bao.cua_toi(vt, loai=(LOAI,)).exists())
        SigningRequest.objects.filter(pk=self.pk).update(document_type="vanbandi", van_ban_id=1)
        self.assertFalse(thong_bao.cua_toi(vt, loai=(LOAI,)).exists())

    def test_no_notice_when_already_linked_to_outgoing_document(self):
        self.van_thu("vt_a", self.ban_a)
        SigningRequest.objects.filter(pk=self.pk).update(document_type="vanbandi", van_ban_id=987654)
        self.ky_xong()
        self.assertEqual(self.nguoi_nhan(), set())

    def test_clerk_who_created_the_request_gets_bell_only(self):
        vt = self.van_thu("vt_a", self.ban_a)
        get_user_model().objects.filter(pk=vt.pk).update(email="vt@example.com")
        SigningRequest.objects.filter(pk=self.pk).update(create_by=vt)
        self.ky_xong()
        self.assertEqual(list(SigningNotification.objects.filter(loai_thong_bao=LOAI).values_list("kenh", flat=True)),
                         ["IN_APP"])
