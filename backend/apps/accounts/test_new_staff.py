"""Giới thiệu nhân sự mới (#872): gửi thư chào mừng một lần và thông báo trên chuông trong 7 ngày."""
import io
import re
import struct
import zlib
from datetime import timedelta
from unittest.mock import patch
from urllib.parse import unquote

from django.contrib.auth.models import Group, Permission
from django.core import mail, signing
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import Employee, NewStaffAnnouncement
from authorization.models import GroupInfo

NEW_STAFF_URL = "/api/accounts/new-staff/"
CARD_URL = "/api/accounts/new-staff/card/"


def photo(fmt="PNG", size=(300, 400), name="chan-dung.png"):
    buffer = io.BytesIO()
    Image.new("RGB", size, (30, 60, 120)).save(buffer, format=fmt)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type="image/" + fmt.lower())


def broken_png():
    """PNG có phần đầu đúng nhưng dữ liệu ảnh bị cắt dở rồi tới một khối rác: Pillow ném SyntaxError khi đọc."""

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    pixels = zlib.compress((bytes(1) + bytes([16, 32, 48]) * 64) * 64)
    content = (
        bytes([137, 80, 78, 71, 13, 10, 26, 10])  # chữ ký tệp PNG
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", pixels[: len(pixels) // 2])
        + chunk(bytes([1, 2, 3, 4]), b"rac")
    )
    return SimpleUploadedFile("hong.png", content, content_type="image/png")


