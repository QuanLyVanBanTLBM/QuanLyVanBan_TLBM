"""
Hồ sơ trình ký, lượt trình và snapshot người ký — Phase 7 (#80; plan mục 3.2, 3.3, 5.3, 6.1).

Vòng đời yêu cầu: NHAP -> CHO_KY (gui) -> HOAN_THANH | TU_CHOI | HUY; NHAP -> HUY.
TU_CHOI là kết thúc; trình lại tạo yêu cầu mới có `ho_so_goc` trỏ về yêu cầu bị từ chối.
Cấp ký mở tuần tự theo `thu_tu`; người trong cùng cấp ký song song.
"""

import io
import os
import re
from datetime import timedelta
from functools import partial

from django.db import connection, transaction
from django.db.models import Exists, OuterRef, Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status

from .. import crypto, enums
from ..errors import ConflictError, SigningError
from ..models import (
    SigningAttempt, SigningAuditLog, SigningCoordinatingUnit, SigningProcess, SigningReferenceFile, SigningRequest,
    SigningRequestStep, SigningRequestStepSigner, SigningTransfer,
)
from ..permissions import HUY_TRINH_KY, KY_TRINH_KY, XEM_NHAT_KY, XEM_TAT_CA, co_quyen
from ..storage import StorageError, get_storage, xoa_tep_sau_commit
from ..tich_hop import to_chuc
from ..tich_hop.van_ban import (
    co_quyen_tao_van_ban_di, kiem_tra_van_ban_trinh_ky, ma_van_ban_han_che_khong_xem_duoc,
    tao_van_ban_di_du_thao,
)
from . import process as process_service
from . import lich_lam_viec, quyen_ky, thong_bao
from .audit import ghi_nhat_ky

LOAI = "signing_request"
THU_MUC_TEP = "trinh_ky"
THU_MUC_THAM_KHAO = "tai_lieu_tham_khao"
TEP_TOI_DA = 20 * 1024 * 1024  # 20 MB
SO_TEP_THAM_KHAO_TOI_DA = 10
DUOI_TEP_THAM_KHAO_CAM = {
    "exe", "bat", "cmd", "com", "msi", "ps1", "sh", "vbs", "js", "mjs", "cjs",
    "jar", "scr", "html", "htm", "xhtml", "svg", "hta", "dll", "lnk", "pif",
    "php", "py", "rb", "pl", "reg", "wsf",
}
CHU_KY_PDF = b"%PDF-"


# ── Tiện ích ────────────────────────────────────────────────────────────────


def _loi(code, detail, status_code=status.HTTP_400_BAD_REQUEST, **fields):
    return SigningError(code=code, detail=detail, status_code=status_code, fields=fields or None)


def _khoa_yeu_cau(pk):
    return SigningRequest.objects.select_for_update().get(pk=pk)


def _yeu_cau_nguoi_tao(yeu_cau, nguoi):
    if yeu_cau.create_by_id != nguoi.pk:
        raise _loi("khong_co_quyen", "Chỉ người tạo hồ sơ được thực hiện thao tác này.", status.HTTP_403_FORBIDDEN)


def luot_hien_hanh(yeu_cau):
    """Lượt trình hiện hành là lượt có số lượt lớn nhất (plan mục 3.3)."""
    return yeu_cau.luot_trinh_set.order_by("-so_luot").first()


def _so_trang_hoac_loi(data):
    """(số trang, mã lỗi): lỗi khi PDF không đọc được trang hoặc có mật khẩu (tệp hoàn tất dựng từ tệp này)."""
    from pypdf import PdfReader

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            return 0, "tep_pdf_co_mat_khau"
        so_trang = len(reader.pages)
        return so_trang, (None if so_trang > 0 else "tep_khong_phai_pdf")
    except Exception:  # noqa: BLE001 — pypdf ném nhiều loại lỗi với tệp hỏng
        return 0, "tep_khong_phai_pdf"


def doc_tep_pdf(tep):
    """Kiểm tệp PDF tải lên, chưa lưu. Trả (bytes, số trang)."""
    if tep is None:
        raise _loi("thieu_tep", "Cần tải lên tệp PDF dự thảo.", tep=["Bắt buộc."])
    if tep.size > TEP_TOI_DA:
        raise _loi("tep_qua_lon", "Tệp vượt quá 20 MB.", tep=["Tối đa 20 MB."])
    return kiem_tra_du_lieu_pdf(tep.read())


def kiem_tra_du_lieu_pdf(data):
    """Kiểm dung lượng và nội dung PDF đã đọc từ nguồn upload hoặc bản ghi văn bản đi."""
    if len(data) > TEP_TOI_DA:
        raise _loi("tep_qua_lon", "Tệp vượt quá 20 MB.", tep=["Tối đa 20 MB."])
    if not data.startswith(CHU_KY_PDF):
        raise _loi("tep_khong_phai_pdf", "Chỉ nhận tệp PDF.", tep=["Không phải tệp PDF."])
    so_trang, loi_pdf = _so_trang_hoac_loi(data)
    if loi_pdf == "tep_pdf_co_mat_khau":
        raise _loi(loi_pdf, "Không hỗ trợ tệp PDF có mật khẩu bảo vệ.", tep=["Không hỗ trợ tệp PDF có mật khẩu bảo vệ."])
    if loi_pdf:
        raise _loi(loi_pdf, "Tệp PDF hỏng hoặc không có trang.", tep=["Không đọc được tệp PDF."])
    return data, so_trang


def doc_tep_dinh_kem_pdf(nguoi, van_ban_id, tep_dinh_kem_id):
    """Đọc và kiểm PDF đính kèm của đúng văn bản đi mà người trình được phép xem."""
    from documents.models import VanBanDiAttachment

    van_ban = kiem_tra_van_ban_trinh_ky(nguoi, enums.LoaiVanBan.VAN_BAN_DI, van_ban_id)
    tep_dinh_kem = VanBanDiAttachment.objects.filter(
        document_id=van_ban.pk, pk=tep_dinh_kem_id, is_deleted=False,
    ).first()
    if tep_dinh_kem is None or not tep_dinh_kem.file:
        raise _loi("khong_tim_thay_tep_dinh_kem", "Không tìm thấy tệp đính kèm của văn bản đi.",
                   status.HTTP_404_NOT_FOUND, tep_dinh_kem_id=["Tệp không tồn tại hoặc đã bị xóa."])
    if not (tep_dinh_kem.name or "").lower().endswith(".pdf"):
        raise _loi("tep_khong_phai_pdf", "Chỉ chọn tệp PDF đính kèm.", tep_dinh_kem_id=["Tệp không phải PDF."])
    try:
        if tep_dinh_kem.file.size > TEP_TOI_DA:
            raise _loi("tep_qua_lon", "Tệp vượt quá 20 MB.", tep_dinh_kem_id=["Tối đa 20 MB."])
        with tep_dinh_kem.file.open("rb") as stored:
            data = stored.read(TEP_TOI_DA + 1)
    except (FileNotFoundError, OSError, ValueError) as exc:
        raise _loi("khong_doc_duoc_tep_dinh_kem", "Không đọc được tệp đính kèm trên máy chủ.",
                   status.HTTP_503_SERVICE_UNAVAILABLE, tep_dinh_kem_id=["Không đọc được tệp."]) from exc
    return kiem_tra_du_lieu_pdf(data)


def luu_du_lieu_pdf(data):
    """Lưu bytes PDF đã kiểm; server tự tính SHA-256 trên bytes đã lưu. Trả (vị trí, mã băm)."""
    try:
        meta = get_storage().save_bytes(data, THU_MUC_TEP, "pdf")
    except StorageError as exc:
        raise _loi("khong_luu_duoc_tep", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)
    return meta.vi_tri_luu_tep, crypto.sha256_hex(data)


def luu_tep_pdf(tep):
    return luu_du_lieu_pdf(doc_tep_pdf(tep)[0])


def _chuan_hoa_ten_tep(ten_goc):
    ten = os.path.basename((ten_goc or "").replace("\\", "/")).replace("\x00", "").strip()
    if not ten:
        ten = "tai-lieu-tham-khao"
    return ten[:255]


def _duoi_tep_an_toan(ten_tep):
    ten_sach = re.sub(r"[\s.]+$", "", ten_tep)
    phan = ten_sach.rsplit(".", 1)
    if len(phan) < 2:
        return "bin"
    duoi = re.sub(r"[^a-z0-9]", "", phan[1].lower())
    if duoi in DUOI_TEP_THAM_KHAO_CAM:
        raise _loi(
            "dinh_dang_tep_khong_ho_tro",
            f"Không cho phép đính kèm tệp thực thi (.{duoi}).",
            tai_lieu_tham_khao=[f"Định dạng .{duoi} không được phép."],
        )
    return (duoi or "bin")[:16]


def _chuan_bi_tep_tham_khao(tep):
    """Kiểm tra định dạng/dung lượng và đọc bytes trước khi ghi ra ổ đĩa để tránh tệp rác khi rollback."""
    if tep is None or getattr(tep, "size", 0) <= 0:
        raise _loi("tep_rong", "Tệp đính kèm không được rỗng.", tai_lieu_tham_khao=["Tệp rỗng."])
    if tep.size > TEP_TOI_DA:
        raise _loi("tep_qua_lon", "Tệp đính kèm vượt quá 20 MB.", tai_lieu_tham_khao=["Tối đa 20 MB."])
    ten_tep = _chuan_hoa_ten_tep(getattr(tep, "name", ""))
    duoi = _duoi_tep_an_toan(ten_tep)
    data = tep.read()
    if not data:
        raise _loi("tep_rong", "Tệp đính kèm không được rỗng.", tai_lieu_tham_khao=["Tệp rỗng."])
    if len(data) > TEP_TOI_DA:
        raise _loi("tep_qua_lon", "Tệp đính kèm vượt quá 20 MB.", tai_lieu_tham_khao=["Tối đa 20 MB."])
    loai_noi_dung = (getattr(tep, "content_type", "") or "application/octet-stream").replace("\x00", "")[:150]
    return ten_tep, duoi, data, loai_noi_dung


