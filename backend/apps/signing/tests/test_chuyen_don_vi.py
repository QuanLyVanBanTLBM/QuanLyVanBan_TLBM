"""Đơn vị phòng ban phối hợp và chuyển hồ sơ giữa các đơn vị phòng ban (#901)."""

import tempfile

from django.contrib.auth import get_user_model
from django.test import override_settings

from signing.models import (
    SigningAuditLog, SigningNotification, SigningReferenceFile, SigningRequest, SigningTransfer,
)
from signing.services.trinh_ky import luot_hien_hanh

from .helpers import cap_quyen, tao_don_vi
from .test_hanh_dong_ky_phase8 import KyBase
from .test_trinh_ky_phase7 import BASE, tep_pdf

User = get_user_model()


class DonViBase(KyBase):
    def setUp(self):
        super().setUp()
        self.ban_a, self.ban_b, self.ban_c = (tao_don_vi(f"Phòng {x}") for x in "ABC")
        self.nguoi_a = self.nguoi_dung("nguoi_a", self.ban_a)
        self.nguoi_b = self.nguoi_dung("nguoi_b", self.ban_b, "add_trinhky", "send_trinhky")
        self.nguoi_c = self.nguoi_dung("nguoi_c", self.ban_c, "add_trinhky", "send_trinhky")
        User.objects.filter(pk=self.tao.pk).update(don_vi=self.ban_a)
        self.tao.refresh_from_db()

    def nguoi_dung(self, ten, don_vi, *quyen):
        user = User.objects.create_user(ten)
        User.objects.filter(pk=user.pk).update(don_vi=don_vi)
        user = User.objects.get(pk=user.pk)
        cap_quyen(user, "view_trinhky", *quyen)
        return User.objects.get(pk=user.pk)

    def ids(self, user):
        r = self.client_cua(user).get(f"{BASE}/", {"hop": "tat_ca"})
        self.assertEqual(r.status_code, 200, r.data)
        return {x["id"] for x in r.data["results"]}

    def chi_tiet(self, user, pk):
        return self.client_cua(user).get(f"{BASE}/{pk}/")

    def goi(self, user, pk, duong_dan, **body):
        return self.client_cua(user).post(f"{BASE}/{pk}/{duong_dan}/", body, format="json")

    def chuyen(self, user, pk, don_vi, **body):
        return self.goi(user, pk, "chuyen-don-vi", don_vi_nhan=don_vi.pk, **body)

    def tiep_nhan(self, user, pk):
        return self.goi(user, pk, "tiep-nhan", quy_trinh=self.process.pk)

    def ky_xong(self, pk=None):
        """Ba người ký hết hồ sơ `pk`; chạy cả bước sinh tệp hoàn tất sau commit."""
        self.pk = pk or self.pk
        ma_bam = luot_hien_hanh(SigningRequest.objects.get(pk=self.pk)).ma_bam_tai_lieu
        for nguoi in (self.ky1, self.ky2, self.ky3):
            r = self.ky(nguoi, f"ky-{self.pk}-{nguoi.pk}", hash_tai_lieu=ma_bam)
            self.assertEqual(r.status_code, 200, r.data)
        return self.pk

    def gui_ho_so(self, user, pk):
        r = self.client_cua(user).post(f"{BASE}/{pk}/gui/", {}, format="json", HTTP_IDEMPOTENCY_KEY=f"gui-{pk}")
        self.assertEqual(r.status_code, 200, r.data)


