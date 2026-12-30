import re

from django.utils import timezone
from django.contrib.auth import get_user_model
from organizations.models import DonVi
from rest_framework import serializers

from . import enums
from .errors import SigningError
from .models import (
    SigningAttempt, SigningAuditLog, SigningChangeMessage, SigningChangeThread, SigningComment, SigningCommentFile,
    SigningProcess, SigningProcessStep, SigningProcessStepSigner, SigningReferenceFile, SigningRequest,
    SigningRequestStep, SigningRequestStepSigner,
)
from .services import chuyen_don_vi as chuyen_don_vi_service
from .services import quyen_ky as quyen_ky_service
from .services import thay_nguoi_ky as thay_nguoi_ky_service
from .services import trinh_ky as trinh_ky_service
from .tich_hop import to_chuc
from .tich_hop.van_ban import mo_ta_ho_so


# Giới hạn độ dài văn bản nhập tay (cột TextField không giới hạn); giao diện đặt `maxLength` bằng các số này
MAX_TRICH_YEU = 1000
MAX_GHI_CHU = 2000
MAX_LY_DO = 2000
MAX_TIN_NHAN = 2000
MA_QUY_TRINH = re.compile(r"[A-Za-z0-9_.\-]+")
MAX_SO_GIO_XU_LY = 24 * 365  # một năm; lớn hơn thì tràn cột integer hoặc vượt phạm vi ngày giờ
MAX_SO_NGAY_XU_LY = 365
MAX_SO_NGAY_HIEU_LUC = 3650


# ── Đầu vào: quy trình ───────────────────────────────────────────────────────


class NguoiKyInputSerializer(serializers.Serializer):
    thu_tu = serializers.IntegerField(min_value=0)
    nguoi_ky = serializers.PrimaryKeyRelatedField(
        queryset=get_user_model().objects.filter(is_active=True), required=False, allow_null=True
    )
    chuc_vu_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    nhom_quyen_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    pham_vi_chuc_vu = serializers.ChoiceField(choices=enums.PhamViChucVu.choices, required=False, allow_null=True)
    vai_tro_ky = serializers.ChoiceField(
        choices=enums.VaiTroKy.choices, required=False, default=enums.VaiTroKy.KY_CHINH
    )


class CapKyInputSerializer(serializers.Serializer):
    cap_ky = serializers.IntegerField(min_value=0)
    ten_cap_ky = serializers.CharField(max_length=255)
    thu_tu = serializers.IntegerField(min_value=0)
    don_vi_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    so_gio_xu_ly = serializers.IntegerField(min_value=0, max_value=MAX_SO_GIO_XU_LY, required=False, allow_null=True)
    ghi_chu = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")
    nguoi_ky = NguoiKyInputSerializer(many=True, required=False)

    def validate_nguoi_ky(self, danh_sach):
        """Một người (hoặc một chức vụ/nhóm quyền cùng phạm vi) chỉ xuất hiện một lần trong cấp: trùng thì hồ sơ không gửi được."""
        da_co = set()
        for n in danh_sach:
            if n.get("nguoi_ky"):
                khoa = ("nguoi", n["nguoi_ky"].pk)
            elif n.get("nhom_quyen_id") is not None:
                khoa = ("nhom_quyen", n.get("nhom_quyen_id"), n.get("pham_vi_chuc_vu") or enums.PhamViChucVu.TOAN_CO_QUAN)
            else:
                khoa = ("chuc_vu", n.get("chuc_vu_id"), n.get("pham_vi_chuc_vu") or enums.PhamViChucVu.DON_VI_NGUOI_TAO)
            if khoa in da_co:
                raise SigningError(code="nguoi_ky_trung_trong_cap", detail="Người ký bị trùng trong cùng một cấp.")
            da_co.add(khoa)
        return danh_sach


class QuyTrinhInputSerializer(serializers.Serializer):
    ma_quy_trinh = serializers.CharField(max_length=50)
    ten_quy_trinh = serializers.CharField(max_length=255)
    mo_ta = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")
    pham_vi = serializers.ChoiceField(choices=enums.PhamViQuyTrinh.choices)
    don_vi_ap_dung_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    so_ngay_xu_ly = serializers.IntegerField(min_value=1, max_value=MAX_SO_NGAY_XU_LY, required=False, allow_null=True)
    cau_hinh_nhac_han = serializers.JSONField(required=False, allow_null=True)
    so_ngay_hieu_luc = serializers.IntegerField(min_value=1, max_value=MAX_SO_NGAY_HIEU_LUC, required=False, allow_null=True)
    cap_ky = CapKyInputSerializer(many=True, required=False)

    def validate_ma_quy_trinh(self, ma):
        """Mã gồm chữ không dấu, số, `-`, `_`, `.`; khi sửa nháp (mã không đổi được) giữ nguyên mã đã có."""
        if not self.context.get("giu_ma_cu") and not MA_QUY_TRINH.fullmatch(ma):
            raise serializers.ValidationError("Chỉ gồm chữ không dấu, số, dấu gạch ngang, gạch dưới, dấu chấm.")
        return ma