def ghi_nhieu_tep(danh_sach_tep, thu_muc, tao_ban_ghi):
    """Kiểm tra toàn bộ lô tệp trước khi ghi đĩa; nếu phát sinh lỗi giữa chừng thì dọn tệp đã ghi.
    `tao_ban_ghi(**thuoc_tinh_tep)` tạo bản ghi cho từng tệp; gọi trong transaction."""
    da_kiem = [_chuan_bi_tep_tham_khao(tep) for tep in danh_sach_tep]
    storage = get_storage()
    da_luu_vi_tri = []
    ket_qua = []
    try:
        for ten_tep, duoi, data, loai_noi_dung in da_kiem:
            try:
                meta = storage.save_bytes(data, thu_muc, duoi)
            except StorageError as exc:
                raise _loi("khong_luu_duoc_tep", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)
            da_luu_vi_tri.append(meta.vi_tri_luu_tep)
            ket_qua.append(
                tao_ban_ghi(
                    ten_tep=ten_tep,
                    vi_tri_luu_tep=meta.vi_tri_luu_tep,
                    loai_noi_dung=loai_noi_dung,
                    kich_thuoc=len(data),
                    ma_bam=crypto.sha256_hex(data),
                )
            )
    except Exception:
        for vi_tri in da_luu_vi_tri:
            try:
                storage.delete(vi_tri)
            except StorageError:
                pass
        raise
    return ket_qua


def _ghi_nhieu_tep_tham_khao(yeu_cau, nguoi, danh_sach_tep):
    return ghi_nhieu_tep(
        danh_sach_tep, THU_MUC_THAM_KHAO,
        partial(SigningReferenceFile.objects.create, trinh_ky=yeu_cau, nguoi_tai_len=nguoi),
    )


@transaction.atomic
def them_tai_lieu_tham_khao(yeu_cau, nguoi, danh_sach_tep):
    """Đính kèm một hoặc nhiều tài liệu tham khảo vào hồ sơ đang mở (chỉ người tạo hồ sơ)."""
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai not in TRANG_THAI_DANG_MO:
        raise ConflictError(code="ho_so_da_ket_thuc", detail="Chỉ đính kèm tài liệu tham khảo khi hồ sơ đang mở.")
    ds = [f for f in (danh_sach_tep or []) if f is not None]
    if not ds:
        raise _loi("thieu_tep", "Chưa chọn tệp tài liệu tham khảo.", tai_lieu_tham_khao=["Bắt buộc."])
    hien_co = SigningReferenceFile.objects.filter(trinh_ky=yeu_cau).count()
    if hien_co + len(ds) > SO_TEP_THAM_KHAO_TOI_DA:
        raise _loi(
            "qua_so_luong_tep",
            f"Mỗi hồ sơ tối đa {SO_TEP_THAM_KHAO_TOI_DA} tài liệu tham khảo.",
            tai_lieu_tham_khao=[f"Tối đa {SO_TEP_THAM_KHAO_TOI_DA} tệp."],
        )
    return _ghi_nhieu_tep_tham_khao(yeu_cau, nguoi, ds)


@transaction.atomic
def xoa_tai_lieu_tham_khao(yeu_cau, nguoi, tep_id):
    """Xóa một tài liệu tham khảo trên hồ sơ đang mở (chỉ người tạo hồ sơ)."""
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai not in TRANG_THAI_DANG_MO:
        raise ConflictError(code="ho_so_da_ket_thuc", detail="Chỉ xóa tài liệu tham khảo khi hồ sơ đang mở.")
    ban_ghi = SigningReferenceFile.objects.filter(trinh_ky=yeu_cau, pk=tep_id).first()
    if ban_ghi is None:
        raise _loi("khong_tim_thay", "Không tìm thấy tài liệu tham khảo.", status.HTTP_404_NOT_FOUND)
    vi_tri = ban_ghi.vi_tri_luu_tep
    ban_ghi.delete()
    if not SigningReferenceFile.objects.filter(vi_tri_luu_tep=vi_tri).exists():
        xoa_tep_sau_commit(vi_tri)


# ── Vị trí ký (#80 mục A, D; plan mục 3.2) ──────────────────────────────────
# Hệ tọa độ: tỷ lệ % theo khung trang (MediaBox), gốc ở góc trên-trái như khi hiển thị; khung nằm trọn trong
# trang. Vị trí được chụp vào dòng người ký của lượt trình lúc gửi (cùng với tệp và mã băm).

TRUONG_VI_TRI = ("trang_ky", "toa_do_x", "toa_do_y", "chieu_rong_khung", "chieu_cao_khung")


def so_trang_pdf(vi_tri_luu_tep):
    from pypdf import PdfReader

    try:
        return len(PdfReader(io.BytesIO(get_storage().read_bytes(vi_tri_luu_tep))).pages)
    except StorageError as exc:
        raise _loi("khong_doc_duoc_tep", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)


def kiem_tra_vi_tri_ky(vi_tri_ky, khoa_hop_le, so_trang):
    """`vi_tri_ky` đã qua serializer (phạm vi 0–100, khung trong trang); kiểm khóa và số trang của tệp."""
    loi = [{"loai": "khong_co_nguoi_ky", "khoa": k} for k in vi_tri_ky if str(k) not in khoa_hop_le]
    loi += [{"loai": "ngoai_so_trang", "khoa": k, "so_trang": so_trang}
            for k, v in vi_tri_ky.items() if v["trang_ky"] > so_trang]
    if loi:
        raise _loi("vi_tri_ky_khong_hop_le", "Vị trí ký không hợp lệ với người ký hoặc số trang của tệp.",
                   vi_tri_ky=loi)


def _kiem_tra_han_chot(han_chot):
    if han_chot is not None and han_chot <= timezone.now():
        raise _loi("han_chot_khong_hop_le", "Hạn chót phải sau thời điểm hiện tại.", han_chot=["Đã qua."])


def kiem_tra_quy_trinh(quy_trinh, nguoi_tao):
    if quy_trinh.trang_thai != enums.TrangThaiQuyTrinh.HOAT_DONG:
        raise ConflictError(code="quy_trinh_khong_hoat_dong", detail="Chỉ trình ký theo quy trình đang hoạt động.")
    if quy_trinh.het_han:
        raise ConflictError(code="quy_trinh_het_han", detail="Quy trình ký đã hết hiệu lực; hãy chọn quy trình khác.")
    if not SigningProcess.objects.filter(pk=quy_trinh.pk).filter(process_service.dung_duoc(nguoi_tao)).exists():
        raise _loi("quy_trinh_khong_ap_dung", "Chỉ chọn quy trình công ty hoặc quy trình phòng ban của đơn vị mình.",
                   status.HTTP_403_FORBIDDEN, quy_trinh=["Quy trình không áp dụng cho đơn vị của người trình."])


# ── Phạm vi xem ─────────────────────────────────────────────────────────────


def _thuoc_don_vi(ids_don_vi):
    """Hồ sơ có đơn vị chính (chưa gán thì đơn vị áp dụng của quy trình) hoặc đơn vị phối hợp thuộc `ids_don_vi`."""
    return (
        Q(don_vi_id__in=ids_don_vi)
        | Q(don_vi_id__isnull=True, quy_trinh__don_vi_ap_dung_id__in=ids_don_vi)
        | Q(pk__in=SigningCoordinatingUnit.objects.filter(don_vi_id__in=ids_don_vi).values("trinh_ky_id"))
    )


def _goc_chuoi():
    return Coalesce("chuoi_goc_id", "pk")


def _khong_han_che(nguoi):
    """Hồ sơ không gắn văn bản hạn chế mà `nguoi` không xem được."""
    return Q(van_ban_id__isnull=True) | ~Q(van_ban_id__in=ma_van_ban_han_che_khong_xem_duoc(nguoi))


def _da_gui(nguoi):
    """Hồ sơ đã gửi và không bị hạn chế với `nguoi`."""
    return ~Q(trang_thai=enums.TrangThaiYeuCau.NHAP) & _khong_han_che(nguoi)


def _dang_chuyen():
    """Hồ sơ có lượt chuyển đơn vị đang hiệu lực (kể cả hồ sơ nháp được chuyển đi)."""
    return Exists(SigningTransfer.objects.filter(trinh_ky=OuterRef("pk"), thu_hoi_luc__isnull=True))


def _truc_tiep(nguoi, ids_don_vi):
    """`nguoi` thuộc quy trình (người tạo, người ký) hoặc đơn vị phòng ban của chính hồ sơ."""
    trong_quy_trinh = Q(create_by=nguoi) | Q(pk__in=SigningRequestStepSigner.objects.filter(
        nguoi_ky=nguoi).values("buoc_ky__luot_trinh__trinh_ky_id"))
    return trong_quy_trinh | (_da_gui(nguoi) & _thuoc_don_vi(ids_don_vi))


def _ben_nhan(truc_tiep, ids_don_vi):
    """`nguoi` ở phía nhận của chuỗi chuyển đơn vị: xem trực tiếp được một phiên bản sau, hoặc thuộc đơn vị đang được
    chuyển đến. Dùng trên queryset đã gắn `goc` (`_goc_chuoi`)."""
    ban_sau = SigningRequest.objects.filter(truc_tiep, chuyen_tu__isnull=False).alias(goc=_goc_chuoi()).filter(
        goc=OuterRef("goc"), so_ban_chuyen__gt=OuterRef("so_ban_chuyen"))
    chuyen_den = SigningTransfer.objects.filter(don_vi_nhan_id__in=ids_don_vi, thu_hoi_luc__isnull=True).alias(
        goc=Coalesce("trinh_ky__chuoi_goc_id", "trinh_ky_id")).filter(
        goc=OuterRef("goc"), trinh_ky__so_ban_chuyen__gte=OuterRef("so_ban_chuyen"))
    return Exists(ban_sau) | Exists(chuyen_den)


