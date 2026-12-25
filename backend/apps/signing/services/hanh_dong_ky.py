"""
Hành động người ký — Phase 8 (#80; plan mục 3.2, 3.4 "Chữ ký", 5.3, 6.2).

- ky: xác nhận ký bằng PIN hoặc OTP cho đúng bản tài liệu đã khóa ở lượt trình; đóng cấp khi mọi người ký trong cấp
  đã ký, mở cấp sau hoặc hoàn thành lượt trình và hồ sơ.
- tu_choi: "không đồng ý ban hành", bắt buộc lý do; lượt trình và hồ sơ TU_CHOI (kết thúc).
- thu_hoi: khi cấp của người ký còn mở và lượt chưa hoàn thành.

Mọi hành động trên một lượt trình khóa dòng lượt trình trước (select_for_update) nên các thao tác đồng
thời (ký – ký, ký – từ chối, ký – hủy) được xử lý tuần tự; chỉ một kết quả hợp lệ. Chống thao tác lặp
bằng Idempotency-Key lưu ở `khoa_chong_trung_thao_tac` của dòng người ký.
"""

import logging

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Exists, OuterRef
from django.utils import timezone
from rest_framework import status

from .. import crypto, enums
from ..errors import ConflictError, SigningError
from ..models import (
    SigningAttempt, SigningAuditLog, SigningOtpPolicy, SigningRequest, SigningRequestStep, SigningRequestStepSigner,
    SigningSignature,
)
from ..permissions import KY_TRINH_KY, co_quyen
from ..storage import StorageError, get_storage
from ..tich_hop import to_chuc
from . import otp_ky, pin as pin_service, quyen_ky, tep_hoan_tat, thong_bao
from .audit import ghi_nhat_ky
from .bang_chung import chot_bang_chung
from .trinh_ky import dung_cap_dang_mo, luot_hien_hanh, mo_cap, mo_nguoi_ky_trong_cap, van_thu_phat_hanh

logger = logging.getLogger(__name__)
LOAI = "signing_request_step_signer"
THU_MUC_ANH_CHU_KY = "anh_chu_ky"


def _khoa_luot_hien_hanh(yeu_cau):
    # Thứ tự khóa thống nhất: hồ sơ rồi lượt trình (như gui, huy, giai_quyet), tránh deadlock khi
    # người ký cuối hoàn tất (khóa hồ sơ) cùng lúc với hủy (khóa hồ sơ rồi lượt).
    SigningRequest.objects.select_for_update().only("pk").get(pk=yeu_cau.pk)
    luot = luot_hien_hanh(yeu_cau)
    if luot is None:
        raise ConflictError(code="ho_so_chua_gui", detail="Hồ sơ chưa được gửi.")
    luot = SigningAttempt.objects.select_for_update().get(pk=luot.pk)
    if luot.trang_thai != enums.TrangThaiLuotTrinh.CHO_KY:
        raise ConflictError(code="luot_trinh_khong_cho_ky", detail="Lượt trình không còn ở trạng thái chờ ký.")
    return luot


def _dong_cua_toi(luot, nguoi, chi_dang_mo=True):
    """Dòng người ký của `nguoi` trong cấp đang ký của lượt (cấp mở tuần tự nên tối đa một dòng)."""
    queryset = SigningRequestStepSigner.objects.select_for_update().filter(
        buoc_ky__luot_trinh=luot, buoc_ky__trang_thai=enums.TrangThaiCapKy.DANG_KY, nguoi_ky=nguoi,
    )
    dong = queryset.first()
    if dong is None:
        raise SigningError(code="khong_phai_nguoi_ky_dang_mo",
                           detail="Bạn không có lượt ký đang mở trên hồ sơ này.", status_code=status.HTTP_403_FORBIDDEN)
    if chi_dang_mo and (dong.thoi_diem_mo is None or dong.trang_thai != enums.TrangThaiNguoiKy.CHO_KY):
        raise ConflictError(code="chua_den_luot_ky",
                            detail="Chưa đến lượt bạn ký vì cấp ký trước chưa hoàn tất, hoặc bạn đã xử lý.")
    return dong


def _nguoi_ky_hien_hanh(nguoi):
    """Đọc khóa tài khoản hiện tại để đổi quyền hoặc khóa tài khoản không bị lách bằng phiên cũ."""
    nguoi_hien_hanh = get_user_model().objects.select_for_update().filter(pk=nguoi.pk).first()
    if nguoi_hien_hanh is None or not co_quyen(nguoi_hien_hanh, KY_TRINH_KY):
        raise SigningError(code="khong_co_quyen", detail="Tài khoản không còn quyền ký.",
                           status_code=status.HTTP_403_FORBIDDEN)
    quyen_ky.kiem_tra_duoc_ky(nguoi_hien_hanh)
    return nguoi_hien_hanh


