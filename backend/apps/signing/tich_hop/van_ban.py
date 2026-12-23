"""
Tích hợp văn bản đi (Nhóm 2).

Hợp đồng: `kiem_tra_van_ban_trinh_ky(nguoi_dung, document_type, van_ban_id)` trả `VanBanDi` nếu văn bản
được phép trình ký, ngược lại ném `SigningError`. Quy tắc (#80, #82/#83):
- chỉ văn bản đi (`vanbandi`);
- văn bản phải tồn tại;
- văn bản `pham_vi = 'HAN_CHE'` không đi qua trình ký;
- người trình phải xem được văn bản.

Dùng model `documents.VanBanDi` và hàm dùng chung của Nhóm 2 (`documents.selectors`, #68 mục C5):
`la_nguoi_xem_duoc` cho quyền xem một văn bản, `van_ban_xem_duoc` cho danh sách văn bản xem được.

`mo_ta_van_ban(document_type, van_ban_id)`: số hiệu, trích yếu để ghi vào bằng chứng và trang phê duyệt
của tệp hoàn tất (Phase 10); không kiểm quyền, đọc lỗi thì trả rỗng để không chặn việc hoàn tất duyệt.

Văn bản trình ký của hồ sơ (#275 mục 3): bản ghi văn bản đi đã gắn hoặc PDF dự thảo chưa vào sổ (mã hồ sơ tự cấp,
số hiệu tham chiếu tùy chọn, trích yếu lưu trên hồ sơ cho đến khi liên kết). `mo_ta_ho_so`, `mo_ta_nhieu_ho_so` trả mô tả theo đúng nguồn.
"""

import logging

from datetime import datetime

from django.core.files.base import ContentFile
from django.db import DatabaseError, IntegrityError, transaction
from django.utils import timezone
from documents.models import PhamVi, VanBanDi, VanBanDiAttachment
from documents.selectors import la_nguoi_xem_duoc, van_ban_xem_duoc
from rest_framework import status

from .. import enums
from ..errors import SigningError
from ..tim_kiem import loc_khong_dau

logger = logging.getLogger(__name__)


def _doc_van_ban_di(van_ban_id):
    return VanBanDi.objects.filter(pk=van_ban_id).first()


def _xem_duoc(nguoi_dung, van_ban):
    return la_nguoi_xem_duoc(nguoi_dung, van_ban)


def kiem_tra_van_ban_trinh_ky(nguoi_dung, document_type, van_ban_id):
    if document_type != enums.LoaiVanBan.VAN_BAN_DI:
        raise SigningError(code="chi_trinh_ky_van_ban_di", detail="Trình ký chỉ nhận văn bản.",
                           fields={"document_type": ["Chỉ nhận 'vanbandi'."]})
    van_ban = _doc_van_ban_di(van_ban_id)
    if van_ban is None:
        raise SigningError(code="khong_tim_thay_van_ban", detail="Không tìm thấy văn bản.",
                           status_code=status.HTTP_404_NOT_FOUND, fields={"van_ban_id": ["Không tồn tại."]})
    if van_ban.pham_vi == PhamVi.HAN_CHE:
        raise SigningError(code="van_ban_han_che_khong_trinh_ky",
                           detail="Văn bản hạn chế không đi qua trình ký.",
                           fields={"van_ban_id": ["Văn bản có phạm vi HAN_CHE."]})
    if van_ban.nguoi_tao_id != nguoi_dung.pk and not _xem_duoc(nguoi_dung, van_ban):
        # Không tiết lộ sự tồn tại của văn bản người dùng không được xem
        raise SigningError(code="khong_tim_thay_van_ban", detail="Không tìm thấy văn bản.",
                           status_code=status.HTTP_404_NOT_FOUND, fields={"van_ban_id": ["Không tồn tại."]})
    return van_ban


def ma_van_ban_di_xem_duoc(nguoi_dung):
    """Truy vấn con các mã văn bản đi mà `nguoi_dung` xem được theo quy tắc của module Văn bản (`van_ban_xem_duoc`)."""
    return van_ban_xem_duoc(nguoi_dung, "DI").values("pk")