# ── Đầu ra: quy trình ────────────────────────────────────────────────────────


class NguoiKyCauHinhSerializer(serializers.ModelSerializer):
    ten_nguoi_ky = serializers.SerializerMethodField()
    # Tên chức vụ theo Danh mục chức vụ của phân hệ CBNV (FK accounts_position)
    ten_chuc_vu = serializers.CharField(source="chuc_vu.name", read_only=True, default=None)
    ten_nhom_quyen = serializers.CharField(source="nhom_quyen.name", read_only=True, default=None)
    chuc_vu_nguoi_ky = serializers.SerializerMethodField()

    class Meta:
        model = SigningProcessStepSigner
        fields = [
            "id", "nguoi_ky", "ten_nguoi_ky", "chuc_vu_id", "ten_chuc_vu", "chuc_vu_nguoi_ky",
            "nhom_quyen_id", "ten_nhom_quyen", "pham_vi_chuc_vu", "vai_tro_ky", "thu_tu",
        ]

    def get_chuc_vu_nguoi_ky(self, obj):
        """Chức vụ hiện giữ của người ký cụ thể, để xem trước quy trình; rỗng khi cấu hình theo chức vụ/nhóm quyền."""
        return (to_chuc.ten_chuc_vu(obj.nguoi_ky) or None) if obj.nguoi_ky_id else None

    def get_ten_nguoi_ky(self, obj):
        """Tên để xem trước người ký trước khi gửi (UI); người ký theo chức vụ được xác định lúc gửi."""
        return to_chuc.ten_hien_thi(obj.nguoi_ky) if obj.nguoi_ky_id else None


class CapKyQuyTrinhSerializer(serializers.ModelSerializer):
    nguoi_ky = NguoiKyCauHinhSerializer(source="nguoi_ky_set", many=True, read_only=True)

    class Meta:
        model = SigningProcessStep
        fields = ["id", "cap_ky", "ten_cap_ky", "thu_tu", "don_vi_id", "so_gio_xu_ly",
                  "dang_ap_dung", "ghi_chu", "nguoi_ky"]


class QuyTrinhSerializer(serializers.ModelSerializer):
    cap_ky = CapKyQuyTrinhSerializer(source="cap_ky_set", many=True, read_only=True)
    ten_don_vi_ap_dung = serializers.CharField(source="don_vi_ap_dung.ten", read_only=True, default=None)
    so_ho_so = serializers.SerializerMethodField()

    class Meta:
        model = SigningProcess
        fields = ["id", "ma_quy_trinh", "ten_quy_trinh", "mo_ta", "phien_ban", "trang_thai", "pham_vi",
                  "don_vi_ap_dung_id", "ten_don_vi_ap_dung", "so_ngay_xu_ly", "so_ngay_hieu_luc", "hieu_luc_den", "het_han", "cau_hinh_nhac_han",
                  "create_by", "created_at",
                  "update_by", "update_at", "cap_ky", "so_ho_so"]

    def get_so_ho_so(self, obj):
        """Số hồ sơ trình ký (mọi trạng thái) dùng phiên bản quy trình này; còn hồ sơ thì không xóa được."""
        return SigningRequest.objects.filter(quy_trinh=obj).count()


class KhoaQuyenKySerializer(serializers.Serializer):
    thoi_han = serializers.ChoiceField(choices=list(quyen_ky_service.THOI_HAN_KHOA))
    ly_do = serializers.CharField(max_length=MAX_LY_DO)


class BatLaiQuyenKySerializer(serializers.Serializer):
    ly_do = serializers.CharField(max_length=MAX_LY_DO)


class PinOtpYeuCauSerializer(serializers.Serializer):
    pin_moi = serializers.RegexField(r"^\d{6}$")
    pin_xac_nhan = serializers.RegexField(r"^\d{6}$")
    kenh = serializers.ChoiceField(choices=(("SMS", "SMS"), ("EMAIL", "Email")), default="SMS")


class PinOtpXacNhanSerializer(serializers.Serializer):
    challenge_id = serializers.IntegerField(min_value=1)
    ma = serializers.RegexField(r"^\d{6}$")


class PinOtpHuySerializer(serializers.Serializer):
    challenge_id = serializers.IntegerField(min_value=1)


# ── Hồ sơ trình ký (Phase 7, #80) ────────────────────────────────────────────
# Không trả `vi_tri_luu_tep` (đường dẫn nội bộ); tệp tải qua API có kiểm quyền.


class DonViPhoiHopField(serializers.ListField):
    """Danh sách đơn vị phòng ban phối hợp; trong multipart gửi lặp lại trường, một giá trị rỗng nghĩa là bỏ hết."""

    def __init__(self, **kwargs):
        super().__init__(
            child=serializers.PrimaryKeyRelatedField(
                queryset=DonVi.objects.filter(is_public=True),
                error_messages={"does_not_exist": "Đơn vị phòng ban không tồn tại hoặc không còn hoạt động."},
            ),
            required=False, max_length=100, **kwargs,
        )

    def get_value(self, dictionary):
        gia_tri = super().get_value(dictionary)
        return [v for v in gia_tri if v != ""] if isinstance(gia_tri, list) else gia_tri