def _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
    """True khi `nguoi` đã thực hiện thao tác với cùng khóa trên lượt trình hiện hành (kể cả lượt đã kết thúc)."""
    luot = luot_hien_hanh(yeu_cau)
    return luot is not None and SigningRequestStepSigner.objects.filter(
        buoc_ky__luot_trinh=luot, nguoi_ky=nguoi, khoa_chong_trung_thao_tac=khoa_chong_trung,
    ).exists()


def _con_vi_tri_chua_ky(cap):
    """True khi còn vị trí ký chưa hoàn tất (nhóm đại diện có ít nhất 1 người DA_KY coi như hoàn tất vị trí đó)."""
    da_ky_nhom = set(
        cap.nguoi_ky_set.filter(
            la_nhom_dai_dien=True,
            cau_hinh_nguoi_ky_id__isnull=False,
            trang_thai=enums.TrangThaiNguoiKy.DA_KY,
        ).values_list("cau_hinh_nguoi_ky_id", flat=True)
    )
    con_cho = cap.nguoi_ky_set.exclude(trang_thai=enums.TrangThaiNguoiKy.DA_KY)
    if da_ky_nhom:
        con_cho = con_cho.exclude(la_nhom_dai_dien=True, cau_hinh_nguoi_ky_id__in=da_ky_nhom)
    return con_cho.exists()


def _don_nhom_dai_dien_chua_ky(cap):
    """Khi cấp hoàn tất, xóa các dòng đồng đại diện chưa ký không có dấu vết kiểm toán/chữ ký để tránh ProtectedError."""
    da_ky_nhom = list(
        cap.nguoi_ky_set.filter(
            la_nhom_dai_dien=True,
            cau_hinh_nguoi_ky_id__isnull=False,
            trang_thai=enums.TrangThaiNguoiKy.DA_KY,
        ).values_list("cau_hinh_nguoi_ky_id", flat=True).distinct()
    )
    if not da_ky_nhom:
        return
    co_nhat_ky = Exists(SigningAuditLog.objects.filter(buoc_ky_id=OuterRef("pk")))
    co_chu_ky = Exists(SigningSignature.objects.filter(buoc_ky_id=OuterRef("pk")))
    SigningRequestStepSigner.objects.filter(
        buoc_ky=cap,
        la_nhom_dai_dien=True,
        cau_hinh_nguoi_ky_id__in=da_ky_nhom,
        trang_thai=enums.TrangThaiNguoiKy.CHO_KY,
        chu_ky_hien_hanh__isnull=True,
    ).annotate(_co_nk=co_nhat_ky, _co_ck=co_chu_ky).filter(_co_nk=False, _co_ck=False).delete()


def _hoan_tat_neu_du(luot, cap, nguoi, thoi_diem):
    """Đóng cấp khi mọi vị trí ký trong cấp đã ký; mở cấp sau hoặc hoàn thành lượt trình và hồ sơ."""
    if _con_vi_tri_chua_ky(cap):
        mo_nguoi_ky_trong_cap(cap, thoi_diem)
        return
    _don_nhom_dai_dien_chua_ky(cap)
    cap.trang_thai = enums.TrangThaiCapKy.HOAN_THANH
    cap.thoi_diem_hoan_thanh = thoi_diem
    cap.save(update_fields=["trang_thai", "thoi_diem_hoan_thanh"])
    cap_sau = luot.cap_ky_set.filter(trang_thai=enums.TrangThaiCapKy.CHUA_MO).order_by("thu_tu").first()
    if cap_sau is not None:
        mo_cap(luot, cap_sau, thoi_diem, nguoi)
        return
    luot.trang_thai = enums.TrangThaiLuotTrinh.HOAN_THANH
    luot.thoi_diem_hoan_thanh = thoi_diem
    luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
    luot.save(update_fields=["trang_thai", "thoi_diem_hoan_thanh", "trang_thai_tep_hoan_tat", "update_at"])
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=luot.trinh_ky_id)
    yeu_cau.trang_thai = enums.TrangThaiYeuCau.HOAN_THANH
    yeu_cau.ngay_hoan_thanh = thoi_diem
    yeu_cau.save(update_fields=["trang_thai", "ngay_hoan_thanh", "update_at"])
    ghi_nhat_ky(nguoi, "signing_request", yeu_cau.pk, "HOAN_THANH_TRINH_KY", trinh_ky=yeu_cau, luot_trinh=luot,
                trang_thai_truoc=enums.TrangThaiYeuCau.CHO_KY, trang_thai_sau=yeu_cau.trang_thai)
    # Phase 10 lõi: chốt bằng chứng cùng transaction; tệp PDF hoàn tất sinh sau commit, lỗi thì thử lại được
    chot_bang_chung(luot, nguoi, thoi_diem)
    tep_hoan_tat.bat_dau_sau_commit(luot, nguoi)
    thong_bao.su_kien(yeu_cau, luot, "HOAN_THANH", nguoi)
    if yeu_cau.van_ban_id is None:  # hồ sơ gắn sẵn văn bản đi thì không còn bước chuyển
        thong_bao.can_chuyen_van_ban_di(yeu_cau, luot, van_thu_phat_hanh(yeu_cau))