def ma_van_ban_han_che_khong_xem_duoc(nguoi_dung):
    """Truy vấn con mã văn bản đi HAN_CHE mà `nguoi_dung` không xem được: hồ sơ gắn các văn bản này không mở theo
    đơn vị phòng ban hay chuỗi chuyển đơn vị."""
    return VanBanDi.objects.filter(pham_vi=PhamVi.HAN_CHE).exclude(pk__in=ma_van_ban_di_xem_duoc(nguoi_dung)).values("pk")


def mo_ta_van_ban(document_type, van_ban_id):
    """{"so_hieu", "trich_yeu"} của văn bản; rỗng khi không đọc được (văn bản đã xóa, lỗi CSDL)."""
    if document_type != enums.LoaiVanBan.VAN_BAN_DI:
        return {}
    try:
        with transaction.atomic():  # savepoint: lỗi đọc không làm hỏng transaction hoàn tất duyệt
            van_ban = _doc_van_ban_di(van_ban_id)
    except DatabaseError:
        logger.warning("Không đọc được mô tả văn bản %s #%s", document_type, van_ban_id)
        return {}
    if van_ban is None:
        return {}
    return {"so_hieu": van_ban.so_hieu or "", "trich_yeu": van_ban.trich_yeu or ""}


def mo_ta_ho_so(yeu_cau):
    """{"so_hieu", "trich_yeu"} của văn bản trình ký: văn bản đi đã gắn hoặc nội dung nhập tay trên hồ sơ."""
    if yeu_cau.van_ban_id is None:
        return {"so_hieu": yeu_cau.so_hieu_van_ban, "trich_yeu": yeu_cau.trich_yeu_van_ban}
    return mo_ta_van_ban(yeu_cau.document_type, yeu_cau.van_ban_id)


def mo_ta_nhieu_ho_so(ho_so):
    """{id hồ sơ: mô tả văn bản trình ký} của nhiều hồ sơ; văn bản đi đọc trong một truy vấn."""
    van_ban_di = mo_ta_nhieu(h.van_ban_id for h in ho_so if h.van_ban_id is not None)
    return {h.pk: van_ban_di.get(h.van_ban_id, {}) if h.van_ban_id is not None
            else {"so_hieu": h.so_hieu_van_ban, "trich_yeu": h.trich_yeu_van_ban} for h in ho_so}


def id_van_ban_khop(tu_khoa):
    """Id văn bản đi có số hiệu hoặc trích yếu chứa từ khóa, không phân biệt hoa thường và dấu (bộ lọc hồ sơ)."""
    return loc_khong_dau(VanBanDi.objects.all(), tu_khoa, "so_hieu", "trich_yeu").values("id")


def mo_ta_nhieu(van_ban_ids):
    """{id: {"so_hieu", "trich_yeu"}} của nhiều văn bản đi trong một truy vấn (trang tài liệu)."""
    return {v["id"]: {"so_hieu": v["so_hieu"] or "", "trich_yeu": v["trich_yeu"] or ""}
            for v in VanBanDi.objects.filter(pk__in=set(van_ban_ids)).values("id", "so_hieu", "trich_yeu")}


TOI_DA_TIM = 20


def tim_van_ban_di(nguoi_dung, tu_khoa=""):
    """
    Văn bản đi người dùng được chọn khi tạo hồ sơ (#80 mục E): văn bản xem được theo quy tắc của Nhóm 2, trừ
    văn bản HAN_CHE; tìm theo số hiệu hoặc trích yếu, không phân biệt hoa thường và dấu.
    """
    queryset = van_ban_xem_duoc(nguoi_dung, "DI").exclude(pham_vi=PhamVi.HAN_CHE)
    if tu_khoa:
        queryset = loc_khong_dau(queryset, tu_khoa, "so_hieu", "trich_yeu")
    return [{"id": v["id"], "so_hieu": v["so_hieu"] or "", "trich_yeu": v["trich_yeu"] or ""}
            for v in queryset.order_by("-id").values("id", "so_hieu", "trich_yeu")[:TOI_DA_TIM]]


