"""Đơn vị phòng ban phối hợp và chuyển hồ sơ giữa các đơn vị phòng ban (#901)."""

import io
import tempfile

from django.contrib.auth import get_user_model
from django.test import override_settings
from pypdf import PdfReader

from signing.models import (
    SigningAttempt, SigningAuditLog, SigningChangeThread, SigningComment, SigningCommentFile, SigningNotification, SigningReferenceFile, SigningRequest, SigningTransfer,
)
from signing.services import thong_bao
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

    def ky_xong(self, pk=None, **ky_them):
        """Ba người ký hết hồ sơ `pk`; chạy cả bước sinh tệp hoàn tất sau commit."""
        self.pk = pk or self.pk
        ma_bam = luot_hien_hanh(SigningRequest.objects.get(pk=self.pk)).ma_bam_tai_lieu
        for nguoi in (self.ky1, self.ky2, self.ky3):
            r = self.ky(nguoi, f"ky-{self.pk}-{nguoi.pk}", hash_tai_lieu=ma_bam, **ky_them)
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

    def test_versions_show_root_number(self):
        goc = SigningRequest.objects.get(pk=self.v1)
        d = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)
        v2 = SigningRequest.objects.get(pk=d["id"])
        self.assertNotEqual(v2.pk, goc.pk)
        self.assertEqual((d["so_ho_so"], d["so_ban_chuyen"], v2.nhan_so_ho_so), (self.v1, 2, f"#{self.v1} v2"))
        self.assertEqual([x["so_ho_so"] for x in d["chuoi_phien_ban"]], [self.v1, self.v1])
        self.assertTrue(v2.so_hieu_van_ban.endswith(f"-{self.v1:06d}"), v2.so_hieu_van_ban)

        def tim(user, q):
            r = self.client_cua(user).get(f"{BASE}/", {"hop": "tat_ca", "q": q})
            return {x["id"] for x in r.data["results"]}

        # Tìm theo số hiển thị; số khóa riêng của v2 không còn là số hồ sơ, quyền xem giữ nguyên
        for q in (f"#{self.v1}", v2.so_hieu_van_ban):
            self.assertIn(v2.pk, tim(self.nguoi_b, q))
            self.assertNotIn(v2.pk, tim(self.nguoi_a, q))
        self.assertNotIn(v2.pk, tim(self.nguoi_b, f"#{v2.pk}"))

        self.gui_ho_so(self.nguoi_b, v2.pk)
        self.pk = v2.pk
        self.assertEqual(self.hanh_dong(self.ky1, "tu-choi", ly_do_tu_choi="Cần chỉnh lại số liệu").status_code, 200)
        r = self.client_cua(self.nguoi_b).post(f"{BASE}/{v2.pk}/trinh-lai/", {}, format="json",
                                               HTTP_IDEMPOTENCY_KEY="lai-so")
        moi = SigningRequest.objects.get(pk=r.data["id"])
        self.assertEqual((moi.nhan_so_ho_so, moi.so_hieu_van_ban), (f"#{self.v1} v2", v2.so_hieu_van_ban))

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

    def test_receiver_sees_document_but_not_internal_discussion(self):
        """Đơn vị nhận xem nội dung văn bản của đơn vị chuyển, không xem trao đổi, tệp, yêu cầu sửa, ghi chú ký, thông báo."""
        bi_mat = "ý kiến nội bộ phòng A"
        cap_quyen(self.nguoi_b, "view_all_trinhky")
        bl = SigningComment.objects.create(trinh_ky_id=self.v1, nguoi_gui=self.tao, noi_dung=bi_mat)
        tep = SigningCommentFile.objects.create(binh_luan=bl, ten_tep="noi-bo.pdf", vi_tri_luu_tep="x/noi-bo.pdf",
                                                loai_noi_dung="application/pdf", kich_thuoc=1, ma_bam="0" * 64)
        luot = luot_hien_hanh(SigningRequest.objects.get(pk=self.v1))
        SigningChangeThread.objects.create(luot_trinh=luot, nguoi_yeu_cau=self.ky1, tieu_de=bi_mat, ly_do=bi_mat,
                                           trang_thai="DA_GIAI_QUYET")
        SigningAttempt.objects.filter(pk=luot.pk).update(ly_do=bi_mat)
        SigningAuditLog.objects.create(trinh_ky_id=self.v1, luot_trinh=luot, nguoi_thuc_hien=self.ky1, hanh_dong="YEU_CAU_SUA",
                                       loai_doi_tuong="signing_request", ma_doi_tuong=self.v1, chi_tiet=bi_mat)
        SigningAuditLog.objects.create(trinh_ky_id=self.v1, luot_trinh=luot, nguoi_thuc_hien=self.tao, hanh_dong="GIAI_QUYET_YEU_CAU_SUA",
                                       loai_doi_tuong="signing_request", ma_doi_tuong=self.v1, chi_tiet=bi_mat)
        self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)
        thong_bao.binh_luan(bl, [self.nguoi_b, self.nguoi_a])
        goc = f"{BASE}/{self.v1}/"

        c = self.client_cua(self.nguoi_b)
        xem = c.get(goc)
        self.assertEqual((xem.status_code, xem.data["xem_trao_doi"], xem.data["so_binh_luan"]), (200, False, 0))
        self.assertNotIn(bi_mat, str(xem.data))
        self.assertEqual(c.get(f"{goc}tep/").status_code, 200)
        self.assertEqual(c.get(f"{goc}binh-luan/").status_code, 403)
        self.assertEqual(c.post(f"{goc}binh-luan/", {"noi_dung": "x"}).status_code, 403)
        self.assertEqual(c.get(f"{goc}binh-luan/tep/{tep.pk}/").status_code, 403)
        self.assertNotIn("ghi_chu_ky", str(c.get(f"{goc}bang-chung/").data["noi_dung_chuan_hoa"]))
        dong = next(x for x in c.get(f"{BASE}/", {"hop": "tat_ca"}).data["results"] if x["id"] == self.v1)
        self.assertEqual((dong["xem_trao_doi"], dong["so_binh_luan"]), (False, 0))
        self.assertFalse(thong_bao.cua_toi(self.nguoi_b, loai=("BINH_LUAN",)).exists())

        c = self.client_cua(self.nguoi_a)
        xem = c.get(goc)
        self.assertEqual((xem.data["xem_trao_doi"], xem.data["so_binh_luan"]), (True, 1))
        self.assertIn(bi_mat, str(xem.data))
        self.assertEqual(len(c.get(f"{goc}binh-luan/").data), 1)
        self.assertIn("ghi_chu_ky", str(c.get(f"{goc}bang-chung/").data["noi_dung_chuan_hoa"]))
        self.assertTrue(thong_bao.cua_toi(self.nguoi_a, loai=("BINH_LUAN",)).exists())

    def test_receiving_unit_gets_signed_file_without_sender_sign_notes(self):
        bi_mat = "Ghi chu noi bo cua phong A"
        v1 = self.ho_so_da_gui()["id"]
        SigningRequest.objects.filter(pk=v1).update(don_vi=self.ban_a)
        with self.captureOnCommitCallbacks(execute=True):
            self.ky_xong(v1, ghi_chu_ky=bi_mat)
        v2 = self.chuyen_va_nhan(self.tao, v1, self.ban_b, self.nguoi_b)["id"]

        def noi_dung_tep(user, duong_dan):
            r = self.client_cua(user).get(f"{BASE}/{duong_dan}")
            self.assertEqual(r.status_code, 200, duong_dan)
            pdf = PdfReader(io.BytesIO(r.content))
            chu = " ".join(p.extract_text() for p in pdf.pages)
            return chu + "".join(d.decode() for ds in pdf.attachments.values() for d in ds)

        for duong_dan in ("tep/", "tep/?da_ky=1", "tep-da-ky/", "tep-hoan-tat/"):
            self.assertNotIn(bi_mat, noi_dung_tep(self.nguoi_b, f"{v1}/{duong_dan}"), duong_dan)
            self.assertIn(bi_mat, noi_dung_tep(self.tao, f"{v1}/{duong_dan}"), duong_dan)
        self.assertNotIn(bi_mat, noi_dung_tep(self.nguoi_b, f"{v2}/tep/"))

    def test_receiving_unit_returns_transfer_and_sender_can_send_again(self):
        pk = self.v1
        self.assertEqual(self.chuyen(self.tao, pk, self.ban_b).status_code, 201)
        self.assertTrue(self.chi_tiet(self.nguoi_b, pk).data["thao_tac"]["tra_lai_chuyen"])
        self.assertEqual(self.goi(self.nguoi_b, pk, "tra-lai-chuyen", ly_do="  ").status_code, 400)
        self.assertEqual(self.goi(self.tao, pk, "tra-lai-chuyen", ly_do="x").status_code, 403)
        r = self.goi(self.nguoi_b, pk, "tra-lai-chuyen", ly_do="Không thuộc nhiệm vụ của phòng")
        self.assertEqual(r.status_code, 204, getattr(r, "data", None))
        self.assertEqual(self.chi_tiet(self.nguoi_b, pk).status_code, 404)
        self.assertIsNone(self.chi_tiet(self.tao, pk).data["chuyen_don_vi"])
        nhat_ky = SigningAuditLog.objects.get(trinh_ky_id=pk, hanh_dong="TRA_LAI_CHUYEN_DON_VI")
        self.assertIn("Không thuộc nhiệm vụ của phòng", nhat_ky.chi_tiet)
        self.assertTrue(SigningNotification.objects.filter(
            trinh_ky_id=pk, nguoi_nhan=self.tao, loai_thong_bao="TRA_LAI_CHUYEN_DON_VI").exists())
        self.assertEqual(self.chuyen(self.tao, pk, self.ban_c).status_code, 201)

    def test_return_needs_next_version_cancelled_first(self):
        cap_quyen(self.nguoi_b, "cancel_trinhky")
        pk = self.v1
        self.assertEqual(self.chuyen(self.tao, pk, self.ban_b).status_code, 201)
        v2 = self.tiep_nhan(self.nguoi_b, pk).data["id"]
        self.assertFalse(self.chi_tiet(self.nguoi_b, pk).data["thao_tac"]["tra_lai_chuyen"])
        self.assertEqual(self.goi(self.nguoi_b, pk, "tra-lai-chuyen", ly_do="x").status_code, 409)
        r = self.client_cua(self.nguoi_b).post(
            f"{BASE}/{v2}/huy/", {"ly_do": "nhận nhầm"}, format="json", HTTP_IDEMPOTENCY_KEY="huy-v2")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.goi(self.nguoi_b, pk, "tra-lai-chuyen", ly_do="x").status_code, 204)

    def test_sender_registry_clerk_does_not_see_completed_next_version(self):
        van_thu = {ban: self.nguoi_dung(f"van_thu_{i}", ban, "view_all_trinhky")
                   for i, ban in enumerate((self.ban_a, self.ban_b, self.ban_c))}
        v2 = self.chuyen_va_nhan(self.tao, self.v1, self.ban_b, self.nguoi_b)["id"]
        self.gui_ho_so(self.nguoi_b, v2)
        with self.captureOnCommitCallbacks(execute=True):
            self.ky_xong(v2)
        chuoi = {self.v1, v2}
        self.assertEqual(self.chi_tiet(van_thu[self.ban_a], v2).status_code, 404)
        self.assertEqual({b: self.ids(u) & chuoi for b, u in van_thu.items()},
                         {self.ban_a: {self.v1}, self.ban_b: chuoi, self.ban_c: chuoi})

    # ── Chuyển khi chưa ký xong ─────────────────────────────────────────────

    def ho_so_nhap(self, trich_yeu="Hồ sơ chưa ký"):
        r = self.c.post(f"{BASE}/", {"trich_yeu_van_ban": trich_yeu, "quy_trinh": self.process.pk, "tep": tep_pdf(),
                                     "don_vi": self.ban_a.pk}, format="multipart")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def test_unsigned_draft_can_be_transferred_and_received(self):
        nhap = self.ho_so_nhap()
        self.assertTrue(self.chi_tiet(self.tao, nhap).data["thao_tac"]["chuyen_don_vi"])
        self.assertEqual(self.chi_tiet(self.nguoi_b, nhap).status_code, 404)
        self.assertEqual(self.chuyen(self.tao, nhap, self.ban_b).status_code, 201)
        self.assertEqual(self.chi_tiet(self.nguoi_b, nhap).status_code, 200)
        self.assertIn(nhap, self.ids(self.nguoi_b))
        self.assertEqual(self.chi_tiet(self.nguoi_c, nhap).status_code, 404)
        r = self.tiep_nhan(self.nguoi_b, nhap)
        self.assertEqual(r.status_code, 201, r.data)
        goc, v2 = SigningRequest.objects.get(pk=nhap), SigningRequest.objects.get(pk=r.data["id"])
        self.assertEqual((v2.vi_tri_luu_tep, v2.ma_bam_tai_lieu, v2.so_ban_chuyen), (goc.vi_tri_luu_tep, goc.ma_bam_tai_lieu, 2))
        self.assertEqual(r.data["ho_so_cu"]["id"], nhap)
        self.assertEqual(self.chi_tiet(self.tao, v2.pk).status_code, 404)

    def test_recalled_draft_is_hidden_again(self):
        nhap = self.ho_so_nhap()
        self.chuyen(self.tao, nhap, self.ban_b)
        self.client_cua(self.tao).delete(f"{BASE}/{nhap}/chuyen-don-vi/")
        self.assertEqual(self.chi_tiet(self.nguoi_b, nhap).status_code, 404)
        self.assertNotIn(nhap, self.ids(self.nguoi_b))

    def test_pending_request_can_be_transferred_and_keeps_signing(self):
        dang_ky = self.ho_so_da_gui()["id"]
        self.assertEqual(self.chuyen(self.tao, dang_ky, self.ban_b).status_code, 201)
        self.assertEqual(SigningRequest.objects.get(pk=dang_ky).trang_thai, "CHO_KY")
        r = self.tiep_nhan(self.nguoi_b, dang_ky)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(SigningRequest.objects.get(pk=r.data["id"]).vi_tri_luu_tep,
                         SigningRequest.objects.get(pk=dang_ky).vi_tri_luu_tep)

    def test_cancelled_request_cannot_be_transferred_or_received(self):
        nhap = self.ho_so_nhap()
        self.chuyen(self.tao, nhap, self.ban_b)
        SigningRequest.objects.filter(pk=nhap).update(trang_thai="HUY")
        self.assertFalse(self.chi_tiet(self.nguoi_b, nhap).data["thao_tac"]["tiep_nhan"])
        self.assertEqual(self.tiep_nhan(self.nguoi_b, nhap).status_code, 409)
        for trang_thai in ("HUY", "TU_CHOI"):
            pk = self.ho_so_nhap(trang_thai)
            SigningRequest.objects.filter(pk=pk).update(trang_thai=trang_thai)
            self.assertEqual(self.chuyen(self.tao, pk, self.ban_b).status_code, 409)

    # ── Tạo hồ sơ mới dựa trên hồ sơ cũ ─────────────────────────────────────

    def tao_tu(self, user, cu, don_vi, **kw):
        return self.client_cua(user).post(f"{BASE}/", {
            "trich_yeu_van_ban": "Hồ sơ kế thừa", "quy_trinh": self.process.pk, "don_vi": don_vi.pk, "tao_tu": cu,
            **kw}, format="multipart")

    def test_create_from_signed_request_copies_documents_and_links_back(self):
        SigningReferenceFile.objects.create(trinh_ky_id=self.v1, ten_tep="kem.pdf", vi_tri_luu_tep="x/kem.pdf",
                                            loai_noi_dung="application/pdf", kich_thuoc=1, ma_bam="0" * 64,
                                            nguoi_tai_len=self.tao)
        r = self.tao_tu(self.tao, self.v1, self.ban_a)
        self.assertEqual(r.status_code, 201, r.data)
        moi = SigningRequest.objects.get(pk=r.data["id"])
        luot = luot_hien_hanh(SigningRequest.objects.get(pk=self.v1))
        self.assertEqual((moi.tao_tu_id, moi.chuyen_tu_id, moi.so_ban_chuyen, moi.trang_thai), (self.v1, None, 1, "NHAP"))
        self.assertEqual((moi.vi_tri_luu_tep, moi.ma_bam_tai_lieu), (luot.vi_tri_tep_hoan_tat, luot.ma_bam_tep_hoan_tat))
        self.assertEqual([t["ten_tep"] for t in r.data["tai_lieu_tham_khao"]], ["kem.pdf"])
        self.assertEqual(r.data["ho_so_cu"], {"id": self.v1, "so_ho_so": self.v1, "so_ban_chuyen": 1})

    def test_create_from_request_requires_view_access(self):
        r = self.tao_tu(self.nguoi_b, self.v1, self.ban_b)
        self.assertEqual(r.status_code, 404, r.data)
        self.chuyen(self.tao, self.v1, self.ban_b)
        r = self.tao_tu(self.nguoi_b, self.v1, self.ban_b)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["ho_so_cu"]["id"], self.v1)
        # Liên kết không mở quyền xem hồ sơ cũ: thu hồi lượt chuyển khác phiên bản thì ẩn liên kết
        moi = r.data["id"]
        self.client_cua(self.tao).delete(f"{BASE}/{self.v1}/chuyen-don-vi/")
        self.assertIsNone(self.chi_tiet(self.nguoi_b, moi).data["ho_so_cu"])

    def test_create_from_request_accepts_replacement_file(self):
        r = self.tao_tu(self.tao, self.v1, self.ban_a, tep=tep_pdf())
        self.assertEqual(r.status_code, 201, r.data)
        moi = SigningRequest.objects.get(pk=r.data["id"])
        self.assertNotEqual(moi.vi_tri_luu_tep, luot_hien_hanh(SigningRequest.objects.get(pk=self.v1)).vi_tri_tep_hoan_tat)
