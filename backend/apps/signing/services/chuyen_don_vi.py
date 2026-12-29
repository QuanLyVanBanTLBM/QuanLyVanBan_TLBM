"""
Chuyển hồ sơ giữa các đơn vị phòng ban (#901).

Đơn vị A chuyển hồ sơ (v1) sang đơn vị B, không cần ký xong trước. Người của B tiếp nhận, chọn quy trình của B thì sinh
hồ sơ nháp mới (v2) lấy tài liệu của A làm tài liệu trình ký (bản đã ký nếu v1 đã ký xong, ngược lại là tệp đang trình).
B xem được bản của A; A không xem được bản của B (quy tắc xem ở
`trinh_ky.trinh_ky_xem_duoc`). B hoàn tất rồi chuyển tiếp thì sinh v3, và tiếp tục như vậy.
"""

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status

from .. import enums
from ..errors import ConflictError, SigningError
from ..models import SigningProcess, SigningRequest, SigningTransfer
from ..permissions import TAO_TRINH_KY, co_quyen
from ..tich_hop import to_chuc
from ..tich_hop.van_ban import mo_ta_ho_so
from . import lich_lam_viec, thong_bao, trinh_ky
from .audit import ghi_nhat_ky


# Hồ sơ đã hủy hoặc bị từ chối không chuyển và không tiếp nhận được
TRANG_THAI_CHUYEN_DUOC = (
    enums.TrangThaiYeuCau.NHAP, enums.TrangThaiYeuCau.CHO_KY, enums.TrangThaiYeuCau.HOAN_THANH,
)


def _cam(detail):
    return SigningError(code="khong_co_quyen", detail=detail, status_code=status.HTTP_403_FORBIDDEN)


def _kiem_tra_con_hieu_luc(yeu_cau):
    if yeu_cau.trang_thai not in TRANG_THAI_CHUYEN_DUOC:
        raise ConflictError(code="ho_so_khong_chuyen_duoc", detail="Hồ sơ đã hủy hoặc bị từ chối, không chuyển được.")


def luot_chuyen_hien_hanh(yeu_cau):
    """Lượt chuyển chưa thu hồi của hồ sơ, hoặc None."""
    return next((c for c in yeu_cau.chuyen_don_vi_set.all() if c.thu_hoi_luc is None), None)


def ho_so_tiep_nhan(chuyen):
    """Hồ sơ đơn vị nhận đang xử lý từ lượt chuyển (bản trình lại mới nhất), hoặc None. Bản đã hủy không tính, để đơn vị
    nhận tiếp nhận lại được."""
    ds = [h for h in chuyen.ho_so_moi_set.all() if h.trang_thai != enums.TrangThaiYeuCau.HUY]
    return max(ds, key=lambda h: h.pk, default=None)


def duoc_chuyen(yeu_cau, nguoi):
    """Người tạo hồ sơ hoặc quản trị viên chuyển được hồ sơ chưa bị hủy, từ chối và chưa có lượt chuyển hiệu lực."""
    return (yeu_cau.trang_thai in TRANG_THAI_CHUYEN_DUOC and luot_chuyen_hien_hanh(yeu_cau) is None
            and _la_ben_chuyen(yeu_cau, nguoi))


def _la_ben_chuyen(yeu_cau, nguoi):
    return yeu_cau.create_by_id == nguoi.pk or to_chuc.la_quan_tri(nguoi)


def duoc_thu_hoi(yeu_cau, nguoi):
    chuyen = luot_chuyen_hien_hanh(yeu_cau)
    return chuyen is not None and not chuyen.ho_so_moi_set.all() and _la_ben_chuyen(yeu_cau, nguoi)


def _la_ben_nhan(chuyen, nguoi):
    return chuyen.don_vi_nhan_id in to_chuc.ids_don_vi_cua(nguoi) and co_quyen(nguoi, TAO_TRINH_KY)


def duoc_tiep_nhan(yeu_cau, nguoi):
    chuyen = luot_chuyen_hien_hanh(yeu_cau)
    return (chuyen is not None and yeu_cau.trang_thai in TRANG_THAI_CHUYEN_DUOC and ho_so_tiep_nhan(chuyen) is None
            and _la_ben_nhan(chuyen, nguoi))


def _con_xu_ly(chuyen):
    """Đơn vị nhận còn phiên bản đang soạn, đang ký hoặc đã ký xong (bản hủy, bản bị từ chối không tính)."""
    bo_qua = (enums.TrangThaiYeuCau.HUY, enums.TrangThaiYeuCau.TU_CHOI)
    return any(h.trang_thai not in bo_qua for h in chuyen.ho_so_moi_set.all())


def duoc_tra_lai(yeu_cau, nguoi):
    chuyen = luot_chuyen_hien_hanh(yeu_cau)
    return chuyen is not None and not _con_xu_ly(chuyen) and _la_ben_nhan(chuyen, nguoi)


