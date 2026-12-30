"""Kiểm thử tính năng Công việc quan trọng (tông đỏ) và Nhóm phân quyền được xem trong module Công việc."""

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core import mail

from authorization.models import GroupInfo
from work.models import Task, TaskNhomQuyen
from work.services.email import send_new_task_mail
from work.tests import WorkTestBase

User = get_user_model()


class TaskImportantAndGroupTests(WorkTestBase):
    def setUp(self):
        super().setUp()
        self.group_info = GroupInfo.objects.create(name="Ban Giám đốc Test Work", ma_nhom_quyen="BGD_WORK")
        self.group = Group.objects.get(pk=self.group_info.pk)
        self.group_viewer = User.objects.create_user(
            "group_viewer", ho_ten="Thành viên nhóm quyền", don_vi=self.units[3]
        )
        self.group_viewer.groups.add(self.group)

    def payload(self, **overrides):
        data = {
            "title": "Việc quan trọng & nhóm quyền",
            "createdDate": self.today.isoformat(),
            "dueDate": self.days(3).isoformat(),
            "requirement": "Yêu cầu kiểm thử",
            "hostId": self.host.pk,
            "directorIds": [self.director.pk],
            "participantIds": [self.member.pk],
            "donViIds": [self.default_unit.pk],
        }
        data.update(overrides)
        return data

    def test_tao_va_sua_cong_viec_quan_trong(self):
        self.login(self.creator)
        res = self.client.post(
            "/api/work/tasks/",
            self.payload(isImportant="true", nhomQuyenIds=[self.group.pk]),
            format="multipart",
        )
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data["isImportant"])
        self.assertEqual(res.data["nhomQuyenIds"], [self.group.pk])

        # List API trả isImportant
        list_res = self.client.get("/api/work/tasks/")
        item = next(row for row in list_res.data["results"] if row["id"] == res.data["id"])
        self.assertTrue(item["isImportant"])

        # Sửa tắt isImportant và xóa sạch nhomQuyenIds bằng clearNhomQuyen
        patch_res = self.client.patch(
            f"/api/work/tasks/{res.data['id']}/",
            {"isImportant": "false", "clearNhomQuyen": "true"},
            format="multipart",
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        self.assertFalse(patch_res.data["isImportant"])
        self.assertEqual(patch_res.data["nhomQuyenIds"], [])
        self.assertEqual(TaskNhomQuyen.objects.filter(task_id=res.data["id"]).count(), 0)

    def test_khoa_sua_quan_trong_khi_qua_han(self):
        late = self.make_task(created_offset=-10, due_offset=-2)
        self.login(self.creator)
        res = self.client.patch(
            self.task_url(late),
            {"isImportant": "true"},
            format="multipart",
        )
        self.assertEqual(res.status_code, 400)
        late.refresh_from_db()
        self.assertFalse(late.is_important)

    def test_nhom_quyen_chi_xem_cong_khai_va_read_only(self):
        self.login(self.creator)
        public_res = self.client.post(
            "/api/work/tasks/",
            self.payload(title="Việc công khai nhóm quyền", isPublic="true", nhomQuyenIds=[self.group.pk]),
            format="multipart",
        )
        self.assertEqual(public_res.status_code, 201, public_res.data)
        public_id = public_res.data["id"]

        hidden_res = self.client.post(
            "/api/work/tasks/",
            self.payload(title="Việc ẩn nhóm quyền", isPublic="false", nhomQuyenIds=[self.group.pk]),
            format="multipart",
        )
        self.assertEqual(hidden_res.status_code, 201, hidden_res.data)
        hidden_id = hidden_res.data["id"]

        # Thành viên nhóm quyền thấy việc công khai, KHÔNG thấy việc ẩn
        self.login(self.group_viewer)
        list_res = self.client.get("/api/work/tasks/")
        visible_ids = {row["id"] for row in list_res.data["results"]}
        self.assertIn(public_id, visible_ids)
        self.assertNotIn(hidden_id, visible_ids)
        self.assertEqual(self.client.get(f"/api/work/tasks/{hidden_id}/").status_code, 404)

        # Outsider không thuộc nhóm không thấy cả việc công khai
        self.login(self.outsider)
        self.assertEqual(self.client.get(f"/api/work/tasks/{public_id}/").status_code, 404)

        # Mở xem bởi thành viên nhóm quyền KHÔNG làm nhảy first_opened_at hay đổi status
        self.login(self.group_viewer)
        open_res = self.client.post(f"/api/work/tasks/{public_id}/open/")
        self.assertEqual(open_res.status_code, 200)
        self.assertIsNone(open_res.data["firstOpenedAt"])
        self.assertEqual(open_res.data["status"], "CHO_XU_LY")
        self.assertFalse(open_res.data["permissions"]["canComment"])
        self.assertFalse(open_res.data["permissions"]["canSubmitEvidence"])

        # Không được ghi ý kiến nếu không phải participant
        cmt_res = self.client.post(f"/api/work/tasks/{public_id}/comments/", {"content": "test"}, format="multipart")
        self.assertEqual(cmt_res.status_code, 403)

    def test_dong_bo_nhom_quyen_dong_va_khong_spam_email(self):
        self.login(self.creator)
        res = self.client.post(
            "/api/work/tasks/",
            self.payload(title="Việc test đồng bộ", isPublic="true", nhomQuyenIds=[self.group.pk]),
            format="multipart",
        )
        task_id = res.data["id"]

        # Email chỉ gửi tới participants trực tiếp (host, director, member), KHÔNG gửi group_viewer
        self.group_viewer.email = "group_viewer@test.local"
        self.group_viewer.save(update_fields=["email"])
        mail.outbox.clear()
        send_new_task_mail(task_id)
        sent_to = {addr for msg in mail.outbox for addr in msg.to}
        self.assertNotIn("group_viewer@test.local", sent_to)

        # Admin tạo nhóm mới và thêm outsider vào nhóm cũ -> API tự cập nhật ngay
        GroupInfo.objects.create(name="Nhóm Mới Động Work", ma_nhom_quyen="NEW_WORK")
        groups_res = self.client.get("/api/work/tasks/recipient-groups/")
        self.assertEqual(groups_res.status_code, 200)
        self.assertTrue(any(g["name"] == "Nhóm Mới Động Work" for g in groups_res.data))

        self.outsider.groups.add(self.group)
        self.login(self.outsider)
        self.assertEqual(self.client.get(f"/api/work/tasks/{task_id}/").status_code, 200)

    def test_employees_filter_by_group_and_donvi(self):
        self.login(self.creator)
        res = self.client.get("/api/work/employees/", {"groupId": self.group.pk})
        self.assertEqual(res.status_code, 200)
        ids = {item["id"] for item in res.data}
        self.assertIn(self.group_viewer.pk, ids)
        self.assertNotIn(self.outsider.pk, ids)
        viewer_row = next(item for item in res.data if item["id"] == self.group_viewer.pk)
        self.assertEqual(viewer_row["donViId"], self.units[3].pk)
        self.assertIn(self.group.pk, viewer_row["groupIds"])

        bad = self.client.get("/api/work/employees/", {"groupId": "abc"})
        self.assertEqual(bad.status_code, 400)