def trinh_ky_xem_duoc(nguoi):
    """
    Phạm vi xem hồ sơ (#901): chỉ người thuộc đơn vị phòng ban hoặc quy trình của hồ sơ.
    - Quy trình: người tạo, người ký của bất kỳ lượt trình nào.
    - Đơn vị: người thuộc (chính hoặc kiêm nhiệm) đơn vị chính, đơn vị phối hợp; chỉ khi hồ sơ đã gửi, bản nháp chỉ
      người tạo xem.
    - Chuyển đơn vị: người xem được phiên bản sau, hoặc thuộc đơn vị đang được chuyển đến, xem được các phiên bản
      trước (hồ sơ nháp chỉ khi chính nó đang được chuyển đi). Không có chiều ngược lại: đơn vị chuyển đi không xem được phiên bản của đơn vị nhận.
    - Ngoại lệ giám sát: người có quyền xem nhật ký trình ký (`view_signing_audit`: quản trị, Ban Giám đốc, kiểm toán).
    - Văn thư (`view_all_trinhky`): thêm mọi hồ sơ đã ký xong, để chuyển sang văn bản đi; hồ sơ chưa ký xong của đơn vị
      khác vẫn không xem được. Văn thư ở phía chuyển đi (xem trực tiếp được phiên bản trước) không xem được phiên bản của
      đơn vị nhận dù đã ký xong.
    Hồ sơ gắn văn bản hạn chế không mở theo đơn vị, chuỗi hay `view_all_trinhky`.
    """
    queryset = SigningRequest.objects.select_related("quy_trinh", "create_by", "don_vi")
    if co_quyen(nguoi, XEM_NHAT_KY):
        return queryset
    da_gui = _da_gui(nguoi)
    ids_don_vi = to_chuc.ids_don_vi_cua(nguoi)
    truc_tiep = _truc_tiep(nguoi, ids_don_vi)
    # Hồ sơ nháp chỉ mở cho bên nhận khi chính nó đang được chuyển đi
    cho_ben_nhan = _khong_han_che(nguoi) & (~Q(trang_thai=enums.TrangThaiYeuCau.NHAP) | _dang_chuyen())
    dieu_kien = truc_tiep | (cho_ben_nhan & _ben_nhan(truc_tiep, ids_don_vi))
    if co_quyen(nguoi, XEM_TAT_CA):
        ban_truoc = SigningRequest.objects.filter(truc_tiep).alias(goc=_goc_chuoi()).filter(
            goc=OuterRef("goc"), so_ban_chuyen__lt=OuterRef("so_ban_chuyen"))
        dieu_kien |= da_gui & Q(trang_thai=enums.TrangThaiYeuCau.HOAN_THANH) & ~Exists(ban_truoc)
    return queryset.alias(goc=_goc_chuoi()).filter(dieu_kien)


def van_thu_phat_hanh(yeu_cau):
    """
    Văn thư được báo khi hồ sơ ký xong để chuyển sang văn bản đi: xem được mọi hồ sơ đã ký xong (`view_all_trinhky`),
    tạo được văn bản đi và xem được chính hồ sơ này; không kể quản trị viên. Ưu tiên văn thư của đơn vị hồ sơ; đơn vị
    không có văn thư thì báo mọi văn thư còn lại.
    """
    don_vi_id = yeu_cau.don_vi_id or yeu_cau.quy_trinh.don_vi_ap_dung_id
    ds = [u for u in to_chuc.nguoi_co_quyen(XEM_TAT_CA)
          if not to_chuc.la_quan_tri(u) and co_quyen_tao_van_ban_di(u)
          and trinh_ky_xem_duoc(u).filter(pk=yeu_cau.pk).exists()]
    return [u for u in ds if don_vi_id in to_chuc.ids_don_vi_cua(u)] or ds


def trao_doi_xem_duoc(nguoi):
    """
    Hồ sơ mà `nguoi` xem được cả trao đổi nội bộ: tin nhắn và tệp trao đổi, yêu cầu sửa, ghi chú khi ký. Như
    `trinh_ky_xem_duoc`, trừ phiên bản của đơn vị trước với người chỉ ở phía nhận chuyển đơn vị: họ chỉ xem nội dung
    văn bản. Người thuộc chính phiên bản đó (kiêm nhiệm, người ký) hoặc có quyền giám sát vẫn xem được.
    """
    queryset = trinh_ky_xem_duoc(nguoi)
    if co_quyen(nguoi, XEM_NHAT_KY):
        return queryset
    ids_don_vi = to_chuc.ids_don_vi_cua(nguoi)
    truc_tiep = _truc_tiep(nguoi, ids_don_vi)
    return queryset.filter(truc_tiep | ~_ben_nhan(truc_tiep, ids_don_vi))


def dang_cho_toi_ky(nguoi):
    """Hồ sơ có người ký là `nguoi` đã được mở, đang chờ ký, trên lượt trình đang chờ ký."""
    return SigningRequest.objects.filter(
        trang_thai=enums.TrangThaiYeuCau.CHO_KY,
        luot_trinh_set__trang_thai=enums.TrangThaiLuotTrinh.CHO_KY,
        luot_trinh_set__cap_ky_set__trang_thai=enums.TrangThaiCapKy.DANG_KY,
        luot_trinh_set__cap_ky_set__nguoi_ky_set__nguoi_ky=nguoi,
        luot_trinh_set__cap_ky_set__nguoi_ky_set__trang_thai=enums.TrangThaiNguoiKy.CHO_KY,
        luot_trinh_set__cap_ky_set__nguoi_ky_set__thoi_diem_mo__isnull=False,
    ).distinct()


# ── Quy tắc số hồ sơ theo văn bản đi ────────────────────────────────────────

TRANG_THAI_DANG_MO = (enums.TrangThaiYeuCau.NHAP, enums.TrangThaiYeuCau.CHO_KY)


def _kiem_tra_van_ban_co_the_trinh(document_type, van_ban_id, tru=None):
    """
    Mỗi văn bản chỉ có một hồ sơ đang mở và tối đa một hồ sơ hoàn tất. Hồ sơ bị từ chối hoặc hủy không chặn gửi lại.
    Khóa advisory theo văn bản (giữ đến hết transaction) để hai yêu cầu đồng thời không cùng qua.
    """
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s), %s)", [f"signing:{document_type}", van_ban_id])
    da_hoan_tat = SigningRequest.objects.filter(
        document_type=document_type,
        van_ban_id=van_ban_id,
        trang_thai=enums.TrangThaiYeuCau.HOAN_THANH,
    )
    if tru is not None:
        da_hoan_tat = da_hoan_tat.exclude(pk=tru)
    ho_so_hoan_tat = da_hoan_tat.order_by("pk").first()
    if ho_so_hoan_tat is not None:
        raise ConflictError(
            code="van_ban_da_co_ho_so_hoan_tat",
            detail=f"Văn bản đi đã có hồ sơ trình ký {ho_so_hoan_tat.nhan_so_ho_so} hoàn tất. Tạo văn bản đi mới nếu cần ký bản khác.",
            fields={"van_ban_id": [f"Đã có hồ sơ hoàn tất {ho_so_hoan_tat.nhan_so_ho_so}."]},
        )
    dang_mo = SigningRequest.objects.filter(document_type=document_type, van_ban_id=van_ban_id,
                                            trang_thai__in=TRANG_THAI_DANG_MO)
    if tru is not None:
        dang_mo = dang_mo.exclude(pk=tru)
    ho_so = dang_mo.order_by("pk").first()
    if ho_so is not None:
        raise ConflictError(
            code="van_ban_da_co_ho_so_dang_mo",
            detail=f"Văn bản đã có hồ sơ trình ký {ho_so.nhan_so_ho_so} đang mở. Hoàn tất hoặc hủy hồ sơ đó trước khi trình hồ sơ mới.",
            fields={"van_ban_id": [f"Đang có hồ sơ {ho_so.nhan_so_ho_so}."]},
        )


# ── Chống trùng thao tác (header Idempotency-Key, plan mục 7.5) ─────────────


def _thao_tac_da_xu_ly(hanh_dong, khoa_chong_trung, yeu_cau):
    """Bản ghi nhật ký của lần xử lý trước cùng khóa trên chính hồ sơ này, hoặc None.
    Khóa đã dùng cho hồ sơ khác thì báo lỗi, không trả kết quả của hồ sơ khác."""
    da_co = SigningAuditLog.objects.filter(
        hanh_dong=hanh_dong, du_lieu_kem_theo__khoa_chong_trung=khoa_chong_trung,
    ).order_by("id").first()
    if da_co is not None and da_co.trinh_ky_id != yeu_cau.pk:
        raise ConflictError(code="khoa_chong_trung_da_dung", detail="Idempotency-Key đã dùng cho hồ sơ khác.")
    return da_co


# ── Văn bản trình ký (#275 mục 3) ───────────────────────────────────────────
# Hồ sơ dùng tệp PDF đính kèm của văn bản đi, hoặc một PDF dự thảo chưa vào sổ (mã hồ sơ do máy chủ tự sinh,
# trích yếu bắt buộc). Văn bản đi chỉ có tối đa một hồ sơ đang mở và một hồ sơ hoàn tất.


def _kiem_tra_van_ban_gan(nguoi, document_type, van_ban_id, tru=None):
    if van_ban_id is None:
        return
    kiem_tra_van_ban_trinh_ky(nguoi, document_type, van_ban_id)
    _kiem_tra_van_ban_co_the_trinh(document_type, van_ban_id, tru=tru)