class TrinhKyTaoSerializer(serializers.Serializer):
    """Chọn một PDF đính kèm văn bản đi hoặc tải một PDF dự thảo chưa vào sổ."""

    document_type = serializers.ChoiceField(choices=enums.LoaiVanBan.choices, required=False, allow_null=True)
    van_ban_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    trich_yeu_van_ban = serializers.CharField(max_length=MAX_TRICH_YEU, required=False, allow_blank=True, default="")
    quy_trinh = serializers.PrimaryKeyRelatedField(queryset=SigningProcess.objects.all())
    don_vi = serializers.PrimaryKeyRelatedField(
        queryset=DonVi.objects.filter(is_public=True),
        required=True,
        allow_null=False,
        error_messages={
            "required": "Vui lòng chọn Đơn vị phòng ban.",
            "null": "Vui lòng chọn Đơn vị phòng ban.",
            "does_not_exist": "Đơn vị phòng ban không tồn tại hoặc không còn hoạt động.",
        },
    )
    don_vi_phoi_hop = DonViPhoiHopField()
    han_chot = serializers.DateTimeField(required=False, allow_null=True)
    ghi_chu = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")
    tep = serializers.FileField(required=False)
    tep_dinh_kem_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    tao_tu = serializers.IntegerField(min_value=1, required=False, allow_null=True)

    def validate(self, attrs):
        co_van_ban = attrs.get("van_ban_id") is not None
        co_tai_len = attrs.get("tep") is not None
        co_tep_dinh_kem = attrs.get("tep_dinh_kem_id") is not None
        if co_van_ban:
            loi = {}
            if not co_tep_dinh_kem:
                loi["tep_dinh_kem_id"] = "Chọn tệp PDF đính kèm của văn bản đi."
            if co_tai_len:
                loi["tep"] = "Văn bản đi có sẵn phải dùng tệp đính kèm trên bản ghi."
            if loi:
                raise serializers.ValidationError(loi)
        else:
            loi = {}
            if co_tep_dinh_kem:
                loi["tep_dinh_kem_id"] = "Chỉ chọn tệp đính kèm khi đã chọn văn bản đi."
            if not co_tai_len and attrs.get("tao_tu") is None:
                loi["tep"] = "Cần tải PDF dự thảo chưa vào sổ."
            if loi:
                raise serializers.ValidationError(loi)
        return attrs


class ChuyenDonViSerializer(serializers.Serializer):
    don_vi_nhan = serializers.PrimaryKeyRelatedField(
        queryset=DonVi.objects.filter(is_public=True),
        error_messages={"does_not_exist": "Đơn vị phòng ban không tồn tại hoặc không còn hoạt động."},
    )
    ghi_chu = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")


class TraLaiChuyenDonViSerializer(serializers.Serializer):
    ly_do = serializers.CharField(max_length=MAX_GHI_CHU)


class TiepNhanChuyenDonViSerializer(serializers.Serializer):
    quy_trinh = serializers.PrimaryKeyRelatedField(queryset=SigningProcess.objects.all())


class LienKetVanBanDiSerializer(serializers.Serializer):
    van_ban_id = serializers.IntegerField(min_value=1)


class ChuyenVanBanDiDuThaoSerializer(serializers.Serializer):
    so_hieu = serializers.CharField(max_length=255)
    trich_yeu = serializers.CharField(max_length=MAX_TRICH_YEU)
    noi_ban_hanh = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    nguoi_ky = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    chuc_vu = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    ngay_ban_hanh = serializers.DateField(required=False, allow_null=True, default=None)
    ten_loai_van_ban = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    danh_muc_ho_so = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    don_vi_nhan = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")
    ghi_chu = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")

    def validate_so_hieu(self, value):
        s = value.strip()
        if not s:
            raise serializers.ValidationError("Vui lòng nhập số, ký hiệu dự thảo.")
        return s

    def validate_trich_yeu(self, value):
        s = value.strip()
        if not s:
            raise serializers.ValidationError("Vui lòng nhập trích yếu văn bản.")
        return s


class TrinhKySuaSerializer(serializers.Serializer):
    han_chot = serializers.DateTimeField(required=False, allow_null=True)
    ghi_chu = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True)
    trich_yeu_van_ban = serializers.CharField(max_length=MAX_TRICH_YEU, required=False, allow_blank=True)
    quy_trinh = serializers.PrimaryKeyRelatedField(queryset=SigningProcess.objects.all(), required=False)
    don_vi = serializers.PrimaryKeyRelatedField(
        queryset=DonVi.objects.filter(is_public=True), required=False, allow_null=True
    )
    don_vi_phoi_hop = DonViPhoiHopField()
    tep = serializers.FileField(required=False)

    def validate(self, attrs):
        if "don_vi" in self.initial_data and attrs.get("don_vi") is None:
            raise serializers.ValidationError({"don_vi": "Vui lòng chọn Đơn vị phòng ban."})
        return attrs