@transaction.atomic
def chuyen(yeu_cau, nguoi, *, don_vi_nhan, ghi_chu="", dia_chi_ip=None):
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=yeu_cau.pk)
    if not _la_ben_chuyen(yeu_cau, nguoi):
        raise _cam("Chỉ người tạo hồ sơ hoặc quản trị viên được chuyển hồ sơ sang đơn vị khác.")
    _kiem_tra_con_hieu_luc(yeu_cau)
    if luot_chuyen_hien_hanh(yeu_cau) is not None:
        raise ConflictError(code="ho_so_da_chuyen_don_vi", detail="Hồ sơ đã được chuyển sang đơn vị khác.")
    if don_vi_nhan.pk == yeu_cau.don_vi_id:
        raise SigningError(code="don_vi_nhan_trung", detail="Đơn vị nhận phải khác đơn vị của hồ sơ.",
                           fields={"don_vi_nhan": ["Trùng đơn vị của hồ sơ."]})
    if yeu_cau.trang_thai == enums.TrangThaiYeuCau.HOAN_THANH:
        trinh_ky.tai_lieu_cua(yeu_cau, nguoi)  # tệp đã ký phải sẵn sàng trước khi chuyển
    luot = trinh_ky.luot_hien_hanh(yeu_cau)
    ket_qua = SigningTransfer.objects.create(
        trinh_ky=yeu_cau, don_vi_nhan=don_vi_nhan, nguoi_chuyen=nguoi, ghi_chu=ghi_chu.strip())
    ghi_nhat_ky(nguoi, trinh_ky.LOAI, yeu_cau.pk, "CHUYEN_DON_VI", trinh_ky=yeu_cau, luot_trinh=luot,
                trang_thai_truoc=yeu_cau.trang_thai, trang_thai_sau=yeu_cau.trang_thai, chi_tiet=don_vi_nhan.ten,
                dia_chi_ip=dia_chi_ip, du_lieu_kem_theo={"chuyen": ket_qua.pk, "don_vi_nhan": don_vi_nhan.pk})
    thong_bao.chuyen_don_vi(ket_qua, to_chuc.nguoi_nhan_chuyen_don_vi(don_vi_nhan.pk))
    return yeu_cau


@transaction.atomic
def thu_hoi(yeu_cau, nguoi, *, dia_chi_ip=None):
    """Bên chuyển rút lại lượt chuyển khi đơn vị nhận chưa từng tiếp nhận."""
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=yeu_cau.pk)
    if not _la_ben_chuyen(yeu_cau, nguoi):
        raise _cam("Chỉ người tạo hồ sơ hoặc quản trị viên được thu hồi lượt chuyển.")
    hien_hanh = luot_chuyen_hien_hanh(yeu_cau)
    if hien_hanh is None:
        raise ConflictError(code="ho_so_chua_chuyen_don_vi", detail="Hồ sơ không có lượt chuyển đang hiệu lực.")
    if hien_hanh.ho_so_moi_set.exists():
        raise ConflictError(code="don_vi_nhan_da_tiep_nhan", detail="Đơn vị nhận đã tiếp nhận, không thu hồi được.")
    hien_hanh.thu_hoi_luc = timezone.now()
    hien_hanh.save(update_fields=["thu_hoi_luc"])
    ghi_nhat_ky(nguoi, trinh_ky.LOAI, yeu_cau.pk, "THU_HOI_CHUYEN_DON_VI", trinh_ky=yeu_cau,
                trang_thai_truoc=yeu_cau.trang_thai, trang_thai_sau=yeu_cau.trang_thai,
                chi_tiet=hien_hanh.don_vi_nhan.ten, dia_chi_ip=dia_chi_ip, du_lieu_kem_theo={"chuyen": hien_hanh.pk})
    return yeu_cau


@transaction.atomic
def tra_lai(yeu_cau, nguoi, *, ly_do, dia_chi_ip=None):
    """Đơn vị nhận trả hồ sơ về đơn vị chuyển kèm lý do. Lượt chuyển hết hiệu lực nên đơn vị chuyển chuyển lại được."""
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=yeu_cau.pk)
    hien_hanh = luot_chuyen_hien_hanh(yeu_cau)
    if hien_hanh is None:
        raise ConflictError(code="ho_so_chua_chuyen_don_vi", detail="Hồ sơ không có lượt chuyển đang hiệu lực.")
    if not _la_ben_nhan(hien_hanh, nguoi):
        raise _cam("Chỉ người thuộc đơn vị nhận và có quyền tạo hồ sơ được trả lại.")
    if _con_xu_ly(hien_hanh):
        raise ConflictError(code="don_vi_nhan_dang_xu_ly",
                            detail="Đơn vị nhận đang xử lý phiên bản kế tiếp; hãy hủy phiên bản đó trước khi trả lại.")
    hien_hanh.thu_hoi_luc = timezone.now()
    hien_hanh.save(update_fields=["thu_hoi_luc"])
    nhat_ky = ghi_nhat_ky(
        nguoi, trinh_ky.LOAI, yeu_cau.pk, "TRA_LAI_CHUYEN_DON_VI", trinh_ky=yeu_cau,
        trang_thai_truoc=yeu_cau.trang_thai, trang_thai_sau=yeu_cau.trang_thai,
        chi_tiet=f"{hien_hanh.don_vi_nhan.ten}: {ly_do.strip()}", dia_chi_ip=dia_chi_ip,
        du_lieu_kem_theo={"chuyen": hien_hanh.pk})
    thong_bao.tra_lai_chuyen_don_vi(nhat_ky, {yeu_cau.create_by, hien_hanh.nguoi_chuyen} - {nguoi})


