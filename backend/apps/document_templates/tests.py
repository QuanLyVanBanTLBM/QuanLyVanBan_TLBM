import atexit
import io
import re
import shutil
import tempfile
import openpyxl
from pathlib import Path
from datetime import date
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient
from organizations.models import DonVi

User = get_user_model()

TEMP_STORAGE_ROOT = tempfile.mkdtemp(prefix="templates-tests-")
atexit.register(shutil.rmtree, TEMP_STORAGE_ROOT, ignore_errors=True)

from document_templates.models import (
    DanhMucTaiLieu,
    LoaiTaiLieu,
    TaiLieuChiTiet,
    ChiTietTaiLieuAttachment,
    validate_document_file,
)


class DocumentTemplatesValidationTests(TestCase):
    """Kiểm tra logic validator file đính kèm (<20MB, định dạng cho phép)"""

    def test_valid_file_passes(self):
        file = SimpleUploadedFile("quy_che_2026.pdf", b"%PDF-1.4 sample content", content_type="application/pdf")
        # Không bắn ValidationError
        validate_document_file(file)

        docx_file = SimpleUploadedFile("bieu_mau.docx", b"docx sample content")
        validate_document_file(docx_file)

    def test_invalid_extension_raises_error(self):
        file = SimpleUploadedFile("malware.exe", b"binary content")
        with self.assertRaises(ValidationError) as ctx:
            validate_document_file(file)
        self.assertIn("không được hỗ trợ", str(ctx.exception))

        mp4_file = SimpleUploadedFile("video.mp4", b"video stream")
        with self.assertRaises(ValidationError) as ctx2:
            validate_document_file(mp4_file)
        self.assertIn("không được hỗ trợ", str(ctx2.exception))

    def test_oversized_file_raises_error(self):
        # Giả lập file lớn hơn 20MB
        class MockOversizedFile:
            name = "heavy_scan.pdf"
            size = 21 * 1024 * 1024  # 21MB

        with self.assertRaises(ValidationError) as ctx:
            validate_document_file(MockOversizedFile())
        self.assertIn("không được vượt quá 20MB", str(ctx.exception))