class ViTriKySerializer(serializers.Serializer):
    """Khung ký theo tỷ lệ % của trang, gốc góc trên-trái (plan mục 3.2); khung phải nằm trọn trong trang."""

    trang_ky = serializers.IntegerField(min_value=1)
    toa_do_x = serializers.DecimalField(max_digits=7, decimal_places=4, min_value=0, max_value=100)
    toa_do_y = serializers.DecimalField(max_digits=7, decimal_places=4, min_value=0, max_value=100)
    chieu_rong_khung = serializers.DecimalField(max_digits=7, decimal_places=4, min_value=1, max_value=100)
    chieu_cao_khung = serializers.DecimalField(max_digits=7, decimal_places=4, min_value=1, max_value=100)

    def validate(self, attrs):
        if attrs["toa_do_x"] + attrs["chieu_rong_khung"] > 100 or attrs["toa_do_y"] + attrs["chieu_cao_khung"] > 100:
            raise serializers.ValidationError("Khung ký vượt ra ngoài trang.")
        return attrs


class ViTriKyJSONField(serializers.JSONField):
    """`vi_tri_ky` trong multipart (giải quyết yêu cầu sửa) gửi dạng chuỗi JSON."""

    def to_internal_value(self, data):
        data = super().to_internal_value(data)
        if not isinstance(data, dict):
            raise serializers.ValidationError("Phải là object {id: vị trí}.")
        loi, ket_qua = {}, {}
        for khoa, gia_tri in data.items():
            vi_tri = ViTriKySerializer(data=gia_tri)
            if vi_tri.is_valid():
                ket_qua[str(khoa)] = vi_tri.validated_data
            else:
                loi[str(khoa)] = vi_tri.errors
        if loi:
            raise serializers.ValidationError(loi)
        return ket_qua


class GuiTrinhKySerializer(serializers.Serializer):
    # {id người ký cấu hình: id tài khoản được chọn} khi chức vụ có nhiều ứng viên
    chon_nguoi_ky = serializers.DictField(child=serializers.IntegerField(min_value=1), required=False, default=dict)
    # {id người ký cấu hình: khung ký} do người tạo đặt trên bản xem trước
    vi_tri_ky = ViTriKyJSONField(required=False, default=dict)
    # Bắt buộc với hồ sơ trình lại (service kiểm)
    noi_dung_sua = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")


class HuyTrinhKySerializer(serializers.Serializer):
    ly_do = serializers.CharField(max_length=MAX_LY_DO, required=False, allow_blank=True, default="")


class TrinhLaiSerializer(serializers.Serializer):
    han_chot = serializers.DateTimeField(required=False, allow_null=True)


class ThayNguoiKySerializer(serializers.Serializer):
    nguoi_ky_id = serializers.IntegerField(min_value=1)
    nguoi_ky_moi_id = serializers.IntegerField(min_value=1)
    ly_do = serializers.CharField(max_length=MAX_LY_DO)


class NguoiKyLuotSerializer(serializers.ModelSerializer):
    chu_ky = serializers.SerializerMethodField()
    co_the_thay = serializers.SerializerMethodField()

    class Meta:
        model = SigningRequestStepSigner
        fields = ["id", "nguoi_ky", "ten_nguoi_ky", "ten_chuc_vu", "vai_tro_ky", "trang_thai",
                  "cau_hinh_nguoi_ky_id", "la_nhom_dai_dien",
                  "thoi_diem_mo", "ngay_ky", "ngay_tu_choi", "ly_do_tu_choi", "trang_ky", "toa_do_x", "toa_do_y", "chieu_rong_khung",
                  "chieu_cao_khung", "chu_ky", "co_the_thay"]

    def get_co_the_thay(self, obj):
        """Người dùng hiện tại được thay người ký này: người ký đang chờ ở cấp đang ký. Chỉ báo cho
        người tạo hoặc quản trị viên; người khác luôn nhận False."""
        ids = self.context.get("nguoi_ky_thay_duoc")
        return bool(ids) and obj.pk in ids

    def get_chu_ky(self, obj):
        """Bản xác nhận ký hiện hành (PIN, thời điểm, ghi chú và ảnh snapshot)."""
        ck = obj.chu_ky_hien_hanh
        if ck is None:
            return None
        return {"id": ck.pk, "ngay_ky": ck.ngay_ky, "ghi_chu_ky": ck.ghi_chu_ky, "ky_tre_han": ck.ky_tre_han,
                "so_giay_tre": ck.so_giay_tre, "phuong_thuc": ck.phuong_thuc,
                "co_anh_chu_ky": bool(ck.vi_tri_anh_chu_ky)}


class CapLuotSerializer(serializers.ModelSerializer):
    nguoi_ky = NguoiKyLuotSerializer(source="nguoi_ky_set", many=True, read_only=True)

    class Meta:
        model = SigningRequestStep
        fields = ["id", "cap_ky", "ten_cap_ky", "thu_tu", "trang_thai", "han_xu_ly", "thoi_diem_mo",
                  "thoi_diem_hoan_thanh", "nguoi_ky"]