def _chup_anh_chu_ky(nguoi):
    """
    Snapshot ảnh chữ ký cá nhân tại thời điểm ký (plan mục 3.2): đổi ảnh trong hồ sơ sau đó không làm đổi tệp
    hoàn tất. Ảnh lấy từ máy chủ qua `to_chuc.anh_chu_ky`; chưa có ảnh thì không cho ký (#459).
    """
    anh = to_chuc.anh_chu_ky(nguoi)
    if not anh:
        raise SigningError(code="chua_co_anh_chu_ky", detail="Chưa có ảnh chữ ký cá nhân; tải ảnh lên trước khi ký.",
                           fields={"anh_chu_ky": ["Chưa có ảnh chữ ký cá nhân."]})
    try:
        meta = get_storage().save_bytes(anh, THU_MUC_ANH_CHU_KY, "png")
    except (StorageError, OSError) as exc:
        logger.exception("Không lưu được snapshot ảnh chữ ký của người dùng %s", nguoi.pk)
        raise SigningError(code="loi_luu_tep", detail="Không lưu được ảnh chữ ký lúc ký.") from exc
    return meta.vi_tri_luu_tep, crypto.sha256_hex(anh)


def _kiem_tra_hash(luot, hash_tai_lieu):
    if hash_tai_lieu != luot.ma_bam_tai_lieu:
        raise ConflictError(code="ma_bam_khong_khop",
                            detail="Mã băm tài liệu khác bản đã khóa của lượt trình; tải lại hồ sơ trước khi ký.")


def _phuong_thuc_da_doi():
    return ConflictError(code="ky_phuong_thuc_da_doi", detail="Phương thức xác nhận ký đã thay đổi.")


@transaction.atomic
def yeu_cau_otp(yeu_cau, nguoi, *, hash_tai_lieu, dia_chi_ip=None):
    luot = _khoa_luot_hien_hanh(yeu_cau)
    dong = _dong_cua_toi(luot, nguoi)
    nguoi = _nguoi_ky_hien_hanh(nguoi)
    _kiem_tra_hash(luot, hash_tai_lieu)
    cau_hinh = SigningOtpPolicy.objects.filter(nguoi_dung=nguoi, bat=True).first()
    if cau_hinh is None:
        raise _phuong_thuc_da_doi()
    return otp_ky.gui(cau_hinh, nguoi, dong, luot, dia_chi_ip=dia_chi_ip)


def ky(yeu_cau, nguoi, *, pin=None, otp=None, hash_tai_lieu, ghi_chu_ky="", khoa_chong_trung, dia_chi_ip=None):
    ket_qua = _ky(yeu_cau, nguoi, pin=pin, otp=otp, hash_tai_lieu=hash_tai_lieu,
                  khoa_chong_trung=khoa_chong_trung, ghi_chu_ky=ghi_chu_ky, dia_chi_ip=dia_chi_ip)
    if isinstance(ket_qua, SigningError):
        raise ket_qua
    return ket_qua


