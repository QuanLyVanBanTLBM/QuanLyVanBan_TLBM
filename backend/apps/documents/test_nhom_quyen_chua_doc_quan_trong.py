import shutil
import tempfile
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from authorization.models import GroupInfo
from documents.models import (
    DocumentAccessLog,
    DocumentViewLog,
    HieuLuc,
    PhamVi,
    VanBanDen,
    VanBanDi,
)
from documents.selectors import la_nguoi_xem_duoc, van_ban_xem_duoc

User = get_user_model()
TEMP_STORAGE = tempfile.mkdtemp(prefix="qlvb_test_869_")


@override_settings(DOCUMENT_STORAGE_ROOT=TEMP_STORAGE, MEDIA_ROOT=TEMP_STORAGE)
class DocumentIssue869FeaturesTests(TestCase):
    """
    Kiểm thử 3 tính năng nâng cao cho phân hệ Văn bản (Issue #869):
    1. Phân quyền theo nhóm quyền (auth_group) bổ sung cho Văn bản Hạn chế (Đến & Đi) + đồng bộ động.
    2. Ký hiệu văn bản chưa đọc (is_read) theo DocumentViewLog (Nội bộ & Hạn chế, Đến & Đi).
    3. Cờ Văn bản quan trọng (quan_trong) + bảo toàn quyền Nhóm 7 (change_hieu_luc_* không được sửa quan_trong).
    """

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_STORAGE, ignore_errors=True)

    def setUp(self):
        self.admin = User.objects.create_user(
            username="admin_869",
            password="password123",
            email="admin869@test.com",
            is_staff=True,
            is_superuser=True,
        )
        self.creator = User.objects.create_user(
            username="creator_869",
            password="password123",
            email="creator869@test.com",
        )
        self.direct_recipient = User.objects.create_user(
            username="direct_869",
            password="password123",
            email="direct869@test.com",
        )
        self.group_member = User.objects.create_user(
            username="group_member_869",
            password="password123",
            email="grpmember869@test.com",
        )
        self.outsider = User.objects.create_user(
            username="outsider_869",
            password="password123",
            email="outsider869@test.com",
        )
        self.hieu_luc_only_user = User.objects.create_user(
            username="hieuluc_only_869",
            password="password123",
            email="hieuluc869@test.com",
        )

        # Cấp quyền cơ bản cho creator & các user cần thiết
        for code in (
            "view_vanbanden",
            "add_vanbanden",
            "add_han_che_vanbanden",
            "view_vanbandi",
            "add_vanbandi",
            "add_han_che_vanbandi",
        ):
            perm = Permission.objects.filter(codename=code).first()
            if perm:
                self.creator.user_permissions.add(perm)

        for code in ("view_vanbanden", "view_vanbandi"):
            perm = Permission.objects.filter(codename=code).first()
            if perm:
                self.direct_recipient.user_permissions.add(perm)
                self.group_member.user_permissions.add(perm)
                self.outsider.user_permissions.add(perm)
                self.hieu_luc_only_user.user_permissions.add(perm)

        for code in ("change_hieu_luc_vanbanden", "change_hieu_luc_vanbandi"):
            perm = Permission.objects.filter(codename=code).first()
            if perm:
                self.hieu_luc_only_user.user_permissions.add(perm)

        self.grp_info = GroupInfo.objects.create(
            name="Ban Giám đốc 869",
            ma_nhom_quyen="BGD_869",
        )
        self.grp_ban_giam_doc = Group.objects.get(pk=self.grp_info.pk)
        self.group_member.groups.add(self.grp_ban_giam_doc)

    # ── 1. Endpoint recipient-groups & dynamic sync ────────────────────

    def test_recipient_groups_endpoint_accessible_to_non_admin_and_dynamic(self):
        client = APIClient()
        client.force_authenticate(user=self.creator)

        res = client.get("/api/documents/recipient-groups/")
        self.assertEqual(res.status_code, 200)
        names = [item["name"] for item in res.data]
        self.assertIn("Ban Giám đốc 869", names)
        # Không lộ danh sách permissions chi tiết
        for item in res.data:
            self.assertNotIn("permissions", item)

        # Admin thêm nhóm quyền mới -> API lập tức trả thêm nhóm mới
        GroupInfo.objects.create(name="Nhóm Quản Lý Dự Án 869", ma_nhom_quyen="QLDA_869")
        res2 = client.get("/api/documents/recipient-groups/")
        self.assertEqual(res2.status_code, 200)
        names2 = [item["name"] for item in res2.data]
        self.assertIn("Nhóm Quản Lý Dự Án 869", names2)

    # ── 2. Nhóm quyền bổ sung cho Văn bản Hạn chế (Đến & Đi) ─────────

    def test_restricted_doc_or_visibility_for_group_members_and_404_masking(self):
        # Tạo VB Đến hạn chế gán direct_recipient + nhóm grp_ban_giam_doc
        doc_den = VanBanDen.objects.create(
            nam=2026,
            so_thu_tu=101,
            so_hieu="101/HC-DEN",
            trich_yeu="Văn bản đến hạn chế theo nhóm quyền",
            noi_ban_hanh="Bộ GD&ĐT",
            nguoi_ky="Nguyễn Văn A",
            chuc_vu="Giám đốc",
            ngay_den=timezone.now(),
            pham_vi=PhamVi.HAN_CHE,
            nguoi_tao=self.creator,
            quan_trong=True,
        )
        doc_den.nguoi_nhan.add(self.direct_recipient)
        doc_den.nhom_quyen.add(self.grp_ban_giam_doc)

        # Tạo VB Đi hạn chế tương tự
        doc_di = VanBanDi.objects.create(
            nam=2026,
            so_thu_tu=101,
            so_hieu="101/HC-DI",
            trich_yeu="Văn bản đi hạn chế theo nhóm quyền",
            noi_ban_hanh="Ban CNTT",
            nguoi_ky="Trần Văn B",
            chuc_vu="Trưởng ban",
            ngay_ban_hanh=timezone.now(),
            pham_vi=PhamVi.HAN_CHE,
            nguoi_tao=self.creator,
            quan_trong=False,
        )
        doc_di.nguoi_nhan.add(self.direct_recipient)
        doc_di.nhom_quyen.add(self.grp_ban_giam_doc)

        for doc, doc_type in ((doc_den, "vanbanden"), (doc_di, "vanbandi")):
            # Người tạo, người nhận trực tiếp và thành viên nhóm quyền đều thấy được
            for allowed_user in (self.creator, self.direct_recipient, self.group_member):
                self.assertTrue(la_nguoi_xem_duoc(allowed_user, doc))
                self.assertTrue(van_ban_xem_duoc(allowed_user, doc_type).filter(pk=doc.pk).exists())

            # Tuyệt đối không ngoại lệ cho superuser khi không phải người tạo / người nhận / thành viên nhóm quyền
            self.assertFalse(la_nguoi_xem_duoc(self.admin, doc))
            self.assertFalse(van_ban_xem_duoc(self.admin, doc_type).filter(pk=doc.pk).exists())

            # Người ngoài KHÔNG thấy và nhận 404 Masking + ghi BI_TU_CHOI
            self.assertFalse(la_nguoi_xem_duoc(self.outsider, doc))
            self.assertFalse(van_ban_xem_duoc(self.outsider, doc_type).filter(pk=doc.pk).exists())

            client_out = APIClient()
            client_out.force_authenticate(user=self.outsider)
            loai = "DEN" if doc_type == "vanbanden" else "DI"
            res_out = client_out.get(f"/api/documents/{doc.pk}/?loai={loai}")
            self.assertEqual(res_out.status_code, 404)
            self.assertTrue(
                DocumentAccessLog.objects.filter(
                    document_type=doc_type,
                    document_id=doc.pk,
                    user=self.outsider,
                    hanh_dong=DocumentAccessLog.HanhDong.BI_TU_CHOI,
                ).exists()
            )

        # Thu hồi group_member khỏi nhóm quyền -> mất quyền xem ngay lập tức
        self.group_member.groups.remove(self.grp_ban_giam_doc)
        self.assertFalse(la_nguoi_xem_duoc(self.group_member, doc_den))
        self.assertFalse(van_ban_xem_duoc(self.group_member, "vanbanden").filter(pk=doc_den.pk).exists())

        # Bổ sung outsider vào nhóm quyền -> tự động nhìn thấy VB hạn chế
        self.outsider.groups.add(self.grp_ban_giam_doc)
        self.assertTrue(la_nguoi_xem_duoc(self.outsider, doc_den))
        self.assertTrue(van_ban_xem_duoc(self.outsider, "vanbanden").filter(pk=doc_den.pk).exists())

    def test_noi_bo_document_rejects_nhom_quyen_assignment(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        res = client.post(
            "/api/documents/?loai=DEN",
            data={
                "loai": "DEN",
                "nam": 2026,
                "so_hieu": "NB-REJECT/2026",
                "trich_yeu": "VB nội bộ không được gán nhóm quyền",
                "noi_ban_hanh": "Bộ GD&ĐT",
                "nguoi_ky": "Nguyễn Văn A",
                "chuc_vu": "Giám đốc",
                "pham_vi": PhamVi.NOI_BO,
                "nhom_quyen": [self.grp_ban_giam_doc.id],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn("nhom_quyen", res.data)

    # ── 3. Ký hiệu Văn bản Chưa đọc (is_read) & tách biệt hieu_luc ───

    def test_is_read_status_lifecycle_and_hieu_luc_independence(self):
        doc_noibo = VanBanDen.objects.create(
            nam=2026,
            so_thu_tu=201,
            so_hieu="201/NB-READ",
            trich_yeu="Văn bản nội bộ kiểm tra trạng thái chưa đọc",
            noi_ban_hanh="Bộ GD&ĐT",
            nguoi_ky="Nguyễn Văn A",
            chuc_vu="Giám đốc",
            ngay_den=timezone.now(),
            pham_vi=PhamVi.NOI_BO,
            hieu_luc=HieuLuc.CON_HIEU_LUC_1_PHAN,
            nguoi_tao=self.creator,
        )
        doc_hanche = VanBanDen.objects.create(
            nam=2026,
            so_thu_tu=202,
            so_hieu="202/HC-READ",
            trich_yeu="Văn bản hạn chế kiểm tra trạng thái chưa đọc",
            noi_ban_hanh="Bộ GD&ĐT",
            nguoi_ky="Nguyễn Văn A",
            chuc_vu="Giám đốc",
            ngay_den=timezone.now(),
            pham_vi=PhamVi.HAN_CHE,
            hieu_luc=HieuLuc.CON_HIEU_LUC,
            nguoi_tao=self.creator,
        )
        doc_hanche.nguoi_nhan.add(self.direct_recipient)
        doc_hanche.nhom_quyen.add(self.grp_ban_giam_doc)

        # Người tạo mặc định is_read = True
        creator_client = APIClient()
        creator_client.force_authenticate(user=self.creator)
        creator_list = creator_client.get("/api/documents/?loai=DEN&q=READ&page_size=50")
        self.assertEqual(creator_list.status_code, 200)
        creator_map = {item["id"]: item["is_read"] for item in creator_list.data["results"]}
        self.assertTrue(creator_map[doc_noibo.id])
        self.assertTrue(creator_map[doc_hanche.id])

        # Thành viên nhóm quyền chưa đọc cả 2 văn bản -> is_read = False
        member_client = APIClient()
        member_client.force_authenticate(user=self.group_member)
        before_list = member_client.get("/api/documents/?loai=DEN&q=READ&page_size=50")
        self.assertEqual(before_list.status_code, 200)
        before_map = {item["id"]: item["is_read"] for item in before_list.data["results"]}
        self.assertFalse(before_map[doc_noibo.id])
        self.assertFalse(before_map[doc_hanche.id])

        # Mở xem chi tiết cả 2 văn bản
        r1 = member_client.get(f"/api/documents/{doc_noibo.id}/?loai=DEN")
        r2 = member_client.get(f"/api/documents/{doc_hanche.id}/?loai=DEN")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r1.data["hieu_luc"], HieuLuc.CON_HIEU_LUC_1_PHAN)
        self.assertEqual(r2.data["hieu_luc"], HieuLuc.CON_HIEU_LUC)

        # Kiểm tra DocumentViewLog đã ghi và danh sách trả is_read = True
        self.assertTrue(
            DocumentViewLog.objects.filter(
                document_type="vanbanden",
                document_id=doc_hanche.id,
                user=self.group_member,
            ).exists()
        )
        after_list = member_client.get("/api/documents/?loai=DEN&q=READ&page_size=50")
        after_map = {item["id"]: item["is_read"] for item in after_list.data["results"]}
        self.assertTrue(after_map[doc_noibo.id])
        self.assertTrue(after_map[doc_hanche.id])

        # Hiệu lực giữ nguyên tuyệt đối trong CSDL
        doc_noibo.refresh_from_db()
        doc_hanche.refresh_from_db()
        self.assertEqual(doc_noibo.hieu_luc, HieuLuc.CON_HIEU_LUC_1_PHAN)
        self.assertEqual(doc_hanche.hieu_luc, HieuLuc.CON_HIEU_LUC)

    # ── 4. Cờ Văn bản quan trọng & khóa RBAC change_hieu_luc_* ───────

    def test_quan_trong_flag_and_change_hieu_luc_only_cannot_modify_it(self):
        doc = VanBanDen.objects.create(
            nam=2026,
            so_thu_tu=301,
            so_hieu="301/QT-TEST",
            trich_yeu="Văn bản kiểm tra cờ quan trọng",
            noi_ban_hanh="Bộ GD&ĐT",
            nguoi_ky="Nguyễn Văn A",
            chuc_vu="Giám đốc",
            ngay_den=timezone.now(),
            pham_vi=PhamVi.NOI_BO,
            hieu_luc=HieuLuc.CON_HIEU_LUC,
            quan_trong=True,
            nguoi_tao=self.admin,
        )

        # User chỉ có quyền #9 (change_hieu_luc_vanbanden) KHÔNG được sửa quan_trong
        hl_client = APIClient()
        hl_client.force_authenticate(user=self.hieu_luc_only_user)

        res_blocked = hl_client.patch(
            f"/api/documents/{doc.id}/?loai=DEN",
            data={"hieu_luc": HieuLuc.HET_HIEU_LUC, "quan_trong": False},
            format="json",
        )
        self.assertEqual(res_blocked.status_code, 403)
        doc.refresh_from_db()
        self.assertTrue(doc.quan_trong)
        self.assertEqual(doc.hieu_luc, HieuLuc.CON_HIEU_LUC)

        # Nhưng đổi mỗi hieu_luc thì vẫn thành công và giữ nguyên quan_trong = True
        res_ok = hl_client.patch(
            f"/api/documents/{doc.id}/?loai=DEN",
            data={"hieu_luc": HieuLuc.HET_HIEU_LUC},
            format="json",
        )
        self.assertEqual(res_ok.status_code, 200)
        doc.refresh_from_db()
        self.assertEqual(doc.hieu_luc, HieuLuc.HET_HIEU_LUC)
        self.assertTrue(doc.quan_trong)