class DonViPhoiHopTests(DonViBase):
    def tao_ho_so(self, *phoi_hop, **kw):
        r = self.c.post(f"{BASE}/", {
            "trich_yeu_van_ban": "Hồ sơ phối hợp", "quy_trinh": self.process.pk, "tep": tep_pdf(),
            "don_vi": self.ban_a.pk, "don_vi_phoi_hop": list(phoi_hop), **kw}, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def ids_phoi_hop(self, data):
        return {d["id"] for d in data["don_vi_phoi_hop"]}

    def test_create_with_many_units_dedupes_and_drops_main_unit(self):
        data = self.tao_ho_so(self.ban_b.pk, self.ban_c.pk, self.ban_b.pk, self.ban_a.pk)
        self.assertEqual(self.ids_phoi_hop(data), {self.ban_b.pk, self.ban_c.pk})

    def test_unknown_unit_rejected(self):
        r = self.c.post(f"{BASE}/", {"trich_yeu_van_ban": "x", "quy_trinh": self.process.pk, "tep": tep_pdf(),
                                     "don_vi_phoi_hop": [999999]}, format="multipart")
        self.assertEqual(r.status_code, 400, r.data)

    def test_edit_draft_replaces_keeps_and_clears(self):
        pk = self.tao_ho_so(self.ban_b.pk)["id"]
        sua = lambda **b: self.c.patch(f"{BASE}/{pk}/", b, format="multipart")  # noqa: E731
        self.assertEqual(self.ids_phoi_hop(sua(ghi_chu="giữ nguyên").data), {self.ban_b.pk})
        self.assertEqual(self.ids_phoi_hop(sua(don_vi_phoi_hop=[self.ban_c.pk, self.ban_b.pk]).data),
                         {self.ban_b.pk, self.ban_c.pk})
        # Đổi đơn vị chính sang một đơn vị đang phối hợp: đơn vị đó thôi phối hợp
        self.assertEqual(self.ids_phoi_hop(sua(don_vi=self.ban_b.pk).data), {self.ban_c.pk})
        self.assertEqual(self.ids_phoi_hop(sua(don_vi_phoi_hop="").data), set())

    def test_coordinating_unit_sees_after_submit_but_cannot_cancel(self):
        cap_quyen(self.nguoi_b, "cancel_trinhky")
        cap_quyen(self.nguoi_a, "cancel_trinhky")
        pk = self.tao_ho_so(self.ban_b.pk)["id"]
        self.assertEqual(self.chi_tiet(self.nguoi_b, pk).status_code, 404)  # nháp
        self.gui_ho_so(self.tao, pk)
        self.assertEqual(self.chi_tiet(self.nguoi_b, pk).status_code, 200)
        self.assertIn(pk, self.ids(self.nguoi_b))
        self.assertEqual(self.chi_tiet(self.nguoi_c, pk).status_code, 404)
        self.assertNotIn(pk, self.ids(self.nguoi_c))
        self.assertFalse(self.chi_tiet(self.nguoi_b, pk).data["thao_tac"]["huy"])
        self.pk = pk
        self.assertEqual(self.hanh_dong(self.nguoi_b, "huy", ly_do="Thử hủy hộ").status_code, 403)
        self.assertTrue(self.chi_tiet(self.nguoi_a, pk).data["thao_tac"]["huy"])
        self.assertEqual(self.hanh_dong(self.nguoi_a, "huy", ly_do="Trưởng phòng hủy").status_code, 200)

    def test_list_query_count_does_not_grow_with_rows(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        def dem():
            with CaptureQueriesContext(connection) as q:
                self.ids(self.tao)
            return sum("signing_coordinating_unit" in x["sql"] or "signing_transfer" in x["sql"] for x in q)

        self.tao_ho_so(self.ban_b.pk)
        truoc = dem()
        for _ in range(3):
            self.tao_ho_so(self.ban_b.pk, self.ban_c.pk)
        self.assertEqual(dem(), truoc)


class ChuyenDonViTests(DonViBase):
    def setUp(self):
        super().setUp()
        SigningRequest.objects.filter(pk=self.pk).update(don_vi=self.ban_a)
        with self.captureOnCommitCallbacks(execute=True):
            self.v1 = self.ky_xong()

    def chuyen_va_nhan(self, nguoi_chuyen, pk, don_vi, nguoi_nhan):
        r = self.chuyen(nguoi_chuyen, pk, don_vi)
        self.assertEqual(r.status_code, 201, r.data)
        r = self.tiep_nhan(nguoi_nhan, pk)
        self.assertEqual(r.status_code, 201, r.data)
        return r.data

    def test_transfer_creates_v2_from_signed_file(self):
        SigningReferenceFile.objects.create(trinh_ky_id=self.v1, ten_tep="kem.pdf", vi_tri_luu_tep="x/kem.pdf",
                                            loai_noi_dung="application/pdf", kich_thuoc=1, ma_bam="0" * 64,
                                            nguoi_tai_len=self.tao)
        self.assertEqual(self.chi_tiet(self.nguoi_b, self.v1).status_code, 404)
        r = self.chuyen(self.tao, self.v1, self.ban_b, ghi_chu="Nhờ phòng B xử lý tiếp")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual((r.data["chuyen_don_vi"]["da_tiep_nhan"], r.data["so_ban_chuyen"]), (False, 1))
        # Được chuyển đến là thấy ngay bản của A, trước khi tiếp nhận
        xem = self.chi_tiet(self.nguoi_b, self.v1)
        self.assertEqual(xem.status_code, 200)
        self.assertTrue(xem.data["thao_tac"]["tiep_nhan"])
        tb = SigningNotification.objects.get(loai_thong_bao="CHUYEN_DON_VI")
        self.assertEqual(tb.nguoi_nhan_id, self.nguoi_b.pk)
        r = self.tiep_nhan(self.nguoi_b, self.v1)
        self.assertEqual(r.status_code, 201, r.data)
        v2 = SigningRequest.objects.get(pk=r.data["id"])
        luot = luot_hien_hanh(SigningRequest.objects.get(pk=self.v1))
        self.assertEqual((v2.so_ban_chuyen, v2.chuoi_goc_id, v2.don_vi_id, v2.create_by_id, v2.trang_thai),
                         (2, self.v1, self.ban_b.pk, self.nguoi_b.pk, "NHAP"))
        self.assertEqual((v2.vi_tri_luu_tep, v2.ma_bam_tai_lieu), (luot.vi_tri_tep_hoan_tat, luot.ma_bam_tep_hoan_tat))
        self.assertEqual(v2.tai_lieu_tham_khao_set.count(), 1)
        self.assertEqual([x["so_ban_chuyen"] for x in r.data["chuoi_phien_ban"]], [1, 2])

    def test_receiver_sees_previous_but_sender_never_sees_next(self):
        v2 = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)["id"]
        self.gui_ho_so(self.nguoi_b, v2)
        for nguoi in (self.tao, self.nguoi_a):
            self.assertEqual(self.chi_tiet(nguoi, v2).status_code, 404)
            c = self.client_cua(nguoi)
            for duong_dan in ("tep", "binh-luan"):
                self.assertEqual(c.get(f"{BASE}/{v2}/{duong_dan}/").status_code, 404)
            self.assertNotIn(v2, self.ids(nguoi))
            xem = self.chi_tiet(nguoi, self.v1)
            self.assertEqual(xem.data["chuoi_phien_ban"], [])
            self.assertTrue(xem.data["chuyen_don_vi"]["da_tiep_nhan"])
            self.assertNotIn("ho_so_moi", str(xem.data["lich_su"]))
        self.assertLessEqual({self.v1, v2}, self.ids(self.nguoi_b))

    def test_chain_a_b_c(self):
        v2 = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)["id"]
        self.gui_ho_so(self.nguoi_b, v2)
        with self.captureOnCommitCallbacks(execute=True):
            self.ky_xong(v2)
        v3 = self.chuyen_va_nhan(self.nguoi_b, v2, self.ban_c, self.nguoi_c)
        self.assertEqual(v3["so_ban_chuyen"], 3)
        self.assertEqual(SigningRequest.objects.get(pk=v3["id"]).chuoi_goc_id, self.v1)
        self.gui_ho_so(self.nguoi_c, v3["id"])
        chuoi = {self.v1, v2, v3["id"]}
        self.assertEqual(self.ids(self.nguoi_c) & chuoi, chuoi)
        self.assertEqual(self.ids(self.nguoi_b) & chuoi, {self.v1, v2})
        self.assertEqual(self.ids(self.nguoi_a) & chuoi, {self.v1})
        self.assertEqual(self.ids(self.la) & chuoi, set())

    def test_v2_resubmission_keeps_chain(self):
        v2 = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)["id"]
        self.gui_ho_so(self.nguoi_b, v2)
        self.pk = v2
        self.assertEqual(self.hanh_dong(self.ky1, "tu-choi", ly_do_tu_choi="Cần chỉnh lại số liệu").status_code, 200)
        r = self.client_cua(self.nguoi_b).post(f"{BASE}/{v2}/trinh-lai/", {}, format="json",
                                               HTTP_IDEMPOTENCY_KEY="lai-v2")
        self.assertIn(r.status_code, (200, 201), r.data)
        moi = SigningRequest.objects.get(pk=r.data["id"])
        self.assertEqual((moi.so_ban_chuyen, moi.chuoi_goc_id), (2, self.v1))
        self.assertEqual(moi.chuyen_tu_id, SigningTransfer.objects.get().pk)

    def test_who_can_transfer_and_when(self):
        self.assertEqual(self.chuyen(self.nguoi_a, self.v1, self.ban_b).status_code, 403)
        self.assertEqual(self.chuyen(self.nguoi_c, self.v1, self.ban_b).status_code, 404)
        self.assertEqual(self.chuyen(self.tao, self.v1, self.ban_a).status_code, 400)
        dang_ky = self.ho_so_da_gui()["id"]
        self.assertEqual(self.chuyen(self.tao, dang_ky, self.ban_b).status_code, 409)
        self.assertEqual(self.chuyen(self.tao, self.v1, self.ban_b).status_code, 201)
        self.assertEqual(self.chuyen(self.tao, self.v1, self.ban_c).status_code, 409)

    def test_who_can_receive(self):
        self.assertEqual(self.tiep_nhan(self.tao, self.v1).status_code, 409)
        self.chuyen(self.tao, self.v1, self.ban_b)
        self.assertEqual(self.tiep_nhan(self.tao, self.v1).status_code, 403)
        self.assertEqual(self.tiep_nhan(self.nguoi_c, self.v1).status_code, 404)
        self.assertEqual(self.tiep_nhan(self.nguoi_b, self.v1).status_code, 201)
        self.assertEqual(self.tiep_nhan(self.nguoi_b, self.v1).status_code, 409)
        self.assertEqual(SigningRequest.objects.filter(chuyen_tu__isnull=False).count(), 1)

    def test_recall_before_receipt_hides_from_receiver(self):
        self.chuyen(self.tao, self.v1, self.ban_b)
        thu_hoi = lambda u: self.client_cua(u).delete(f"{BASE}/{self.v1}/chuyen-don-vi/")  # noqa: E731
        self.assertEqual(thu_hoi(self.nguoi_b).status_code, 403)
        r = thu_hoi(self.tao)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIsNone(r.data["chuyen_don_vi"])
        self.assertEqual(self.chi_tiet(self.nguoi_b, self.v1).status_code, 404)
        self.chuyen_va_nhan(self.tao, self.v1, self.ban_c, self.nguoi_c)
        self.assertEqual(thu_hoi(self.tao).status_code, 409)
        hanh_dong = set(SigningAuditLog.objects.filter(trinh_ky_id=self.v1).values_list("hanh_dong", flat=True))
        self.assertLessEqual({"CHUYEN_DON_VI", "THU_HOI_CHUYEN_DON_VI", "TIEP_NHAN_CHUYEN_DON_VI"}, hanh_dong)

    def test_cancelled_v2_can_be_received_again(self):
        v2 = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)["id"]
        self.pk = v2
        self.assertEqual(self.hanh_dong(self.nguoi_b, "huy", ly_do="Tiếp nhận nhầm quy trình").status_code, 200)
        self.assertEqual(self.tiep_nhan(self.nguoi_b, self.v1).status_code, 201)

    def test_registry_clerk_sees_only_completed_requests_of_other_units(self):
        """Văn thư ngoài đơn vị mở và chuyển sang văn bản đi được hồ sơ đã ký xong, không xem hồ sơ đang ký."""
        van_thu = self.nguoi_dung("van_thu", self.ban_c, "view_all_trinhky", "add_vanbandi", "view_vanbandi")
        SigningRequest.objects.filter(pk=self.v1).update(
            van_ban_id=None, document_type=None, trich_yeu_van_ban="Hồ sơ độc lập", so_hieu_van_ban="HS-1")
        dang_ky = self.ho_so_da_gui()["id"]
        self.assertEqual(self.chi_tiet(van_thu, self.v1).status_code, 200)
        self.assertEqual(self.chi_tiet(van_thu, dang_ky).status_code, 404)
        self.assertIn(self.v1, self.ids(van_thu))
        self.assertNotIn(dang_ky, self.ids(van_thu))
        self.assertFalse(any(self.chi_tiet(van_thu, self.v1).data["thao_tac"].values()))
        with tempfile.TemporaryDirectory() as goc, override_settings(DOCUMENT_STORAGE_ROOT=goc):
            r = self.goi(van_thu, self.v1, "chuyen-van-ban-di-du-thao", so_hieu="01/CV", trich_yeu="Hồ sơ độc lập")
        self.assertEqual(r.status_code, 201, r.data)

    def test_transferred_request_cannot_become_outgoing_document(self):
        SigningRequest.objects.filter(pk=self.v1).update(
            van_ban_id=None, document_type=None, trich_yeu_van_ban="Hồ sơ độc lập", so_hieu_van_ban="HS-1")
        self.assertEqual(self.chuyen(self.tao, self.v1, self.ban_b).status_code, 201)
        for duong_dan, body in (("chuyen-van-ban-di-du-thao", {"so_hieu": "01/CV", "trich_yeu": "x"}),
                                ("lien-ket-van-ban-di", {"van_ban_id": 10})):
            with self.subTest(duong_dan):
                r = self.goi(self.tao, self.v1, duong_dan, **body)
                self.assertEqual((r.status_code, r.data["code"]), (409, "ho_so_da_chuyen_don_vi"))
        # Thu hồi lượt chuyển thì chuyển sang văn bản đi lại được
        self.client_cua(self.tao).delete(f"{BASE}/{self.v1}/chuyen-don-vi/")
        with tempfile.TemporaryDirectory() as goc, override_settings(DOCUMENT_STORAGE_ROOT=goc):
            r = self.goi(self.tao, self.v1, "chuyen-van-ban-di-du-thao", so_hieu="01/CV", trich_yeu="x")
        self.assertEqual(r.status_code, 201, r.data)