def _kiem_tra_trich_yeu(trich_yeu):
    s = (trich_yeu or "").strip()
    if not s:
        raise _loi("thieu_van_ban_trinh_ky", "Chọn văn bản đi có sẵn hoặc nhập trích yếu cho PDF dự thảo chưa vào sổ.",
                   trich_yeu_van_ban=["Bắt buộc khi không gắn bản ghi văn bản đi."])
    if len(s) > 1000:
        raise _loi("trich_yeu_qua_dai", "Trích yếu văn bản không được vượt quá 1000 ký tự.",
                   trich_yeu_van_ban=["Tối đa 1000 ký tự."])


def gan_ma_ho_so(yeu_cau):
    """Ghi mã hồ sơ `HS-<năm>-<số hồ sơ 6 chữ số>` vào `so_hieu_van_ban` của hồ sơ PDF dự thảo.

    Số lấy từ khóa chính nên duy nhất giữa các hồ sơ kể cả khi tạo đồng thời; các phiên bản chuyển đơn vị dùng mã
    (năm, số) của hồ sơ gốc. Gọi trong transaction tạo hồ sơ."""
    goc = yeu_cau.chuoi_goc if yeu_cau.chuoi_goc_id else yeu_cau
    nam = timezone.localtime(goc.created_at).year
    yeu_cau.so_hieu_van_ban = f"HS-{nam}-{goc.pk:06d}"
    yeu_cau.save(update_fields=["so_hieu_van_ban"])


# ── Tạo, sửa nháp ───────────────────────────────────────────────────────────


def dat_don_vi_phoi_hop(yeu_cau, danh_sach):
    """Đặt lại danh sách đơn vị phòng ban phối hợp; bỏ trùng và bỏ đơn vị chính của hồ sơ."""
    yeu_cau.don_vi_phoi_hop.set({d.pk for d in danh_sach} - {yeu_cau.don_vi_id})


def chep_tai_lieu_tham_khao(nguon, dich):
    """Chép tài liệu tham khảo sang hồ sơ khác, dùng chung tệp đã lưu."""
    for tk in SigningReferenceFile.objects.filter(trinh_ky=nguon).order_by("created_at", "id"):
        SigningReferenceFile.objects.create(
            trinh_ky=dich, ten_tep=tk.ten_tep, vi_tri_luu_tep=tk.vi_tri_luu_tep, loai_noi_dung=tk.loai_noi_dung,
            kich_thuoc=tk.kich_thuoc, ma_bam=tk.ma_bam, nguoi_tai_len=tk.nguoi_tai_len,
        )


def tai_lieu_cua(yeu_cau, nguoi):
    """(vị trí, mã băm) tài liệu dùng cho hồ sơ kế thừa: bản đã ký khi hồ sơ đã ký xong (tệp chưa sinh hoặc sinh lỗi thì
    thử sinh lại một lần), ngược lại là tệp đang trình. Bản đã ký được bỏ ghi chú khi ký vì đó là trao đổi nội bộ của
    hồ sơ nguồn."""
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.HOAN_THANH:
        return yeu_cau.vi_tri_luu_tep, yeu_cau.ma_bam_tai_lieu
    from . import tep_hoan_tat  # tep_hoan_tat nhập trinh_ky

    luot = luot_hien_hanh(yeu_cau)
    thanh_cong = enums.TrangThaiTepHoanTat.THANH_CONG
    if luot is not None and luot.trang_thai_tep_hoan_tat != thanh_cong:
        luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
        luot.save(update_fields=["trang_thai_tep_hoan_tat", "update_at"])
        tep_hoan_tat.tao_tep_hoan_tat(luot.pk, nguoi.pk)
        luot.refresh_from_db()
    if luot is None or luot.trang_thai_tep_hoan_tat != thanh_cong or not luot.vi_tri_tep_hoan_tat:
        raise ConflictError(code="tep_hoan_tat_chua_san_sang",
                            detail="Tệp hoàn tất chưa sẵn sàng; hãy thử lại sau khi tệp hoàn tất được tạo xong.")
    du_lieu, dung_lai = tep_hoan_tat.tep_khong_ghi_chu(luot)
    if not dung_lai:
        return luot.vi_tri_tep_hoan_tat, luot.ma_bam_tep_hoan_tat
    return luu_du_lieu_pdf(du_lieu)


def _ho_so_nguon(nguoi, ho_so_id):
    """Hồ sơ được dùng làm nguồn cho hồ sơ mới: người tạo phải xem được."""
    nguon = trinh_ky_xem_duoc(nguoi).filter(pk=ho_so_id).first()
    if nguon is None:
        raise _loi("khong_tim_thay", "Không tìm thấy hồ sơ nguồn.", status.HTTP_404_NOT_FOUND,
                   tao_tu=["Không tìm thấy hồ sơ nguồn."])
    return nguon


@transaction.atomic
def tao_nhap(nguoi_tao, *, quy_trinh, tep=None, tep_dinh_kem_id=None, document_type=None, van_ban_id=None,
             trich_yeu_van_ban="", don_vi=None, han_chot=None, ghi_chu="", tai_lieu_tham_khao=None, dia_chi_ip=None,
             don_vi_phoi_hop=(), tao_tu=None):
    nguon = None if tao_tu is None else _ho_so_nguon(nguoi_tao, tao_tu)
    data = None
    if van_ban_id is not None:
        if tep is not None:
            raise _loi("du_lieu_tep_khong_hop_le", "Văn bản đi có sẵn phải dùng tệp đính kèm trên bản ghi.",
                       tep=["Không tải thêm PDF khi đã chọn văn bản đi."])
        if tep_dinh_kem_id is None:
            raise _loi("thieu_tep_dinh_kem", "Chọn tệp PDF đính kèm của văn bản đi.",
                       tep_dinh_kem_id=["Bắt buộc."])
        if document_type not in (None, enums.LoaiVanBan.VAN_BAN_DI):
            kiem_tra_van_ban_trinh_ky(nguoi_tao, document_type, van_ban_id)
        document_type = enums.LoaiVanBan.VAN_BAN_DI
        trich_yeu_van_ban = ""  # văn bản đi là nguồn mô tả
        data, _ = doc_tep_dinh_kem_pdf(nguoi_tao, van_ban_id, tep_dinh_kem_id)
    else:
        if tep_dinh_kem_id is not None:
            raise _loi("tep_dinh_kem_khong_hop_le", "Tệp đính kèm chỉ dùng khi chọn văn bản đi.",
                       tep_dinh_kem_id=["Không áp dụng cho PDF dự thảo chưa vào sổ."])
        document_type = None
        _kiem_tra_trich_yeu(trich_yeu_van_ban)
        if tep is not None or nguon is None:
            data, _ = doc_tep_pdf(tep)
    if van_ban_id is not None:
        _kiem_tra_van_ban_co_the_trinh(document_type, van_ban_id)
    quy_trinh = SigningProcess.objects.get(pk=quy_trinh.pk)
    kiem_tra_quy_trinh(quy_trinh, nguoi_tao)
    _kiem_tra_han_chot(han_chot)
    don_vi_id = (
        don_vi.pk
        if don_vi is not None
        else (getattr(nguoi_tao, "don_vi_id", None) or quy_trinh.don_vi_ap_dung_id)
    )
    # Không tải tệp mới thì dùng chung tệp đã lưu của hồ sơ nguồn
    vi_tri, ma_bam = tai_lieu_cua(nguon, nguoi_tao) if data is None else luu_du_lieu_pdf(data)
    yeu_cau = SigningRequest.objects.create(
        document_type=document_type, van_ban_id=van_ban_id,
        trich_yeu_van_ban=trich_yeu_van_ban.strip(), quy_trinh=quy_trinh,
        phien_ban_quy_trinh=quy_trinh.phien_ban, don_vi_id=don_vi_id, han_chot=han_chot, ghi_chu=ghi_chu,
        phien_ban_van_ban="1", vi_tri_luu_tep=vi_tri, ma_bam_tai_lieu=ma_bam, create_by=nguoi_tao, tao_tu=nguon,
    )
    if han_chot is None and quy_trinh.so_ngay_xu_ly:
        yeu_cau.han_chot = lich_lam_viec.cong_ngay(yeu_cau.created_at, quy_trinh.so_ngay_xu_ly)
        yeu_cau.save(update_fields=["han_chot"])
    if van_ban_id is None:
        gan_ma_ho_so(yeu_cau)
    dat_don_vi_phoi_hop(yeu_cau, don_vi_phoi_hop)
    if nguon is not None:
        chep_tai_lieu_tham_khao(nguon, yeu_cau)
    if tai_lieu_tham_khao:
        ds_tk = [f for f in tai_lieu_tham_khao if f is not None]
        if SigningReferenceFile.objects.filter(trinh_ky=yeu_cau).count() + len(ds_tk) > SO_TEP_THAM_KHAO_TOI_DA:
            raise _loi(
                "qua_so_luong_tep",
                f"Mỗi hồ sơ tối đa {SO_TEP_THAM_KHAO_TOI_DA} tài liệu tham khảo.",
                tai_lieu_tham_khao=[f"Tối đa {SO_TEP_THAM_KHAO_TOI_DA} tệp."],
            )
        _ghi_nhieu_tep_tham_khao(yeu_cau, nguoi_tao, ds_tk)
    ghi_nhat_ky(nguoi_tao, LOAI, yeu_cau.pk, "TAO_TRINH_KY", trinh_ky=yeu_cau,
                trang_thai_sau=yeu_cau.trang_thai, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"ma_bam_tai_lieu": ma_bam, "quy_trinh": quy_trinh.pk,
                                  **({"tao_tu": nguon.pk} if nguon is not None else {})})
    return yeu_cau


