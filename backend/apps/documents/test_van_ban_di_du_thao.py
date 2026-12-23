"""Văn bản đi nội bộ chưa ban hành (hien_thi = False): chỉ người tạo, văn thư, người có quyền sửa và quản trị thấy."""
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from authorization.models import GroupInfo
from documents.models import VanBanDi, VanBanDiAttachment
from documents.selectors import la_nguoi_xem_duoc, van_ban_xem_duoc

import shutil
import tempfile

User = get_user_model()


def make_user(username, group=None, perms=()):
    user = User.objects.create_user(username=username, password="TestOnly12345")
    if group:
        user.groups.add(Group.objects.get(pk=GroupInfo.objects.get(ma_nhom_quyen=group).pk))
    for codename in perms:
        user.user_permissions.add(Permission.objects.get(codename=codename))
    return user


def api(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


class OutboundDraftVisibilityTest(TestCase):
    def setUp(self):
        storage = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, storage, ignore_errors=True)
        settings = override_settings(DOCUMENT_STORAGE_ROOT=storage)
        settings.enable()
        self.addCleanup(settings.disable)

        self.creator = make_user("dt_tao", "CV")
        self.recipient = make_user("dt_nhan", "CV")
        self.outsiders = [
            self.recipient, make_user("dt_cv", "CV"), make_user("dt_tp", "TP"), make_user("dt_bgd", "BGD"),
        ]
        self.insiders = [
            self.creator,
            make_user("dt_vt", "VT"),
            make_user("dt_sua", "CV", perms=("change_vanbandi",)),
            make_user("dt_admin", "ADMIN"),
            User.objects.create_superuser(username="dt_su", password="TestOnly12345"),
        ]
        self.draft = VanBanDi.objects.create(
            nam=2026, so_thu_tu=801, so_hieu="DT-801", trich_yeu="Dự thảo", nguoi_tao=self.creator, hien_thi=False,
        )
        self.draft.nguoi_nhan.add(self.recipient)
        self.attachment = VanBanDiAttachment.objects.create(
            document=self.draft, name="da-ky.pdf", file=ContentFile(b"%PDF-1.4", name="da-ky.pdf"),
            nguoi_tao=self.creator,
        )

    def _listed(self, user, url):
        response = api(user).get(url)
        self.assertEqual(response.status_code, 200, response.content)
        return self.draft.pk in {item["id"] for item in response.json()["results"]}

    def _assert_access(self, user, expected):
        pk = self.draft.pk
        self.draft.refresh_from_db()
        self.assertEqual(la_nguoi_xem_duoc(user, self.draft), expected, user.username)
        self.assertEqual(van_ban_xem_duoc(user, "DI").filter(pk=pk).exists(), expected, user.username)
        for url in ("/api/documents/?loai=DI", "/api/documents/di/"):
            self.assertEqual(self._listed(user, url), expected, (user.username, url))
        status = 200 if expected else 403
        for url in (
            f"/api/documents/{pk}/?loai=DI",
            f"/api/documents/di/{pk}/",
            f"/api/documents/{pk}/attachments/{self.attachment.pk}/download/?loai=DI",
        ):
            self.assertEqual(api(user).get(url).status_code, status, (user.username, url))

    def test_draft_visible_only_to_people_in_charge(self):
        for user in self.insiders:
            self._assert_access(user, True)
        for user in self.outsiders:
            self._assert_access(user, False)

    def test_issuing_by_hand_opens_document_to_viewers(self):
        response = api(self.creator).patch(
            f"/api/documents/{self.draft.pk}/?loai=DI", {"so_hieu": "15/QĐ-TLBM", "hien_thi": True}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.draft.refresh_from_db()
        self.assertTrue(self.draft.hien_thi)
        self.assertEqual(self.draft.so_hieu, "15/QĐ-TLBM")
        for user in self.insiders + self.outsiders:
            self._assert_access(user, True)

    def test_viewer_cannot_issue_someone_elses_draft(self):
        response = api(self.outsiders[1]).patch(
            f"/api/documents/{self.draft.pk}/?loai=DI", {"hien_thi": True}, format="json"
        )
        self.assertEqual(response.status_code, 403)
        self.draft.refresh_from_db()
        self.assertFalse(self.draft.hien_thi)
