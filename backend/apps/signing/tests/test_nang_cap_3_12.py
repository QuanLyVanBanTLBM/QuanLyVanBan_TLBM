"""
Kiểm thử tích hợp cho các hạng mục nâng cấp Mục 3 → Mục 12 của phân hệ Trình ký (Nhóm 5).
"""

import hashlib
import os
import shutil
import tempfile
from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError
from django.test import TestCase, override_settings
from django.utils import timezone
from documents.models import VanBanDi, VanBanDiAttachment
from organizations.models import DonVi, KhoiKhuVuc
from rest_framework.test import APIClient

from signing import enums
from signing.errors import SigningError
from signing.models import SigningAuditLog, SigningRequest, SigningRequestStepSigner
from signing.services.trinh_ky import luot_hien_hanh
from signing.services import bang_chung as bang_chung_service
from signing.services import hanh_dong_ky as hanh_dong_service
from signing.services import lich_lam_viec
from signing.services import pin as pin_service
from signing.services import process as process_service
from signing.services import trinh_ky as trinh_ky_service
from signing.services import yeu_cau_sua as yeu_cau_sua_service

from .helpers import cap_quyen, dat_anh_chu_ky, tao_chuc_vu, tao_don_vi
from .test_trinh_ky_phase7 import PDF, tep_pdf

User = get_user_model()
HASH = hashlib.sha256(PDF).hexdigest()
PIN_MAU = "482739"