def _chan_da_chuyen_don_vi(yeu_cau):
    """Hồ sơ đang chuyển sang đơn vị khác thì phiên bản sau mới vào sổ văn bản đi, tránh một hồ sơ thành hai văn bản."""
    if SigningTransfer.objects.filter(trinh_ky=yeu_cau, thu_hoi_luc__isnull=True).exists():
        raise ConflictError(code="ho_so_da_chuyen_don_vi",
                            detail="Hồ sơ đã chuyển sang đơn vị khác; văn bản đi được tạo từ phiên bản của đơn vị nhận.")


@transaction.atomic
def lien_ket_van_ban_di(yeu_cau, nguoi, *, van_ban_id, dia_chi_ip=None):
    """Liên kết một PDF đã hoàn tất duyệt nội bộ với bản ghi văn bản đi đã đăng ký."""
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.HOAN_THANH:
        raise ConflictError(code="ho_so_chua_hoan_tat", detail="Chỉ liên kết sau khi hồ sơ hoàn tất duyệt nội bộ.")
    if yeu_cau.van_ban_id is not None:
        raise ConflictError(code="ho_so_da_lien_ket_van_ban", detail="Hồ sơ đã gắn với văn bản đi.")
    _chan_da_chuyen_don_vi(yeu_cau)
    luot = luot_hien_hanh(yeu_cau)
    if (luot is None or luot.trang_thai != enums.TrangThaiLuotTrinh.HOAN_THANH
            or luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG
            or not luot.vi_tri_tep_hoan_tat or not luot.ma_bam_tep_hoan_tat):
        raise ConflictError(code="tep_hoan_tat_chua_san_sang",
                            detail="Tệp hoàn tất chưa được tạo thành công; hãy thử lại sau khi tệp sẵn sàng.")
    van_ban = kiem_tra_van_ban_trinh_ky(nguoi, enums.LoaiVanBan.VAN_BAN_DI, van_ban_id)
    _kiem_tra_van_ban_co_the_trinh(enums.LoaiVanBan.VAN_BAN_DI, van_ban.pk, tru=yeu_cau.pk)
    yeu_cau.document_type = enums.LoaiVanBan.VAN_BAN_DI
    yeu_cau.van_ban_id = van_ban.pk
    yeu_cau.so_hieu_van_ban = ""
    yeu_cau.trich_yeu_van_ban = ""
    yeu_cau.update_by = nguoi
    yeu_cau.save(update_fields=["document_type", "van_ban_id", "so_hieu_van_ban", "trich_yeu_van_ban",
                                 "update_by", "update_at"])
    so_hieu = van_ban.so_hieu or ""
    ghi_nhat_ky(nguoi, LOAI, yeu_cau.pk, "LIEN_KET_VAN_BAN_DI", trinh_ky=yeu_cau, luot_trinh=luot,
                trang_thai_truoc=yeu_cau.trang_thai, trang_thai_sau=yeu_cau.trang_thai,
                chi_tiet=f"#{van_ban.pk} · {so_hieu}", dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"van_ban_id": van_ban.pk, "so_hieu": so_hieu})
    return yeu_cau


@transaction.atomic
def chuyen_van_ban_di_du_thao(yeu_cau, nguoi, *, dia_chi_ip=None, **thong_tin):
    """
    Chuyển hồ sơ đã ký xong sang bản ghi Văn bản Đi dự thảo (`hien_thi=False`), đính kèm tệp PDF hoàn tất đã ký,
    và liên kết hồ sơ trình ký với bản ghi Văn bản Đi vừa tạo để ban hành bằng tay sau đó.
    """
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    if yeu_cau.create_by_id != nguoi.pk and not to_chuc.la_quan_tri(nguoi) and not co_quyen_tao_van_ban_di(nguoi):
        raise _loi(
            "khong_co_quyen",
            "Chỉ người tạo hồ sơ, quản trị viên hoặc cán bộ có quyền tạo văn bản đi được chuyển sang văn bản đi dự thảo.",
            status.HTTP_403_FORBIDDEN,
        )
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.HOAN_THANH:
        raise ConflictError(code="ho_so_chua_hoan_tat", detail="Chỉ chuyển sau khi hồ sơ hoàn tất ký duyệt.")
    if yeu_cau.van_ban_id is not None:
        raise ConflictError(code="ho_so_da_lien_ket_van_ban", detail="Hồ sơ đã được chuyển hoặc gắn với văn bản đi.")
    _chan_da_chuyen_don_vi(yeu_cau)
    luot = luot_hien_hanh(yeu_cau)
    if (
        luot is not None
        and luot.trang_thai == enums.TrangThaiLuotTrinh.HOAN_THANH
        and luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG
    ):
        from . import tep_hoan_tat as tep_hoan_tat_service

        if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.DANG_XU_LY:
            luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
            luot.save(update_fields=["trang_thai_tep_hoan_tat", "update_at"])
        tep_hoan_tat_service.tao_tep_hoan_tat(luot.pk, nguoi.pk)
        luot.refresh_from_db()
    if (
        luot is None
        or luot.trang_thai != enums.TrangThaiLuotTrinh.HOAN_THANH
        or luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG
        or not luot.vi_tri_tep_hoan_tat
        or not luot.ma_bam_tep_hoan_tat
    ):
        raise ConflictError(
            code="tep_hoan_tat_chua_san_sang",
            detail="Tệp hoàn tất chưa sẵn sàng; hãy thử lại sau khi tệp hoàn tất được tạo xong.",
        )
    try:
        pdf_bytes = get_storage().read_bytes(luot.vi_tri_tep_hoan_tat)
    except StorageError as exc:
        raise _loi("khong_doc_duoc_tep", str(exc), status.HTTP_503_SERVICE_UNAVAILABLE)

    van_ban = tao_van_ban_di_du_thao(
        nguoi,
        pdf_bytes=pdf_bytes,
        ten_tep=f"ho-so-{yeu_cau.pk}-ban-hoan-tat.pdf",
        **thong_tin,
    )
    yeu_cau.document_type = enums.LoaiVanBan.VAN_BAN_DI
    yeu_cau.van_ban_id = van_ban.pk
    yeu_cau.so_hieu_van_ban = ""
    yeu_cau.trich_yeu_van_ban = ""
    yeu_cau.update_by = nguoi
    yeu_cau.save(
        update_fields=["document_type", "van_ban_id", "so_hieu_van_ban", "trich_yeu_van_ban", "update_by", "update_at"]
    )
    so_hieu = van_ban.so_hieu or ""
    ghi_nhat_ky(
        nguoi,
        LOAI,
        yeu_cau.pk,
        "CHUYEN_VAN_BAN_DI_DU_THAO",
        trinh_ky=yeu_cau,
        luot_trinh=luot,
        trang_thai_truoc=yeu_cau.trang_thai,
        trang_thai_sau=yeu_cau.trang_thai,
        chi_tiet=f"#{van_ban.pk} · {so_hieu}",
        dia_chi_ip=dia_chi_ip,
        du_lieu_kem_theo={"van_ban_id": van_ban.pk, "so_hieu": so_hieu, "hien_thi": False},
    )
    return yeu_cau


@transaction.atomic
def cap_nhat_nhap(yeu_cau, nguoi, *, tep=None, dia_chi_ip=None, **thay_doi):
    """Sửa hồ sơ NHAP (hạn chót, ghi chú, tệp; trích yếu khi dùng PDF dự thảo chưa vào sổ). Thay tệp tăng
    `phien_ban_van_ban`."""
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.NHAP:
        raise ConflictError(code="ho_so_khong_o_trang_thai_nhap", detail="Chỉ sửa được hồ sơ nháp.")
    if "han_chot" in thay_doi:
        _kiem_tra_han_chot(thay_doi["han_chot"])
    don_vi_phoi_hop = thay_doi.pop("don_vi_phoi_hop", None)
    nhap_tay = {k for k in ("trich_yeu_van_ban",) if k in thay_doi}
    if nhap_tay and yeu_cau.van_ban_id is not None:
        raise _loi("van_ban_da_gan", "Hồ sơ gắn văn bản đi; số hiệu, trích yếu lấy theo văn bản đi.",
                   **{k: ["Không sửa được khi đã gắn văn bản đi."] for k in nhap_tay})
    for k in nhap_tay:
        thay_doi[k] = thay_doi[k].strip()
    if "trich_yeu_van_ban" in thay_doi:
        _kiem_tra_trich_yeu(thay_doi["trich_yeu_van_ban"])
    quy_trinh_cu = None
    phien_ban_cu = yeu_cau.phien_ban_quy_trinh
    quy_trinh_moi = thay_doi.pop("quy_trinh", None)
    fields = []
    if quy_trinh_moi is not None:
        quy_trinh_cu = SigningProcess.objects.get(pk=yeu_cau.quy_trinh_id)
        if quy_trinh_cu.trang_thai == enums.TrangThaiQuyTrinh.HOAT_DONG:
            raise ConflictError(code="quy_trinh_chua_ngung",
                                detail="Chỉ chuyển bản nháp khi phiên bản quy trình hiện tại đã ngừng.")
        quy_trinh_moi = SigningProcess.objects.select_for_update().get(pk=quy_trinh_moi.pk)
        if (quy_trinh_moi.ma_quy_trinh != quy_trinh_cu.ma_quy_trinh
                or quy_trinh_moi.phien_ban <= phien_ban_cu):
            raise ConflictError(code="quy_trinh_thay_the_khong_hop_le",
                                detail="Chỉ chuyển sang phiên bản mới hơn của cùng quy trình.")
        kiem_tra_quy_trinh(quy_trinh_moi, nguoi)
        yeu_cau.quy_trinh = quy_trinh_moi
        yeu_cau.phien_ban_quy_trinh = quy_trinh_moi.phien_ban
        fields += ["quy_trinh", "phien_ban_quy_trinh"]
        if "han_chot" not in thay_doi and quy_trinh_moi.so_ngay_xu_ly:
            yeu_cau.han_chot = lich_lam_viec.cong_ngay(yeu_cau.created_at, quy_trinh_moi.so_ngay_xu_ly)
            fields.append("han_chot")
    for ten, gia_tri in thay_doi.items():
        setattr(yeu_cau, ten, gia_tri)
        fields.append(ten)
    if tep is not None:
        yeu_cau.vi_tri_luu_tep, yeu_cau.ma_bam_tai_lieu = luu_tep_pdf(tep)
        yeu_cau.phien_ban_van_ban = str(int(yeu_cau.phien_ban_van_ban or "0") + 1)
        fields += ["vi_tri_luu_tep", "ma_bam_tai_lieu", "phien_ban_van_ban"]
    yeu_cau.update_by = nguoi
    yeu_cau.save(update_fields=fields + ["update_by", "update_at"])
    if don_vi_phoi_hop is not None or "don_vi" in thay_doi:
        dat_don_vi_phoi_hop(
            yeu_cau, yeu_cau.don_vi_phoi_hop.all() if don_vi_phoi_hop is None else don_vi_phoi_hop)
    if don_vi_phoi_hop is not None:
        fields.append("don_vi_phoi_hop")
    du_lieu_kem_theo = {"truong": sorted(set(fields))}
    if quy_trinh_cu is not None and quy_trinh_moi is not None:
        du_lieu_kem_theo["quy_trinh_cu"] = {"id": quy_trinh_cu.pk, "phien_ban": phien_ban_cu}
        du_lieu_kem_theo["quy_trinh_moi"] = {
            "id": quy_trinh_moi.pk, "phien_ban": quy_trinh_moi.phien_ban,
        }
    ghi_nhat_ky(nguoi, LOAI, yeu_cau.pk, "SUA_NHAP_TRINH_KY", trinh_ky=yeu_cau, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo=du_lieu_kem_theo)
    return yeu_cau


