from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from . import enums
from .errors import ImmutableEvidenceError

User = settings.AUTH_USER_MODEL
DB_NOW = models.Func(function="now", output_field=models.DateTimeField())


def sha256_or_null(field):
    """CHECK: giá trị rỗng (NULL) hoặc SHA-256 hex 64 ký tự thường."""
    return Q(**{f"{field}__isnull": True}) | Q(**{f"{field}__regex": r"^[0-9a-f]{64}$"})


# ─────────────────────────────────────────────────────────────────────────────
# Phase 2 — model chỉ phụ thuộc người dùng
# ─────────────────────────────────────────────────────────────────────────────


class SigningProcess(models.Model):
    # Tên cột theo DDL chuẩn hóa (#96, quy ước #68): db_column giữ nguyên tên thuộc tính và API.
    ma_quy_trinh = models.CharField(max_length=50)
    ten_quy_trinh = models.CharField(max_length=255)
    mo_ta = models.TextField(blank=True, db_default="", default="")
    phien_ban = models.PositiveSmallIntegerField(db_default=1, default=1)
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiQuyTrinh.choices, db_default="NHAP", default=enums.TrangThaiQuyTrinh.NHAP
    )
    pham_vi = models.CharField(max_length=20, choices=enums.PhamViQuyTrinh.choices)
    # Bắt buộc khi PHONG_BAN, rỗng khi CONG_TY (#80 mục A). FK organizations_donvi theo DDL.
    don_vi_ap_dung = models.ForeignKey(
        "organizations.DonVi", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    so_ngay_xu_ly = models.PositiveIntegerField(null=True, blank=True)
    # Ngày cuối còn hiệu lực (tính cả ngày đó); trống là không thời hạn.
    hieu_luc_den = models.DateField(null=True, blank=True)
    cau_hinh_nhac_han = models.JSONField(null=True, blank=True)
    create_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+", db_column="nguoi_tao_id")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    update_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_column="nguoi_cap_nhat_id"
    )
    update_at = models.DateTimeField(auto_now=True, db_column="updated_at", db_default=DB_NOW)

    class Meta:
        db_table = "signing_process"
        constraints = [
            models.UniqueConstraint(fields=["ma_quy_trinh", "phien_ban"], name="uq_signing_process_ma_phien_ban"),
            models.CheckConstraint(
                condition=(Q(pham_vi=enums.PhamViQuyTrinh.PHONG_BAN) & Q(don_vi_ap_dung_id__isnull=False))
                | (Q(pham_vi=enums.PhamViQuyTrinh.CONG_TY) & Q(don_vi_ap_dung_id__isnull=True)),
                name="chk_signing_process_don_vi_ap_dung",
            ),
        ]

    @property
    def so_ngay_hieu_luc(self):
        """Số ngày hiệu lực kể từ ngày tạo, như người dùng đã nhập; None là không thời hạn."""
        if self.hieu_luc_den is None:
            return None
        return (self.hieu_luc_den - timezone.localdate(self.created_at)).days

    @property
    def het_han(self):
        return self.hieu_luc_den is not None and self.hieu_luc_den < timezone.localdate()

    def __str__(self):
        return f"{self.ma_quy_trinh} v{self.phien_ban}"