@override_settings(DOCUMENT_STORAGE_ROOT=TEMP_STORAGE_ROOT)
class DocumentTemplatesModelAndAPITests(TestCase):
    """Kiểm thử Model và API ViewSets cho Phân hệ Tài liệu & Biểu mẫu"""

    def setUp(self):
        self.client = APIClient()

        extra_user = {}
        if hasattr(User, 'ho_ten'):
            extra_user['ho_ten'] = 'Nguyen Chi Tin'
        else:
            extra_user['first_name'] = 'Chi Tin'
            extra_user['last_name'] = 'Nguyen'

        self.user = User.objects.create_user(
            username='chitin',
            password='password123',
            **extra_user
        )
        from django.contrib.auth.models import Permission
        for codename in [
            'view_loaitailieubieumau', 'add_loaitailieubieumau', 'change_loaitailieubieumau', 'delete_loaitailieubieumau',
            'view_tailieu', 'add_tailieu', 'change_tailieu', 'delete_tailieu',
        ]:
            perm, _ = Permission.objects.get_or_create(
                codename=codename,
                defaults={'name': codename}
            )
            self.user.user_permissions.add(perm)

        self.admin = User.objects.create_superuser(
            username='templates_admin_test',
            email='admin@example.com',
            password='adminpassword'
        )

        # Tạo Danh mục Cấp 1
        self.cat1 = DanhMucTaiLieu.objects.create(
            stt_uu_tien=1,
            ky_hieu='TLBM-CHUNG',
            ten_tai_lieu='Tài liệu, Biểu mẫu chung',
            nguoi_lap=self.admin
        )
        self.cat2 = DanhMucTaiLieu.objects.create(
            stt_uu_tien=2,
            ky_hieu='HS-BNS',
            ten_tai_lieu='Hồ sơ Ban Nhân sự',
            nguoi_lap=self.admin
        )

        # Tạo Loại Cấp 2
        self.type1 = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.cat1,
            ten_loai='Tài liệu bảo hiểm',
            is_public=True
        )
        self.type2 = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.cat1,
            ten_loai='Biểu mẫu bảo hiểm',
            is_public=True
        )
        self.type3 = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.cat2,
            ten_loai='Hồ sơ tuyển dụng',
            is_public=True
        )

        # Tạo file đính kèm mẫu
        self.sample_file = SimpleUploadedFile(
            "quy_dinh_2026.pdf",
            b"%PDF-1.4 test document content",
            content_type="application/pdf"
        )

        # Tạo Chi tiết tài liệu
        self.doc1 = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat1,
            ky_hieu='01/QĐ-BL-2026',
            tieu_de='Quy định bảo hiểm xe cơ giới 2026',
            ngay_dang=date(2026, 1, 15),
            noi_ban_hanh='Ban Giám Đốc',
            hieu_luc='CON_HIEU_LUC',
            file_dinh_kem=self.sample_file,
            hien_thi='TAT_CA',
            nguoi_tao=self.user
        )
        self.doc1.loai_tai_lieu.add(self.type1, self.type2)

        self.doc2 = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat2,
            ky_hieu='02/BM-NS-2025',
            tieu_de='Biểu mẫu ứng viên thử việc',
            ngay_dang=date(2025, 6, 20),
            noi_ban_hanh='Phòng Nhân sự',
            hieu_luc='HET_HIEU_LUC',
            file_dinh_kem=SimpleUploadedFile("bieu_mau_cu.docx", b"docx content"),
            hien_thi='NOI_BO_PHONG_BAN',
            nguoi_tao=self.user
        )
        self.doc2.loai_tai_lieu.add(self.type3)

    def test_model_tailieuchitiet_clean_validation(self):
        """Khi hieu_luc là HET_VA_THAY_THE thì bắt buộc có link_thay_the"""
        doc = TaiLieuChiTiet(
            dm_tai_lieu=self.cat1,
            tieu_de='Văn bản bị thay thế',
            ngay_dang=date(2026, 2, 1),
            hieu_luc='HET_VA_THAY_THE',
            link_thay_the='',  # Rỗng -> phải báo lỗi
            file_dinh_kem=SimpleUploadedFile("test.pdf", b"test")
        )
        with self.assertRaises(ValidationError):
            doc.clean()

        # Thêm link thay thế hợp lệ -> thành công
        doc.link_thay_the = 'https://example.com/vb-thay-the.pdf'
        doc.clean()

    def test_api_list_documents(self):
        """Khách vãng lai (ẩn danh) bị chặn với 401; Người dùng có quyền xem nhưng khác phòng ban chỉ thấy TAT_CA (Issue #222)"""
        self.client.force_authenticate(user=None)
        response_anon = self.client.get('/api/resources/documents/')
        self.assertEqual(response_anon.status_code, status.HTTP_401_UNAUTHORIZED)

        from django.contrib.auth.models import Permission
        other_viewer = User.objects.create_user(username='other_viewer_doc', password='password123')
        other_viewer.user_permissions.add(Permission.objects.get(codename='view_tailieu'))

        self.client.force_authenticate(user=other_viewer)
        response = self.client.get('/api/resources/documents/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [item['id'] for item in response.data] if isinstance(response.data, list) else [item['id'] for item in response.data.get('results', [])]
        self.assertIn(self.doc1.id, ids)
        self.assertNotIn(self.doc2.id, ids)

    def test_api_authenticated_user_sees_department_doc(self):
        """Người tạo xem được tài liệu nội bộ do mình tạo"""
        self.client.force_authenticate(user=self.user)
        response = self.client.get('/api/resources/documents/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [item['id'] for item in response.data] if isinstance(response.data, list) else [item['id'] for item in response.data.get('results', [])]
        self.assertIn(self.doc1.id, ids)
        self.assertIn(self.doc2.id, ids)

    def test_api_filtering(self):
        """Kiểm tra các bộ lọc: Cấp 1, Cấp 2, Hiệu lực, Năm, Search"""
        self.client.force_authenticate(user=self.admin)

        # Lọc theo Cấp 1: dm_tai_lieu=cat1.id
        res = self.client.get(f'/api/resources/documents/?dm_tai_lieu={self.cat1.id}')
        data = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['id'], self.doc1.id)

        # Lọc theo Cấp 2: loai_tai_lieu=type3.id
        res = self.client.get(f'/api/resources/documents/?loai_tai_lieu={self.type3.id}')
        data = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['id'], self.doc2.id)

        # Lọc theo năm: nam=2025
        res = self.client.get('/api/resources/documents/?nam=2025')
        data = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['id'], self.doc2.id)

        # Lọc theo hiệu lực: hieu_luc=CON_HIEU_LUC
        res = self.client.get('/api/resources/documents/?hieu_luc=CON_HIEU_LUC')
        data = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['id'], self.doc1.id)

        # Tìm kiếm theo từ khóa
        res = self.client.get('/api/resources/documents/?search=cơ giới')
        data = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['id'], self.doc1.id)

    def test_api_create_document(self):
        """Tạo mới tài liệu kèm upload file hợp lệ"""
        self.client.force_authenticate(user=self.user)
        new_file = SimpleUploadedFile("thong_bao_moi.pdf", b"%PDF-1.4 valid pdf", content_type="application/pdf")
        payload = {
            'dm_tai_lieu': self.cat1.id,
            'loai_tai_lieu': [self.type1.id, self.type2.id],
            'ky_hieu': '03/TB-2026',
            'tieu_de': 'Thông báo triển khai chữ ký số',
            'ngay_dang': '2026-03-01',
            'noi_ban_hanh': 'Ban Giám Đốc',
            'hieu_luc': 'CON_HIEU_LUC',
            'hien_thi': 'TAT_CA',
            'file_dinh_kem': new_file,
        }
        res = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res.data['tieu_de'], 'Thông báo triển khai chữ ký số')
        self.assertEqual(len(res.data['loai_tai_lieu']), 2)
        self.assertEqual(len(res.data['loai_tai_lieu_names']), 2)

    def test_api_create_document_invalid_extension_rejected(self):
        """Upload file đuôi không hợp lệ bị từ chối 400 Bad Request"""
        self.client.force_authenticate(user=self.user)
        bad_file = SimpleUploadedFile("danger.exe", b"binary content")
        payload = {
            'dm_tai_lieu': self.cat1.id,
            'tieu_de': 'Tài liệu độc hại',
            'ngay_dang': '2026-03-01',
            'file_dinh_kem': bad_file,
        }
        res = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('file_dinh_kem', res.data)

    def test_api_toggle_validity(self):
        """API toggle trạng thái hiệu lực"""
        self.client.force_authenticate(user=self.user)
        url = f'/api/resources/documents/{self.doc1.id}/toggle-validity/'
        res = self.client.post(url, {})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['hieu_luc'], 'HET_HIEU_LUC')

        # Đổi sang HET_VA_THAY_THE với link
        res2 = self.client.post(url, {
            'hieu_luc': 'HET_VA_THAY_THE',
            'link_thay_the': 'https://example.com/replacement.pdf'
        })
        self.assertEqual(res2.status_code, status.HTTP_200_OK)
        self.assertEqual(res2.data['hieu_luc'], 'HET_VA_THAY_THE')

    def test_api_export_excel(self):
        """Xuất danh sách tài liệu ra file Excel (.xlsx) chuẩn và đọc được bằng openpyxl"""
        self.client.force_authenticate(user=self.admin)
        res = self.client.get('/api/resources/documents/export-excel/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            res['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        self.assertIn('Danh_sach_tai_lieu_', res['Content-Disposition'])

        # Mở và đọc nội dung file Excel
        wb = openpyxl.load_workbook(io.BytesIO(res.content))
        self.assertIn("DanhSachTaiLieu", wb.sheetnames)
        ws = wb["DanhSachTaiLieu"]
        # Tiêu đề tại A1
        self.assertEqual(ws["A1"].value, "DANH SÁCH TÀI LIỆU VÀ BIỂU MẪU CHUNG")
        # Header tại row 4
        self.assertEqual(ws.cell(row=4, column=1).value, "STT")
        self.assertEqual(ws.cell(row=4, column=3).value, "Tiêu đề tài liệu")
        # Ít nhất có 2 dòng dữ liệu
        self.assertGreaterEqual(ws.max_row, 5)

    def test_api_export_excel_english(self):
        """Xuất danh sách tài liệu ra file Excel (.xlsx) với ngôn ngữ tiếng Anh (?lang=en)"""
        self.client.force_authenticate(user=self.admin)
        res = self.client.get('/api/resources/documents/export-excel/?lang=en')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn('Document_List_', res['Content-Disposition'])

        wb = openpyxl.load_workbook(io.BytesIO(res.content))
        self.assertIn("DocumentList", wb.sheetnames)
        ws = wb["DocumentList"]
        self.assertEqual(ws["A1"].value, "COMMON DOCUMENTS AND TEMPLATES DIRECTORY")
        self.assertEqual(ws.cell(row=4, column=1).value, "No.")
        self.assertEqual(ws.cell(row=4, column=3).value, "Document Title")
        self.assertGreaterEqual(ws.max_row, 5)

    def test_anonymous_user_cannot_create_or_modify_or_delete_document(self):
        """Khắc phục Lỗi 1 (P0): Người dùng ẩn danh không được phép POST, PATCH, DELETE"""
        self.client.force_authenticate(user=None)
        # Thử POST ẩn danh
        res_post = self.client.post('/api/resources/documents/', {'tieu_de': 'Tài liệu lậu'})
        self.assertEqual(res_post.status_code, status.HTTP_401_UNAUTHORIZED)

        # Thử PATCH ẩn danh
        res_patch = self.client.patch(f'/api/resources/documents/{self.doc1.id}/', {'tieu_de': 'Sửa lậu'})
        self.assertEqual(res_patch.status_code, status.HTTP_401_UNAUTHORIZED)

        # Thử DELETE ẩn danh
        res_del = self.client.delete(f'/api/resources/documents/{self.doc1.id}/')
        self.assertEqual(res_del.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_patch_cannot_overwrite_nguoi_tao(self):
        """Khắc phục Lỗi 2 (P1): PATCH không được phép ghi đè trường nguoi_tao"""
        self.client.force_authenticate(user=self.admin)
        other_user = User.objects.create_user(username='other_user', password='password123')
        original_creator_id = self.doc1.nguoi_tao_id

        res = self.client.patch(f'/api/resources/documents/{self.doc1.id}/', {
            'nguoi_tao': other_user.id
        })
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.doc1.refresh_from_db()
        # nguoi_tao phải giữ nguyên là người tạo ban đầu
        self.assertEqual(self.doc1.nguoi_tao_id, original_creator_id)

    def test_toggle_validity_missing_replacement_link_returns_400(self):
        """Khắc phục Lỗi 3 (P2): Đổi sang HET_VA_THAY_THE mà thiếu link thay thế phải trả về 400 Bad Request, không được bung lỗi 500"""
        self.client.force_authenticate(user=self.user)
        url = f'/api/resources/documents/{self.doc1.id}/toggle-validity/'
        res = self.client.post(url, {
            'hieu_luc': 'HET_VA_THAY_THE',
            'link_thay_the': ''  # Rỗng -> phải trả 400
        })
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('link_thay_the', res.data)

    def test_don_vi_id_and_con_hieu_luc_1_phan(self):
        """Kiểm tra trường don_vi_id và giá trị hiệu lực CON_HIEU_LUC_1_PHAN chuẩn DDL Base v1"""
        self.client.force_authenticate(user=self.user)
        don_vi_id = DonVi.objects.order_by("id").values_list("id", flat=True).first()
        doc = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat1,
            ky_hieu='05/HD-2026',
            tieu_de='Hướng dẫn nghiệp vụ một phần',
            ngay_dang=date(2026, 3, 1),
            hieu_luc='CON_HIEU_LUC_1_PHAN',
            don_vi_id=don_vi_id,
            hien_thi='NOI_BO_PHONG_BAN',
            nguoi_tao=self.user,
        )
        self.assertEqual(doc.hieu_luc, 'CON_HIEU_LUC_1_PHAN')
        self.assertEqual(doc.don_vi_id, don_vi_id)

        # Kiểm tra qua API detail
        res = self.client.get(f'/api/resources/documents/{doc.id}/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['hieu_luc'], 'CON_HIEU_LUC_1_PHAN')
        self.assertEqual(res.data['don_vi_id'], don_vi_id)

    def test_attachment_model_and_api(self):
        """Kiểm tra bảng records_chitiettailieu_attachment và API quản lý tệp đính kèm chuẩn DDL Base v1"""
        self.client.force_authenticate(user=self.user)
        # Tạo tệp đính kèm trực tiếp
        att = ChiTietTaiLieuAttachment.objects.create(
            document=self.doc1,
            name='phu_luc_01.pdf',
            path='/media/documents/templates/phu_luc_01.pdf',
            file_size=102400,
            mime_type='application/pdf',
            nguoi_tao=self.user,
        )
        self.assertEqual(att.document_id, self.doc1.id)
        self.assertFalse(att.is_deleted)
        self.assertEqual(att.nguoi_tao, self.user)
        self.assertIsNotNone(att.created_at)

        # Truy vấn danh sách attachment qua API
        res = self.client.get(f'/api/resources/attachments/?document={self.doc1.id}')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        items = res.data if isinstance(res.data, list) else res.data.get('results', [])
        self.assertTrue(any(item['name'] == 'phu_luc_01.pdf' for item in items))

        # Kiểm tra xóa mềm (soft delete)
        del_res = self.client.delete(f'/api/resources/attachments/{att.id}/')
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)
        att.refresh_from_db()
        self.assertTrue(att.is_deleted)

    def test_create_document_with_multiple_files(self):
        """Kiểm tra lưu tài liệu đính kèm nhiều file cùng lúc qua form-data"""
        self.client.force_authenticate(user=self.user)
        file1 = SimpleUploadedFile("bang_ke_01.xlsx", b"excel content", content_type="application/vnd.ms-excel")
        file2 = SimpleUploadedFile("huong_dan_01.pdf", b"%PDF-1.4 pdf content", content_type="application/pdf")
        payload = {
            'dm_tai_lieu': self.cat1.id,
            'loai_tai_lieu': [self.type1.id],
            'ky_hieu': '10/TB-MULTI-2026',
            'tieu_de': 'Thông báo kèm nhiều biểu mẫu',
            'ngay_dang': '2026-03-10',
            'noi_ban_hanh': 'Phòng Tổng Hợp',
            'hieu_luc': 'CON_HIEU_LUC',
            'hien_thi': 'TAT_CA',
            'files': [file1, file2],
        }
        res = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(res.data['attachments']), 2)
        names = [a['name'] for a in res.data['attachments']]
        self.assertIn('bang_ke_01.xlsx', names)
        self.assertIn('huong_dan_01.pdf', names)

    def test_uploaded_files_stored_in_shared_tree_and_viewable(self):
        """Tệp lưu ở mau-van-ban/YYYY/MM/DD/<uuid>.<ext>, giữ đuôi riêng của biểu mẫu; xem tệp đọc từ kho dùng chung"""
        self.client.force_authenticate(user=self.user)
        payload = {
            'dm_tai_lieu': self.cat1.id,
            'loai_tai_lieu': [self.type1.id],
            'ky_hieu': '11/TB-KHO-2026',
            'tieu_de': 'Biểu mẫu lưu kho dùng chung',
            'ngay_dang': '2026-03-10',
            'noi_ban_hanh': 'Phòng Tổng Hợp',
            'hieu_luc': 'CON_HIEU_LUC',
            'hien_thi': 'TAT_CA',
            'files': [
                SimpleUploadedFile("Bảng kê.XLSX", b"excel content"),
                SimpleUploadedFile("hướng dẫn.pdf", b"%PDF-1.4 pdf content", content_type="application/pdf"),
            ],
        }
        res = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        atts = {a['name']: a for a in res.data['attachments']}
        xlsx_path = atts['Bảng kê.XLSX']['path']
        self.assertTrue(re.fullmatch(r'/media/mau-van-ban/\d{4}/\d{2}/\d{2}/[0-9a-f]{32}\.xlsx', xlsx_path), xlsx_path)
        self.assertEqual((Path(TEMP_STORAGE_ROOT) / xlsx_path.removeprefix('/media/')).read_bytes(), b"excel content")

        view = self.client.get(f"/api/resources/attachments/{atts['hướng dẫn.pdf']['id']}/view/")
        self.assertEqual(view.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(view.streaming_content), b"%PDF-1.4 pdf content")

    def test_view_attachment_outside_storage_or_missing_returns_404(self):
        self.client.force_authenticate(user=self.user)
        for stored in ('/media/../../etc/passwd', '/media/mau-van-ban/2026/01/01/khong-con.pdf', '/media/documents/templates/cu.pdf'):
            att = ChiTietTaiLieuAttachment.objects.create(document=self.doc1, name='x.pdf', path=stored, nguoi_tao=self.user)
            res = self.client.get(f'/api/resources/attachments/{att.id}/view/')
            self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND, stored)

    def test_update_document_add_and_delete_attachments(self):
        """Kiểm tra cập nhật tài liệu: xóa file cũ và tải lên file mới, lọc bỏ soft-deleted"""
        self.client.force_authenticate(user=self.user)
        # Tạo trước 2 attachment cho doc1
        att1 = ChiTietTaiLieuAttachment.objects.create(
            document=self.doc1,
            name='file_cu_1.pdf',
            path='/media/documents/templates/file_cu_1.pdf',
            file_size=5000,
            mime_type='application/pdf',
            nguoi_tao=self.user,
        )
        att2 = ChiTietTaiLieuAttachment.objects.create(
            document=self.doc1,
            name='file_cu_2.pdf',
            path='/media/documents/templates/file_cu_2.pdf',
            file_size=6000,
            mime_type='application/pdf',
            nguoi_tao=self.user,
        )

        new_file = SimpleUploadedFile("file_moi.docx", b"docx content")
        # Gửi PATCH xóa att1 và thêm new_file
        payload = {
            'tieu_de': 'Quy định bảo hiểm xe cơ giới 2026 (Đã cập nhật)',
            'files': [new_file],
            'deleted_attachment_ids': [att1.id],
        }
        res = self.client.patch(f'/api/resources/documents/{self.doc1.id}/', payload, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        # Kiểm tra trong DB: att1 đã bị xóa mềm, att2 còn nguyên
        att1.refresh_from_db()
        self.assertTrue(att1.is_deleted)
        att2.refresh_from_db()
        self.assertFalse(att2.is_deleted)

        # Danh sách trả về không chứa att1, nhưng có att2 và file_moi.docx
        active_names = [a['name'] for a in res.data['attachments']]
        self.assertNotIn('file_cu_1.pdf', active_names)
        self.assertIn('file_cu_2.pdf', active_names)
        self.assertIn('file_moi.docx', active_names)

    def test_patch_document_json_dict_does_not_crash(self):
        """Kiểm tra gọi PATCH với JSON payload (request.data là dict thông thường) không bị AttributeError"""
        self.client.force_authenticate(user=self.user)
        res = self.client.patch(
            f'/api/resources/documents/{self.doc1.id}/',
            {'tieu_de': 'Tiêu đề cập nhật qua JSON'},
            format='json'
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['tieu_de'], 'Tiêu đề cập nhật qua JSON')

    def test_dynamic_validity_and_filtering(self):
        """Kiểm tra tính toán hiệu lực động theo thời gian thực và lọc theo hiệu lực"""
        from datetime import timedelta
        from django.utils import timezone
        today = timezone.localdate()

        # Tạo văn bản có ngày hết hạn trong tương lai (+10 ngày)
        future_doc = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat1,
            tieu_de='Văn bản hết hạn tương lai',
            ngay_dang=today,
            hieu_luc='HET_HIEU_LUC',
            ngay_het_hieu_luc=today + timedelta(days=10),
            hien_thi='TAT_CA',
            nguoi_tao=self.user
        )
        self.assertFalse(future_doc.is_expired)
        self.assertEqual(future_doc.effective_hieu_luc, 'CON_HIEU_LUC')

        # Tạo văn bản có ngày hết hạn trong quá khứ (-5 ngày)
        past_doc = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat1,
            tieu_de='Văn bản hết hạn quá khứ',
            ngay_dang=today - timedelta(days=30),
            hieu_luc='CON_HIEU_LUC',
            ngay_het_hieu_luc=today - timedelta(days=5),
            hien_thi='TAT_CA',
            nguoi_tao=self.user
        )
        self.assertTrue(past_doc.is_expired)
        self.assertEqual(past_doc.effective_hieu_luc, 'HET_HIEU_LUC')

        self.client.force_authenticate(user=self.user)

        # Lọc theo hieu_luc=CON_HIEU_LUC phải chứa future_doc và không chứa past_doc
        res_active = self.client.get('/api/resources/documents/?hieu_luc=CON_HIEU_LUC')
        self.assertEqual(res_active.status_code, status.HTTP_200_OK)
        active_items = res_active.data['results'] if isinstance(res_active.data, dict) else res_active.data
        active_ids = [d['id'] for d in active_items]
        self.assertIn(future_doc.id, active_ids)
        self.assertNotIn(past_doc.id, active_ids)

        # Lọc theo hieu_luc=HET_HIEU_LUC phải chứa past_doc và không chứa future_doc
        res_expired = self.client.get('/api/resources/documents/?hieu_luc=HET_HIEU_LUC')
        self.assertEqual(res_expired.status_code, status.HTTP_200_OK)
        expired_items = res_expired.data['results'] if isinstance(res_expired.data, dict) else res_expired.data
        expired_ids = [d['id'] for d in expired_items]
        self.assertIn(past_doc.id, expired_ids)
        self.assertNotIn(future_doc.id, expired_ids)

    def test_expiration_date_cannot_be_before_posted_date(self):
        self.client.force_authenticate(user=self.admin)
        from django.utils import timezone
        import datetime
        today = timezone.localdate()
        yesterday = today - datetime.timedelta(days=1)
        response = self.client.post('/api/resources/documents/', {
            'dm_tai_lieu': self.cat1.id,
            'loai_tai_lieu': [self.type1.id],
            'tieu_de': 'Tài liệu test ngày hết hạn không hợp lệ',
            'ngay_dang': today.strftime('%Y-%m-%d'),
            'ngay_het_hieu_luc': yesterday.strftime('%Y-%m-%d'),
            'hieu_luc': 'HET_HIEU_LUC',
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('ngay_het_hieu_luc', response.data)

    def test_search_by_specific_field(self):
        self.client.force_authenticate(user=self.admin)
        doc = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat1,
            tieu_de='Văn bản đặc biệt ABC',
            ky_hieu='99/QD-SPECIAL',
            noi_ban_hanh='Sở Kế hoạch Đầu tư',
            ngay_dang='2026-05-01',
            hieu_luc='CON_HIEU_LUC',
            nguoi_tao=self.admin
        )
        # Tìm theo search_field=code
        res = self.client.get('/api/resources/documents/?search=99/QD&search_field=code')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        items = res.data['results'] if isinstance(res.data, dict) else res.data
        ids = [d['id'] for d in items]
        self.assertIn(doc.id, ids)

        # Tìm theo search_field=title với từ khóa của code thì không thấy
        res_fail = self.client.get('/api/resources/documents/?search=99/QD&search_field=title')
        self.assertEqual(res_fail.status_code, status.HTTP_200_OK)
        items_fail = res_fail.data['results'] if isinstance(res_fail.data, dict) else res_fail.data
        ids_fail = [d['id'] for d in items_fail]
        self.assertNotIn(doc.id, ids_fail)

    def test_api_pagination_structure(self):
        """Kiểm tra cả 3 ViewSet và AttachmentViewSet đều trả về cấu trúc phân trang chuẩn (count, next, previous, results)"""
        self.client.force_authenticate(user=self.admin)

        # 1. Documents endpoint
        res_docs = self.client.get('/api/resources/documents/')
        self.assertEqual(res_docs.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res_docs.data, dict)
        self.assertIn('count', res_docs.data)
        self.assertIn('next', res_docs.data)
        self.assertIn('previous', res_docs.data)
        self.assertIn('results', res_docs.data)
        self.assertIsInstance(res_docs.data['results'], list)

        # 2. Categories endpoint
        res_cats = self.client.get('/api/resources/categories/')
        self.assertEqual(res_cats.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res_cats.data, dict)
        self.assertIn('count', res_cats.data)
        self.assertIn('next', res_cats.data)
        self.assertIn('previous', res_cats.data)
        self.assertIn('results', res_cats.data)
        self.assertIsInstance(res_cats.data['results'], list)

        # 3. Types endpoint
        res_types = self.client.get('/api/resources/types/')
        self.assertEqual(res_types.status_code, status.HTTP_200_OK)
        self.assertIsInstance(res_types.data, dict)
        self.assertIn('count', res_types.data)
        self.assertIn('next', res_types.data)
        self.assertIn('previous', res_types.data)
        self.assertIn('results', res_types.data)
        self.assertIsInstance(res_types.data['results'], list)

    def test_attachment_idor_protection(self):
        """Khách vãng lai và user khác không thể xem metadata, preview, view hoặc xóa tệp của tài liệu NOI_BO_PHONG_BAN (chống IDOR)"""
        extra_other = {'ho_ten': 'Other User'} if hasattr(User, 'ho_ten') else {'first_name': 'Other', 'last_name': 'User'}
        other_user = User.objects.create_user(
            username='stranger_dept',
            password='password123',
            **extra_other
        )
        from django.contrib.auth.models import Permission
        perm_view = Permission.objects.get(codename='view_tailieu')
        other_user.user_permissions.add(perm_view)

        # Tạo file đính kèm trên tài liệu nội bộ self.doc2
        secret_att = ChiTietTaiLieuAttachment.objects.create(
            document=self.doc2,
            name="bang_luong_mat.xlsx",
            path="templates/bang_luong_mat.xlsx",
            file_size=2048,
            mime_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            nguoi_tao=self.user,
        )

        # 1. Khách vãng lai (ẩn danh) - bị chặn 401 trên mọi endpoint attachments (Issue #222)
        self.client.logout()
        res_list = self.client.get('/api/resources/attachments/')
        self.assertEqual(res_list.status_code, status.HTTP_401_UNAUTHORIZED)

        res_detail = self.client.get(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_detail.status_code, status.HTTP_401_UNAUTHORIZED)

        res_view = self.client.get(f'/api/resources/attachments/{secret_att.id}/view/')
        self.assertEqual(res_view.status_code, status.HTTP_401_UNAUTHORIZED)

        res_preview = self.client.get(f'/api/resources/attachments/{secret_att.id}/preview/')
        self.assertEqual(res_preview.status_code, status.HTTP_401_UNAUTHORIZED)

        res_delete = self.client.delete(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_delete.status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Người dùng thuộc phòng ban/đơn vị khác
        self.client.force_authenticate(user=other_user)
        res_other_detail = self.client.get(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_other_detail.status_code, status.HTTP_404_NOT_FOUND)

        res_other_view = self.client.get(f'/api/resources/attachments/{secret_att.id}/view/')
        self.assertEqual(res_other_view.status_code, status.HTTP_404_NOT_FOUND)

        res_other_preview = self.client.get(f'/api/resources/attachments/{secret_att.id}/preview/')
        self.assertEqual(res_other_preview.status_code, status.HTTP_404_NOT_FOUND)

        res_other_del = self.client.delete(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_other_del.status_code, status.HTTP_404_NOT_FOUND)

        # 3. Người tạo hợp pháp (self.user) có quyền truy cập và xóa
        self.client.force_authenticate(user=self.user)
        res_owner_detail = self.client.get(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_owner_detail.status_code, status.HTTP_200_OK)

        res_owner_del = self.client.delete(f'/api/resources/attachments/{secret_att.id}/')
        self.assertEqual(res_owner_del.status_code, status.HTTP_204_NO_CONTENT)
        secret_att.refresh_from_db()
        self.assertTrue(secret_att.is_deleted)

    def test_upload_zip_and_rar_with_temporary_file(self):
        """Kiểm tra đính kèm tệp zip/rar dạng TemporaryUploadedFile (BufferedRandom) không bị lỗi deepcopy/pickle."""
        from django.core.files.uploadedfile import TemporaryUploadedFile
        from django.http import QueryDict
        from document_templates.serializers import TaiLieuChiTietSerializer

        self.client.force_authenticate(user=self.user)
        # 1. Test qua APIClient với SimpleUploadedFile .zip và .rar
        zip_file = SimpleUploadedFile("archive.zip", b"PK\x03\x04test_content", content_type="application/zip")
        rar_file = SimpleUploadedFile("archive.rar", b"Rar!test_content", content_type="application/x-rar-compressed")
        res = self.client.patch(
            f'/api/resources/documents/{self.doc1.id}/',
            {'files': [zip_file, rar_file]},
            format='multipart'
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        active_names = [a['name'] for a in res.data['attachments']]
        self.assertIn('archive.zip', active_names)
        self.assertIn('archive.rar', active_names)

        # 2. Test trực tiếp serializer với QueryDict immutable chứa TemporaryUploadedFile (tránh TypeError BufferedRandom)
        qd = QueryDict('tieu_de=TaiLieuTest&dm_tai_lieu=' + str(self.cat1.id) + '&ngay_dang=2026-10-30&ngay_het_hieu_luc=', mutable=True)
        tf = TemporaryUploadedFile('big_archive.zip', 'application/zip', 100, 'utf-8')
        tf.write(b'PK\x03\x04test')
        tf.seek(0)
        qd.setlist('files', [tf])
        qd._mutable = False  # Giả lập immutable QueryDict như trong production Django request

        serializer = TaiLieuChiTietSerializer(data=qd)
        self.assertTrue(serializer.is_valid(), serializer.errors)
        self.assertIsNone(serializer.validated_data.get('ngay_het_hieu_luc'))

    def test_types_default_ordering_newest_first_and_pagination_beyond_100(self):
        """Issue #819: Loại tài liệu mặc định trả về mới nhất trước (-id) và phân trang tiếp vượt mốc 100 bản ghi"""
        self.client.force_authenticate(user=self.admin)

        existing_count = LoaiTaiLieu.objects.count()
        total_to_create = max(0, 105 - existing_count)
        if total_to_create > 0:
            LoaiTaiLieu.objects.bulk_create([
                LoaiTaiLieu(
                    dm_tai_lieu=self.cat1,
                    ten_loai=f'Loại tài liệu mở rộng {idx + 1}',
                    is_public=True,
                )
                for idx in range(total_to_create)
            ])

        newest = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.cat1,
            ten_loai='Loại tài liệu mới nhất #819',
            is_public=True,
        )

        res_p1 = self.client.get('/api/resources/types/?page_size=100')
        self.assertEqual(res_p1.status_code, status.HTTP_200_OK)
        self.assertGreater(res_p1.data['count'], 100)
        self.assertIsNotNone(res_p1.data['next'])
        self.assertEqual(len(res_p1.data['results']), 100)
        # Bản ghi mới tạo phải nằm ngay vị trí đầu tiên trang 1
        self.assertEqual(res_p1.data['results'][0]['id'], newest.id)

        # Duyệt qua các trang tiếp theo để gom đủ 100% bản ghi vượt mốc 100
        all_ids = [item['id'] for item in res_p1.data['results']]
        page = 2
        next_link = res_p1.data['next']
        while next_link:
            res_next = self.client.get(f'/api/resources/types/?page={page}&page_size=100')
            self.assertEqual(res_next.status_code, status.HTTP_200_OK)
            all_ids.extend(item['id'] for item in res_next.data['results'])
            next_link = res_next.data['next']
            page += 1

        self.assertEqual(len(all_ids), res_p1.data['count'])
        self.assertEqual(len(set(all_ids)), res_p1.data['count'])
        # Vẫn hỗ trợ override ordering ascending qua query param
        res_asc = self.client.get('/api/resources/types/?ordering=id&page_size=100')
        self.assertEqual(res_asc.status_code, status.HTTP_200_OK)
        self.assertNotEqual(res_asc.data['results'][0]['id'], newest.id)


@override_settings(DOCUMENT_STORAGE_ROOT=TEMP_STORAGE_ROOT)
class DocumentTemplatesRBACPermissionsTests(TestCase):
    """Kiểm thử ma trận phân quyền RBAC (contract Issue #21) cho Tài liệu & Biểu mẫu"""

    def setUp(self):
        from django.contrib.auth.models import Permission
        self.client = APIClient()

        # 1. Plain user: không có bất kỳ quyền nào
        self.plain_user = User.objects.create_user(username="plain_user", password="password123")

        # 2. Creator user: có quyền add_tailieu
        self.creator_user = User.objects.create_user(username="creator_user", password="password123")
        perm_add, _ = Permission.objects.get_or_create(codename="add_tailieu", defaults={"name": "add_tailieu"})
        self.creator_user.user_permissions.add(perm_add)

        # 3. Editor user: có quyền change_tailieu
        self.editor_user = User.objects.create_user(username="editor_user", password="password123")
        perm_change, _ = Permission.objects.get_or_create(codename="change_tailieu", defaults={"name": "change_tailieu"})
        self.editor_user.user_permissions.add(perm_change)

        # 4. Deleter user: có quyền delete_tailieu
        self.deleter_user = User.objects.create_user(username="deleter_user", password="password123")
        perm_del, _ = Permission.objects.get_or_create(codename="delete_tailieu", defaults={"name": "delete_tailieu"})
        self.deleter_user.user_permissions.add(perm_del)

        # 5. Category manager: có quyền add_loaitailieubieumau, change_loaitailieubieumau, delete_loaitailieubieumau
        self.cat_user = User.objects.create_user(username="cat_user", password="password123")
        for c in ["add_loaitailieubieumau", "change_loaitailieubieumau", "delete_loaitailieubieumau"]:
            p, _ = Permission.objects.get_or_create(codename=c, defaults={"name": c})
            self.cat_user.user_permissions.add(p)

        # 6. Superuser
        self.superuser = User.objects.create_superuser(username="rbac_root", password="password123", email="root@example.com")

        # Dữ liệu ban đầu
        self.cat = DanhMucTaiLieu.objects.create(
            stt_uu_tien=1, ky_hieu="CAT-RBAC", ten_tai_lieu="Danh mục RBAC", nguoi_lap=self.superuser
        )
        self.type_item = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.cat, ten_loai="Loại RBAC", is_public=True
        )
        self.doc_by_creator = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat,
            ky_hieu="01/CREATOR",
            tieu_de="Tài liệu do creator tạo",
            ngay_dang=date(2026, 1, 1),
            hieu_luc="CON_HIEU_LUC",
            hien_thi="TAT_CA",
            file_dinh_kem=SimpleUploadedFile("doc1.pdf", b"%PDF content"),
            nguoi_tao=self.creator_user,
        )
        self.doc_by_admin = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat,
            ky_hieu="02/ADMIN",
            tieu_de="Tài liệu do admin tạo",
            ngay_dang=date(2026, 1, 2),
            hieu_luc="CON_HIEU_LUC",
            hien_thi="TAT_CA",
            file_dinh_kem=SimpleUploadedFile("doc2.pdf", b"%PDF content"),
            nguoi_tao=self.superuser,
        )

    def test_create_document_permission(self):
        """User thiếu add_tailieu nhận 403, có add_tailieu nhận 201"""
        payload = {
            'dm_tai_lieu': self.cat.id,
            'tieu_de': 'Tài liệu test quyền',
            'ngay_dang': '2026-03-01',
            'file_dinh_kem': SimpleUploadedFile("test.pdf", b"%PDF content", content_type="application/pdf"),
        }
        # 1. Plain user không có add_tailieu -> 403
        self.client.force_authenticate(user=self.plain_user)
        res_denied = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res_denied.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(res_denied.data.get('detail'), "roles.messages.permissionDenied")

        # 2. Creator user có add_tailieu -> 201
        self.client.force_authenticate(user=self.creator_user)
        payload['file_dinh_kem'] = SimpleUploadedFile("test2.pdf", b"%PDF content", content_type="application/pdf")
        res_ok = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res_ok.status_code, status.HTTP_201_CREATED)

    def test_update_document_permission(self):
        """Creator sửa được tài liệu của mình; người khác phải có change_tailieu mới sửa được"""
        # 1. Plain user sửa doc của creator -> 403
        self.client.force_authenticate(user=self.plain_user)
        res = self.client.patch(f'/api/resources/documents/{self.doc_by_creator.id}/', {'tieu_de': 'Sửa trái phép'})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Creator user sửa doc của chính mình -> 200
        self.client.force_authenticate(user=self.creator_user)
        res_self = self.client.patch(f'/api/resources/documents/{self.doc_by_creator.id}/', {'tieu_de': 'Creator tự sửa'})
        self.assertEqual(res_self.status_code, status.HTTP_200_OK)

        # 3. Creator user sửa doc của admin -> 403 (vì creator không có change_tailieu)
        res_other = self.client.patch(f'/api/resources/documents/{self.doc_by_admin.id}/', {'tieu_de': 'Sửa doc admin'})
        self.assertEqual(res_other.status_code, status.HTTP_403_FORBIDDEN)

        # 4. Editor user có change_tailieu sửa doc của người khác -> 200
        self.client.force_authenticate(user=self.editor_user)
        res_editor = self.client.patch(f'/api/resources/documents/{self.doc_by_creator.id}/', {'tieu_de': 'Editor sửa'})
        self.assertEqual(res_editor.status_code, status.HTTP_200_OK)

    def test_toggle_validity_permission(self):
        """Toggle validity yêu cầu change_tailieu hoặc chính là người tạo"""
        url_creator_doc = f'/api/resources/documents/{self.doc_by_creator.id}/toggle-validity/'
        url_admin_doc = f'/api/resources/documents/{self.doc_by_admin.id}/toggle-validity/'

        # Plain user -> 403
        self.client.force_authenticate(user=self.plain_user)
        res = self.client.post(url_creator_doc, {})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # Creator user toggle doc của mình -> 200
        self.client.force_authenticate(user=self.creator_user)
        res = self.client.post(url_creator_doc, {})
        self.assertEqual(res.status_code, status.HTTP_200_OK)

        # Creator user toggle doc của admin -> 403
        res = self.client.post(url_admin_doc, {})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_delete_document_permission(self):
        """Creator xóa được doc của mình; xóa doc người khác cần delete_tailieu hoặc superuser"""
        # 1. Plain user xóa doc creator -> 403
        self.client.force_authenticate(user=self.plain_user)
        res = self.client.delete(f'/api/resources/documents/{self.doc_by_creator.id}/')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Deleter user có delete_tailieu xóa doc admin -> 204
        self.client.force_authenticate(user=self.deleter_user)
        res = self.client.delete(f'/api/resources/documents/{self.doc_by_admin.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)

        # 3. Creator user xóa doc của chính mình -> 204
        self.client.force_authenticate(user=self.creator_user)
        res = self.client.delete(f'/api/resources/documents/{self.doc_by_creator.id}/')
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)

    def test_category_and_type_rbac_permissions(self):
        """Danh mục và Loại tài liệu: thêm, sửa, xóa yêu cầu quyền tương ứng"""
        # 1. Plain user thêm danh mục -> 403
        self.client.force_authenticate(user=self.plain_user)
        res_cat = self.client.post('/api/resources/categories/', {'ten_tai_lieu': 'DM Mới'})
        self.assertEqual(res_cat.status_code, status.HTTP_403_FORBIDDEN)

        res_type = self.client.post('/api/resources/types/', {'dm_tai_lieu': self.cat.id, 'ten_loai': 'Loại Mới'})
        self.assertEqual(res_type.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Cat user có quyền -> 201
        self.client.force_authenticate(user=self.cat_user)
        res_cat_ok = self.client.post('/api/resources/categories/', {'stt_uu_tien': 99, 'ten_tai_lieu': 'DM Mới Đạt'})
        self.assertEqual(res_cat_ok.status_code, status.HTTP_201_CREATED)
        new_cat_id = res_cat_ok.data['id']

        # Cat user sửa danh mục -> 200
        res_edit = self.client.patch(f'/api/resources/categories/{new_cat_id}/', {'ten_tai_lieu': 'DM Sửa'})
        self.assertEqual(res_edit.status_code, status.HTTP_200_OK)

        # Cat user xóa danh mục -> 204
        res_del = self.client.delete(f'/api/resources/categories/{new_cat_id}/')
        self.assertEqual(res_del.status_code, status.HTTP_204_NO_CONTENT)


    def test_issue_222_anonymous_read_all_endpoints_returns_401(self):
        """Issue #222: Khách vãng lai (ẩn danh) đọc bất kỳ endpoint nào cũng phải trả về 401 Unauthorized"""
        self.client.force_authenticate(user=None)
        endpoints = [
            '/api/resources/categories/',
            f'/api/resources/categories/{self.cat.id}/',
            '/api/resources/types/',
            f'/api/resources/types/{self.type_item.id}/',
            '/api/resources/documents/',
            f'/api/resources/documents/{self.doc_by_admin.id}/',
            '/api/resources/attachments/',
        ]
        for url in endpoints:
            with self.subTest(url=url):
                res = self.client.get(url)
                self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_issue_222_user_without_read_permission_returns_403(self):
        """Issue #222: Người dùng đăng nhập nhưng không có quyền xem bị chặn 403 Forbidden"""
        self.client.force_authenticate(user=self.plain_user)

        # Danh mục và Loại yêu cầu view_loaitailieubieumau
        res_cat = self.client.get('/api/resources/categories/')
        self.assertEqual(res_cat.status_code, status.HTTP_403_FORBIDDEN)
        res_cat_detail = self.client.get(f'/api/resources/categories/{self.cat.id}/')
        self.assertEqual(res_cat_detail.status_code, status.HTTP_403_FORBIDDEN)

        res_type = self.client.get('/api/resources/types/')
        self.assertEqual(res_type.status_code, status.HTTP_403_FORBIDDEN)
        res_type_detail = self.client.get(f'/api/resources/types/{self.type_item.id}/')
        self.assertEqual(res_type_detail.status_code, status.HTTP_403_FORBIDDEN)

        # Tài liệu và Attachment yêu cầu view_tailieu
        res_doc = self.client.get('/api/resources/documents/')
        self.assertEqual(res_doc.status_code, status.HTTP_403_FORBIDDEN)
        res_doc_detail = self.client.get(f'/api/resources/documents/{self.doc_by_admin.id}/')
        self.assertEqual(res_doc_detail.status_code, status.HTTP_403_FORBIDDEN)

        res_att = self.client.get('/api/resources/attachments/')
        self.assertEqual(res_att.status_code, status.HTTP_403_FORBIDDEN)

    def test_issue_222_user_with_read_permission_returns_200(self):
        """Issue #222: Người dùng có quyền view xem được danh sách và chi tiết"""
        from django.contrib.auth.models import Permission
        reader = User.objects.create_user(username="viewer_user", password="password123")
        perm_view_cat = Permission.objects.get(codename="view_loaitailieubieumau")
        perm_view_doc = Permission.objects.get(codename="view_tailieu")
        reader.user_permissions.add(perm_view_cat, perm_view_doc)

        self.client.force_authenticate(user=reader)
        self.assertEqual(self.client.get('/api/resources/categories/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get(f'/api/resources/categories/{self.cat.id}/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/resources/types/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get(f'/api/resources/types/{self.type_item.id}/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/resources/documents/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get(f'/api/resources/documents/{self.doc_by_admin.id}/').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/resources/attachments/').status_code, status.HTTP_200_OK)

    def test_cross_department_modification_blocked(self):
        """Cán bộ phòng ban khác không được sửa, xóa hoặc đổi hiệu lực tài liệu (RBAC sở hữu phòng ban)"""
        from django.contrib.auth.models import Permission
        from organizations.models import DonVi, KhoiKhuVuc
        from django.db.models import Max

        perm_view = Permission.objects.get(codename="view_tailieu")
        perm_change = Permission.objects.get(codename="change_tailieu")
        perm_delete = Permission.objects.get(codename="delete_tailieu")

        khoi = KhoiKhuVuc.objects.first() or KhoiKhuVuc.objects.create(ten="Khối RBAC Test")
        max_stt = (DonVi.objects.aggregate(m=Max("stt_uu_tien"))["m"] or 0)
        dv1 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 1, ten="Phòng Hành chính Quản trị")
        dv2 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 2, ten="Phòng Kế toán Tài chính")

        extra_u1 = {'ho_ten': 'Dept 1 User'} if hasattr(User, 'ho_ten') else {}
        u1 = User.objects.create_user(username="dept1_officer", password="password123", **extra_u1)
        u1.don_vi = dv1
        u1.don_vi_id = dv1.id
        u1.save()
        u1.user_permissions.add(perm_view, perm_change, perm_delete)

        extra_u2 = {'ho_ten': 'Dept 2 User'} if hasattr(User, 'ho_ten') else {}
        u2 = User.objects.create_user(username="dept2_officer", password="password123", **extra_u2)
        u2.don_vi = dv2
        u2.don_vi_id = dv2.id
        u2.save()
        u2.user_permissions.add(perm_view, perm_change, perm_delete)

        doc_dept1 = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat,
            ky_hieu="55/TB-HCNS",
            tieu_de="Quy trình văn phòng phẩm",
            ngay_dang=date(2026, 1, 1),
            noi_ban_hanh="Phòng Hành chính Quản trị",
            hieu_luc="CON_HIEU_LUC",
            hien_thi="TAT_CA",
            don_vi_id=dv1.id,
            nguoi_tao=u1,
        )

        # 1. Cán bộ đơn vị dv2 (khác phòng ban) cố sửa doc của đơn vị dv1 -> 403
        self.client.force_authenticate(user=u2)
        res_patch = self.client.patch(f'/api/resources/documents/{doc_dept1.id}/', {'tieu_de': 'Hacker sửa'})
        self.assertEqual(res_patch.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Cán bộ đơn vị dv2 cố đổi hiệu lực doc của đơn vị dv1 -> 403
        res_toggle = self.client.post(f'/api/resources/documents/{doc_dept1.id}/toggle-validity/', {'hieu_luc': 'HET_HIEU_LUC'})
        self.assertEqual(res_toggle.status_code, status.HTTP_403_FORBIDDEN)

        # 3. Cán bộ đơn vị dv2 cố xóa doc của đơn vị dv1 -> 403
        res_del = self.client.delete(f'/api/resources/documents/{doc_dept1.id}/')
        self.assertEqual(res_del.status_code, status.HTTP_403_FORBIDDEN)

        # 4. Cán bộ đơn vị dv1 (cùng phòng ban) sửa và đổi hiệu lực -> 200
        self.client.force_authenticate(user=u1)
        res_patch_ok = self.client.patch(f'/api/resources/documents/{doc_dept1.id}/', {'tieu_de': 'Cùng phòng sửa'})
        self.assertEqual(res_patch_ok.status_code, status.HTTP_200_OK)

        res_toggle_ok = self.client.post(f'/api/resources/documents/{doc_dept1.id}/toggle-validity/', {'hieu_luc': 'CON_HIEU_LUC_1_PHAN'})
        self.assertEqual(res_toggle_ok.status_code, status.HTTP_200_OK)

    def test_serializer_can_edit_and_can_delete_flags(self):
        """API serializer trả về can_edit và can_delete chính xác theo phòng ban của user đang gọi"""
        from django.contrib.auth.models import Permission
        from organizations.models import DonVi, KhoiKhuVuc
        from django.db.models import Max

        perm_view = Permission.objects.get(codename="view_tailieu")
        perm_change = Permission.objects.get(codename="change_tailieu")
        perm_delete = Permission.objects.get(codename="delete_tailieu")

        khoi = KhoiKhuVuc.objects.first() or KhoiKhuVuc.objects.create(ten="Khối RBAC Test 2")
        max_stt = (DonVi.objects.aggregate(m=Max("stt_uu_tien"))["m"] or 0)
        dv1 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 1, ten="Phòng Nghiên cứu 201")
        dv2 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 2, ten="Phòng Đào tạo 202")

        extra_u1 = {'ho_ten': 'Dept 101 User'} if hasattr(User, 'ho_ten') else {}
        u1 = User.objects.create_user(username="dept101_user", password="password123", **extra_u1)
        u1.don_vi = dv1
        u1.don_vi_id = dv1.id
        u1.save()
        u1.user_permissions.add(perm_view, perm_change, perm_delete)

        extra_u2 = {'ho_ten': 'Dept 102 User'} if hasattr(User, 'ho_ten') else {}
        u2 = User.objects.create_user(username="dept102_user", password="password123", **extra_u2)
        u2.don_vi = dv2
        u2.don_vi_id = dv2.id
        u2.save()
        u2.user_permissions.add(perm_view, perm_change, perm_delete)

        doc = TaiLieuChiTiet.objects.create(
            dm_tai_lieu=self.cat,
            ky_hieu="DOC-201",
            tieu_de="Tài liệu phòng 201",
            ngay_dang=date(2026, 1, 1),
            don_vi_id=dv1.id,
            nguoi_tao=u1,
        )

        # User thuộc đơn vị dv2 xem: can_edit=False, can_delete=False
        self.client.force_authenticate(user=u2)
        res_u2 = self.client.get(f'/api/resources/documents/{doc.id}/')
        self.assertEqual(res_u2.status_code, status.HTTP_200_OK)
        self.assertFalse(res_u2.data.get('can_edit'))
        self.assertFalse(res_u2.data.get('can_delete'))

        # User thuộc đơn vị dv1 xem: can_edit=True, can_delete=True
        self.client.force_authenticate(user=u1)
        res_u1 = self.client.get(f'/api/resources/documents/{doc.id}/')
        self.assertEqual(res_u1.status_code, status.HTTP_200_OK)
        self.assertTrue(res_u1.data.get('can_edit'))
        self.assertTrue(res_u1.data.get('can_delete'))

        # Superuser xem: can_edit=True, can_delete=True
        self.client.force_authenticate(user=self.superuser)
        res_root = self.client.get(f'/api/resources/documents/{doc.id}/')
        self.assertEqual(res_root.status_code, status.HTTP_200_OK)
        self.assertTrue(res_root.data.get('can_edit'))
        self.assertTrue(res_root.data.get('can_delete'))