# ── Snapshot người ký và mở cấp ─────────────────────────────────────────────


def _xac_dinh_nguoi_ky(yeu_cau, cau_hinh, chon_nguoi_ky):
    """
    Trả (danh_sach_tai_khoan, la_nhom_dai_dien, lỗi).
    - Người ký cụ thể: trả ([nguoi], False, None).
    - Theo chức vụ hoặc nhóm quyền:
      + Nếu người trình chọn cụ thể một người trong `chon_nguoi_ky`: trả ([nguoi], False, None) (hoặc lỗi nếu ngoài danh sách).
      + Nếu không chọn người cụ thể: mọi ứng viên đủ quyền ký và không bị khóa quyền ký thuộc chức vụ/nhóm quyền đó đều
        được đưa vào danh sách được ký (khi >= 2 người thì `la_nhom_dai_dien=True`, một người ký là hoàn tất vị trí đó).
    """
    if cau_hinh.nguoi_ky_id is not None:
        nguoi = cau_hinh.nguoi_ky
        if not nguoi.is_active:
            return [], False, {"loai": "nguoi_ky_khong_hoat_dong", "cau_hinh": cau_hinh.pk}
        return [nguoi], False, None

    if cau_hinh.chuc_vu_id is not None:
        ung_vien = to_chuc.tim_ung_vien_theo_chuc_vu(
            cau_hinh.chuc_vu_id, cau_hinh.pham_vi_chuc_vu, yeu_cau.create_by, cau_hinh.buoc_quy_trinh.don_vi_id,
        )
    else:
        ung_vien = to_chuc.tim_ung_vien_theo_nhom_quyen(
            cau_hinh.nhom_quyen_id,
            cau_hinh.pham_vi_chuc_vu or enums.PhamViChucVu.TOAN_CO_QUAN,
            yeu_cau.create_by,
            cau_hinh.buoc_quy_trinh.don_vi_id,
        )

    if not ung_vien:
        thong_tin = {"loai": "khong_co_ung_vien", "cau_hinh": cau_hinh.pk}
        if cau_hinh.chuc_vu_id is not None:
            thong_tin["chuc_vu_id"] = cau_hinh.chuc_vu_id
        if cau_hinh.nhom_quyen_id is not None:
            thong_tin["nhom_quyen_id"] = cau_hinh.nhom_quyen_id
        return [], False, thong_tin

    bi_khoa = quyen_ky.ids_dang_bi_khoa()
    da_chon = chon_nguoi_ky.get(str(cau_hinh.pk))
    if da_chon is not None:
        for nguoi in ung_vien:
            if nguoi.pk == da_chon:
                return [nguoi], False, None
        return [], False, {
            "loai": "can_chon_nguoi_ky", "cau_hinh": cau_hinh.pk,
            "ung_vien": [{"id": u.pk, "ten": to_chuc.ten_hien_thi(u), "co_quyen_ky": co_quyen(u, KY_TRINH_KY),
                          "bi_khoa_quyen_ky": u.pk in bi_khoa} for u in ung_vien],
        }

    if len(ung_vien) == 1:
        return [ung_vien[0]], False, None

    # Không chọn người cụ thể và có nhiều ứng viên: lọc những người có quyền ký và không bị khóa quyền ký
    co_quyen_list = [u for u in ung_vien if co_quyen(u, KY_TRINH_KY)]
    if not co_quyen_list:
        u0 = ung_vien[0]
        return [], False, {
            "loai": "nguoi_ky_thieu_quyen_ky", "cau_hinh": cau_hinh.pk, "nguoi_ky": u0.pk,
            "ten": to_chuc.ten_hien_thi(u0) or u0.get_username(),
        }
    hop_le = [u for u in co_quyen_list if u.pk not in bi_khoa]
    if not hop_le:
        u0 = co_quyen_list[0]
        return [], False, {
            "loai": "nguoi_ky_bi_khoa_quyen_ky", "cau_hinh": cau_hinh.pk, "nguoi_ky": u0.pk,
            "ten": to_chuc.ten_hien_thi(u0) or u0.get_username(),
        }
    return hop_le, len(hop_le) > 1, None


def _han_xu_ly(cap, thoi_diem_mo, han_chot, so_cap_chua_mo):
    """
    `so_gio_xu_ly` của cấp nếu có; không thì chia đều thời gian còn lại đến hạn chót (plan mục 3.5). Chỉ tính giờ làm
    việc: không tính đêm, cuối tuần và ngày lễ.
    """
    if cap.buoc_quy_trinh.so_gio_xu_ly:
        han = lich_lam_viec.cong_thoi_gian(thoi_diem_mo, timedelta(hours=cap.buoc_quy_trinh.so_gio_xu_ly))
        return min(han, han_chot) if han_chot else han
    if han_chot is None:
        return None
    con_lai = lich_lam_viec.khoang_cach(thoi_diem_mo, han_chot)
    if so_cap_chua_mo <= 1 or not con_lai:
        return han_chot
    return lich_lam_viec.cong_thoi_gian(thoi_diem_mo, con_lai / so_cap_chua_mo)


def mo_nguoi_ky_trong_cap(cap, thoi_diem):
    """Mở mọi người ký còn chờ trong cấp đang ký (bỏ qua nhóm đại diện đã có người ký xong). Trả danh sách vừa mở."""
    da_ky_nhom = set(
        cap.nguoi_ky_set.filter(
            la_nhom_dai_dien=True,
            cau_hinh_nguoi_ky_id__isnull=False,
            trang_thai=enums.TrangThaiNguoiKy.DA_KY,
        ).values_list("cau_hinh_nguoi_ky_id", flat=True)
    )
    vua_mo = []
    for n in cap.nguoi_ky_set.select_for_update().order_by("pk"):
        if n.thoi_diem_mo is not None or n.trang_thai != enums.TrangThaiNguoiKy.CHO_KY:
            continue
        if n.la_nhom_dai_dien and n.cau_hinh_nguoi_ky_id in da_ky_nhom:
            continue
        n.thoi_diem_mo = thoi_diem
        n.save(update_fields=["thoi_diem_mo"])
        vua_mo.append(n)
        thong_bao.can_ky(n)
    return vua_mo


def dung_cap_dang_mo(luot):
    """Lượt kết thúc (từ chối, hủy): cấp đang ký chuyển TAM_DUNG để không còn hiện "đang ký"; người ký chưa ký giữ
    CHO_KY làm lịch sử (giao diện hiển thị theo trạng thái lượt). Trả số cấp đã dừng."""
    return SigningRequestStep.objects.filter(luot_trinh=luot, trang_thai=enums.TrangThaiCapKy.DANG_KY).update(
        trang_thai=enums.TrangThaiCapKy.TAM_DUNG)


def mo_cap(luot, cap, thoi_diem, nguoi_thuc_hien):
    so_cap_chua_mo = luot.cap_ky_set.filter(trang_thai=enums.TrangThaiCapKy.CHUA_MO).count()
    cap.trang_thai = enums.TrangThaiCapKy.DANG_KY
    cap.thoi_diem_mo = thoi_diem
    cap.han_xu_ly = _han_xu_ly(cap, thoi_diem, luot.trinh_ky.han_chot, so_cap_chua_mo)
    cap.save(update_fields=["trang_thai", "thoi_diem_mo", "han_xu_ly"])
    vua_mo = mo_nguoi_ky_trong_cap(cap, thoi_diem)
    ghi_nhat_ky(nguoi_thuc_hien, "signing_attempt", luot.pk, "MO_CAP_KY", trinh_ky=luot.trinh_ky,
                luot_trinh=luot, chi_tiet=f"thu_tu={cap.thu_tu}",
                du_lieu_kem_theo={"cap": cap.pk, "nguoi_ky_mo": [n.pk for n in vua_mo]})
    return vua_mo