class SigningProcessStep(models.Model):
    quy_trinh = models.ForeignKey(SigningProcess, on_delete=models.CASCADE, related_name="cap_ky_set")
    cap_ky = models.PositiveSmallIntegerField()
    ten_cap_ky = models.CharField(max_length=255)
    thu_tu = models.PositiveSmallIntegerField()
    # Đơn vị cố định cho người ký theo chức vụ; DDL không đánh index.
    don_vi = models.ForeignKey(
        "organizations.DonVi", null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_index=False
    )
    so_gio_xu_ly = models.PositiveIntegerField(null=True, blank=True)
    dang_ap_dung = models.BooleanField(db_default=True, default=True)
    ghi_chu = models.TextField(blank=True, db_default="", default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_process_step"
        ordering = ["thu_tu"]
        constraints = [
            models.UniqueConstraint(fields=["quy_trinh", "thu_tu"], name="uq_signing_process_step_thu_tu"),
        ]

    def __str__(self):
        return f"{self.quy_trinh_id}/{self.thu_tu} {self.ten_cap_ky}"


# ─────────────────────────────────────────────────────────────────────────────
# Phase 3 — model phụ thuộc Phase 2
# Không dùng default cho document_type: người tạo phải chỉ rõ loại văn bản.
# chuc_vu là FK accounts_position theo DDL; DDL không đánh index cột này.
# ─────────────────────────────────────────────────────────────────────────────


class SigningProcessStepSigner(models.Model):
    buoc_quy_trinh = models.ForeignKey(SigningProcessStep, on_delete=models.CASCADE, related_name="nguoi_ky_set")
    nguoi_ky = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    chuc_vu = models.ForeignKey(
        "accounts.Position", null=True, blank=True, on_delete=models.PROTECT, related_name="+", db_index=False
    )
    # Tham chiếu auth_group qua db_constraint=False để giữ nguyên migration C1B của module authorization
    nhom_quyen = models.ForeignKey(
        "auth.Group",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
        db_constraint=False,
        db_index=False,
    )
    # Chỉ dùng khi cấu hình theo chức vụ hoặc nhóm quyền; rỗng khi cấu hình theo tài khoản (#80 Phase 7)
    pham_vi_chuc_vu = models.CharField(max_length=20, choices=enums.PhamViChucVu.choices, null=True, blank=True)
    vai_tro_ky = models.CharField(max_length=20, choices=enums.VaiTroKy.choices, db_default="KY_CHINH", default=enums.VaiTroKy.KY_CHINH)
    thu_tu = models.PositiveSmallIntegerField()
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_process_step_signer"
        constraints = [
            models.CheckConstraint(
                condition=(Q(nguoi_ky__isnull=False) & Q(chuc_vu_id__isnull=True) & Q(nhom_quyen_id__isnull=True))
                | (Q(nguoi_ky__isnull=True) & Q(chuc_vu_id__isnull=False) & Q(nhom_quyen_id__isnull=True))
                | (Q(nguoi_ky__isnull=True) & Q(chuc_vu_id__isnull=True) & Q(nhom_quyen_id__isnull=False)),
                name="chk_signing_process_step_signer_mot_doi_tuong",
            ),
        ]


class SigningRequest(models.Model):
    # Văn bản trình ký: gắn văn bản đi đã đăng ký hoặc PDF dự thảo chưa vào sổ; hồ sơ có id tự cấp.
    # PDF đã chọn được sao chép vào kho Trình ký để chụp nguyên bản tài liệu của lượt trình.
    document_type = models.CharField(max_length=20, choices=enums.LoaiVanBan.choices, null=True, blank=True)
    van_ban_id = models.BigIntegerField(db_column="document_id", null=True, blank=True)
    so_hieu_van_ban = models.CharField(max_length=100, blank=True, db_default="", default="")
    trich_yeu_van_ban = models.TextField(blank=True, db_default="", default="")
    # Bản sao từ lượt trình hiện hành; nguồn sự thật là SigningAttempt.
    phien_ban_van_ban = models.CharField(max_length=50, null=True, blank=True)
    vi_tri_luu_tep = models.CharField(max_length=500, null=True, blank=True)
    ma_bam_tai_lieu = models.CharField(max_length=64, null=True, blank=True)
    quy_trinh = models.ForeignKey(SigningProcess, on_delete=models.PROTECT, related_name="+")
    phien_ban_quy_trinh = models.PositiveSmallIntegerField()
    don_vi = models.ForeignKey(
        "organizations.DonVi", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    # Đơn vị phòng ban phối hợp (#901): cùng xem hồ sơ với đơn vị chính `don_vi`, không tham gia thứ tự ký.
    don_vi_phoi_hop = models.ManyToManyField(
        "organizations.DonVi", through="SigningCoordinatingUnit", related_name="+"
    )
    # Chuyển hồ sơ giữa các đơn vị phòng ban (#901): `chuoi_goc` là hồ sơ v1 của chuỗi (rỗng khi chính nó là v1),
    # `so_ban_chuyen` là số phiên bản trong chuỗi, `chuyen_tu` là lượt chuyển sinh ra hồ sơ này.
    chuoi_goc = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    so_ban_chuyen = models.PositiveSmallIntegerField(db_default=1, default=1)
    chuyen_tu = models.ForeignKey(
        "SigningTransfer", null=True, blank=True, on_delete=models.PROTECT, related_name="ho_so_moi_set"
    )
    # Trình lại sau từ chối tạo yêu cầu mới trỏ về yêu cầu bị từ chối (#80 Phase 7)
    ho_so_goc = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="trinh_lai_set")
    # Hồ sơ cũ được dùng làm nguồn khi "tạo hồ sơ mới dựa trên hồ sơ này"; không cấp quyền xem hồ sơ cũ
    tao_tu = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiYeuCau.choices, db_default="NHAP", default=enums.TrangThaiYeuCau.NHAP
    )
    han_chot = models.DateTimeField(null=True, blank=True)
    ngay_gui = models.DateTimeField(null=True, blank=True)
    ngay_hoan_thanh = models.DateTimeField(null=True, blank=True)
    ngay_tu_choi = models.DateTimeField(null=True, blank=True)
    ly_do_tu_choi = models.TextField(blank=True, db_default="", default="")
    ngay_huy = models.DateTimeField(null=True, blank=True)
    ly_do_huy = models.TextField(blank=True, db_default="", default="")
    ghi_chu = models.TextField(blank=True, db_default="", default="")
    create_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+", db_column="nguoi_tao_id")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    update_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_column="nguoi_cap_nhat_id"
    )
    update_at = models.DateTimeField(auto_now=True, db_column="updated_at", db_default=DB_NOW)

    @property
    def so_ho_so(self):
        """Số hồ sơ hiển thị: mọi phiên bản chuyển đơn vị dùng số của hồ sơ gốc; `pk` vẫn là khóa riêng."""
        return self.chuoi_goc_id or self.pk

    @property
    def nhan_so_ho_so(self):
        """`#59`, hoặc `#59 v2` cho phiên bản của đơn vị nhận."""
        return f"#{self.so_ho_so}" + (f" v{self.so_ban_chuyen}" if self.so_ban_chuyen > 1 else "")

    @property
    def ma_tep(self):
        """Phần số hồ sơ trong tên tệp tải về: `59` hoặc `59-v2`."""
        return f"{self.so_ho_so}" + (f"-v{self.so_ban_chuyen}" if self.so_ban_chuyen > 1 else "")

    class Meta:
        db_table = "signing_request"
        indexes = [
            models.Index(fields=["trang_thai"], name="idx_signing_req_trang_thai"),
            models.Index(fields=["document_type", "van_ban_id"], name="idx_signing_req_document"),
            models.Index(fields=["han_chot"], name="idx_signing_req_hanchot"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=sha256_or_null("ma_bam_tai_lieu"), name="chk_signing_request_ma_bam_sha256"
            ),
            models.CheckConstraint(
                condition=(Q(document_type__isnull=False) & Q(van_ban_id__isnull=False))
                | (Q(document_type__isnull=True) & Q(van_ban_id__isnull=True) & ~Q(trich_yeu_van_ban="")),
                name="chk_signing_request_van_ban",
            ),
            models.UniqueConstraint(
                fields=["document_type", "van_ban_id"],
                condition=Q(trang_thai=enums.TrangThaiYeuCau.HOAN_THANH, van_ban_id__isnull=False),
                name="uq_signing_completed_doc",
            ),
        ]