@override_settings(SIGNING_PIN_SECRET="pin-test-secret-nang-cap")
class NangCap3Den12Tests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.thu_muc = tempfile.mkdtemp()
        cls.thu_muc_vb = tempfile.mkdtemp()
        cls._cai_dat = override_settings(
            SIGNING_DOCUMENT_ROOT=cls.thu_muc,
            DOCUMENT_STORAGE_ROOT=cls.thu_muc_vb,
        )
        cls._cai_dat.enable()

    @classmethod
    def tearDownClass(cls):
        cls._cai_dat.disable()
        shutil.rmtree(cls.thu_muc, ignore_errors=True)
        shutil.rmtree(cls.thu_muc_vb, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.ban_cntt = tao_don_vi("Ban CNTT")
        self.ban_nhan_su = tao_don_vi("Ban Nhân sự")
        self.cv_truong_phong = tao_chuc_vu("Trưởng phòng")
        self.cv_giam_doc = tao_chuc_vu("Giám đốc")

        self.nhom_bgd = Group.objects.create(name="Nhóm Ban Giám đốc Test")

        self.quan_tri = self._tao_user("quan_tri_nc", self.ban_cntt, self.cv_giam_doc)
        cap_quyen(
            self.quan_tri,
            "view_trinhky",
            "add_trinhky",
            "send_trinhky",
            "sign_trinhky",
            "manage_signing_process",
        )

        self.nguoi_trinh = self._tao_user("chuyen_vien_nc", self.ban_cntt, self.cv_truong_phong)
        cap_quyen(self.nguoi_trinh, "view_trinhky", "add_trinhky", "send_trinhky")

        self.ky_nhom_1 = self._tao_user("bgd_1", self.ban_cntt, self.cv_giam_doc)
        self.ky_nhom_2 = self._tao_user("bgd_2", self.ban_nhan_su, self.cv_giam_doc)
        for u in (self.ky_nhom_1, self.ky_nhom_2):
            u.groups.add(self.nhom_bgd)
            cap_quyen(u, "view_trinhky", "sign_trinhky")
            pin_service.dat_pin(u, PIN_MAU)
            dat_anh_chu_ky(u)

    def _tao_user(self, username, don_vi, chuc_vu):
        u = User.objects.create_user(username=username, password="x")
        fields = {f.name for f in User._meta.get_fields()}
        cap_nhat = []
        if "don_vi" in fields:
            u.don_vi = don_vi
            cap_nhat.append("don_vi")
        if "chuc_vu" in fields:
            u.chuc_vu = chuc_vu
            cap_nhat.append("chuc_vu")
        if "ho_ten" in fields:
            u.ho_ten = f"Họ tên {username}"
            cap_nhat.append("ho_ten")
        if cap_nhat:
            u.save(update_fields=cap_nhat)
        return u

    def _client(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def test_muc_3_nhom_quyen_khong_chon_nguoi_cu_the_ai_cung_duoc_ky(self):
        """Mục 3: Cấu hình theo nhóm quyền không chọn người cụ thể → mọi người thuộc nhóm đều được ký; 1 người ký là hoàn tất."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-NHOM-QUYEN",
            ten_quy_trinh="Duyệt theo nhóm quyền",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            so_ngay_xu_ly=5,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Ban Giám đốc",
                    "nguoi_ky": [
                        {
                            "nhom_quyen_id": self.nhom_bgd.pk,
                            "pham_vi_chuc_vu": enums.PhamViChucVu.TOAN_CO_QUAN,
                            "thu_tu": 1,
                        }
                    ],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)

        # API nhóm quyền và cán bộ theo nhóm quyền
        c_qt = self._client(self.quan_tri)
        res_nq = c_qt.get("/api/v1/signing/nhom-quyen/")
        self.assertEqual(res_nq.status_code, 200)
        self.assertTrue(any(g["id"] == self.nhom_bgd.pk for g in res_nq.json()))

        res_cb = c_qt.get(f"/api/v1/signing/can-bo-theo-nhom-quyen/?nhom_quyen={self.nhom_bgd.pk}")
        self.assertEqual(res_cb.status_code, 200)
        self.assertEqual(res_cb.json()["count"], 2)

        # Tạo hồ sơ (Mục 7: hạn tự tính 5 ngày làm việc từ lúc tạo; Mục 8: lưu Ban)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Tờ trình thử nhóm quyền",
            don_vi=self.ban_cntt,
        )
        self.assertEqual(yeu_cau.don_vi_id, self.ban_cntt.pk)
        self.assertIsNotNone(yeu_cau.han_chot)
        self.assertEqual(yeu_cau.han_chot, lich_lam_viec.cong_ngay(yeu_cau.created_at, 5))

        # Gửi không truyền chon_nguoi_ky -> cả 2 thành viên nhóm quyền đều có dòng CHO_KY với la_nhom_dai_dien=True
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-m3")
        ds_nguoi_ky = list(
            SigningRequestStepSigner.objects.filter(buoc_ky__luot_trinh__trinh_ky=yeu_cau)
        )
        self.assertEqual(len(ds_nguoi_ky), 2)
        self.assertTrue(all(n.la_nhom_dai_dien for n in ds_nguoi_ky))

        # Một người trong nhóm ký -> đồng nhóm chưa ký được rút, hồ sơ HOAN_THANH và bằng chứng hợp lệ
        hanh_dong_service.ky(
            yeu_cau,
            self.ky_nhom_2,
            hash_tai_lieu=HASH,
            pin=PIN_MAU,
            khoa_chong_trung="ky-m3",
        )
        yeu_cau.refresh_from_db()
        self.assertEqual(yeu_cau.trang_thai, enums.TrangThaiYeuCau.HOAN_THANH)
        con_lai = list(SigningRequestStepSigner.objects.filter(buoc_ky__luot_trinh__trinh_ky=yeu_cau))
        self.assertEqual(len(con_lai), 1)
        self.assertEqual(con_lai[0].nguoi_ky_id, self.ky_nhom_2.pk)
        manifest = bang_chung_service.bang_chung_cua(trinh_ky_service.luot_hien_hanh(yeu_cau))
        self.assertIsNotNone(manifest)
        xac_minh = bang_chung_service.xac_minh(manifest)
        self.assertTrue(xac_minh["hop_le"])

    def test_muc_3_chuc_vu_trong_mot_ban_chi_can_mot_nguoi_ky(self):
        """Mục 3: Chọn tất cả theo chức vụ trong một Ban → chỉ người của Ban đó được ký, một người ký là đủ."""
        bgd_3 = self._tao_user("bgd_3", self.ban_nhan_su, self.cv_giam_doc)
        cap_quyen(bgd_3, "view_trinhky", "sign_trinhky")
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-CHUC-VU-BAN",
            ten_quy_trinh="Duyệt theo chức vụ trong Ban",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "don_vi_id": self.ban_nhan_su.pk,
                    "nguoi_ky": [
                        {
                            "chuc_vu_id": self.cv_giam_doc.pk,
                            "pham_vi_chuc_vu": enums.PhamViChucVu.DON_VI_CO_DINH,
                            "thu_tu": 1,
                        }
                    ],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh, quy_trinh=qt, tep=tep_pdf(), trich_yeu_van_ban="Tờ trình", don_vi=self.ban_cntt,
        )
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-cv-ban")
        duoc_ky = set(
            SigningRequestStepSigner.objects.filter(buoc_ky__luot_trinh__trinh_ky=yeu_cau)
            .values_list("nguoi_ky_id", flat=True)
        )
        self.assertEqual(duoc_ky, {self.ky_nhom_2.pk, bgd_3.pk})
        hanh_dong_service.ky(
            yeu_cau, self.ky_nhom_2, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky-cv-ban",
        )
        yeu_cau.refresh_from_db()
        self.assertEqual(yeu_cau.trang_thai, enums.TrangThaiYeuCau.HOAN_THANH)

    def test_muc_3_tra_lai_de_sua_thi_ca_nhom_van_ky_lai_duoc(self):
        """Cấp "chọn tất cả" đã ký xong rồi bị cấp sau trả sửa: lượt mới mọi người trong nhóm lại ký được."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri, ma_quy_trinh="QT-TRA-SUA-NHOM", ten_quy_trinh="Nhóm rồi đích danh",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {"cap_ky": 1, "thu_tu": 1, "ten_cap_ky": "Nhóm BGĐ",
                 "nguoi_ky": [{"nhom_quyen_id": self.nhom_bgd.pk, "thu_tu": 1}]},
                {"cap_ky": 2, "thu_tu": 2, "ten_cap_ky": "Quản trị",
                 "nguoi_ky": [{"nguoi_ky": self.quan_tri, "thu_tu": 1}]},
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        pin_service.dat_pin(self.quan_tri, PIN_MAU)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh, quy_trinh=qt, tep=tep_pdf(), trich_yeu_van_ban="Tờ trình", don_vi=self.ban_cntt)
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-nhom-sua")
        hanh_dong_service.ky(yeu_cau, self.ky_nhom_1, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky-1")
        yeu_cau_sua_service.yeu_cau_sua(
            yeu_cau, self.quan_tri, tieu_de="Sửa", ly_do="Sai số", khoa_chong_trung="tra-1")
        yeu_cau_sua_service.giai_quyet(
            yeu_cau, self.nguoi_trinh, tep=tep_pdf(), noi_dung_sua="Đã sửa số", khoa_chong_trung="giai-quyet-1")
        luot = luot_hien_hanh(yeu_cau)
        cap1 = luot.cap_ky_set.get(thu_tu=1)
        self.assertEqual(set(cap1.nguoi_ky_set.values_list("nguoi_ky_id", flat=True)),
                         {self.ky_nhom_1.pk, self.ky_nhom_2.pk})
        hanh_dong_service.ky(
            yeu_cau, self.ky_nhom_2, hash_tai_lieu=luot.ma_bam_tai_lieu, pin=PIN_MAU, khoa_chong_trung="ky-2")
        cap1.refresh_from_db()
        self.assertEqual(cap1.trang_thai, enums.TrangThaiCapKy.HOAN_THANH)

    def test_muc_4_ho_so_qua_han_van_gui_va_ky_duoc(self):
        """Mục 4: Hồ sơ đã quá hạn chót vẫn gửi và ký duyệt bình thường, ghi nhận ky_tre_han=True."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-QUA-HAN",
            ten_quy_trinh="Quy trình quá hạn",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            so_ngay_xu_ly=1,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ trễ hạn",
            don_vi=self.ban_cntt,
        )
        # Đưa hạn chót về quá khứ 2 ngày trước khi gửi
        SigningRequest.objects.filter(pk=yeu_cau.pk).update(han_chot=timezone.now() - timedelta(days=2))
        yeu_cau.refresh_from_db()

        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-quahan")
        hanh_dong_service.ky(
            yeu_cau,
            self.ky_nhom_1,
            hash_tai_lieu=HASH,
            pin=PIN_MAU,
            khoa_chong_trung="ky-quahan",
        )
        yeu_cau.refresh_from_db()
        self.assertEqual(yeu_cau.trang_thai, enums.TrangThaiYeuCau.HOAN_THANH)
        dong_ky = SigningRequestStepSigner.objects.get(buoc_ky__luot_trinh__trinh_ky=yeu_cau)
        self.assertTrue(dong_ky.chu_ky_hien_hanh.ky_tre_han)
        self.assertGreater(dong_ky.chu_ky_hien_hanh.so_giay_tre, 0)

    def test_muc_5_ngung_va_tiep_tuc_quy_trinh(self):
        """Mục 5: Quy trình sau khi Ngừng vẫn nằm trong danh sách và bấm Tiếp tục thì hoạt động trở lại."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-TIEP-TUC",
            ten_quy_trinh="Quy trình ngừng rồi tiếp tục",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        c = self._client(self.quan_tri)
        self.assertEqual(c.post(f"/api/v1/signing/quy-trinh/{qt.pk}/kich-hoat/").status_code, 200)
        self.assertEqual(c.post(f"/api/v1/signing/quy-trinh/{qt.pk}/ngung/").status_code, 200)

        ds = c.get("/api/v1/signing/quy-trinh/").json()
        muc = next(x for x in ds if x["id"] == qt.pk)
        self.assertEqual(muc["trang_thai"], "NGUNG")

        res_tt = c.post(f"/api/v1/signing/quy-trinh/{qt.pk}/tiep-tuc/")
        self.assertEqual(res_tt.status_code, 200)
        self.assertEqual(res_tt.json()["trang_thai"], "HOAT_DONG")

    def test_muc_8_9_10_11_12_luong_day_du(self):
        """Mục 8 (Ban), Mục 9 (Chat), Mục 10 (Tài liệu tham khảo), Mục 11 (Chuyển VB đi dự thảo), Mục 12 (Thống kê Ban)."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-FULL",
            ten_quy_trinh="Quy trình toàn trình",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            so_ngay_xu_ly=3,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        c_trinh = self._client(self.nguoi_trinh)

        # Mục 8: gửi don_vi rỗng hoặc bỏ hẳn khóa don_vi đều phải bị chặn 400
        res_thieu_ban = c_trinh.post(
            "/api/v1/signing/trinh-ky/",
            {
                "trich_yeu_van_ban": "Thiếu Ban",
                "quy_trinh": qt.pk,
                "don_vi": "",
                "tep": tep_pdf(),
            },
            format="multipart",
        )
        self.assertEqual(res_thieu_ban.status_code, 400)
        self.assertIn("don_vi", res_thieu_ban.json().get("fields", {}))

        res_khong_gui_ban = c_trinh.post(
            "/api/v1/signing/trinh-ky/",
            {
                "trich_yeu_van_ban": "Không gửi khóa Ban",
                "quy_trinh": qt.pk,
                "tep": tep_pdf(),
            },
            format="multipart",
        )
        self.assertEqual(res_khong_gui_ban.status_code, 400)
        self.assertIn("don_vi", res_khong_gui_ban.json().get("fields", {}))

        # Tạo hồ sơ kèm Ban (Mục 8) và tài liệu tham khảo (Mục 10)
        tk_1 = SimpleUploadedFile("bao-gia.txt", b"Bang bao gia chi tiet", content_type="text/plain")
        res_tao = c_trinh.post(
            "/api/v1/signing/trinh-ky/",
            {
                "trich_yeu_van_ban": "Đề xuất mua máy chủ",
                "quy_trinh": qt.pk,
                "don_vi": self.ban_nhan_su.pk,
                "tep": tep_pdf(),
                "tai_lieu_tham_khao": [tk_1],
            },
            format="multipart",
        )
        self.assertEqual(res_tao.status_code, 201)
        ho_so_id = res_tao.json()["id"]
        self.assertEqual(res_tao.json()["ten_don_vi"], self.ban_nhan_su.ten)
        self.assertEqual(len(res_tao.json()["tai_lieu_tham_khao"]), 1)
        tep_tk_id = res_tao.json()["tai_lieu_tham_khao"][0]["id"]

        # Tải xuống tài liệu tham khảo (Mục 10)
        res_tai_tk = c_trinh.get(f"/api/v1/signing/trinh-ky/{ho_so_id}/tham-khao/{tep_tk_id}/")
        self.assertEqual(res_tai_tk.status_code, 200)
        self.assertEqual(res_tai_tk.content, b"Bang bao gia chi tiet")

        # Mục 9: Chat trong hồ sơ dùng chung API cho chi tiết và danh sách
        res_chat = c_trinh.post(
            f"/api/v1/signing/trinh-ky/{ho_so_id}/binh-luan/",
            {"noi_dung": "Đã đính kèm bảng báo giá tham khảo"},
            format="json",
        )
        self.assertEqual(res_chat.status_code, 201)
        ds_chat = c_trinh.get(f"/api/v1/signing/trinh-ky/{ho_so_id}/binh-luan/").json()
        self.assertEqual(len(ds_chat), 1)
        self.assertEqual(ds_chat[0]["noi_dung"], "Đã đính kèm bảng báo giá tham khảo")

        ds_ho_so = c_trinh.get("/api/v1/signing/trinh-ky/?hop=toi_gui").json()["results"]
        self.assertEqual(ds_ho_so[0]["so_binh_luan"], 1)

        # Gửi và ký hoàn tất hồ sơ
        yeu_cau = SigningRequest.objects.get(pk=ho_so_id)
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-full")
        hanh_dong_service.ky(
            yeu_cau,
            self.ky_nhom_1,
            hash_tai_lieu=HASH,
            pin=PIN_MAU,
            khoa_chong_trung="ky-full",
        )

        # Mục 11: Chuyển hồ sơ đã ký xong sang văn bản đi dự thảo (hien_thi=False)
        res_chuyen = c_trinh.post(
            f"/api/v1/signing/trinh-ky/{ho_so_id}/chuyen-van-ban-di-du-thao/",
            {
                "so_hieu": "25/DT-NS",
                "trich_yeu": "Đề xuất mua máy chủ",
                "noi_ban_hanh": self.ban_nhan_su.ten,
                "nguoi_ky": "Họ tên bgd_1",
                "chuc_vu": self.cv_giam_doc.name,
                "ten_loai_van_ban": "Tờ trình",
            },
            format="json",
        )
        self.assertEqual(res_chuyen.status_code, 201)
        van_ban_id = res_chuyen.json()["van_ban_id"]
        self.assertIsNotNone(van_ban_id)
        vb_di = VanBanDi.objects.get(pk=van_ban_id)
        self.assertFalse(vb_di.hien_thi)
        self.assertEqual(vb_di.so_hieu, "25/DT-NS")
        self.assertEqual(VanBanDiAttachment.objects.filter(document=vb_di, is_deleted=False).count(), 1)
        self.assertTrue(
            SigningAuditLog.objects.filter(trinh_ky_id=ho_so_id, hanh_dong="CHUYEN_VAN_BAN_DI_DU_THAO").exists()
        )

        # Người chỉ có quyền xem văn bản đi không thấy bản dự thảo; ban hành bằng tay xong thì thấy
        nguoi_xem = self._tao_user("nguoi_xem_vb", self.ban_cntt, self.cv_truong_phong)
        cap_quyen(nguoi_xem, "view_vanbandi")
        url_vb = f"/api/documents/{van_ban_id}/?loai=DI"
        self.assertEqual(self._client(nguoi_xem).get(url_vb).status_code, 403)
        res_ban_hanh = c_trinh.patch(url_vb, {"so_hieu": "25/QĐ-NS", "hien_thi": True}, format="json")
        self.assertEqual(res_ban_hanh.status_code, 200, res_ban_hanh.content)
        res_xem = self._client(nguoi_xem).get(url_vb)
        self.assertEqual(res_xem.status_code, 200)
        self.assertEqual(res_xem.json()["so_hieu"], "25/QĐ-NS")
        self.assertEqual(len(res_xem.json()["attachments"]), 1)

        # Mục 12: Thống kê theo Ban, tháng, năm
        nam_nay = timezone.localdate().year
        thang_nay = timezone.localdate().month
        res_tk = c_trinh.get(
            f"/api/v1/signing/thong-ke-ban/?nam={nam_nay}&thang={thang_nay}&don_vi={self.ban_nhan_su.pk}"
        )
        self.assertEqual(res_tk.status_code, 200)
        body_tk = res_tk.json()
        self.assertEqual(body_tk["tong_quan"]["tong"], 1)
        self.assertEqual(body_tk["tong_quan"]["hoan_thanh"], 1)
        self.assertEqual(body_tk["theo_ban"][0]["ten_don_vi"], self.ban_nhan_su.ten)

    def test_bug_1_nhom_dai_dien_thu_hoi_mo_lai_dong_dai_dien_va_khong_protected_error(self):
        """Bug 1: Đại diện 1 ký rồi thu hồi khi cấp đang mở → đại diện 2 mở lại ký thay, không crash ProtectedError khi hoàn tất."""
        ky_thu_ba = self._tao_user("ky_thu_ba", self.ban_cntt, self.cv_truong_phong)
        cap_quyen(ky_thu_ba, "view_trinhky", "sign_trinhky")
        pin_service.dat_pin(ky_thu_ba, PIN_MAU)
        dat_anh_chu_ky(ky_thu_ba)

        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG1",
            ten_quy_trinh="Cấp có nhóm đại diện và người ký song song",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Thẩm định & Duyệt",
                    "nguoi_ky": [
                        {
                            "nhom_quyen_id": self.nhom_bgd.pk,
                            "pham_vi_chuc_vu": enums.PhamViChucVu.TOAN_CO_QUAN,
                            "thu_tu": 1,
                        },
                        {"nguoi_ky": ky_thu_ba, "thu_tu": 2},
                    ],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ kiểm thử thu hồi nhóm đại diện",
            don_vi=self.ban_cntt,
        )
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-bug1")

        # Đại diện 1 ký -> đại diện 2 tạm đóng quyền ký trong lúc cấp vẫn DANG_KY
        hanh_dong_service.ky(
            yeu_cau, self.ky_nhom_1, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky1-bug1"
        )
        dong_2 = SigningRequestStepSigner.objects.get(
            buoc_ky__luot_trinh__trinh_ky=yeu_cau, nguoi_ky=self.ky_nhom_2
        )
        self.assertIsNone(dong_2.thoi_diem_mo)

        # Đại diện 1 thu hồi chữ ký (để lại SigningSignature + SigningAuditLog trên dòng đại diện 1)
        hanh_dong_service.thu_hoi(yeu_cau, self.ky_nhom_1, khoa_chong_trung="thuhoi-bug1")
        dong_2.refresh_from_db()
        self.assertIsNotNone(dong_2.thoi_diem_mo)

        # Đại diện 2 ký thay, sau đó người ký thứ 3 ký hoàn tất cấp -> không văng ProtectedError
        hanh_dong_service.ky(
            yeu_cau, self.ky_nhom_2, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky2-bug1"
        )
        hanh_dong_service.ky(
            yeu_cau, ky_thu_ba, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky3-bug1"
        )
        yeu_cau.refresh_from_db()
        self.assertEqual(yeu_cau.trang_thai, enums.TrangThaiYeuCau.HOAN_THANH)

        manifest = bang_chung_service.bang_chung_cua(trinh_ky_service.luot_hien_hanh(yeu_cau))
        self.assertIsNotNone(manifest)
        self.assertTrue(bang_chung_service.xac_minh(manifest)["hop_le"])

    def test_bug_2_hai_cau_hinh_dai_dien_trung_hoan_toan_trong_cung_cap_bi_chan(self):
        """Bug 2: Hai cấu hình nhóm đại diện cùng cấp giao nhau hoàn toàn không được âm thầm rơi mất vị trí ký."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG2",
            ten_quy_trinh="Hai vị trí trùng nhóm",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Ban Giám đốc",
                    "nguoi_ky": [
                        {
                            "nhom_quyen_id": self.nhom_bgd.pk,
                            "pham_vi_chuc_vu": enums.PhamViChucVu.TOAN_CO_QUAN,
                            "thu_tu": 1,
                        },
                        {
                            "nhom_quyen_id": self.nhom_bgd.pk,
                            "pham_vi_chuc_vu": enums.PhamViChucVu.TOAN_CO_QUAN,
                            "thu_tu": 2,
                        },
                    ],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Kiểm thử trùng nhóm trong cấp",
            don_vi=self.ban_cntt,
        )
        with self.assertRaises(SigningError) as ctx:
            trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-bug2")
        self.assertEqual(ctx.exception.get_codes(), "khong_xac_dinh_duoc_nguoi_ky")
        self.assertTrue(
            any(v.get("loai") == "nguoi_ky_trung_trong_cap" for v in ctx.exception.fields.get("nguoi_ky", []))
        )

    def test_bug_3_va_4_quan_tri_chuyen_vb_di_du_thao_va_retry_so_thu_tu(self):
        """Bug 3 & 4: Quản trị viên (không phải người tạo) vẫn chuyển được VB đi dự thảo; retry khi đụng uq_vanbandi_nam_stt."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG34",
            ten_quy_trinh="Quy trình kiểm thử chuyển dự thảo",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ kiểm thử quản trị chuyển dự thảo",
            don_vi=self.ban_cntt,
        )
        trinh_ky_service.gui(yeu_cau, self.nguoi_trinh, khoa_chong_trung="gui-bug34")
        hanh_dong_service.ky(
            yeu_cau, self.ky_nhom_1, hash_tai_lieu=HASH, pin=PIN_MAU, khoa_chong_trung="ky-bug34"
        )

        # Đặt quan_tri là quản trị hệ thống (không phải người tạo và không cấp riêng add_vanbandi)
        self.quan_tri.is_superuser = True
        self.quan_tri.save(update_fields=["is_superuser"])

        from documents.serializers import DocumentCreateUpdateSerializer

        save_goc = DocumentCreateUpdateSerializer.save
        dem = {"lan": 0}

        def save_co_race(serializer_self, **kwargs):
            dem["lan"] += 1
            if dem["lan"] == 1:
                raise IntegrityError('duplicate key value violates unique constraint "uq_vanbandi_nam_stt"')
            return save_goc(serializer_self, **kwargs)

        c_qt = self._client(self.quan_tri)
        with patch.object(DocumentCreateUpdateSerializer, "save", save_co_race):
            res = c_qt.post(
                f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/chuyen-van-ban-di-du-thao/",
                {
                    "so_hieu": "99/DT-QT",
                    "trich_yeu": "Hồ sơ kiểm thử quản trị chuyển dự thảo",
                    "noi_ban_hanh": self.ban_cntt.ten,
                    "nguoi_ky": "Họ tên bgd_1",
                },
                format="json",
            )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(dem["lan"], 2)
        self.assertIsNotNone(res.json()["van_ban_id"])

    def test_bug_5_tai_lieu_tham_khao_chan_xss_va_khong_ro_ri_tep_khi_lo_loi(self):
        """Bug 5: Chặn tải lên .html/.svg; tải xuống luôn ép octet-stream + nosniff; lô có tệp lỗi không tạo tệp rác."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG5",
            ten_quy_trinh="Quy trình kiểm thử tài liệu tham khảo",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Kiểm thử bảo mật tệp tham khảo",
            don_vi=self.ban_cntt,
        )
        c_trinh = self._client(self.nguoi_trinh)

        # Đếm tệp hiện có trong thư mục tham_khao
        thu_muc_tk = os.path.join(self.thu_muc, "tham_khao")
        truoc_do = set(os.listdir(thu_muc_tk)) if os.path.isdir(thu_muc_tk) else set()

        # Lô gồm 1 tệp hợp lệ + 1 tệp .html độc hại phải bị từ chối toàn bộ và không để lại tệp rác trên đĩa
        res_xss = c_trinh.post(
            f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/tham-khao/",
            {
                "tai_lieu_tham_khao": [
                    SimpleUploadedFile("hop-le.txt", b"noi dung hop le", content_type="text/plain"),
                    SimpleUploadedFile("xss.html", b"<script>alert(1)</script>", content_type="text/html"),
                ]
            },
            format="multipart",
        )
        self.assertEqual(res_xss.status_code, 400)
        sau_loi = set(os.listdir(thu_muc_tk)) if os.path.isdir(thu_muc_tk) else set()
        self.assertEqual(sau_loi, truoc_do)

        res_svg = c_trinh.post(
            f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/tham-khao/",
            {"tai_lieu_tham_khao": [SimpleUploadedFile("anh.svg", b"<svg onload=alert(1)/>", content_type="image/svg+xml")]},
            format="multipart",
        )
        self.assertEqual(res_svg.status_code, 400)

        # Chặn cả tên tệp có dấu chấm hoặc khoảng trắng ở cuối (VD: x.HTML., anh.svg. )
        for ten_la in ("x.HTML.", "x.html. ", "anh.svg.."):
            res_cham = c_trinh.post(
                f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/tham-khao/",
                {"tai_lieu_tham_khao": [SimpleUploadedFile(ten_la, b"<script>1</script>", content_type="text/plain")]},
                format="multipart",
            )
            self.assertEqual(res_cham.status_code, 400, ten_la)

        # Tệp hợp lệ tải xuống phải luôn trả octet-stream + nosniff + attachment
        res_ok = c_trinh.post(
            f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/tham-khao/",
            {"tai_lieu_tham_khao": [SimpleUploadedFile("ghi-chu.txt", b"du lieu sach", content_type="text/html")]},
            format="multipart",
        )
        self.assertEqual(res_ok.status_code, 201)
        tep_id = res_ok.json()[0]["id"]
        res_tai = c_trinh.get(f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/tham-khao/{tep_id}/")
        self.assertEqual(res_tai.status_code, 200)
        self.assertEqual(res_tai["Content-Type"], "application/octet-stream")
        self.assertEqual(res_tai["X-Content-Type-Options"], "nosniff")
        self.assertIn("attachment", res_tai["Content-Disposition"])

    def test_bug_7_sua_nhap_khong_cho_xoa_trong_ban(self):
        """Bug 7: PATCH sửa hồ sơ nháp không được phép xóa trống trường Ban."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG7",
            ten_quy_trinh="Quy trình kiểm thử Ban khi sửa nháp",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        yeu_cau = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ kiểm thử sửa nháp",
            don_vi=self.ban_cntt,
        )
        c_trinh = self._client(self.nguoi_trinh)
        res_rong = c_trinh.patch(
            f"/api/v1/signing/trinh-ky/{yeu_cau.pk}/",
            {"don_vi": None},
            format="json",
        )
        self.assertEqual(res_rong.status_code, 400)
        yeu_cau.refresh_from_db()
        self.assertEqual(yeu_cau.don_vi_id, self.ban_cntt.pk)

    def test_bug_9_thong_ke_ban_loc_theo_nam_o_db(self):
        """Bug 9: Thống kê theo Ban lọc đúng hồ sơ theo năm yêu cầu và trả đầy đủ danh sách năm có dữ liệu."""
        qt = process_service.tao_quy_trinh(
            self.quan_tri,
            ma_quy_trinh="QT-BUG9",
            ten_quy_trinh="Quy trình kiểm thử thống kê nhiều năm",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[
                {
                    "cap_ky": 1,
                    "thu_tu": 1,
                    "ten_cap_ky": "Giám đốc",
                    "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}],
                }
            ],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        hs_nay = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ năm nay",
            don_vi=self.ban_cntt,
        )
        hs_cu = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ năm trước",
            don_vi=self.ban_nhan_su,
        )
        nam_nay = timezone.localdate().year
        nam_truoc = nam_nay - 1
        SigningRequest.objects.filter(pk=hs_cu.pk).update(
            created_at=timezone.now().replace(year=nam_truoc, month=6, day=15)
        )

        c_trinh = self._client(self.nguoi_trinh)
        res = c_trinh.get(f"/api/v1/signing/thong-ke-ban/?nam={nam_truoc}")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn(nam_nay, body["cac_nam"])
        self.assertIn(nam_truoc, body["cac_nam"])
        self.assertEqual(body["tong_quan"]["tong"], 1)
        self.assertEqual(body["theo_ban"][0]["ten_don_vi"], self.ban_nhan_su.ten)
        self.assertNotEqual(hs_nay.pk, hs_cu.pk)

        # Kiểm tra SQL GROUP BY phân biệt đúng chờ ký (han_chot=None) với quá hạn (han_chot < now)
        hs_cho_ky = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ chờ ký không hạn",
            don_vi=self.ban_cntt,
        )
        trinh_ky_service.gui(hs_cho_ky, self.nguoi_trinh, khoa_chong_trung="gui-tk-choky")

        hs_qua_han = trinh_ky_service.tao_nhap(
            self.nguoi_trinh,
            quy_trinh=qt,
            tep=tep_pdf(),
            trich_yeu_van_ban="Hồ sơ quá hạn",
            don_vi=self.ban_cntt,
            han_chot=timezone.now() + timedelta(days=1),
        )
        trinh_ky_service.gui(hs_qua_han, self.nguoi_trinh, khoa_chong_trung="gui-tk-quahan")
        SigningRequest.objects.filter(pk=hs_qua_han.pk).update(han_chot=timezone.now() - timedelta(hours=2))

        res_nay = c_trinh.get(f"/api/v1/signing/thong-ke-ban/?nam={nam_nay}&don_vi={self.ban_cntt.pk}")
        self.assertEqual(res_nay.status_code, 200)
        tq = res_nay.json()["tong_quan"]
        self.assertEqual((tq["tong"], tq["nhap"], tq["cho_ky"], tq["qua_han"]), (3, 1, 1, 1))

        # Hồ sơ quá hạn được trả lại để sửa: rời nhóm quá hạn, khớp số trên thẻ lọc nhanh của danh sách
        yeu_cau_sua_service.yeu_cau_sua(hs_qua_han, self.ky_nhom_1, tieu_de="Sửa nội dung",
                                        ly_do="Bổ sung số liệu", khoa_chong_trung="tra-tk-quahan")
        body = c_trinh.get(f"/api/v1/signing/thong-ke-ban/?nam={nam_nay}&don_vi={self.ban_cntt.pk}").json()
        tq = body["tong_quan"]
        self.assertEqual((tq["tong"], tq["nhap"], tq["cho_ky"], tq["qua_han"], tq["tra_lai"]), (3, 1, 1, 0, 1))
        the = c_trinh.get("/api/v1/signing/trinh-ky/thong-ke/?hop=toi_gui").json()
        self.assertEqual((the["cho_ky"], the["qua_han"], the["tra_lai"]), (1, 0, 1))
        self.assertEqual(sum(m["tra_lai"] for m in body["theo_thang"]), 1)

    def test_thong_ke_ban_phan_biet_ban_trung_ten_va_ban_khong_cong_khai(self):
        """Ban trùng tên trả kèm khối; Ban không công khai có hồ sơ vẫn có dòng riêng với đúng tên."""
        khoi = KhoiKhuVuc.objects.create(ten="Khối kiểm thử thống kê")
        ban_trung = tao_don_vi(self.ban_cntt.ten)
        DonVi.objects.filter(pk=ban_trung.pk).update(ten=self.ban_cntt.ten, khoi=khoi, is_public=False)
        qt = process_service.tao_quy_trinh(
            self.quan_tri, ma_quy_trinh="QT-TK-TRUNG", ten_quy_trinh="Quy trình thống kê Ban trùng tên",
            pham_vi=enums.PhamViQuyTrinh.CONG_TY,
            cap_ky=[{"cap_ky": 1, "thu_tu": 1, "ten_cap_ky": "Giám đốc",
                     "nguoi_ky": [{"nguoi_ky": self.ky_nhom_1, "thu_tu": 1}]}],
        )
        process_service.kich_hoat(qt, self.quan_tri)
        hs = trinh_ky_service.tao_nhap(self.nguoi_trinh, quy_trinh=qt, tep=tep_pdf(),
                                       trich_yeu_van_ban="Hồ sơ Ban trùng tên", don_vi=self.ban_cntt)
        SigningRequest.objects.filter(pk=hs.pk).update(don_vi=ban_trung)

        dong = self._client(self.nguoi_trinh).get("/api/v1/signing/thong-ke-ban/").json()["theo_ban"][0]
        self.assertEqual((dong["don_vi_id"], dong["ten_don_vi"], dong["ten_khoi"], dong["tong"]),
                         (ban_trung.pk, self.ban_cntt.ten, khoi.ten, 1))