def tao_luot_trinh(yeu_cau, nguoi, *, chon_nguoi_ky, khoa_chong_trung, vi_tri_ky=None, luot_truoc=None):
    """
    Khóa tệp/mã băm hiện tại của hồ sơ, snapshot cấp, người ký và vị trí ký. Trả (lượt, cấp đầu); người gọi mở cấp
    đầu bằng `mo_cap` sau khi ghi nhật ký gửi để lịch sử đúng thứ tự (gửi rồi mới mở cấp).
    `vi_tri_ky`: {id người ký cấu hình: {trang_ky, toa_do_x, toa_do_y, chieu_rong_khung, chieu_cao_khung}}.
    """
    cau_hinh_cap = list(
        yeu_cau.quy_trinh.cap_ky_set.filter(dang_ap_dung=True).order_by("thu_tu").prefetch_related("nguoi_ky_set")
    )
    if not cau_hinh_cap or any(not c.nguoi_ky_set.all() for c in cau_hinh_cap):
        raise _loi("quy_trinh_thieu_nguoi_ky", "Quy trình không có cấp ký hoặc có cấp chưa có người ký.")
    vi_tri_ky = vi_tri_ky or {}
    cau_hinh_ids = {str(n.pk) for c in cau_hinh_cap for n in c.nguoi_ky_set.all()}
    kiem_tra_vi_tri_ky(vi_tri_ky, cau_hinh_ids, so_trang_pdf(yeu_cau.vi_tri_luu_tep) if vi_tri_ky else 0)
    xac_dinh, loi = [], []
    for cap in cau_hinh_cap:
        nguoi_cap = []
        cau_hinh_hop_le = []
        for cau_hinh in sorted(cap.nguoi_ky_set.all(), key=lambda c: (c.thu_tu, c.pk)):
            ds_tai_khoan, la_dai_dien, van_de = _xac_dinh_nguoi_ky(yeu_cau, cau_hinh, chon_nguoi_ky)
            if van_de:
                loi.append(van_de)
                continue
            cau_hinh_hop_le.append(cau_hinh)
            for tai_khoan in ds_tai_khoan:
                if not co_quyen(tai_khoan, KY_TRINH_KY):
                    loi.append({"loai": "nguoi_ky_thieu_quyen_ky", "cau_hinh": cau_hinh.pk, "nguoi_ky": tai_khoan.pk,
                                "ten": to_chuc.ten_hien_thi(tai_khoan) or tai_khoan.get_username()})
                elif quyen_ky.khoa_dang_hieu_luc(tai_khoan) is not None:
                    loi.append({"loai": "nguoi_ky_bi_khoa_quyen_ky", "cau_hinh": cau_hinh.pk, "nguoi_ky": tai_khoan.pk,
                                "ten": to_chuc.ten_hien_thi(tai_khoan) or tai_khoan.get_username()})
                elif not la_dai_dien and any(t.pk == tai_khoan.pk and not dd for _, t, dd in nguoi_cap):
                    loi.append({"loai": "nguoi_ky_trung_trong_cap", "cau_hinh": cau_hinh.pk, "nguoi_ky": tai_khoan.pk})
                elif not la_dai_dien and any(t.pk == tai_khoan.pk and dd for _, t, dd in nguoi_cap):
                    nguoi_cap = [
                        (cau_hinh, tai_khoan, False) if t.pk == tai_khoan.pk else (ch_cu, t, dd)
                        for ch_cu, t, dd in nguoi_cap
                    ]
                elif la_dai_dien and any(t.pk == tai_khoan.pk for _, t, _ in nguoi_cap):
                    continue
                else:
                    nguoi_cap.append((cau_hinh, tai_khoan, la_dai_dien))
        # Bảo vệ chống rơi mất vị trí ký khi hai cấu hình nhóm đại diện hoặc cụ thể cùng cấp giao nhau hoàn toàn
        cau_hinh_co_nguoi = {ch.pk for ch, _, _ in nguoi_cap}
        for ch in cau_hinh_hop_le:
            if ch.pk not in cau_hinh_co_nguoi and not any(v.get("cau_hinh") == ch.pk for v in loi):
                loi.append({"loai": "nguoi_ky_trung_trong_cap", "cau_hinh": ch.pk})
        xac_dinh.append((cap, nguoi_cap))
    if loi:
        thieu_quyen = [v for v in loi if v["loai"] == "nguoi_ky_thieu_quyen_ky"]
        if thieu_quyen:
            raise SigningError(
                code="nguoi_ky_thieu_quyen_ky",
                detail="Có người ký không có quyền ký trình ký; chọn người khác hoặc cấp quyền trước khi gửi.",
                fields={"nguoi_ky": loi},
            )
        bi_khoa_quyen = [v for v in loi if v["loai"] == "nguoi_ky_bi_khoa_quyen_ky"]
        if bi_khoa_quyen:
            raise SigningError(
                code="nguoi_ky_bi_khoa_quyen_ky",
                detail="Người này tạm thời không có quyền ký; chọn người khác hoặc liên hệ quản trị viên.",
                fields={"nguoi_ky": loi},
            )
        can_chon = [v for v in loi if v["loai"] == "can_chon_nguoi_ky"]
        raise SigningError(
            code="can_chon_nguoi_ky" if len(can_chon) == len(loi) else "khong_xac_dinh_duoc_nguoi_ky",
            detail="Chưa xác định được người ký; xem chi tiết từng người ký cấu hình.",
            fields={"nguoi_ky": loi},
        )

    thoi_diem = timezone.now()
    so_luot = (luot_truoc.so_luot + 1) if luot_truoc else 1
    luot = SigningAttempt.objects.create(
        trinh_ky=yeu_cau, so_luot=so_luot, luot_truoc=luot_truoc, phien_ban_van_ban=yeu_cau.phien_ban_van_ban,
        vi_tri_luu_tep=yeu_cau.vi_tri_luu_tep, ma_bam_tai_lieu=yeu_cau.ma_bam_tai_lieu,
        trang_thai=enums.TrangThaiLuotTrinh.CHO_KY, khoa_chong_trung=khoa_chong_trung,
        thoi_diem_gui=thoi_diem, create_by=nguoi,
    )
    cap_dau = None
    for cap, nguoi_cap in xac_dinh:
        cap_luot = SigningRequestStep.objects.create(
            luot_trinh=luot, buoc_quy_trinh=cap, cap_ky=cap.cap_ky, ten_cap_ky=cap.ten_cap_ky, thu_tu=cap.thu_tu,
        )
        cap_dau = cap_dau or cap_luot
        for cau_hinh, tai_khoan, la_dai_dien in nguoi_cap:
            SigningRequestStepSigner.objects.create(
                buoc_ky=cap_luot, nguoi_ky=tai_khoan,
                chuc_vu_id=cau_hinh.chuc_vu_id or getattr(tai_khoan, "chuc_vu_id", None),
                cau_hinh_nguoi_ky=cau_hinh,
                la_nhom_dai_dien=la_dai_dien,
                ten_nguoi_ky=to_chuc.ten_hien_thi(tai_khoan) or tai_khoan.get_username(),
                ten_chuc_vu=to_chuc.ten_chuc_vu(tai_khoan) or None,
                vai_tro_ky=cau_hinh.vai_tro_ky,
                **vi_tri_ky.get(str(cau_hinh.pk), {}),
            )
    return luot, cap_dau


# ── Gửi, hủy, trình lại ─────────────────────────────────────────────────────


def _luot_da_gui(yeu_cau, khoa_chong_trung):
    # Lượt do `gui` tạo không có lượt trước; lượt do giải quyết yêu cầu sửa (Phase 9) luôn có
    da_co = SigningAttempt.objects.filter(khoa_chong_trung=khoa_chong_trung).first()
    if da_co is not None and (da_co.trinh_ky_id != yeu_cau.pk or da_co.luot_truoc_id is not None):
        raise ConflictError(code="khoa_chong_trung_da_dung", detail="Idempotency-Key đã dùng cho thao tác khác.")
    return da_co


# Nhật ký mở lượt trình có `chi_tiet` là nội dung đã sửa so với lần trình trước
NHAT_KY_NOI_DUNG_SUA = ("GIAI_QUYET_YEU_CAU_SUA", "GUI_TRINH_KY")


def kiem_tra_noi_dung_sua(noi_dung_sua):
    if not noi_dung_sua.strip():
        raise _loi("thieu_noi_dung_sua", "Trình lại phải ghi nội dung đã sửa.", noi_dung_sua=["Bắt buộc."])


def noi_dung_sua_cua(luot):
    """Nội dung người trình ghi đã sửa khi mở lượt này; rỗng với lần trình đầu."""
    return SigningAuditLog.objects.filter(
        luot_trinh=luot, hanh_dong__in=NHAT_KY_NOI_DUNG_SUA).values_list("chi_tiet", flat=True).first() or ""