def test_view_and_download_attachment_with_query_param_token(self):

        """Xác thực qua query param ?token=... khi mở tab mới xem hoặc tải tệp trực tiếp từ server"""

        import os

        from rest_framework_simplejwt.tokens import RefreshToken

        from django.contrib.auth.models import Permission

        from document_templates.models import template_disk_path



        viewer = User.objects.create_user(username="query_token_viewer", password="password123")

        perm_view = Permission.objects.get(codename="view_tailieu")

        viewer.user_permissions.add(perm_view)

        token = str(RefreshToken.for_user(viewer).access_token)



        # Tạo file đính kèm trên self.doc_by_creator (TAT_CA)

        att = ChiTietTaiLieuAttachment.objects.create(

            document=self.doc_by_creator,

            name="huong_dan.pdf",

            path="mau-van-ban/2026/03/10/huong_dan.pdf",

            file_size=1024,

            mime_type="application/pdf",

            nguoi_tao=self.creator_user,

        )



        self.client.logout()  # Đảm bảo không còn Authorization header

        # 1. Truy cập không có vé / không đăng nhập -> 401 Unauthorized
        res_no_token = self.client.get(f'/api/resources/attachments/{att.id}/view/')
        self.assertEqual(res_no_token.status_code, status.HTTP_401_UNAUTHORIZED)

        # 2. Truy cập bằng query param token cũ -> 401 Unauthorized (đã chặn hoàn toàn việc truyền access token qua URL)
        res_old_token = self.client.get(f'/api/resources/attachments/{att.id}/view/?token={token}')
        self.assertEqual(res_old_token.status_code, status.HTTP_401_UNAUTHORIZED)

        # 3. Chuẩn bị file trên đĩa
        disk_path = template_disk_path(att.path)
        if disk_path:
            os.makedirs(os.path.dirname(disk_path), exist_ok=True)
            with open(disk_path, 'wb') as f:
                f.write(b"%PDF-1.4 sample file")

        # 4. Người dùng đăng nhập hợp lệ xin vé xem tạm thời có chữ ký số (Signed Short-Lived Ticket)
        from rest_framework.test import APIClient
        auth_client = APIClient()
        auth_client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        res_ticket = auth_client.post(f'/api/resources/attachments/{att.id}/ticket/')
        self.assertEqual(res_ticket.status_code, status.HTTP_200_OK)
        ticket = res_ticket.data['ticket']
        self.assertTrue(ticket.startswith('vt_'))

        # 5. Mở xem tệp với vé hợp lệ -> 200 OK và inline disposition
        res_view = self.client.get(f'/api/resources/attachments/{att.id}/view/?ticket={ticket}')
        self.assertEqual(res_view.status_code, status.HTTP_200_OK)
        self.assertIn('inline', res_view.headers.get('Content-Disposition', ''))

        # 6. Trình duyệt tải các khối dữ liệu (chunks/range requests) trong thời hạn vé -> 200 OK
        res_stream = self.client.get(f'/api/resources/attachments/{att.id}/view/?ticket={ticket}')
        self.assertEqual(res_stream.status_code, status.HTTP_200_OK)

        # 7. Vé giả mạo / sai chữ ký mật mã -> 403 Forbidden
        res_bad_ticket = self.client.get(f'/api/resources/attachments/{att.id}/view/?ticket=vt_fake_xyz')
        self.assertEqual(res_bad_ticket.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn('không hợp lệ hoặc đã hết hạn', res_bad_ticket.data.get('detail', ''))

        # 8. Vé tạo cho tệp đính kèm khác -> 403 Forbidden ("Vé không áp dụng cho tài liệu này.")
        from django.core.signing import TimestampSigner
        signer = TimestampSigner(salt='doc_view_ticket')
        diff_payload = {'att_id': att.id + 9999, 'user_id': user.id}
        diff_ticket = f"vt_{signer.sign_object(diff_payload)}"
        res_diff = self.client.get(f'/api/resources/attachments/{att.id}/view/?ticket={diff_ticket}')
        self.assertEqual(res_diff.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn('không áp dụng', res_diff.data.get('detail', ''))

        # 9. Vé hết hạn (quá 60s) -> 403 Forbidden
        from unittest.mock import patch
        from django.core.signing import SignatureExpired
        with patch.object(TimestampSigner, 'unsign_object', side_effect=SignatureExpired('Signature expired')):
            res_expired = self.client.get(f'/api/resources/attachments/{att.id}/view/?ticket={ticket}')
            self.assertEqual(res_expired.status_code, status.HTTP_403_FORBIDDEN)
            self.assertIn('không hợp lệ hoặc đã hết hạn', res_expired.data.get('detail', ''))

        # 10. Cấp vé tải về và tải tệp thành công
        res_dl_ticket = auth_client.post(f'/api/resources/attachments/{att.id}/ticket/')
        self.assertEqual(res_dl_ticket.status_code, status.HTTP_200_OK)
        dl_ticket = res_dl_ticket.data['ticket']

        res_dl = self.client.get(f'/api/resources/attachments/{att.id}/download/?ticket={dl_ticket}')
        self.assertEqual(res_dl.status_code, status.HTTP_200_OK)
        self.assertIn('attachment', res_dl.headers.get('Content-Disposition', ''))


@override_settings(DOCUMENT_STORAGE_ROOT=TEMP_STORAGE_ROOT)
class MultiDepartmentVisibilityTests(TestCase):
    """Kiểm thử tính năng chọn nhiều phòng ban được hiển thị cho NOI_BO_PHONG_BAN (Issue #865)."""

    def setUp(self):
        self.client = APIClient()
        from django.contrib.auth.models import Permission
        from django.db.models import Max
        from accounts.models import Position
        from organizations.models import DonVi, KhoiKhuVuc

        khoi = KhoiKhuVuc.objects.first() or KhoiKhuVuc.objects.create(ten="Khối Test Multi-Dept")
        max_stt = DonVi.objects.aggregate(m=Max("stt_uu_tien"))["m"] or 0
        self.dv1 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 1, ten="Phòng Ban Hành 1")
        self.dv2 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 2, ten="Phòng Được Xem 2")
        self.dv3 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 3, ten="Phòng Được Xem 3")
        self.dv4 = DonVi.objects.create(khoi=khoi, stt_uu_tien=max_stt + 4, ten="Phòng Ngoài Phạm Vi 4")

        self.pos = Position.objects.create(
            display_order=Position.get_next_display_order(),
            name="Chuyên viên Test 865",
        )

        perm_view = Permission.objects.get(codename="view_tailieu")
        perm_add = Permission.objects.get(codename="add_tailieu")
        perm_change = Permission.objects.get(codename="change_tailieu")

        self.creator = User.objects.create_user(username="creator_865", password="pw", don_vi=self.dv1)
        self.creator.user_permissions.add(perm_view, perm_add, perm_change)

        self.dv1_colleague = User.objects.create_user(username="colleague_dv1_865", password="pw", don_vi=self.dv1)
        self.dv1_colleague.user_permissions.add(perm_view)

        self.dv2_viewer = User.objects.create_user(username="viewer_dv2_865", password="pw", don_vi=self.dv2)
        self.dv2_viewer.user_permissions.add(perm_view, perm_change)

        self.dv3_viewer = User.objects.create_user(username="viewer_dv3_865", password="pw", don_vi=self.dv3)
        self.dv3_viewer.user_permissions.add(perm_view)

        self.dv4_outsider = User.objects.create_user(username="outsider_dv4_865", password="pw", don_vi=self.dv4)
        self.dv4_outsider.user_permissions.add(perm_view)

        self.category = DanhMucTaiLieu.objects.create(
            stt_uu_tien=1,
            ten_tai_lieu="Danh mục Test 865",
            nguoi_lap=self.creator,
        )
        self.doc_type = LoaiTaiLieu.objects.create(
            dm_tai_lieu=self.category,
            ten_loai="Loại Test 865",
        )

    def test_multi_department_visibility_permissions_and_clearing(self):
        from accounts.models import EmployeeAssignment

        # 1. Không chọn phòng ban nào khi NOI_BO_PHONG_BAN -> 400 Bad Request
        self.client.force_authenticate(user=self.creator)
        bad_payload = {
            'dm_tai_lieu': self.category.id,
            'loai_tai_lieu': [self.doc_type.id],
            'tieu_de': 'Thiếu phòng ban hiển thị',
            'ngay_dang': '2026-12-03',
            'hieu_luc': 'CON_HIEU_LUC',
            'hien_thi': 'NOI_BO_PHONG_BAN',
            'don_vi_hien_thi': [],
            'file_dinh_kem': SimpleUploadedFile("empty_dept.pdf", b"%PDF-1.4 ok", content_type="application/pdf"),
        }
        res_bad = self.client.post('/api/resources/documents/', bad_payload, format='multipart')
        self.assertEqual(res_bad.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('don_vi_hien_thi', res_bad.data)

        # 2. Tạo tài liệu do dv1 tạo, chia sẻ xem riêng cho dv2 và dv3
        payload = {
            'dm_tai_lieu': self.category.id,
            'loai_tai_lieu': [self.doc_type.id],
            'ky_hieu': '865/NB-TEST',
            'tieu_de': 'Tài liệu nội bộ nhiều phòng ban',
            'ngay_dang': '2026-12-03',
            'noi_ban_hanh': self.dv1.ten,
            'don_vi_id': self.dv1.id,
            'hieu_luc': 'CON_HIEU_LUC',
            'hien_thi': 'NOI_BO_PHONG_BAN',
            'don_vi_hien_thi': [self.dv2.id, self.dv3.id, self.dv2.id],
            'file_dinh_kem': SimpleUploadedFile("noi_bo_865.pdf", b"%PDF-1.4 valid", content_type="application/pdf"),
        }
        res_create = self.client.post('/api/resources/documents/', payload, format='multipart')
        self.assertEqual(res_create.status_code, status.HTTP_201_CREATED)
        doc_id = res_create.data['id']
        self.assertEqual(set(res_create.data['don_vi_hien_thi']), {self.dv2.id, self.dv3.id})
        self.assertEqual(set(res_create.data['don_vi_hien_thi_names']), {self.dv2.ten, self.dv3.ten})
        att_id = res_create.data['attachments'][0]['id']

        # 3. dv2 và dv3 xem được tài liệu & lấy vé tệp đính kèm, nhưng không được sửa (can_edit=False, PATCH -> 403)
        self.client.force_authenticate(user=self.dv2_viewer)
        res_dv2 = self.client.get(f'/api/resources/documents/{doc_id}/')
        self.assertEqual(res_dv2.status_code, status.HTTP_200_OK)
        self.assertFalse(res_dv2.data['can_edit'])
        self.assertFalse(res_dv2.data['can_delete'])
        res_dv2_ticket = self.client.post(f'/api/resources/attachments/{att_id}/ticket/')
        self.assertEqual(res_dv2_ticket.status_code, status.HTTP_200_OK)
        res_dv2_patch = self.client.patch(f'/api/resources/documents/{doc_id}/', {'tieu_de': 'Sửa trái phép'})
        self.assertEqual(res_dv2_patch.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.dv3_viewer)
        self.assertEqual(self.client.get(f'/api/resources/documents/{doc_id}/').status_code, status.HTTP_200_OK)

        # 4. Phòng ban ngoài phạm vi (dv4) và đồng nghiệp dv1 không nằm trong danh sách hiển thị đều không xem được
        self.client.force_authenticate(user=self.dv4_outsider)
        self.assertEqual(self.client.get(f'/api/resources/documents/{doc_id}/').status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client.post(f'/api/resources/attachments/{att_id}/ticket/').status_code, status.HTTP_404_NOT_FOUND)

        self.client.force_authenticate(user=self.dv1_colleague)
        self.assertEqual(self.client.get(f'/api/resources/documents/{doc_id}/').status_code, status.HTTP_404_NOT_FOUND)

        # 5. Kiêm nhiệm tại dv3 mở khóa quyền xem cho nhân viên dv4
        EmployeeAssignment.objects.create(employee=self.dv4_outsider, don_vi=self.dv3, chuc_vu=self.pos)
        self.client.force_authenticate(user=self.dv4_outsider)
        self.assertEqual(self.client.get(f'/api/resources/documents/{doc_id}/').status_code, status.HTTP_200_OK)

        # 6. Export Excel chứa tên phòng ban hiển thị
        self.client.force_authenticate(user=self.creator)
        res_xls = self.client.get(f'/api/resources/documents/export-excel/?search=865/NB-TEST')
        self.assertEqual(res_xls.status_code, status.HTTP_200_OK)
        wb = openpyxl.load_workbook(io.BytesIO(res_xls.content))
        ws = wb["DanhSachTaiLieu"]
        scope_cell_val = str(ws.cell(row=5, column=11).value)
        self.assertIn(self.dv2.ten, scope_cell_val)
        self.assertIn(self.dv3.ten, scope_cell_val)

        # 7. Đổi phạm vi về TAT_CA -> tự động xóa danh sách don_vi_hien_thi
        res_public = self.client.patch(
            f'/api/resources/documents/{doc_id}/',
            {'hien_thi': 'TAT_CA'},
            format='multipart',
        )
        self.assertEqual(res_public.status_code, status.HTTP_200_OK)
        self.assertEqual(res_public.data['don_vi_hien_thi'], [])
        self.assertEqual(res_public.data['don_vi_hien_thi_names'], [])
