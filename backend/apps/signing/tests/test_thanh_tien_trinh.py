"""Thanh tiến trình ký: dữ liệu các cấp ký trên danh sách hồ sơ và chức vụ người ký khi xem trước quy trình."""

from signing.models import SigningRequest
from signing.serializers import TIEN_TRINH_NAP_TRUOC, QuyTrinhSerializer, TrinhKySerializer
from signing.views import _quy_trinh_xem_duoc

from .helpers import cap_quyen, tao_chuc_vu
from .test_trinh_ky_phase7 import BASE, TrinhKyBase


class TienTrinhDanhSachTests(TrinhKyBase):
    def dong(self, pk, client=None, hop="toi_gui"):
        r = (client or self.c).get(f"{BASE}/", {"hop": hop})
        self.assertEqual(r.status_code, 200, r.data)
        return next((h for h in r.data["results"] if h["id"] == pk), None)

    def test_ho_so_da_gui_tra_du_cac_cap_theo_thu_tu(self):
        pk = self.ho_so_da_gui()["id"]
        tien_trinh = self.dong(pk)["tien_trinh"]
        self.assertEqual([(c["cap_ky"], c["ten_cap_ky"], c["trang_thai"]) for c in tien_trinh],
                         [(1, "Kiểm tra", "DANG_KY"), (2, "Duyệt", "CHUA_MO")])
        self.assertEqual([n["ten_nguoi_ky"] for n in tien_trinh[0]["nguoi_ky"]], ["ke_toan", "phap_che"])
        self.assertEqual([n["trang_thai"] for n in tien_trinh[0]["nguoi_ky"]], ["CHO_KY", "CHO_KY"])
        self.assertIsNone(tien_trinh[1]["nguoi_ky"][0]["thoi_diem_mo"])

    def test_ho_so_nhap_chua_co_luot_thi_rong(self):
        pk = self.tao_nhap().data["id"]
        self.assertEqual(self.dong(pk)["tien_trinh"], [])

    def test_nguoi_khong_lien_quan_khong_nhan_du_lieu_tien_trinh(self):
        pk = self.ho_so_da_gui()["id"]
        for hop in ("tat_ca", "can_toi_ky", "toi_gui"):
            self.assertIsNone(self.dong(pk, self.client_cua(self.la), hop), hop)

    def test_du_lieu_nap_truoc_thi_khong_truy_van_theo_tung_ho_so(self):
        self.ho_so_da_gui()
        self.ho_so_da_gui()
        ho_so = list(SigningRequest.objects.prefetch_related(TIEN_TRINH_NAP_TRUOC))
        serializer = TrinhKySerializer()
        with self.assertNumQueries(0):
            for h in ho_so:
                self.assertEqual(len(serializer.get_tien_trinh(h)), 2)

    def test_ho_so_chua_nap_truoc_chi_nap_mot_lan_theo_ba_truy_van(self):
        pk = self.ho_so_da_gui()["id"]
        ho_so = SigningRequest.objects.get(pk=pk)
        with self.assertNumQueries(3):
            tien_trinh = TrinhKySerializer().get_tien_trinh(ho_so)
        self.assertEqual([c["cap_ky"] for c in tien_trinh], [1, 2])
        self.assertEqual([n["ten_nguoi_ky"] for n in tien_trinh[0]["nguoi_ky"]], ["ke_toan", "phap_che"])


class ChucVuNguoiKyQuyTrinhTests(TrinhKyBase):
    def test_quy_trinh_doc_chi_tiet_khong_truy_van_le_theo_nguoi_ky(self):
        cap_quyen(self.tao, "view_trinhky")
        tao = type(self.tao).objects.get(pk=self.tao.pk)
        quy_trinh = _quy_trinh_xem_duoc(tao).get(pk=self.process.pk)
        # Còn đúng một truy vấn: đếm số hồ sơ của quy trình (`so_ho_so`); cấp ký và người ký đã nạp trước
        with self.assertNumQueries(1):
            self.assertTrue(QuyTrinhSerializer(quy_trinh).data["cap_ky"])

    def test_nguoi_ky_cu_the_co_chuc_vu_de_xem_truoc(self):
        self.ky1.chuc_vu = self.position
        self.ky1.save(update_fields=["chuc_vu"])
        khac = tao_chuc_vu("Chuyên viên thẩm định")
        self.ky2.chuc_vu = khac
        self.ky2.save(update_fields=["chuc_vu"])
        cap_quyen(self.tao, "view_trinhky")
        tao = type(self.tao).objects.get(pk=self.tao.pk)  # nạp lại để bỏ bộ nhớ đệm quyền
        r = self.client_cua(tao).get("/api/v1/signing/quy-trinh/", {"trang_thai": "HOAT_DONG"})
        self.assertEqual(r.status_code, 200, r.data)
        nguoi_ky = r.data[0]["cap_ky"][0]["nguoi_ky"]
        self.assertEqual([n["chuc_vu_nguoi_ky"] for n in nguoi_ky], ["Trưởng phòng", khac.name])