@transaction.atomic
def gui(yeu_cau, nguoi, *, khoa_chong_trung, chon_nguoi_ky=None, vi_tri_ky=None, noi_dung_sua="", dia_chi_ip=None):
    """`noi_dung_sua` bắt buộc với hồ sơ trình lại (`ho_so_goc`), bỏ qua với hồ sơ trình lần đầu."""
    if _luot_da_gui(yeu_cau, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)  # gửi lặp: trả kết quả lần trước
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    if _luot_da_gui(yeu_cau, khoa_chong_trung):  # lượt gửi đồng thời cùng khóa đã xử lý xong trước
        return yeu_cau
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.NHAP:
        raise ConflictError(code="ho_so_khong_o_trang_thai_nhap", detail="Chỉ gửi được hồ sơ nháp.")
    _kiem_tra_van_ban_gan(nguoi, yeu_cau.document_type, yeu_cau.van_ban_id, tru=yeu_cau.pk)
    kiem_tra_quy_trinh(yeu_cau.quy_trinh, nguoi)
    if yeu_cau.ho_so_goc_id:
        kiem_tra_noi_dung_sua(noi_dung_sua)
    luot, cap_dau = tao_luot_trinh(yeu_cau, nguoi, chon_nguoi_ky=chon_nguoi_ky or {},
                                   khoa_chong_trung=khoa_chong_trung, vi_tri_ky=vi_tri_ky)
    yeu_cau.trang_thai = enums.TrangThaiYeuCau.CHO_KY
    yeu_cau.ngay_gui = luot.thoi_diem_gui
    yeu_cau.update_by = nguoi
    yeu_cau.save(update_fields=["trang_thai", "ngay_gui", "update_by", "update_at"])
    ghi_nhat_ky(nguoi, LOAI, yeu_cau.pk, "GUI_TRINH_KY", trinh_ky=yeu_cau, luot_trinh=luot,
                trang_thai_truoc=enums.TrangThaiYeuCau.NHAP, trang_thai_sau=yeu_cau.trang_thai,
                chi_tiet=noi_dung_sua.strip() if yeu_cau.ho_so_goc_id else "", dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"khoa_chong_trung": khoa_chong_trung,
                                  "ma_bam_tai_lieu": luot.ma_bam_tai_lieu})
    mo_cap(luot, cap_dau, luot.thoi_diem_gui, nguoi)  # sau nhật ký gửi để dòng thời gian đúng thứ tự
    return yeu_cau


def duoc_huy(yeu_cau, nguoi):
    """
    Người tạo; hoặc người có `cancel_trinhky` là người ký, thuộc đơn vị chính, hay có quyền giám sát. Đơn vị phối hợp
    và đơn vị được chuyển đến chỉ xem, không hủy thay (#901).
    """
    if yeu_cau.create_by_id == nguoi.pk:
        return True
    if not co_quyen(nguoi, HUY_TRINH_KY):
        return False
    return (
        co_quyen(nguoi, XEM_NHAT_KY)
        or (yeu_cau.don_vi_id or yeu_cau.quy_trinh.don_vi_ap_dung_id) in to_chuc.ids_don_vi_cua(nguoi)
        or SigningRequestStepSigner.objects.filter(buoc_ky__luot_trinh__trinh_ky=yeu_cau, nguoi_ky=nguoi).exists()
    )


@transaction.atomic
def huy(yeu_cau, nguoi, *, khoa_chong_trung, ly_do="", dia_chi_ip=None):
    """Người tạo hủy trước khi hoàn thành; quản trị (`cancel_trinhky`) hủy thay, bắt buộc lý do."""
    if _thao_tac_da_xu_ly("HUY_TRINH_KY", khoa_chong_trung, yeu_cau):
        return SigningRequest.objects.get(pk=yeu_cau.pk)
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    if _thao_tac_da_xu_ly("HUY_TRINH_KY", khoa_chong_trung, yeu_cau):
        return yeu_cau
    la_nguoi_tao = yeu_cau.create_by_id == nguoi.pk
    if not la_nguoi_tao:
        if not duoc_huy(yeu_cau, nguoi):
            raise _loi("khong_co_quyen", "Chỉ người tạo hoặc quản trị được hủy hồ sơ.", status.HTTP_403_FORBIDDEN)
        if not ly_do.strip():
            raise _loi("thieu_ly_do", "Quản trị hủy thay phải nêu lý do.", ly_do=["Bắt buộc."])
    if yeu_cau.trang_thai not in (enums.TrangThaiYeuCau.NHAP, enums.TrangThaiYeuCau.CHO_KY):
        raise ConflictError(code="ho_so_da_ket_thuc", detail="Hồ sơ đã kết thúc, không hủy được.")
    thoi_diem = timezone.now()
    luot = luot_hien_hanh(yeu_cau)
    if luot is not None and luot.trang_thai in (enums.TrangThaiLuotTrinh.CHO_KY, enums.TrangThaiLuotTrinh.YEU_CAU_SUA):
        luot = SigningAttempt.objects.select_for_update().get(pk=luot.pk)
        luot.trang_thai = enums.TrangThaiLuotTrinh.HUY
        luot.thoi_diem_huy = thoi_diem
        luot.update_by = nguoi
        luot.save(update_fields=["trang_thai", "thoi_diem_huy", "update_by", "update_at"])
        dung_cap_dang_mo(luot)
    truoc = yeu_cau.trang_thai
    yeu_cau.trang_thai = enums.TrangThaiYeuCau.HUY
    yeu_cau.ngay_huy = thoi_diem
    yeu_cau.ly_do_huy = ly_do
    yeu_cau.update_by = nguoi
    yeu_cau.save(update_fields=["trang_thai", "ngay_huy", "ly_do_huy", "update_by", "update_at"])
    ghi_nhat_ky(nguoi, LOAI, yeu_cau.pk, "HUY_TRINH_KY", trinh_ky=yeu_cau, luot_trinh=luot,
                trang_thai_truoc=truoc, trang_thai_sau=yeu_cau.trang_thai, chi_tiet=ly_do, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"khoa_chong_trung": khoa_chong_trung, "huy_thay": not la_nguoi_tao})
    thong_bao.su_kien(yeu_cau, luot, "HUY", nguoi)
    return yeu_cau


@transaction.atomic
def trinh_lai(yeu_cau, nguoi, *, khoa_chong_trung, han_chot=None, dia_chi_ip=None):
    """
    Tạo hồ sơ NHAP mới từ hồ sơ bị từ chối (plan mục 3.3): giữ văn bản trình ký (văn bản đi hoặc nhập tay), tệp của
    lượt cuối;
    dùng phiên bản đang hoạt động của cùng mã quy trình; `ho_so_goc` trỏ về hồ sơ cũ.
    """
    da_xu_ly = _thao_tac_da_xu_ly("TRINH_LAI", khoa_chong_trung, yeu_cau)
    if da_xu_ly:
        return SigningRequest.objects.get(pk=da_xu_ly.du_lieu_kem_theo["ho_so_moi"])
    yeu_cau = _khoa_yeu_cau(yeu_cau.pk)
    da_xu_ly = _thao_tac_da_xu_ly("TRINH_LAI", khoa_chong_trung, yeu_cau)
    if da_xu_ly:
        return SigningRequest.objects.get(pk=da_xu_ly.du_lieu_kem_theo["ho_so_moi"])
    _yeu_cau_nguoi_tao(yeu_cau, nguoi)
    if yeu_cau.trang_thai != enums.TrangThaiYeuCau.TU_CHOI:
        raise ConflictError(code="chi_trinh_lai_ho_so_bi_tu_choi", detail="Chỉ trình lại hồ sơ bị từ chối.")
    if yeu_cau.chuyen_tu_id and yeu_cau.chuyen_tu.thu_hoi_luc:
        raise ConflictError(code="ho_so_da_tra_lai_don_vi_chuyen",
                            detail="Hồ sơ đã được trả lại đơn vị chuyển; không trình lại được.")
    _kiem_tra_van_ban_gan(nguoi, yeu_cau.document_type, yeu_cau.van_ban_id)
    quy_trinh = SigningProcess.objects.filter(
        ma_quy_trinh=yeu_cau.quy_trinh.ma_quy_trinh, trang_thai=enums.TrangThaiQuyTrinh.HOAT_DONG,
    ).first()
    if quy_trinh is None:
        raise ConflictError(code="quy_trinh_khong_hoat_dong",
                            detail="Mã quy trình của hồ sơ gốc không còn phiên bản đang hoạt động.")
    kiem_tra_quy_trinh(quy_trinh, nguoi)
    _kiem_tra_han_chot(han_chot)
    luot = luot_hien_hanh(yeu_cau)
    moi = SigningRequest.objects.create(
        document_type=yeu_cau.document_type, van_ban_id=yeu_cau.van_ban_id,
        trich_yeu_van_ban=yeu_cau.trich_yeu_van_ban, quy_trinh=quy_trinh,
        phien_ban_quy_trinh=quy_trinh.phien_ban, don_vi_id=yeu_cau.don_vi_id, han_chot=han_chot,
        ghi_chu=yeu_cau.ghi_chu, phien_ban_van_ban=luot.phien_ban_van_ban, vi_tri_luu_tep=luot.vi_tri_luu_tep,
        ma_bam_tai_lieu=luot.ma_bam_tai_lieu, ho_so_goc=yeu_cau, create_by=nguoi,
        chuoi_goc_id=yeu_cau.chuoi_goc_id, so_ban_chuyen=yeu_cau.so_ban_chuyen, chuyen_tu_id=yeu_cau.chuyen_tu_id,
    )
    dat_don_vi_phoi_hop(moi, yeu_cau.don_vi_phoi_hop.all())
    if han_chot is None and quy_trinh.so_ngay_xu_ly:
        moi.han_chot = lich_lam_viec.cong_ngay(moi.created_at, quy_trinh.so_ngay_xu_ly)
        moi.save(update_fields=["han_chot"])
    if moi.van_ban_id is None:
        gan_ma_ho_so(moi)  # trình lại có mã riêng, trừ phiên bản chuyển đơn vị (dùng mã hồ sơ gốc)
    chep_tai_lieu_tham_khao(yeu_cau, moi)
    ghi_nhat_ky(nguoi, LOAI, yeu_cau.pk, "TRINH_LAI", trinh_ky=yeu_cau, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"khoa_chong_trung": khoa_chong_trung, "ho_so_moi": moi.pk})
    ghi_nhat_ky(nguoi, LOAI, moi.pk, "TAO_TRINH_KY", trinh_ky=moi, trang_thai_sau=moi.trang_thai,
                dia_chi_ip=dia_chi_ip, du_lieu_kem_theo={"ho_so_goc": yeu_cau.pk, "quy_trinh": quy_trinh.pk})
    return moi