class SigningCoordinatingUnit(models.Model):
    """Đơn vị phòng ban phối hợp của hồ sơ trình ký (#901)."""

    trinh_ky = models.ForeignKey(SigningRequest, on_delete=models.CASCADE, related_name="+")
    don_vi = models.ForeignKey("organizations.DonVi", on_delete=models.PROTECT, related_name="+")

    class Meta:
        db_table = "signing_coordinating_unit"
        constraints = [
            models.UniqueConstraint(fields=["trinh_ky", "don_vi"], name="uq_signing_coordinating_unit"),
        ]


class SigningTransfer(models.Model):
    """
    Lượt chuyển hồ sơ đã ký xong sang đơn vị phòng ban khác (#901). Đơn vị nhận tiếp nhận thì sinh hồ sơ mới
    (`SigningRequest.chuyen_tu`) là phiên bản kế tiếp trong chuỗi. Mỗi hồ sơ có tối đa một lượt chưa thu hồi.
    """

    trinh_ky = models.ForeignKey(SigningRequest, on_delete=models.PROTECT, related_name="chuyen_don_vi_set")
    don_vi_nhan = models.ForeignKey("organizations.DonVi", on_delete=models.PROTECT, related_name="+")
    nguoi_chuyen = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    ghi_chu = models.TextField(blank=True, db_default="", default="")
    thu_hoi_luc = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_transfer"
        constraints = [
            models.UniqueConstraint(
                fields=["trinh_ky"], condition=Q(thu_hoi_luc__isnull=True), name="uq_signing_transfer_hieu_luc"
            ),
        ]