@override_settings(DEBUG=False, SIGNING_FRONTEND_URL="https://qlvb.example.test", BIRTHDAY_CARD_BASE_URL="")
class NewStaffAnnouncementTests(TestCase):
    def setUp(self):
        self.admin = Employee.objects.create_user(username="ns_admin", password="Mk@123456789", ho_ten="Quản Trị")
        self.admin.groups.add(Group.objects.get(pk=GroupInfo.objects.get(ma_nhom_quyen="ADMIN").pk))
        self.newcomer = Employee.objects.create_user(
            username="annv", password="Mk@123456789", ho_ten="Nguyễn Văn An", email="annv@example.test"
        )
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def url(self, employee=None):
        return f"/api/accounts/employees/{(employee or self.newcomer).pk}/announce/"

    def post(self, **overrides):
        data = {"recipients": "tsc@example.test; phapche@example.test", "salutation": "ONG", "photo": photo()}
        data.update(overrides)
        data = {key: value for key, value in data.items() if value is not None}
        return self.client.post(self.url(), data, format="multipart")

    def sent_parts(self):
        """Trả về (nội dung HTML, phần ảnh) của thư vừa gửi."""
        message = mail.outbox[-1].message()
        images = [part for part in message.walk() if part.get_content_maintype() == "image"]
        self.assertEqual(len(images), 1)
        related = message.get_body(preferencelist=("related",))
        return related.get_body(preferencelist=("html",)).get_content(), images[0]

    def test_sends_one_welcome_mail_to_the_group_addresses(self):
        response = self.post(recipients="TSC@example.test; phapche@example.test; tsc@example.test;")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(mail.outbox), 1)
        sent = mail.outbox[0]
        self.assertEqual(sent.to, ["tsc@example.test", "phapche@example.test"])
        self.assertEqual(sent.subject, "TCT CP BAO HIEM BAO LONG GIOI THIEU NHAN SU MOI")
        html, image = self.sent_parts()
        self.assertEqual(image.get_content_disposition(), "inline")
        self.assertIn(f"cid:{image['Content-ID'][1:-1]}", html)
        record = NewStaffAnnouncement.objects.get(employee=self.newcomer)
        self.assertEqual(record.trang_thai, "DA_GUI")
        self.assertEqual(record.email_nhan, "tsc@example.test; phapche@example.test")
        self.assertEqual(record.created_by, self.admin)
        self.assertIsNotNone(record.thoi_diem_gui)

    @override_settings(BRAND_NAME="Thương hiệu thử", ORGANIZATION_NAME="Tổng công ty thử")
    def test_mail_welcomes_the_newcomer_in_html_and_text(self):
        Employee.objects.filter(pk=self.newcomer.pk).update(chuc_danh="Kỹ sư dữ liệu")
        self.assertEqual(self.post().status_code, 200)

        html, _ = self.sent_parts()
        text = mail.outbox[0].body
        for content in (html, text):
            self.assertIn("nhiệt liệt chào mừng và chúc mừng Ông Nguyễn Văn An", content)
            self.assertIn("Tổng công ty thử trân trọng giới thiệu thành viên mới: Ông Nguyễn Văn An", content)
            self.assertIn(self.newcomer.chuc_vu.name, content)
            self.assertIn(self.newcomer.don_vi.ten, content)
            self.assertIn("Kỹ sư dữ liệu", content)
            self.assertIn("Ban Lãnh đạo và tập thể Thương hiệu thử", content)
        self.assertIn("Chào mừng nhân sự mới", html)

    def test_mail_uses_the_female_salutation_and_escapes_data(self):
        Employee.objects.filter(pk=self.newcomer.pk).update(ho_ten="Trần <b>Thị</b> Bình")
        self.assertEqual(self.post(salutation="BA").status_code, 200)

        html, _ = self.sent_parts()
        self.assertIn("Bà Trần &lt;b&gt;Thị&lt;/b&gt; Bình", html)
        self.assertNotIn("<b>Thị</b>", html)
        self.assertIn("Chúc Bà luôn dồi dào sức khỏe", html)

    def test_photo_is_shown_at_a_moderate_fixed_size(self):
        self.assertEqual(self.post(photo=photo("JPEG", size=(3000, 2000), name="to.jpg")).status_code, 200)

        html, image = self.sent_parts()
        # Outlook bỏ qua max-width nên cần width/height; kích thước CSS dùng pt để khớp với bảng khi màn hình phóng to.
        self.assertRegex(html, r'<img [^>]*width="168" height="190"')
        self.assertIn("width:126.0pt;height:142.5pt", html)
        embedded = Image.open(io.BytesIO(image.get_content()))
        self.assertEqual((embedded.format, embedded.size), ("JPEG", (336, 380)))

    def test_transparent_photo_gets_a_white_background(self):
        buffer = io.BytesIO()
        Image.new("RGBA", (300, 400), (0, 0, 0, 0)).save(buffer, format="PNG")
        upload = SimpleUploadedFile("tach-nen.png", buffer.getvalue(), content_type="image/png")
        self.assertEqual(self.post(photo=upload).status_code, 200)

        _, image = self.sent_parts()
        self.assertEqual(Image.open(io.BytesIO(image.get_content())).getpixel((168, 190)), (255, 255, 255))

    def card_token(self):
        html, _ = self.sent_parts()
        links = set(re.findall(r'href="(https://qlvb\.example\.test/birthday-cards/new-staff\.html#token=[^"]+)"', html))
        self.assertEqual(len(links), 1)
        self.assertIn(links.copy().pop(), mail.outbox[-1].body)
        return unquote(links.pop().split("#token=")[1])

    def test_mail_links_to_the_3d_card_that_opens_without_login(self):
        Employee.objects.filter(pk=self.newcomer.pk).update(chuc_danh="Kỹ sư dữ liệu")
        self.assertEqual(self.post(salutation="BA").status_code, 200)

        response = APIClient().post(CARD_URL, {"token": self.card_token()}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        card = response.json()["card"]
        self.assertEqual((card["display_name"], card["salutation"]), ("Bà Nguyễn Văn An", "Bà"))
        self.assertEqual(card["job_title"], "Kỹ sư dữ liệu")
        # Không lộ liên hệ, ngày sinh hay tài khoản qua liên kết công khai.
        self.assertEqual(set(card), {
            "display_name", "salutation", "position", "department", "job_title", "brand_name", "organization_name",
        })

    def test_card_rejects_wrong_expired_or_resigned_tokens(self):
        self.assertEqual(self.post().status_code, 200)
        token = self.card_token()
        client = APIClient()
        birthday_token = signing.dumps({"employee_id": self.newcomer.pk}, salt="birthdays.animated-card")
        for bad in ({}, {"token": ""}, {"token": 5}, {"token": token + "x"}, {"token": birthday_token}):
            with self.subTest(bad=bad):
                self.assertEqual(client.post(CARD_URL, bad, format="json").status_code, 400)
        with patch("accounts.new_staff.CARD_TOKEN_MAX_AGE_SECONDS", -1):
            self.assertEqual(client.post(CARD_URL, {"token": token}, format="json").status_code, 410)
        Employee.objects.filter(pk=self.newcomer.pk).update(trang_thai=Employee.Status.NGHI_VIEC, is_active=False)
        self.assertEqual(client.post(CARD_URL, {"token": token}, format="json").status_code, 400)

    @override_settings(SIGNING_FRONTEND_URL="")
    def test_mail_is_not_sent_without_a_card_address(self):
        self.assertEqual(self.post().status_code, 502)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(NewStaffAnnouncement.objects.get(employee=self.newcomer).trang_thai, "LOI")

    @override_settings(
        DEBUG=False, MAILERS={"default": {"BACKEND": "django.core.mail.backends.console.EmailBackend"}}
    )
    def test_unconfigured_mail_server_is_not_recorded_as_sent(self):
        response = self.post()

        self.assertEqual(response.status_code, 502)
        self.assertEqual(NewStaffAnnouncement.objects.get(employee=self.newcomer).trang_thai, "LOI")

    def test_each_employee_is_announced_only_once(self):
        self.assertEqual(self.post().status_code, 200)
        again = self.post()

        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["detail"], "employees.messages.newStaffAlreadySent")
        self.assertEqual(len(mail.outbox), 1)

    def test_failed_delivery_is_recorded_and_can_be_retried(self):
        with patch("accounts.new_staff.EmailMultiAlternatives.send", side_effect=OSError("smtp down")):
            failed = self.post()
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(failed.json()["detail"], "employees.messages.newStaffSendFailed")
        self.assertEqual(NewStaffAnnouncement.objects.get(employee=self.newcomer).trang_thai, "LOI")

        retried = self.post(recipients="khac@example.test")
        self.assertEqual(retried.status_code, 200, retried.content)
        record = NewStaffAnnouncement.objects.get(employee=self.newcomer)
        self.assertEqual((record.trang_thai, record.email_nhan), ("DA_GUI", "khac@example.test"))

    def test_only_system_admin_may_send(self):
        group = Group.objects.create(name="Có quyền thêm CBNV")
        group.permissions.set(Permission.objects.filter(codename__in=["add_cbnv", "view_list_cbnv"]))
        user = Employee.objects.create_user(username="ns_user", password="Mk@123456789")
        user.groups.add(group)
        self.client.force_authenticate(user)

        self.assertEqual(self.post().status_code, 403)
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(NewStaffAnnouncement.objects.exists())

    def test_rejects_invalid_input_without_sending(self):
        too_many = "; ".join(f"n{i}@example.test" for i in range(21))
        text_file = SimpleUploadedFile("a.png", b"khong phai anh", content_type="image/png")
        big_file = SimpleUploadedFile("to.jpg", b"0" * (2 * 1024 * 1024 + 1), content_type="image/jpeg")
        cases = [
            ({"recipients": "  ;  "}, "employees.messages.newStaffRecipientsRequired"),
            ({"recipients": "tsc@example.test; sai-dia-chi"}, "employees.messages.newStaffRecipientInvalid"),
            ({"recipients": too_many}, "employees.messages.newStaffTooManyRecipients"),
            ({"salutation": "ANH"}, "employees.messages.newStaffSalutationRequired"),
            ({"photo": None}, "employees.messages.newStaffPhotoRequired"),
            ({"photo": text_file}, "employees.messages.newStaffPhotoInvalid"),
            ({"photo": photo("GIF", name="a.gif")}, "employees.messages.newStaffPhotoInvalid"),
            ({"photo": broken_png()}, "employees.messages.newStaffPhotoInvalid"),
            ({"photo": big_file}, "employees.messages.newStaffPhotoTooLarge"),
        ]
        for overrides, key in cases:
            with self.subTest(key=key):
                response = self.post(**overrides)
                self.assertEqual(response.status_code, 400, response.content)
                self.assertEqual(response.json()["detail"], key)
        self.assertEqual(len(mail.outbox), 0)
        self.assertFalse(NewStaffAnnouncement.objects.exists())

    def test_resigned_employee_is_not_announced(self):
        Employee.objects.filter(pk=self.newcomer.pk).update(trang_thai=Employee.Status.NGHI_VIEC, is_active=False)
        response = self.post()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "employees.messages.newStaffNotWorking")

    def test_bell_shows_announcement_to_every_signed_in_user_for_seven_days(self):
        self.post()
        viewer = Employee.objects.create_user(username="nguoi_xem", password="Mk@123456789")
        client = APIClient()
        self.assertEqual(client.get(NEW_STAFF_URL).status_code, 401)
        client.force_authenticate(viewer)

        results = client.get(NEW_STAFF_URL).json()["results"]
        self.assertEqual([item["ho_ten"] for item in results], ["Nguyễn Văn An"])
        self.assertEqual(set(results[0]), {"id", "ho_ten", "chuc_vu", "don_vi", "created_at"})

        NewStaffAnnouncement.objects.update(created_at=timezone.now() - timedelta(days=7, minutes=1))
        self.assertEqual(client.get(NEW_STAFF_URL).json()["results"], [])
        self.assertTrue(NewStaffAnnouncement.objects.exists())

    def test_database_removes_the_record_with_the_employee(self):
        self.post()
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
                "WHERE conrelid = 'accounts_new_staff_announcement'::regclass AND contype = 'f'"
            )
            definitions = " | ".join(row[0] for row in cursor.fetchall())
        self.assertIn("ON DELETE CASCADE", definitions)
        self.assertIn("ON DELETE SET NULL", definitions)

        self.newcomer.delete()
        self.assertFalse(NewStaffAnnouncement.objects.exists())