@transaction.atomic
def _ky(yeu_cau, nguoi, *, pin, otp, hash_tai_lieu, khoa_chong_trung, ghi_chu_ky, dia_chi_ip):
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)  # ký lặp cùng khóa: trả kết quả lần trước
    luot = _khoa_luot_hien_hanh(yeu_cau)
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):  # lượt ký đồng thời cùng khóa đã xử lý xong trước
        return SigningRequest.objects.get(pk=yeu_cau.pk)
    dong = _dong_cua_toi(luot, nguoi)
    nguoi = _nguoi_ky_hien_hanh(nguoi)
    _kiem_tra_hash(luot, hash_tai_lieu)
    cau_hinh = SigningOtpPolicy.objects.filter(nguoi_dung=nguoi, bat=True).first()
    if bool(cau_hinh) != (otp is not None):
        raise _phuong_thuc_da_doi()
    if cau_hinh:
        xac_nhan = otp_ky.xac_thuc(cau_hinh, nguoi, dong, hash_tai_lieu, **otp)
        phuong_thuc = "OTP"
    else:
        xac_nhan = pin_service.xac_thuc_trong_giao_dich(nguoi, pin, dia_chi_ip)
        phuong_thuc = "PIN"
    if isinstance(xac_nhan, SigningError):
        return xac_nhan
    thoi_diem = timezone.now()
    cap = SigningRequestStep.objects.select_for_update().get(pk=dong.buoc_ky_id)
    han_moc = cap.han_xu_ly or luot.trinh_ky.han_chot
    if cap.han_xu_ly and luot.trinh_ky.han_chot:
        han_moc = min(cap.han_xu_ly, luot.trinh_ky.han_chot)
    tre = han_moc is not None and thoi_diem > han_moc
    vi_tri_anh, ma_bam_anh = _chup_anh_chu_ky(nguoi)
    chu_ky = SigningSignature.objects.create(
        luot_trinh=luot, buoc_ky=dong, hash_tai_lieu=hash_tai_lieu, phuong_thuc=phuong_thuc,
        ghi_chu_ky=ghi_chu_ky, ky_tre_han=tre,
        so_giay_tre=max(0, int((thoi_diem - han_moc).total_seconds())) if tre else None,
        ngay_ky=thoi_diem,
        vi_tri_anh_chu_ky=vi_tri_anh, ma_bam_anh_chu_ky=ma_bam_anh,
    )
    dong.trang_thai = enums.TrangThaiNguoiKy.DA_KY
    dong.ngay_ky = thoi_diem
    dong.chu_ky_hien_hanh = chu_ky
    dong.khoa_chong_trung_thao_tac = khoa_chong_trung
    dong.save(update_fields=["trang_thai", "ngay_ky", "chu_ky_hien_hanh", "khoa_chong_trung_thao_tac"])
    if dong.la_nhom_dai_dien and dong.cau_hinh_nguoi_ky_id is not None:
        # Đóng quyền ký tạm thời (thoi_diem_mo=None) của các thành viên đồng đại diện còn lại thay vì xóa cứng ngay,
        # để tránh lỗi ProtectedError (FK RESTRICT từ audit/signature) và cho phép mở lại nếu người ký thu hồi chữ ký.
        SigningRequestStepSigner.objects.filter(
            buoc_ky=cap,
            cau_hinh_nguoi_ky_id=dong.cau_hinh_nguoi_ky_id,
            la_nhom_dai_dien=True,
            trang_thai=enums.TrangThaiNguoiKy.CHO_KY,
            chu_ky_hien_hanh__isnull=True,
        ).exclude(pk=dong.pk).update(thoi_diem_mo=None)
    ghi_nhat_ky(nguoi, LOAI, dong.pk, "KY", trinh_ky=luot.trinh_ky, luot_trinh=luot, buoc_ky=dong,
                trang_thai_truoc=enums.TrangThaiNguoiKy.CHO_KY, trang_thai_sau=dong.trang_thai,
                chi_tiet=ghi_chu_ky, dia_chi_ip=dia_chi_ip,
                du_lieu_kem_theo={"xac_nhan_ky": chu_ky.pk, "phuong_thuc": phuong_thuc, "ky_tre_han": tre})
    _hoan_tat_neu_du(luot, cap, nguoi, thoi_diem)
    return SigningRequest.objects.get(pk=yeu_cau.pk)