class YeuCauSuaThreadSerializer(serializers.ModelSerializer):
    class Meta:
        model = SigningChangeThread
        fields = ["id", "nguoi_yeu_cau", "tieu_de", "ly_do", "trang_thai", "created_at", "thoi_diem_giai_quyet"]


class TinNhanSerializer(serializers.ModelSerializer):
    ten_nguoi_viet = serializers.SerializerMethodField()

    class Meta:
        model = SigningChangeMessage
        fields = ["id", "nguoi_viet", "ten_nguoi_viet", "noi_dung", "created_at"]
        read_only_fields = ["id", "nguoi_viet", "ten_nguoi_viet", "created_at"]

    def get_ten_nguoi_viet(self, obj):
        return to_chuc.ten_hien_thi(obj.nguoi_viet)


class LuotTrinhSerializer(serializers.ModelSerializer):
    cap_ky = CapLuotSerializer(source="cap_ky_set", many=True, read_only=True)
    yeu_cau_sua = YeuCauSuaThreadSerializer(source="yeu_cau_sua_set", many=True, read_only=True)
    ma_bam_bang_chung = serializers.SerializerMethodField()
    noi_dung_sua = serializers.SerializerMethodField()

    class Meta:
        model = SigningAttempt
        fields = ["id", "so_luot", "luot_truoc", "phien_ban_van_ban", "ma_bam_tai_lieu", "trang_thai", "ly_do",
                  "thoi_diem_gui", "thoi_diem_hoan_thanh", "thoi_diem_tu_choi", "thoi_diem_huy",
                  "trang_thai_tep_hoan_tat", "loi_tep_hoan_tat", "ma_bam_tep_hoan_tat", "ma_bam_bang_chung",
                  "cap_ky", "yeu_cau_sua", "noi_dung_sua"]

    def get_noi_dung_sua(self, obj):
        return trinh_ky_service.noi_dung_sua_cua(obj)

    def get_ma_bam_bang_chung(self, obj):
        manifest = obj.manifest_set.filter(trang_thai=enums.TrangThaiManifest.DA_CHOT).order_by("-id").first()
        return manifest.ma_bam_bang_chung if manifest else None


class NhatKyTrinhKySerializer(serializers.ModelSerializer):
    ten_nguoi_thuc_hien = serializers.SerializerMethodField()

    class Meta:
        model = SigningAuditLog
        fields = ["id", "hanh_dong", "nguoi_thuc_hien", "ten_nguoi_thuc_hien", "trang_thai_truoc", "trang_thai_sau",
                  "chi_tiet", "luot_trinh", "created_at"]

    def get_ten_nguoi_thuc_hien(self, obj):
        return to_chuc.ten_hien_thi(obj.nguoi_thuc_hien)


TIEN_TRINH_NAP_TRUOC = "luot_trinh_set__cap_ky_set__nguoi_ky_set"
DON_VI_NAP_TRUOC = ("don_vi_phoi_hop", "chuyen_don_vi_set__don_vi_nhan", "chuyen_don_vi_set__ho_so_moi_set")


