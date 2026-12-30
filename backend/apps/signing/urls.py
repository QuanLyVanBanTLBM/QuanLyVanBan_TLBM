from django.urls import path

from . import views

app_name = "signing"

urlpatterns = [
    # Kiểm tra app đã được nối vào hệ thống
    path("ping/", views.ping_view, name="ping"),

    # Quy trình trình ký
    path("quy-trinh/", views.QuyTrinhListCreateView.as_view(), name="quy-trinh-list"),
    path("quy-trinh/<int:pk>/", views.QuyTrinhDetailView.as_view(), name="quy-trinh-detail"),
    path("quy-trinh/<int:pk>/kich-hoat/", views.QuyTrinhActionView.as_view(action="kich-hoat"), name="quy-trinh-kich-hoat"),
    path("quy-trinh/<int:pk>/ngung/", views.QuyTrinhActionView.as_view(action="ngung"), name="quy-trinh-ngung"),
    path("quy-trinh/<int:pk>/tiep-tuc/", views.QuyTrinhActionView.as_view(action="tiep-tuc"), name="quy-trinh-tiep-tuc"),
    path("quy-trinh/<int:pk>/nhan-ban/", views.QuyTrinhActionView.as_view(action="nhan-ban"), name="quy-trinh-nhan-ban"),

    # PIN ký: SMS OTP mặc định, email là kênh lựa chọn khi tạo/khôi phục PIN
    path("pin/", views.PinTrangThaiView.as_view(), name="pin-trang-thai"),
    path("pin/yeu-cau/", views.PinOtpYeuCauView.as_view(), name="pin-otp-yeu-cau"),
    path("pin/xac-nhan/", views.PinOtpXacNhanView.as_view(), name="pin-otp-xac-nhan"),
    path("pin/huy/", views.PinOtpHuyView.as_view(), name="pin-otp-huy"),

    # Ảnh chữ ký cá nhân (Issue #424)
    path("anh-chu-ky-ca-nhan/", views.AnhChuKyCaNhanView.as_view(), name="anh-chu-ky-ca-nhan"),
    path("anh-chu-ky-ca-nhan/tep/", views.AnhChuKyCaNhanTepView.as_view(), name="anh-chu-ky-ca-nhan-tep"),


    # Hồ sơ trình ký (Phase 7, #80)
    path("trinh-ky/", views.TrinhKyListCreateView.as_view(), name="trinh-ky-list"),
    path("trinh-ky/thong-ke/", views.ThongKeHoSoView.as_view(), name="trinh-ky-thong-ke"),
    path("trinh-ky/don-vi-ap-dung/", views.DonViApDungHoSoView.as_view(), name="trinh-ky-don-vi-ap-dung"),
    path("trinh-ky/<int:pk>/lien-ket-van-ban-di/", views.TrinhKyLienKetVanBanDiView.as_view(),
         name="trinh-ky-lien-ket-van-ban-di"),
    path("trinh-ky/<int:pk>/chuyen-van-ban-di-du-thao/", views.TrinhKyChuyenVanBanDiDuThaoView.as_view(),
         name="trinh-ky-chuyen-van-ban-di-du-thao"),
    path("trinh-ky/<int:pk>/chuyen-don-vi/", views.ChuyenDonViView.as_view(), name="trinh-ky-chuyen-don-vi"),
    path("trinh-ky/<int:pk>/tiep-nhan/", views.TiepNhanChuyenDonViView.as_view(), name="trinh-ky-tiep-nhan"),
    path("trinh-ky/<int:pk>/tra-lai-chuyen/", views.TraLaiChuyenDonViView.as_view(), name="trinh-ky-tra-lai-chuyen"),
    path("trinh-ky/<int:pk>/", views.TrinhKyDetailView.as_view(), name="trinh-ky-detail"),
    path("trinh-ky/<int:pk>/tep/", views.TrinhKyTepView.as_view(), name="trinh-ky-tep"),
    path("trinh-ky/<int:pk>/tep-da-ky/", views.TrinhKyTepDaKyView.as_view(), name="trinh-ky-tep-da-ky"),
    path("trinh-ky/<int:pk>/tham-khao/", views.TaiLieuThamKhaoListCreateView.as_view(), name="trinh-ky-tham-khao"),
    path("trinh-ky/<int:pk>/tham-khao/<int:tep_id>/", views.TaiLieuThamKhaoDetailView.as_view(),
         name="trinh-ky-tham-khao-detail"),
    path("trinh-ky/<int:pk>/gui/", views.TrinhKyActionView.as_view(action="gui"), name="trinh-ky-gui"),
    path("trinh-ky/<int:pk>/huy/", views.TrinhKyActionView.as_view(action="huy"), name="trinh-ky-huy"),
    path("trinh-ky/<int:pk>/trinh-lai/", views.TrinhKyActionView.as_view(action="trinh-lai"),
         name="trinh-ky-trinh-lai"),

    path("trinh-ky/<int:pk>/thay-nguoi-ky/", views.ThayNguoiKyView.as_view(), name="trinh-ky-thay-nguoi-ky"),

    # Quản trị quyền ký của tài khoản khác (#451)
    path("quan-tri/nguoi-dung/", views.QuanTriNguoiDungView.as_view(), name="quan-tri-nguoi-dung"),
    path("quan-tri/nguoi-dung/<int:pk>/otp-ky/", views.QuanTriOtpKyView.as_view(), name="quan-tri-otp-ky"),
    path("quan-tri/nguoi-dung/<int:pk>/khoa-quyen-ky/", views.QuanTriHanhDongView.as_view(action="khoa-quyen-ky"),
         name="quan-tri-khoa-quyen-ky"),
    path("quan-tri/nguoi-dung/<int:pk>/bat-lai-quyen-ky/", views.QuanTriHanhDongView.as_view(action="bat-lai-quyen-ky"),
         name="quan-tri-bat-lai-quyen-ky"),

    # Hành động người ký (Phase 8, #80)
    path("trinh-ky/<int:pk>/ky/otp/", views.YeuCauOtpKyView.as_view(), name="trinh-ky-otp"),
    path("trinh-ky/<int:pk>/ky/", views.HanhDongKyView.as_view(action="ky"), name="trinh-ky-ky"),
    path("trinh-ky/<int:pk>/tu-choi/", views.HanhDongKyView.as_view(action="tu-choi"), name="trinh-ky-tu-choi"),
    path("trinh-ky/<int:pk>/thu-hoi/", views.HanhDongKyView.as_view(action="thu-hoi"), name="trinh-ky-thu-hoi"),

    # Trả lại để sửa (lõi Phase 9, #80)
    path("trinh-ky/<int:pk>/yeu-cau-sua/", views.YeuCauSuaView.as_view(), name="trinh-ky-yeu-cau-sua"),
    path("trinh-ky/<int:pk>/trao-doi/", views.TraoDoiView.as_view(), name="trinh-ky-trao-doi"),
    path("trinh-ky/<int:pk>/binh-luan/", views.BinhLuanHoSoView.as_view(), name="trinh-ky-binh-luan"),
    path("trinh-ky/<int:pk>/binh-luan/tep/<int:tep_id>/", views.TepBinhLuanView.as_view(),
         name="trinh-ky-binh-luan-tep"),
    path("trinh-ky/<int:pk>/giai-quyet/", views.GiaiQuyetView.as_view(), name="trinh-ky-giai-quyet"),

    # Bằng chứng và tệp hoàn tất (lõi Phase 10, #80)
    path("trinh-ky/<int:pk>/bang-chung/", views.BangChungView.as_view(), name="trinh-ky-bang-chung"),
    path("trinh-ky/<int:pk>/tep-hoan-tat/", views.TepHoanTatView.as_view(), name="trinh-ky-tep-hoan-tat"),
    path("trinh-ky/<int:pk>/tao-lai-tep-hoan-tat/", views.TaoLaiTepHoanTatView.as_view(),
         name="trinh-ky-tao-lai-tep-hoan-tat"),
    path("trinh-ky/<int:pk>/anh-chu-ky/<int:chu_ky_id>/", views.AnhChuKyView.as_view(), name="trinh-ky-anh-chu-ky"),

    # Tìm tài khoản để cấu hình người ký (người quản lý quy trình)
    path("nguoi-dung/", views.NguoiDungView.as_view(), name="nguoi-dung"),
    path("nguoi-ky-co-quyen/", views.NguoiKyCoQuyenView.as_view(), name="nguoi-ky-co-quyen"),
    path("don-vi/", views.DonViView.as_view(), name="don-vi"),
    path("ban/", views.DanhSachBanView.as_view(), name="danh-sach-ban"),
    path("chuc-vu/", views.ChucVuView.as_view(), name="chuc-vu"),
    path("nhom-quyen/", views.NhomQuyenView.as_view(), name="nhom-quyen"),
    path("can-bo-theo-chuc-vu/", views.CanBoTheoChucVuView.as_view(), name="can-bo-theo-chuc-vu"),
    path("can-bo-theo-nhom-quyen/", views.CanBoTheoNhomQuyenView.as_view(), name="can-bo-theo-nhom-quyen"),
    path("thong-bao/", views.ThongBaoView.as_view(), name="thong-bao"),
    path("tai-lieu/", views.TaiLieuView.as_view(), name="tai-lieu"),
    # Hỗ trợ giao diện: người dùng hiện tại, chọn văn bản đi
    path("toi/", views.ToiView.as_view(), name="toi"),
    path("dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("thong-ke-ban/", views.ThongKeBanView.as_view(), name="thong-ke-ban"),
    path("van-ban-di/", views.VanBanDiView.as_view(), name="van-ban-di"),
]
