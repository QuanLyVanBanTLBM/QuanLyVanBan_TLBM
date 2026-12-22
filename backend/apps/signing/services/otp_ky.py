"""Mã OTP ký qua SMS, dùng một lần cho đúng người ký và bản tài liệu."""

import hashlib
import hmac
import uuid

from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone

from ..errors import ConflictError, SigningError
from ..models import SigningOtpPolicy
from . import pin, pin_otp
from .audit import ghi_nhat_ky


def dang_bat(nguoi_dung):
    return SigningOtpPolicy.objects.filter(nguoi_dung=nguoi_dung, bat=True).exists()


def trang_thai_quan_tri(nguoi):
    cau_hinh = SigningOtpPolicy.objects.filter(nguoi_dung=nguoi, bat=True).first()
    return {
        "bat": cau_hinh is not None,
        "can_xac_nhan_sdt": cau_hinh is not None and cau_hinh.so_dien_thoai != (nguoi.sdt or "").strip(),
    }


@transaction.atomic
def dat_cau_hinh(nguoi_dung_id, bat, quan_tri, *, dia_chi_ip=None):
    nguoi = get_object_or_404(get_user_model().objects.select_for_update(), pk=nguoi_dung_id, is_active=True)
    so_dien_thoai = (nguoi.sdt or "").strip() if bat else ""
    if bat and not so_dien_thoai:
        raise SigningError(code="ky_otp_chua_co_sdt", detail="Cần lưu số điện thoại của tài khoản trước khi bật OTP ký.")
    cau_hinh = SigningOtpPolicy.objects.filter(nguoi_dung=nguoi).first()
    if cau_hinh is None and not bat:
        return
    if cau_hinh and cau_hinh.bat == bat and cau_hinh.so_dien_thoai == so_dien_thoai:
        return
    SigningOtpPolicy.objects.update_or_create(
        nguoi_dung=nguoi,
        defaults={"bat": bat, "so_dien_thoai": so_dien_thoai, "challenge_id": None, "ma_bam": "", "so_lan_sai": 0},
    )
    ghi_nhat_ky(quan_tri, "signing_otp_policy", nguoi.pk, "DOI_CAU_HINH_OTP_KY",
                trang_thai_truoc="OTP" if cau_hinh and cau_hinh.bat else "PIN",
                trang_thai_sau="OTP" if bat else "PIN", dia_chi_ip=dia_chi_ip)


def _kiem_tra_so_dien_thoai(cau_hinh, nguoi):
    if cau_hinh.so_dien_thoai != (nguoi.sdt or "").strip():
        raise ConflictError(code="ky_otp_sdt_da_doi", detail="Số điện thoại đã thay đổi. Liên hệ quản trị viên để cập nhật OTP ký.")


def _bam(cau_hinh, dong, hash_tai_lieu, ma):
    noi_dung = f"signing-approval-otp-v1:{dong.nguoi_ky_id}:{dong.pk}:{hash_tai_lieu}:{cau_hinh.challenge_id}:{ma}"
    return hmac.new(pin._bi_mat_may_chu(), noi_dung.encode(), hashlib.sha256).hexdigest()


def gui(cau_hinh, nguoi, dong, luot, *, dia_chi_ip=None):
    """Gọi khi đang giữ khóa tài khoản và lượt trình."""
    _kiem_tra_so_dien_thoai(cau_hinh, nguoi)
    bay_gio = timezone.now()
    if cau_hinh.gui_luc and bay_gio < cau_hinh.gui_luc + pin_otp.GIAN_CACH_GUI:
        raise ConflictError(code="otp_gui_qua_nhanh", detail="Vui lòng chờ trước khi yêu cầu mã mới.")
    ma = pin_otp._tao_ma()
    cau_hinh.challenge_id = uuid.uuid4()
    cau_hinh.ma_bam = _bam(cau_hinh, dong, luot.ma_bam_tai_lieu, ma)
    cau_hinh.so_lan_sai = 0
    pin_otp._gui_sms(nguoi, ma, muc_dich="xac nhan ky van ban")
    cau_hinh.gui_luc = timezone.now()
    cau_hinh.save(update_fields=["challenge_id", "ma_bam", "so_lan_sai", "gui_luc"])
    ghi_nhat_ky(nguoi, "signing_request_step_signer", dong.pk, "GUI_OTP_KY",
                trinh_ky=luot.trinh_ky, luot_trinh=luot, buoc_ky=dong, dia_chi_ip=dia_chi_ip)
    return cau_hinh.challenge_id


def xac_thuc(cau_hinh, nguoi, dong, hash_tai_lieu, challenge_id, ma):
    """Trả lỗi mã sai để transaction lưu được bộ đếm trước khi trả lỗi API."""
    _kiem_tra_so_dien_thoai(cau_hinh, nguoi)
    if (not cau_hinh.ma_bam or cau_hinh.challenge_id != challenge_id
            or timezone.now() >= cau_hinh.gui_luc + pin_otp.HET_HAN_OTP):
        raise SigningError(code="otp_het_han", detail="Mã OTP đã hết hạn hoặc đã được sử dụng.")
    if not hmac.compare_digest(cau_hinh.ma_bam, _bam(cau_hinh, dong, hash_tai_lieu, ma)):
        cau_hinh.so_lan_sai += 1
        if cau_hinh.so_lan_sai >= pin_otp.SO_LAN_SAI_TOI_DA:
            cau_hinh.ma_bam = ""
        cau_hinh.save(update_fields=["so_lan_sai", "ma_bam"])
        return SigningError(code="otp_sai", detail="Mã OTP không đúng.",
                            fields={"so_lan_con_lai": [pin_otp.SO_LAN_SAI_TOI_DA - cau_hinh.so_lan_sai]})
    cau_hinh.ma_bam = ""
    cau_hinh.save(update_fields=["ma_bam"])
    return None