def co_quyen_tao_van_ban_di(nguoi_dung):
    """Kiểm tra người dùng có quyền tạo văn bản đi theo quy tắc của phân hệ Văn bản (Nhóm 2)."""
    try:
        from documents.views import can_create_document

        return bool(can_create_document(nguoi_dung, "DI"))
    except Exception:  # noqa: BLE001
        return False


def tao_van_ban_di_du_thao(
    nguoi_dung,
    *,
    pdf_bytes,
    ten_tep,
    so_hieu,
    trich_yeu,
    noi_ban_hanh="",
    nguoi_ky="",
    chuc_vu="",
    ngay_ban_hanh=None,
    ten_loai_van_ban="",
    danh_muc_ho_so="",
    don_vi_nhan="",
    ghi_chu="",
):
    """
    Tạo bản ghi Văn bản Đi ở trạng thái dự thảo (`hien_thi=False`, `pham_vi=NOI_BO`, `gui_mail_toan_he_thong=False`)
    kèm tệp PDF đã ký hoàn tất của hồ sơ trình ký, để Văn thư / người phụ trách kiểm tra và ban hành bằng tay.
    """
    from documents.serializers import DocumentCreateUpdateSerializer
    from documents.services import generate_so_thu_tu

    bay_gio = timezone.localtime()
    if ngay_ban_hanh is not None and not isinstance(ngay_ban_hanh, datetime):
        thoi_diem_bh = timezone.make_aware(datetime.combine(ngay_ban_hanh, bay_gio.timetz().replace(tzinfo=None)))
    elif isinstance(ngay_ban_hanh, datetime):
        thoi_diem_bh = timezone.make_aware(ngay_ban_hanh) if timezone.is_naive(ngay_ban_hanh) else ngay_ban_hanh
    else:
        thoi_diem_bh = bay_gio

    nam = thoi_diem_bh.year
    payload = {
        "loai": "DI",
        "nam": nam,
        "so_hieu": so_hieu.strip(),
        "trich_yeu": trich_yeu.strip(),
        "noi_ban_hanh": (noi_ban_hanh or "").strip(),
        "nguoi_ky": (nguoi_ky or "").strip(),
        "chuc_vu": (chuc_vu or "").strip(),
        "ngay_ban_hanh": thoi_diem_bh.isoformat(),
        "ngay_van_ban": thoi_diem_bh.isoformat(),
        "ten_loai_van_ban": (ten_loai_van_ban or "").strip(),
        "danh_muc_ho_so": (danh_muc_ho_so or "").strip(),
        "don_vi_nhan": (don_vi_nhan or "").strip(),
        "ghi_chu": (ghi_chu or "").strip(),
        "pham_vi": PhamVi.NOI_BO,
        "hien_thi": False,
        "gui_mail_toan_he_thong": False,
    }
    van_ban = None
    for _ in range(5):
        serializer = DocumentCreateUpdateSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                van_ban = serializer.save(
                    nguoi_tao=nguoi_dung,
                    so_thu_tu=generate_so_thu_tu("DI", nam) or 1,
                    ngay_ban_hanh=thoi_diem_bh,
                    hien_thi=False,
                    gui_mail_toan_he_thong=False,
                )
            break
        except IntegrityError as exc:
            if "uq_vanbandi_nam_stt" not in str(exc):
                raise
    if van_ban is None:
        raise SigningError(
            code="khong_cap_duoc_so_thu_tu",
            detail="Hệ thống đang bận cấp số văn bản đi; hãy thử lại.",
            status_code=status.HTTP_409_CONFLICT,
        )
    VanBanDiAttachment.objects.create(
        document=van_ban,
        name=ten_tep,
        file=ContentFile(pdf_bytes, name=ten_tep),
        nguoi_tao=nguoi_dung,
    )
    return van_ban