@transaction.atomic
def tu_choi(yeu_cau, nguoi, *, ly_do_tu_choi, khoa_chong_trung, dia_chi_ip=None):
    if not ly_do_tu_choi.strip():
        raise SigningError(code="thieu_ly_do", detail="Không đồng ý ban hành phải nêu lý do.",
                           fields={"ly_do_tu_choi": ["Bắt buộc."]})
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)  # thao tác lặp
    luot = _khoa_luot_hien_hanh(yeu_cau)
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)
    dong = _dong_cua_toi(luot, nguoi)
    thoi_diem = timezone.now()
    dong.trang_thai = enums.TrangThaiNguoiKy.TU_CHOI
    dong.ngay_tu_choi = thoi_diem
    dong.ly_do_tu_choi = ly_do_tu_choi
    dong.khoa_chong_trung_thao_tac = khoa_chong_trung
    dong.save(update_fields=["trang_thai", "ngay_tu_choi", "ly_do_tu_choi", "khoa_chong_trung_thao_tac"])
    luot.trang_thai = enums.TrangThaiLuotTrinh.TU_CHOI
    luot.thoi_diem_tu_choi = thoi_diem
    luot.ly_do = ly_do_tu_choi
    luot.save(update_fields=["trang_thai", "thoi_diem_tu_choi", "ly_do", "update_at"])
    dung_cap_dang_mo(luot)
    yeu_cau = SigningRequest.objects.select_for_update().get(pk=yeu_cau.pk)
    yeu_cau.trang_thai = enums.TrangThaiYeuCau.TU_CHOI
    yeu_cau.ngay_tu_choi = thoi_diem
    yeu_cau.ly_do_tu_choi = ly_do_tu_choi
    yeu_cau.save(update_fields=["trang_thai", "ngay_tu_choi", "ly_do_tu_choi", "update_at"])
    ghi_nhat_ky(nguoi, LOAI, dong.pk, "TU_CHOI", trinh_ky=yeu_cau, luot_trinh=luot, buoc_ky=dong,
                trang_thai_truoc=enums.TrangThaiYeuCau.CHO_KY, trang_thai_sau=yeu_cau.trang_thai,
                chi_tiet=ly_do_tu_choi, dia_chi_ip=dia_chi_ip)
    thong_bao.su_kien(yeu_cau, luot, "TU_CHOI", nguoi)
    return yeu_cau


@transaction.atomic
def thu_hoi(yeu_cau, nguoi, *, khoa_chong_trung, dia_chi_ip=None):
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)  # thao tác lặp
    luot = _khoa_luot_hien_hanh(yeu_cau)
    if _thao_tac_lap(yeu_cau, nguoi, khoa_chong_trung):
        return SigningRequest.objects.get(pk=yeu_cau.pk)
    dong = SigningRequestStepSigner.objects.select_for_update().filter(
        buoc_ky__luot_trinh=luot, nguoi_ky=nguoi, trang_thai=enums.TrangThaiNguoiKy.DA_KY,
        chu_ky_hien_hanh__isnull=False,
    ).select_related("buoc_ky").order_by("-buoc_ky__thu_tu").first()
    if dong is None:
        raise ConflictError(code="chua_ky_khong_thu_hoi", detail="Bạn chưa ký nên không có chữ ký để thu hồi.")
    if dong.buoc_ky.trang_thai != enums.TrangThaiCapKy.DANG_KY:
        raise ConflictError(code="cap_da_dong_khong_thu_hoi",
                            detail="Cấp ký đã đóng và luồng đã sang cấp sau; muốn sửa hãy trả lại để sửa.")
    SigningRequestStep.objects.select_for_update().get(pk=dong.buoc_ky_id)
    chu_ky_cu = dong.chu_ky_hien_hanh_id
    dong.trang_thai = enums.TrangThaiNguoiKy.CHO_KY
    dong.ngay_ky = None
    dong.chu_ky_hien_hanh = None
    dong.khoa_chong_trung_thao_tac = khoa_chong_trung
    dong.save(update_fields=["trang_thai", "ngay_ky", "chu_ky_hien_hanh", "khoa_chong_trung_thao_tac"])
    if dong.la_nhom_dai_dien and dong.cau_hinh_nguoi_ky_id is not None:
        SigningRequestStepSigner.objects.filter(
            buoc_ky_id=dong.buoc_ky_id,
            cau_hinh_nguoi_ky_id=dong.cau_hinh_nguoi_ky_id,
            la_nhom_dai_dien=True,
            trang_thai=enums.TrangThaiNguoiKy.CHO_KY,
            thoi_diem_mo__isnull=True,
        ).exclude(pk=dong.pk).update(thoi_diem_mo=timezone.now())
    ghi_nhat_ky(nguoi, LOAI, dong.pk, "THU_HOI_CHU_KY", trinh_ky=yeu_cau, luot_trinh=luot, buoc_ky=dong,
                trang_thai_truoc=enums.TrangThaiNguoiKy.DA_KY, trang_thai_sau=dong.trang_thai,
                dia_chi_ip=dia_chi_ip, du_lieu_kem_theo={"chu_ky_thu_hoi": chu_ky_cu})
    return SigningRequest.objects.get(pk=yeu_cau.pk)