class SigningAttempt(models.Model):
    trinh_ky = models.ForeignKey(SigningRequest, on_delete=models.PROTECT, related_name="luot_trinh_set")
    so_luot = models.PositiveSmallIntegerField()
    luot_truoc = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    phien_ban_van_ban = models.CharField(max_length=50, null=True, blank=True)
    vi_tri_luu_tep = models.CharField(max_length=500)
    ma_bam_tai_lieu = models.CharField(max_length=64)
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiLuotTrinh.choices, db_default="NHAP", default=enums.TrangThaiLuotTrinh.NHAP
    )
    ly_do = models.TextField(blank=True, db_default="", default="")
    khoa_chong_trung = models.CharField(max_length=255, null=True, blank=True, unique=True)
    thoi_diem_gui = models.DateTimeField(null=True, blank=True)
    thoi_diem_hoan_thanh = models.DateTimeField(null=True, blank=True)
    thoi_diem_tu_choi = models.DateTimeField(null=True, blank=True)
    thoi_diem_huy = models.DateTimeField(null=True, blank=True)
    vi_tri_tep_hoan_tat = models.CharField(max_length=500, blank=True, db_default="", default="")
    ma_bam_tep_hoan_tat = models.CharField(max_length=64, blank=True, db_default="", default="")
    trang_thai_tep_hoan_tat = models.CharField(
        max_length=20, choices=enums.TrangThaiTepHoanTat.choices, null=True, blank=True
    )
    loi_tep_hoan_tat = models.CharField(max_length=100, blank=True, db_default="", default="")
    create_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+", db_column="nguoi_tao_id")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    update_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_column="nguoi_cap_nhat_id"
    )
    update_at = models.DateTimeField(auto_now=True, db_column="updated_at", db_default=DB_NOW)

    class Meta:
        db_table = "signing_attempt"
        constraints = [
            models.UniqueConstraint(fields=["trinh_ky", "so_luot"], name="uq_signing_attempt_so_luot"),
            models.CheckConstraint(
                condition=Q(ma_bam_tai_lieu__regex=r"^[0-9a-f]{64}$"), name="chk_signing_attempt_ma_bam_sha256"
            ),
        ]

    def delete(self, *args, **kwargs):
        if self.trang_thai != enums.TrangThaiLuotTrinh.NHAP or self.manifest_set.exists():
            raise ImmutableEvidenceError("bang_chung_bat_bien", "Lượt trình đã gửi không được xóa.")
        return super().delete(*args, **kwargs)