class TrinhKySerializer(serializers.ModelSerializer):
    ma_quy_trinh = serializers.CharField(source="quy_trinh.ma_quy_trinh", read_only=True)
    ten_quy_trinh = serializers.CharField(source="quy_trinh.ten_quy_trinh", read_only=True)
    so_ngay_xu_ly = serializers.IntegerField(source="quy_trinh.so_ngay_xu_ly", read_only=True, default=None)
    ten_don_vi = serializers.SerializerMethodField()
    ten_nguoi_tao = serializers.SerializerMethodField()
    van_ban = serializers.SerializerMethodField()
    don_vi_phoi_hop = serializers.SerializerMethodField()
    chuyen_don_vi = serializers.SerializerMethodField()
    dang_cho = serializers.SerializerMethodField()
    tien_trinh = serializers.SerializerMethodField()

    class Meta:
        model = SigningRequest
        fields = ["id", "document_type", "van_ban_id", "so_hieu_van_ban", "trich_yeu_van_ban", "van_ban", "quy_trinh", "ma_quy_trinh", "ten_quy_trinh",
                  "phien_ban_quy_trinh", "so_ngay_xu_ly", "don_vi", "ten_don_vi", "don_vi_phoi_hop",
                  "so_ho_so", "so_ban_chuyen", "chuyen_don_vi", "trang_thai", "han_chot", "ngay_gui", "ngay_hoan_thanh",
                  "ngay_tu_choi", "ly_do_tu_choi", "ngay_huy", "ly_do_huy", "ghi_chu", "ho_so_goc",
                  "phien_ban_van_ban", "ma_bam_tai_lieu", "create_by", "ten_nguoi_tao", "created_at", "update_at",
                  "dang_cho", "tien_trinh", "trang_thai_luot", "qua_han", "qua_han_cap", "han_xu_ly_cap", "so_binh_luan",
                  "xem_trao_doi"]
        read_only_fields = fields

    trang_thai_luot = serializers.SerializerMethodField()
    qua_han = serializers.SerializerMethodField()
    qua_han_cap = serializers.SerializerMethodField()
    han_xu_ly_cap = serializers.SerializerMethodField()
    so_binh_luan = serializers.SerializerMethodField()
    xem_trao_doi = serializers.SerializerMethodField()

    def get_xem_trao_doi(self, obj):
        """Người dùng hiện tại xem được trao đổi nội bộ của hồ sơ, không chỉ nội dung văn bản."""
        ids = self.context.get("ids_xem_trao_doi")
        if ids is not None:
            return obj.pk in ids
        request = self.context.get("request")
        if request is None:
            return True
        nho = self.context.setdefault("xem_trao_doi_da_tinh", {})
        if obj.pk not in nho:
            nho[obj.pk] = trinh_ky_service.trao_doi_xem_duoc(request.user).filter(pk=obj.pk).exists()
        return nho[obj.pk]

    def get_so_binh_luan(self, obj):
        dem_map = self.context.get("so_binh_luan_map")
        if dem_map is not None:
            return dem_map.get(obj.pk, 0)
        return obj.binh_luan_set.count() if self.get_xem_trao_doi(obj) else 0

    def get_ten_don_vi(self, obj):
        if obj.don_vi_id and obj.don_vi:
            return obj.don_vi.ten
        return None

    def get_don_vi_phoi_hop(self, obj):
        return [{"id": d.pk, "ten": d.ten} for d in sorted(obj.don_vi_phoi_hop.all(), key=lambda d: (d.stt_uu_tien, d.pk))]

    def get_chuyen_don_vi(self, obj):
        """Lượt chuyển đang hiệu lực. Không trả mã hay trạng thái hồ sơ của đơn vị nhận: đơn vị chuyển không xem được."""
        chuyen = chuyen_don_vi_service.luot_chuyen_hien_hanh(obj)
        if chuyen is None:
            return None
        return {"ten_don_vi_nhan": chuyen.don_vi_nhan.ten, "ghi_chu": chuyen.ghi_chu, "created_at": chuyen.created_at,
                "da_tiep_nhan": chuyen_don_vi_service.ho_so_tiep_nhan(chuyen) is not None}

    def get_trang_thai_luot(self, obj):
        """Trạng thái lượt trình hiện hành (YEU_CAU_SUA: hồ sơ đang trả lại để sửa dù hồ sơ vẫn CHO_KY)."""
        return obj.luot_trinh_set.order_by("-so_luot").values_list("trang_thai", flat=True).first()

    def get_qua_han(self, obj):
        """Hồ sơ chờ ký đã qua hạn chót, hoặc có cấp đang ký đã qua hạn xử lý (cùng điều kiện thẻ lọc "quá hạn")."""
        if obj.trang_thai != enums.TrangThaiYeuCau.CHO_KY:
            return False
        bay_gio = timezone.now()
        return bool(obj.han_chot and obj.han_chot < bay_gio) or SigningRequestStep.objects.filter(
            luot_trinh__trinh_ky=obj, trang_thai=enums.TrangThaiCapKy.DANG_KY, han_xu_ly__lt=bay_gio).exists()

    def get_qua_han_cap(self, obj):
        """Chỉ trễ hạn ở cấp ký đang mở (hạn chót tổng thể của hồ sơ chưa qua hoặc không có)."""
        if obj.trang_thai != enums.TrangThaiYeuCau.CHO_KY:
            return False
        bay_gio = timezone.now()
        if obj.han_chot and obj.han_chot < bay_gio:
            return False
        return SigningRequestStep.objects.filter(
            luot_trinh__trinh_ky=obj, trang_thai=enums.TrangThaiCapKy.DANG_KY, han_xu_ly__lt=bay_gio).exists()

    def get_han_xu_ly_cap(self, obj):
        """Hạn xử lý của cấp ký đang mở hiện hành (nếu có)."""
        if obj.trang_thai != enums.TrangThaiYeuCau.CHO_KY:
            return None
        return SigningRequestStep.objects.filter(
            luot_trinh__trinh_ky=obj, trang_thai=enums.TrangThaiCapKy.DANG_KY
        ).values_list("han_xu_ly", flat=True).first()

    def get_ten_nguoi_tao(self, obj):
        return to_chuc.ten_hien_thi(obj.create_by)

    def get_van_ban(self, obj):
        """Số hiệu, trích yếu của văn bản trình ký: văn bản đi (đọc qua lớp tích hợp Nhóm 2; rỗng khi chưa đọc được)
        hoặc nội dung nhập tay."""
        return mo_ta_ho_so(obj)

    def get_tien_trinh(self, obj):
        """Các cấp ký của lượt trình hiện hành cho thanh tiến trình; hồ sơ nháp chưa có lượt nên rỗng.
        Duyệt trên dữ liệu đã nạp trước (`TIEN_TRINH_NAP_TRUOC`) để không truy vấn thêm theo từng hồ sơ."""
        if "luot_trinh_set" in getattr(obj, "_prefetched_objects_cache", {}):
            luot = max(obj.luot_trinh_set.all(), key=lambda x: x.so_luot, default=None)
        else:  # nơi chưa nạp trước (chi tiết, tạo, gửi): nạp một lần các cấp và người ký của lượt mới nhất
            luot = obj.luot_trinh_set.prefetch_related("cap_ky_set__nguoi_ky_set").order_by("-so_luot").first()
        if luot is None:
            return []
        return [{
            "cap_ky": cap.cap_ky,
            "ten_cap_ky": cap.ten_cap_ky,
            "trang_thai": cap.trang_thai,
            "nguoi_ky": [{
                "id": n.pk, "ten_nguoi_ky": n.ten_nguoi_ky, "ten_chuc_vu": n.ten_chuc_vu,
                "trang_thai": n.trang_thai, "thoi_diem_mo": n.thoi_diem_mo, "ngay_ky": n.ngay_ky,
            } for n in sorted(cap.nguoi_ky_set.all(), key=lambda n: n.pk)],
        } for cap in sorted(luot.cap_ky_set.all(), key=lambda c: (c.thu_tu, c.cap_ky))]

    def get_dang_cho(self, obj):
        """Người ký đang được mở và chờ ký trên lượt trình hiện hành."""
        if obj.trang_thai != enums.TrangThaiYeuCau.CHO_KY:
            return []
        return list(SigningRequestStepSigner.objects.filter(
            buoc_ky__luot_trinh__trinh_ky=obj, buoc_ky__luot_trinh__trang_thai=enums.TrangThaiLuotTrinh.CHO_KY,
            buoc_ky__trang_thai=enums.TrangThaiCapKy.DANG_KY, trang_thai=enums.TrangThaiNguoiKy.CHO_KY,
            thoi_diem_mo__isnull=False,
        ).values("id", "nguoi_ky", "ten_nguoi_ky", "vai_tro_ky"))


