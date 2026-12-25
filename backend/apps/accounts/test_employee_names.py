"""Họ tên và chức danh CBNV được chuẩn hóa ở mọi đường nhập: thêm mới, sửa, import Excel."""
import unicodedata
from io import BytesIO

import openpyxl
from django.test import SimpleTestCase

from accounts.models import Employee
from accounts.names import has_unsupported_name_characters, normalize_job_title, normalize_person_name
from accounts.test_employees import EmployeeBaseTestCase

NAMES = {
    "trần Thị Diểm My": "Trần Thị Diểm My",
    "  NGUYỄN   văn\u00a0AN ": "Nguyễn Văn An",
    "đỗ minh hoa": "Đỗ Minh Hoa",
    unicodedata.normalize("NFD", "nguyễn đức ổn"): "Nguyễn Đức Ổn",
    "\u200bLê Bình": "Lê Bình",
    "Ｎｇｕｙễｎ An": "Nguyễn An",
    "𝐓𝐫ầ𝐧 𝑩ì𝒏𝒉": "Trần Bình",
    "h'hen niê": "H'Hen Niê",
    "y-bhăm": "Y-Bhăm",
    "Ronald McDonald": "Ronald McDonald",
}


class PersonNameRulesTests(SimpleTestCase):
    def test_every_word_starts_with_a_capital_letter(self):
        for raw, expected in NAMES.items():
            with self.subTest(raw=raw):
                name = normalize_person_name(raw)
                self.assertEqual(name, expected)
                self.assertEqual(normalize_person_name(name), name)
                self.assertFalse(has_unsupported_name_characters(name))

    def test_text_in_old_vietnamese_fonts_or_symbols_is_detected(self):
        for raw in ("NguyÔn V¨n An", "TrÇn ThÞ B×nh µ", "An 🎉", "Анна", "<b>An</b>"):
            with self.subTest(raw=raw):
                self.assertTrue(has_unsupported_name_characters(normalize_person_name(raw)))

    def test_job_title_only_changes_the_first_letter(self):
        self.assertEqual(normalize_job_title(" chuyên  viên IT "), "Chuyên viên IT")
        self.assertEqual(normalize_job_title("  "), "")


class EmployeeNameEntryTests(EmployeeBaseTestCase):
    def setUp(self):
        super().setUp()
        self.client.force_authenticate(user=self.admin_user)

    def create(self, **overrides):
        data = {
            "ho_ten": "Người Thử", "email": "ten.thu@baolong.vn", "ngay_sinh": "1990-01-01",
            "don_vi_id": self.don_vi_1.id, "chuc_vu_id": self.cv_chuyen_vien.id, **overrides,
        }
        return self.client.post(self.employee_list_url, data, format="json")

    def test_create_and_update_store_the_normalized_name_and_title(self):
        response = self.create(ho_ten="trần  Thị DIỂM My", chuc_danh="chuyên viên IT")
        self.assertEqual(response.status_code, 201, response.content)
        employee = Employee.objects.get(email="ten.thu@baolong.vn")
        self.assertEqual((employee.ho_ten, employee.chuc_danh), ("Trần Thị Diểm My", "Chuyên viên IT"))

        response = self.client.patch(
            f"{self.employee_list_url}{employee.pk}/", {"ho_ten": "lê thị hoa", "chuc_danh": "kỹ sư"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        employee.refresh_from_db()
        self.assertEqual((employee.ho_ten, employee.chuc_danh), ("Lê Thị Hoa", "Kỹ sư"))

    def test_create_and_update_reject_names_typed_in_an_old_font(self):
        response = self.create(ho_ten="NguyÔn V¨n An")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["ho_ten"], ["employees.messages.nameInvalidCharacters"])
        response = self.client.patch(
            f"{self.employee_list_url}{self.normal_user.pk}/", {"ho_ten": "NguyÔn V¨n An"}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def import_name(self, name, title):
        workbook = openpyxl.Workbook()
        sheet = workbook.active
        sheet.append(["STT", "Họ và tên (*)", "Ngày sinh (*)", "Email (*)", "Số điện thoại", "Tên Đơn vị / Phòng ban (*)",
                      "Tên Chức vụ (*)", "Chức danh", "Trạng thái", "Ghi chú"])
        sheet.append([1, name, "1990-01-01", "ten.import@baolong.vn", "0912345670", self.don_vi_1.ten,
                      self.cv_chuyen_vien.name, title, "Đang làm việc", ""])
        content = BytesIO()
        workbook.save(content)
        content.seek(0)
        content.name = "cbnv.xlsx"
        return self.client.post(self.import_url, {"file": content}, format="multipart")

    def test_import_normalizes_names_and_reports_old_font_rows(self):
        response = self.import_name("NguyÔn V¨n An", "")
        self.assertIn("employees.messages.nameInvalidCharacters", response.content.decode())
        self.assertFalse(Employee.objects.filter(email="ten.import@baolong.vn").exists())

        response = self.import_name("PHẠM văn bình", "trưởng nhóm")
        self.assertEqual(response.status_code, 201, response.content)
        employee = Employee.objects.get(email="ten.import@baolong.vn")
        self.assertEqual((employee.ho_ten, employee.chuc_danh), ("Phạm Văn Bình", "Trưởng nhóm"))