class SigningRequestStep(models.Model):
    luot_trinh = models.ForeignKey(SigningAttempt, on_delete=models.PROTECT, related_name="cap_ky_set")
    buoc_quy_trinh = models.ForeignKey(SigningProcessStep, on_delete=models.PROTECT, related_name="+")
    cap_ky = models.PositiveSmallIntegerField()
    ten_cap_ky = models.CharField(max_length=255)
    thu_tu = models.PositiveSmallIntegerField()
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiCapKy.choices, db_default="CHUA_MO", default=enums.TrangThaiCapKy.CHUA_MO
    )
    han_xu_ly = models.DateTimeField(null=True, blank=True)
    thoi_diem_mo = models.DateTimeField(null=True, blank=True)
    thoi_diem_hoan_thanh = models.DateTimeField(null=True, blank=True)
    ghi_chu = models.TextField(blank=True, db_default="", default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_request_step"
        ordering = ["thu_tu"]
        indexes = [models.Index(fields=["han_xu_ly"], name="idx_signing_step_hanxuly")]
        constraints = [
            models.UniqueConstraint(fields=["luot_trinh", "thu_tu"], name="uq_signing_request_step_thu_tu"),
        ]


class SigningRequestStepSigner(models.Model):
    buoc_ky = models.ForeignKey(SigningRequestStep, on_delete=models.PROTECT, related_name="nguoi_ky_set")
    nguoi_ky = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    chuc_vu = models.ForeignKey(
        "accounts.Position", null=True, blank=True, on_delete=models.SET_NULL, related_name="+", db_index=False
    )
    cau_hinh_nguoi_ky = models.ForeignKey(
        SigningProcessStepSigner, null=True, blank=True, on_delete=models.PROTECT, related_name="+", db_index=False
    )
    la_nhom_dai_dien = models.BooleanField(db_default=False, default=False)
    ten_nguoi_ky = models.CharField(max_length=255)
    ten_chuc_vu = models.CharField(max_length=255, null=True, blank=True)
    vai_tro_ky = models.CharField(max_length=20, choices=enums.VaiTroKy.choices)
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiNguoiKy.choices, db_default="CHO_KY", default=enums.TrangThaiNguoiKy.CHO_KY
    )
    thoi_diem_mo = models.DateTimeField(null=True, blank=True)
    ngay_ky = models.DateTimeField(null=True, blank=True)
    ngay_tu_choi = models.DateTimeField(null=True, blank=True)
    ly_do_tu_choi = models.TextField(blank=True, db_default="", default="")
    # Con trỏ chữ ký hiện hành; ràng buộc "thuộc đúng người ký" kiểm ở tầng service.
    chu_ky_hien_hanh = models.ForeignKey(
        "SigningSignature", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    trang_ky = models.PositiveIntegerField(null=True, blank=True)
    toa_do_x = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    toa_do_y = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    chieu_rong_khung = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    chieu_cao_khung = models.DecimalField(max_digits=10, decimal_places=4, null=True, blank=True)
    khoa_chong_trung_thao_tac = models.CharField(max_length=255, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_request_step_signer"
        constraints = [
            models.UniqueConstraint(fields=["buoc_ky", "nguoi_ky"], name="uq_signing_request_step_signer_nguoi_ky"),
        ]


class EvidenceQuerySet(models.QuerySet):
    """QuerySet chặn UPDATE/DELETE hàng loạt lên bằng chứng (SQLite không có trigger)."""

    def update(self, **kwargs):
        raise ImmutableEvidenceError()

    def delete(self):
        raise ImmutableEvidenceError()


class SigningSignature(models.Model):
    luot_trinh = models.ForeignKey(SigningAttempt, on_delete=models.PROTECT, related_name="chu_ky_set")
    buoc_ky = models.ForeignKey(SigningRequestStepSigner, on_delete=models.PROTECT, related_name="chu_ky_set")
    hash_tai_lieu = models.CharField(max_length=64)
    phuong_thuc = models.CharField(max_length=3, db_default="PIN", default="PIN")
    ghi_chu_ky = models.TextField(blank=True, db_default="", default="")
    ky_tre_han = models.BooleanField(db_default=False, default=False)
    so_giay_tre = models.PositiveIntegerField(null=True, blank=True)
    ngay_ky = models.DateTimeField(db_default=DB_NOW, default=timezone.now)
    vi_tri_anh_chu_ky = models.CharField(max_length=500, blank=True, db_default="", default="")
    ma_bam_anh_chu_ky = models.CharField(max_length=64, blank=True, db_default="", default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    objects = EvidenceQuerySet.as_manager()

    class Meta:
        db_table = "signing_signature"
        constraints = [
            models.CheckConstraint(
                condition=Q(hash_tai_lieu__regex=r"^[0-9a-f]{64}$"), name="chk_signing_signature_hash_sha256"
            ),
            models.CheckConstraint(
                condition=Q(phuong_thuc__in=("PIN", "OTP")), name="chk_signing_signature_phuong_thuc"
            ),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ImmutableEvidenceError("bang_chung_bat_bien", "Bản ghi xác nhận ký chỉ được ghi thêm.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ImmutableEvidenceError("bang_chung_bat_bien", "Bản ghi xác nhận ký không được xóa.")


class ManifestQuerySet(models.QuerySet):
    def update(self, **kwargs):
        if self.filter(trang_thai=enums.TrangThaiManifest.DA_CHOT).exists():
            raise ImmutableEvidenceError()
        return super().update(**kwargs)

    def delete(self):
        if self.filter(trang_thai=enums.TrangThaiManifest.DA_CHOT).exists():
            raise ImmutableEvidenceError()
        return super().delete()


class SigningManifest(models.Model):
    luot_trinh = models.ForeignKey(SigningAttempt, on_delete=models.PROTECT, related_name="manifest_set")
    phien_ban_bang_chung = models.PositiveSmallIntegerField(db_default=1, default=1)
    noi_dung_chuan_hoa = models.JSONField()
    ma_bam_bang_chung = models.CharField(max_length=64)
    vi_tri_luu = models.CharField(max_length=500, null=True, blank=True)
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiManifest.choices, db_default="NHAP", default=enums.TrangThaiManifest.NHAP
    )
    thoi_diem_chot = models.DateTimeField(null=True, blank=True)
    create_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+", db_column="nguoi_tao_id")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    objects = ManifestQuerySet.as_manager()

    class Meta:
        db_table = "signing_manifest"
        constraints = [
            models.CheckConstraint(
                condition=Q(ma_bam_bang_chung__regex=r"^[0-9a-f]{64}$"), name="chk_signing_manifest_ma_bam_sha256"
            ),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            if type(self).objects.filter(pk=self.pk, trang_thai=enums.TrangThaiManifest.DA_CHOT).exists():
                raise ImmutableEvidenceError("bang_chung_bat_bien", "Manifest đã chốt không được sửa.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        if self.trang_thai == enums.TrangThaiManifest.DA_CHOT:
            raise ImmutableEvidenceError("bang_chung_bat_bien", "Manifest đã chốt không được xóa.")
        return super().delete(*args, **kwargs)


class SigningChangeThread(models.Model):
    luot_trinh = models.ForeignKey(SigningAttempt, on_delete=models.PROTECT, related_name="yeu_cau_sua_set")
    nguoi_yeu_cau = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    tieu_de = models.CharField(max_length=255)
    ly_do = models.TextField()
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiThread.choices, db_default="DANG_MO", default=enums.TrangThaiThread.DANG_MO
    )
    thoi_diem_giai_quyet = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    update_at = models.DateTimeField(auto_now=True, db_column="updated_at", db_default=DB_NOW)

    class Meta:
        db_table = "signing_change_thread"


class SigningChangeMessage(models.Model):
    yeu_cau_sua = models.ForeignKey(SigningChangeThread, on_delete=models.PROTECT, related_name="tin_nhan_set")
    nguoi_viet = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    noi_dung = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_change_message"


class SigningAuditLog(models.Model):
    """Nhật ký chỉ ghi thêm; không UPDATE, không DELETE."""

    LOAI_LUONG_KY = (
        "signing_request", "signing_attempt", "signing_request_step_signer", "signing_signature",
    )

    trinh_ky = models.ForeignKey(SigningRequest, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    luot_trinh = models.ForeignKey(SigningAttempt, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    buoc_ky = models.ForeignKey(
        SigningRequestStepSigner, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    loai_doi_tuong = models.CharField(max_length=50)
    ma_doi_tuong = models.BigIntegerField()
    nguoi_thuc_hien = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    hanh_dong = models.CharField(max_length=50)
    trang_thai_truoc = models.CharField(max_length=20, blank=True, db_default="", default="")
    trang_thai_sau = models.CharField(max_length=20, blank=True, db_default="", default="")
    chi_tiet = models.TextField(blank=True, db_default="", default="")
    du_lieu_kem_theo = models.JSONField(null=True, blank=True)
    dia_chi_ip = models.CharField(max_length=45, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    objects = EvidenceQuerySet.as_manager()

    class Meta:
        db_table = "signing_audit_log"
        constraints = [
            models.CheckConstraint(
                condition=~Q(loai_doi_tuong__in=["signing_request", "signing_attempt",
                                                 "signing_request_step_signer", "signing_signature"])
                | Q(trinh_ky__isnull=False),
                name="chk_signing_audit_log_luong_ky_co_trinh_ky",
            ),
        ]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise ImmutableEvidenceError("bang_chung_bat_bien", "Nhật ký trình ký chỉ được ghi thêm.")
        return super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ImmutableEvidenceError("bang_chung_bat_bien", "Nhật ký trình ký không được xóa.")


class SigningNotification(models.Model):
    # Rỗng với thông báo thao tác quản trị trên tài khoản (khóa/bật lại quyền ký, thu hồi khóa)
    trinh_ky = models.ForeignKey(SigningRequest, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    buoc_ky = models.ForeignKey(
        SigningRequestStepSigner, null=True, blank=True, on_delete=models.CASCADE, related_name="+"
    )
    nguoi_nhan = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    kenh = models.CharField(max_length=20, choices=enums.KenhThongBao.choices)
    loai_thong_bao = models.CharField(max_length=50)
    trang_thai = models.CharField(
        max_length=20, choices=enums.TrangThaiThongBao.choices, db_default="CHO_GUI", default=enums.TrangThaiThongBao.CHO_GUI
    )
    hen_gio_gui = models.DateTimeField(null=True, blank=True)
    khoa_chong_gui_trung = models.CharField(max_length=255, unique=True)
    so_lan_gui_lai = models.PositiveIntegerField(db_default=0, default=0)
    thoi_diem_gui = models.DateTimeField(null=True, blank=True)
    loi_gui = models.TextField(blank=True, db_default="", default="")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_notification"
        indexes = [models.Index(fields=["trang_thai", "hen_gio_gui"], name="idx_signing_notif_outbox")]


class SigningPinCredential(models.Model):
    """Verifier PBKDF2 và bộ đếm sai PIN theo ngày/chu kỳ, độc lập với khóa ký."""

    nguoi_dung = models.OneToOneField(
        User, on_delete=models.CASCADE, db_constraint=False, related_name="signing_pin"
    )  # FK ON DELETE CASCADE is created by SQL to match release_DDL.sql
    ma_bam_xac_minh_pin = models.TextField()
    so_lan_sai_ngay = models.PositiveSmallIntegerField(db_default=0, default=0)
    so_lan_sai_chu_ky = models.PositiveSmallIntegerField(db_default=0, default=0)
    ngay_dem_sai = models.DateField(null=True, blank=True)
    khoa_den = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    updated_at = models.DateTimeField(auto_now=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_pin_credential"


class SigningUserSignature(models.Model):
    """
    Ảnh chữ ký cá nhân (PNG) của người dùng để dán lên tệp PDF hoàn tất khi ký duyệt.
    Mỗi người dùng có một ảnh chữ ký hiện hành.
    """

    nguoi_dung = models.OneToOneField(
        User, on_delete=models.CASCADE, db_constraint=False, related_name="anh_chu_ky_ca_nhan"
    )  # FK ON DELETE CASCADE tạo bằng SQL trong migration 0019 để khớp release_DDL.sql
    vi_tri_tep = models.CharField(max_length=500)
    ma_bam = models.CharField(max_length=64)
    dung_luong_bytes = models.IntegerField()
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    updated_at = models.DateTimeField(auto_now=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_user_signature"

    def __str__(self):
        return f"Chữ ký của user {self.nguoi_dung_id} ({self.ma_bam[:8]})"


class SigningPinOtpChallenge(models.Model):
    """OTP dùng một lần để ghi PIN mới sau khi xác minh qua SMS hoặc email."""

    nguoi_dung = models.ForeignKey(
        User, on_delete=models.CASCADE, db_constraint=False, related_name="+"
    )  # FK ON DELETE CASCADE is created by SQL to match release_DDL.sql
    pin_moi_verifier = models.TextField()
    ma_bam = models.CharField(max_length=64)
    kenh = models.CharField(max_length=10, choices=(("SMS", "SMS"), ("EMAIL", "Email")))
    het_han = models.DateTimeField()
    so_lan_sai = models.PositiveSmallIntegerField(db_default=0, default=0)
    da_dung_luc = models.DateTimeField(null=True, blank=True)
    da_huy_luc = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_pin_otp_challenge"
        indexes = [models.Index(fields=["nguoi_dung", "created_at"], name="idx_signing_pin_otp_user")]


class SigningOtpPolicy(models.Model):
    """Cấu hình OTP và yêu cầu OTP ký gần nhất của từng tài khoản."""

    nguoi_dung = models.OneToOneField(
        User, on_delete=models.CASCADE, db_constraint=False, primary_key=True, related_name="+",
    )
    bat = models.BooleanField(default=False, db_default=False)
    so_dien_thoai = models.CharField(max_length=20, blank=True, default="", db_default="")
    challenge_id = models.UUIDField(null=True)
    ma_bam = models.CharField(max_length=64, blank=True, default="", db_default="")
    gui_luc = models.DateTimeField(null=True)
    so_lan_sai = models.PositiveSmallIntegerField(default=0, db_default=0)

    class Meta:
        db_table = "signing_otp_policy"


class SigningRightLock(models.Model):
    """
    Khóa quyền ký của tài khoản do quản trị viên đặt. Bảng trạng thái (được cập nhật khi bật lại),
    không phải bảng bằng chứng; mọi thao tác ghi vào signing_audit_log.
    Đang hiệu lực khi bat_lai_luc rỗng và (khoa_den rỗng hoặc chưa tới); tối đa một dòng bat_lai_luc rỗng cho mỗi tài khoản.
    """

    nguoi_bi_khoa = models.ForeignKey(User, on_delete=models.PROTECT, related_name="signing_right_locks")
    nguoi_khoa = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    ly_do_khoa = models.TextField()
    khoa_tu = models.DateTimeField(db_default=DB_NOW, default=timezone.now)
    khoa_den = models.DateTimeField(null=True, blank=True)  # rỗng: khóa đến khi được bật lại
    nguoi_bat_lai = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    ly_do_bat_lai = models.TextField(blank=True, db_default="", default="")
    bat_lai_luc = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)
    updated_at = models.DateTimeField(auto_now=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_right_lock"
        constraints = [
            models.UniqueConstraint(
                fields=["nguoi_bi_khoa"],
                condition=Q(bat_lai_luc__isnull=True),
                name="uq_signing_right_lock_dang_khoa",
            ),
            models.CheckConstraint(
                condition=~Q(ly_do_khoa__regex=r"^\s*$"), name="chk_signing_right_lock_ly_do_khoa"
            ),
            models.CheckConstraint(
                condition=Q(khoa_den__isnull=True) | Q(khoa_den__gt=models.F("khoa_tu")),
                name="chk_signing_right_lock_thoi_han",
            ),
            models.CheckConstraint(
                condition=(Q(bat_lai_luc__isnull=True) & Q(nguoi_bat_lai__isnull=True) & Q(ly_do_bat_lai=""))
                | (
                    Q(bat_lai_luc__isnull=False)
                    & (Q(nguoi_bat_lai__isnull=True) | ~Q(ly_do_bat_lai__regex=r"^\s*$"))
                ),
                name="chk_signing_right_lock_bat_lai",
            ),
        ]

    def __str__(self):
        return f"Khóa quyền ký của tài khoản {self.nguoi_bi_khoa_id} (đến {self.khoa_den or 'khi bật lại'})"


class SigningComment(models.Model):
    """Tin nhắn trao đổi (chat) trực tiếp trên hồ sơ trình ký — dùng chung ở chi tiết và danh sách."""

    trinh_ky = models.ForeignKey(SigningRequest, on_delete=models.PROTECT, related_name="binh_luan_set")
    nguoi_gui = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    noi_dung = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_comment"
        ordering = ["created_at", "id"]

    def __str__(self):
        return f"Bình luận #{self.id} hồ sơ #{self.trinh_ky_id}"


class SigningCommentFile(models.Model):
    """Tệp đính kèm của một tin nhắn trao đổi (`SigningComment`)."""

    binh_luan = models.ForeignKey(SigningComment, on_delete=models.PROTECT, related_name="tep_dinh_kem_set")
    ten_tep = models.CharField(max_length=255)
    vi_tri_luu_tep = models.CharField(max_length=500)
    loai_noi_dung = models.CharField(max_length=150, blank=True, db_default="", default="")
    kich_thuoc = models.BigIntegerField()
    ma_bam = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_comment_file"
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(ma_bam__regex=r"^[0-9a-f]{64}$"), name="chk_signing_comment_file_ma_bam_sha256"
            ),
        ]

    def __str__(self):
        return f"{self.ten_tep} (bình luận #{self.binh_luan_id})"


class SigningReferenceFile(models.Model):
    """Tài liệu tham khảo hoặc tài liệu liên quan đính kèm vào hồ sơ trình ký."""

    trinh_ky = models.ForeignKey(SigningRequest, on_delete=models.PROTECT, related_name="tai_lieu_tham_khao_set")
    ten_tep = models.CharField(max_length=255)
    vi_tri_luu_tep = models.CharField(max_length=500)
    loai_noi_dung = models.CharField(max_length=150, blank=True, db_default="", default="")
    kich_thuoc = models.BigIntegerField()
    ma_bam = models.CharField(max_length=64)
    nguoi_tai_len = models.ForeignKey(User, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True, db_default=DB_NOW)

    class Meta:
        db_table = "signing_reference_file"
        ordering = ["created_at", "id"]
        constraints = [
            models.CheckConstraint(
                condition=Q(ma_bam__regex=r"^[0-9a-f]{64}$"), name="chk_signing_ref_file_ma_bam_sha256"
            ),
        ]

    def __str__(self):
        return f"{self.ten_tep} (hồ sơ #{self.trinh_ky_id})"