class TaiLieuThamKhaoSerializer(serializers.ModelSerializer):
    ten_nguoi_tai_len = serializers.SerializerMethodField()

    class Meta:
        model = SigningReferenceFile
        fields = ["id", "ten_tep", "loai_noi_dung", "kich_thuoc", "ma_bam", "nguoi_tai_len", "ten_nguoi_tai_len", "created_at"]
        read_only_fields = fields

    def get_ten_nguoi_tai_len(self, obj):
        return to_chuc.ten_hien_thi(obj.nguoi_tai_len)


# Nhật ký có `chi_tiet` là ý kiến nội bộ của người xử lý (ghi chú khi ký, yêu cầu sửa, lý do thay người ký, nội dung đã sửa)
NHAT_KY_CO_Y_KIEN = ("KY", "YEU_CAU_SUA", "THAY_NGUOI_KY", *trinh_ky_service.NHAT_KY_NOI_DUNG_SUA)


class TrinhKyChiTietSerializer(TrinhKySerializer):
    luot_trinh = serializers.SerializerMethodField()
    lich_su = serializers.SerializerMethodField()
    tai_lieu_tham_khao = serializers.SerializerMethodField()

    class Meta(TrinhKySerializer.Meta):
        fields = TrinhKySerializer.Meta.fields + ["luot_trinh", "lich_su", "tai_lieu_tham_khao", "chuoi_phien_ban",
                                                  "thao_tac", "ho_so_cu"]
        read_only_fields = fields

    ho_so_cu = serializers.SerializerMethodField()
    chuoi_phien_ban = serializers.SerializerMethodField()
    thao_tac = serializers.SerializerMethodField()

    def get_chuoi_phien_ban(self, obj):
        request = self.context.get("request")
        ds = chuyen_don_vi_service.chuoi_phien_ban(obj, request.user) if request is not None else []
        return [{"id": h.pk, "so_ho_so": h.so_ho_so, "so_ban_chuyen": h.so_ban_chuyen, "ten_don_vi": h.don_vi.ten if h.don_vi_id else None,
                 "trang_thai": h.trang_thai} for h in ds]

    def get_ho_so_cu(self, obj):
        """Hồ sơ cũ mà hồ sơ này được tạo từ đó (tạo mới dựa trên, hoặc tiếp nhận chuyển đơn vị); None khi người dùng
        không xem được hồ sơ cũ."""
        request = self.context.get("request")
        cu_id = obj.tao_tu_id or (obj.chuyen_tu.trinh_ky_id if obj.chuyen_tu_id else None)
        if request is None or cu_id is None:
            return None
        cu = trinh_ky_service.trinh_ky_xem_duoc(request.user).filter(pk=cu_id).first()
        return None if cu is None else {"id": cu.pk, "so_ho_so": cu.so_ho_so, "so_ban_chuyen": cu.so_ban_chuyen}

    def get_thao_tac(self, obj):
        """Thao tác theo đơn vị phòng ban mà người dùng hiện tại làm được; máy chủ kiểm lại khi thực hiện."""
        request = self.context.get("request")
        if request is None:
            return {}
        nguoi = request.user
        return {"huy": trinh_ky_service.duoc_huy(obj, nguoi),
                "chuyen_don_vi": chuyen_don_vi_service.duoc_chuyen(obj, nguoi),
                "thu_hoi_chuyen": chuyen_don_vi_service.duoc_thu_hoi(obj, nguoi),
                "tiep_nhan": chuyen_don_vi_service.duoc_tiep_nhan(obj, nguoi),
                "tra_lai_chuyen": chuyen_don_vi_service.duoc_tra_lai(obj, nguoi)}

    def get_tai_lieu_tham_khao(self, obj):
        ds = SigningReferenceFile.objects.filter(trinh_ky=obj).select_related("nguoi_tai_len").order_by("created_at", "id")
        return TaiLieuThamKhaoSerializer(ds, many=True).data

    def get_luot_trinh(self, obj):
        luot = obj.luot_trinh_set.order_by("-so_luot").prefetch_related("cap_ky_set__nguoi_ky_set")
        context = dict(self.context)
        request = context.get("request")
        if request is not None:
            context["nguoi_ky_thay_duoc"] = thay_nguoi_ky_service.ids_thay_duoc(obj, request.user)
        ket_qua = LuotTrinhSerializer(luot, many=True, context=context).data
        if not self.get_xem_trao_doi(obj):
            for muc in ket_qua:
                muc["yeu_cau_sua"], muc["ly_do"], muc["noi_dung_sua"] = [], "", ""
                for nguoi in (n for cap in muc["cap_ky"] for n in cap["nguoi_ky"]):
                    if nguoi["chu_ky"]:
                        nguoi["chu_ky"]["ghi_chu_ky"] = ""
        return ket_qua

    def get_lich_su(self, obj):
        ket_qua = NhatKyTrinhKySerializer(SigningAuditLog.objects.filter(trinh_ky=obj).select_related("nguoi_thuc_hien")
                                          .order_by("id"), many=True).data
        if not self.get_xem_trao_doi(obj):
            for muc in ket_qua:
                if muc["hanh_dong"] in NHAT_KY_CO_Y_KIEN:
                    muc["chi_tiet"] = ""
        return ket_qua