@transaction.atomic
def tiep_nhan(yeu_cau, nguoi, *, quy_trinh, dia_chi_ip=None):
    """Đơn vị nhận tạo hồ sơ nháp phiên bản kế tiếp từ tệp đã ký của hồ sơ được chuyển. Trả hồ sơ mới."""
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=yeu_cau.pk)
    hien_hanh = luot_chuyen_hien_hanh(yeu_cau)
    if hien_hanh is None:
        raise ConflictError(code="ho_so_chua_chuyen_don_vi", detail="Hồ sơ không có lượt chuyển đang hiệu lực.")
    if not _la_ben_nhan(hien_hanh, nguoi):
        raise _cam("Chỉ người thuộc đơn vị nhận và có quyền tạo hồ sơ được tiếp nhận.")
    if ho_so_tiep_nhan(hien_hanh) is not None:
        raise ConflictError(code="don_vi_nhan_da_tiep_nhan", detail="Hồ sơ đã được tiếp nhận.")
    _kiem_tra_con_hieu_luc(yeu_cau)
    quy_trinh = SigningProcess.objects.get(pk=quy_trinh.pk)
    trinh_ky.kiem_tra_quy_trinh(quy_trinh, nguoi)
    vi_tri, ma_bam = trinh_ky.tai_lieu_cua(yeu_cau, nguoi)
    trich_yeu = (mo_ta_ho_so(yeu_cau).get("trich_yeu") or "").strip()[:1000] or f"Hồ sơ trình ký #{yeu_cau.so_ho_so}"
    moi = SigningRequest.objects.create(
        trich_yeu_van_ban=trich_yeu, quy_trinh=quy_trinh, phien_ban_quy_trinh=quy_trinh.phien_ban,
        don_vi_id=hien_hanh.don_vi_nhan_id, phien_ban_van_ban="1", vi_tri_luu_tep=vi_tri,
        ma_bam_tai_lieu=ma_bam, create_by=nguoi, chuyen_tu=hien_hanh,
        chuoi_goc_id=yeu_cau.chuoi_goc_id or yeu_cau.pk, so_ban_chuyen=yeu_cau.so_ban_chuyen + 1,
    )
    if quy_trinh.so_ngay_xu_ly:
        moi.han_chot = lich_lam_viec.cong_ngay(moi.created_at, quy_trinh.so_ngay_xu_ly)
        moi.save(update_fields=["han_chot"])
    trinh_ky.gan_ma_ho_so(moi)
    trinh_ky.chep_tai_lieu_tham_khao(yeu_cau, moi)
    # Nhật ký của hồ sơ nguồn hiện cho đơn vị chuyển: không ghi mã hồ sơ mới vào phần hiển thị
    ghi_nhat_ky(nguoi, trinh_ky.LOAI, yeu_cau.pk, "TIEP_NHAN_CHUYEN_DON_VI", trinh_ky=yeu_cau,
                trang_thai_truoc=yeu_cau.trang_thai, trang_thai_sau=yeu_cau.trang_thai,
                chi_tiet=hien_hanh.don_vi_nhan.ten, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"chuyen": hien_hanh.pk, "ho_so_moi": moi.pk})
    ghi_nhat_ky(nguoi, trinh_ky.LOAI, moi.pk, "TAO_TRINH_KY", trinh_ky=moi, trang_thai_sau=moi.trang_thai,
                dia_chi_ip=dia_chi_ip, du_lieu_kem_theo={"chuyen": hien_hanh.pk, "quy_trinh": quy_trinh.pk})
    return moi


def chuoi_phien_ban(yeu_cau, nguoi):
    """Các hồ sơ trong chuỗi chuyển đơn vị mà `nguoi` xem được, theo thứ tự phiên bản; rỗng khi chỉ có một."""
    goc = yeu_cau.chuoi_goc_id or yeu_cau.pk
    ds = list(trinh_ky.trinh_ky_xem_duoc(nguoi).filter(Q(pk=goc) | Q(chuoi_goc_id=goc)).order_by("so_ban_chuyen", "pk"))
    return ds if len(ds) > 1 else []
