"""Tệp đính kèm trong trao đổi hồ sơ và phạm vi từ khóa tìm kiếm tất cả."""

import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from signing import enums
from signing.models import SigningComment, SigningCommentFile
from signing.services import process as process_service
from signing.services import trinh_ky as trinh_ky_service

from .helpers import cap_quyen, tao_chuc_vu, tao_don_vi
from .test_trinh_ky_phase7 import tep_pdf

User = get_user_model()
GOC = "/api/v1/signing/trinh-ky/"


def tep(ten="bao-gia.xlsx", noi_dung=b"du lieu"):
    return SimpleUploadedFile(ten, noi_dung)


class TraoDoiTepTimKiemTests(TestCase):
    def setUp(self):
        self.thu_muc = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.thu_muc, ignore_errors=True)
        cai_dat = override_settings(SIGNING_DOCUMENT_ROOT=self.thu_muc)
        cai_dat.enable()
        self.addCleanup(cai_dat.disable)

        self.don_vi = tao_don_vi("Ban Pháp chế")
        chuc_vu = tao_chuc_vu("Trưởng phòng")
        quan_tri = self._user("quan_tri", "Quản Trị", chuc_vu)
        cap_quyen(quan_tri, "manage_signing_process")
        self.nguoi_trinh = self._user("trinh", "Lê Thị Trình", chuc_vu)
        self.nguoi_ky = self._user("ky", "Phạm Đức Duyệt", chuc_vu)
        self.nguoi_ngoai = self._user("ngoai", "Người Ngoài", chuc_vu)
        self.nguoi_ngoai.don_vi = tao_don_vi("Ban khác")
        self.nguoi_ngoai.save(update_fields=["don_vi"])
        cap_quyen(self.nguoi_trinh, "view_trinhky", "add_trinhky", "send_trinhky")
        cap_quyen(self.nguoi_ky, "view_trinhky", "sign_trinhky")
        cap_quyen(self.nguoi_ngoai, "view_trinhky")
        quy_trinh = process_service.tao_quy_trinh(
            quan_tri, ma_quy_trinh="QT-TIM", ten_quy_trinh="Quy trình thử", pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[{"cap_ky": 1, "thu_tu": 1, "ten_cap_ky": "Cấp 1",
                     "nguoi_ky": [{"nguoi_ky": self.nguoi_ky, "thu_tu": 1}]}],
        )
        process_service.kich_hoat(quy_trinh, quan_tri)
        self.ho_so = trinh_ky_service.tao_nhap(
            self.nguoi_trinh, quy_trinh=quy_trinh, tep=tep_pdf(), trich_yeu_van_ban="Tờ trình", don_vi=self.don_vi,
            tai_lieu_tham_khao=[tep("Phụ lục số 9.docx")],
        )
        trinh_ky_service.gui(self.ho_so, self.nguoi_trinh, khoa_chong_trung="gui")
        self.url = f"{GOC}{self.ho_so.pk}/binh-luan/"

    def _user(self, username, ho_ten, chuc_vu):
        u = User.objects.create_user(username=username, password="x")
        u.ho_ten, u.don_vi, u.chuc_vu = ho_ten, self.don_vi, chuc_vu
        u.save(update_fields=["ho_ten", "don_vi", "chuc_vu"])
        return u

    def _client(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def test_gui_va_tai_tep(self):
        c = self._client(self.nguoi_trinh)
        r = c.post(self.url, {"noi_dung": "Xem giúp", "tep": [tep(), tep("a.pdf", b"pdf")]}, format="multipart")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual([t["ten_tep"] for t in r.json()["tep_dinh_kem"]], ["bao-gia.xlsx", "a.pdf"])
        self.assertEqual(c.post(self.url, {"tep": [tep()]}, format="multipart").status_code, 201)

        ds = self._client(self.nguoi_ky).get(self.url).json()
        self.assertEqual([len(b["tep_dinh_kem"]) for b in ds], [2, 1])
        url_tep = f"{self.url}tep/{ds[0]['tep_dinh_kem'][0]['id']}/"
        tai = self._client(self.nguoi_ky).get(url_tep)
        self.assertEqual((tai.status_code, tai.content), (200, b"du lieu"))
        self.assertEqual(tai["Content-Type"], "application/octet-stream")

    def test_nguoi_ngoai_khong_gui_khong_tai_duoc(self):
        r = self._client(self.nguoi_trinh).post(self.url, {"tep": [tep()]}, format="multipart")
        ngoai = self._client(self.nguoi_ngoai)
        self.assertEqual(ngoai.get(f"{self.url}tep/{r.json()['tep_dinh_kem'][0]['id']}/").status_code, 404)
        self.assertEqual(ngoai.post(self.url, {"tep": [tep()]}, format="multipart").status_code, 404)

    def test_tu_choi_tin_rong_qua_so_tep_va_tep_cam(self):
        c = self._client(self.nguoi_trinh)
        for du_lieu, ma in (
            ({"noi_dung": "  "}, "thieu_noi_dung"),
            ({"tep": [tep() for _ in range(6)]}, "qua_so_luong_tep"),
            ({"noi_dung": "x", "tep": [tep(), tep("a.exe")]}, "dinh_dang_tep_khong_ho_tro"),
        ):
            with self.subTest(ma):
                r = c.post(self.url, du_lieu, format="multipart")
                self.assertEqual((r.status_code, r.json()["code"]), (400, ma))
        self.assertFalse(SigningComment.objects.exists())
        self.assertFalse(SigningCommentFile.objects.exists())

    def test_tim_tat_ca_theo_nguoi_don_vi_va_tep_trong_pham_vi_duoc_xem(self):
        for q in ("le thi trinh", "Phạm Đức", "phap che", "phu luc so 9", f"#{self.ho_so.pk}"):
            with self.subTest(q):
                r = self._client(self.nguoi_ky).get(GOC, {"hop": "tat_ca", "q": q})
                self.assertEqual([h["id"] for h in r.json()["results"]], [self.ho_so.pk])
                self.assertEqual(self._client(self.nguoi_ngoai).get(GOC, {"hop": "tat_ca", "q": q}).json()["count"], 0)
        r = self._client(self.nguoi_ky).get(GOC, {"hop": "tat_ca", "q": "không khớp gì"})
        self.assertEqual(r.json()["count"], 0)