# ── Hành động người ký (Phase 8, #80) ────────────────────────────────────────


class CauHinhOtpKySerializer(serializers.Serializer):
    bat = serializers.BooleanField()


class YeuCauOtpKySerializer(serializers.Serializer):
    hash_tai_lieu = serializers.RegexField(r"^[0-9a-f]{64}$")


class XacNhanOtpKySerializer(serializers.Serializer):
    challenge_id = serializers.UUIDField()
    ma = serializers.RegexField(r"^[0-9]{6}$")


class KySerializer(YeuCauOtpKySerializer):
    pin = serializers.RegexField(r"^\d{6}$", required=False)
    otp = XacNhanOtpKySerializer(required=False)
    ghi_chu_ky = serializers.CharField(max_length=MAX_GHI_CHU, required=False, allow_blank=True, default="")

    def validate(self, attrs):
        if ("pin" in attrs) == ("otp" in attrs):
            raise serializers.ValidationError("Chọn một phương thức xác nhận ký.")
        return attrs


class TuChoiSerializer(serializers.Serializer):
    ly_do_tu_choi = serializers.CharField(max_length=MAX_LY_DO)


class YeuCauSuaSerializer(serializers.Serializer):
    tieu_de = serializers.CharField(max_length=255)
    ly_do = serializers.CharField(max_length=MAX_LY_DO)


class TinNhanInputSerializer(serializers.Serializer):
    noi_dung = serializers.CharField(max_length=MAX_TIN_NHAN)


class BinhLuanInputSerializer(serializers.Serializer):
    # Được để trống khi tin nhắn có tệp đính kèm (service kiểm)
    noi_dung = serializers.CharField(max_length=MAX_TIN_NHAN, required=False, allow_blank=True, default="")


class TepBinhLuanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SigningCommentFile
        fields = ["id", "ten_tep", "loai_noi_dung", "kich_thuoc"]
        read_only_fields = fields


class BinhLuanHoSoSerializer(serializers.ModelSerializer):
    tep_dinh_kem = TepBinhLuanSerializer(source="tep_dinh_kem_set", many=True, read_only=True)
    ten_nguoi_gui = serializers.SerializerMethodField()
    chuc_vu_nguoi_gui = serializers.SerializerMethodField()

    class Meta:
        model = SigningComment
        fields = ["id", "trinh_ky", "nguoi_gui", "ten_nguoi_gui", "chuc_vu_nguoi_gui", "noi_dung", "tep_dinh_kem",
                  "created_at"]
        read_only_fields = fields

    def get_ten_nguoi_gui(self, obj):
        return to_chuc.ten_hien_thi(obj.nguoi_gui)

    def get_chuc_vu_nguoi_gui(self, obj):
        return to_chuc.ten_chuc_vu(obj.nguoi_gui) or None



class GiaiQuyetSerializer(serializers.Serializer):
    tep = serializers.FileField()
    noi_dung_sua = serializers.CharField(max_length=MAX_GHI_CHU)
    # {id dòng người ký của lượt hiện hành: khung ký}; bỏ trống thì giữ vị trí của lượt trước
    vi_tri_ky = ViTriKyJSONField(required=False, default=dict)

