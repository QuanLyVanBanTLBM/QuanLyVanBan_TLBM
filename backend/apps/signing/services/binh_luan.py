"""Trao đổi (chat) trên hồ sơ trình ký: tin nhắn kèm tệp."""

from functools import partial

from django.db import transaction

from ..errors import SigningError
from ..models import SigningComment, SigningCommentFile
from .trinh_ky import ghi_nhieu_tep

THU_MUC_TEP_TRAO_DOI = "tep_trao_doi"
SO_TEP_MOI_TIN_TOI_DA = 5


@transaction.atomic
def gui_binh_luan(ho_so, nguoi, *, noi_dung="", danh_sach_tep=()):
    """Gửi một tin nhắn; phải có nội dung hoặc ít nhất một tệp. Quyền xem hồ sơ do view kiểm."""
    noi_dung = noi_dung.strip()
    if not noi_dung and not danh_sach_tep:
        raise SigningError(code="thieu_noi_dung", detail="Tin nhắn không được trống.",
                           fields={"noi_dung": ["Tin nhắn không được trống."]})
    if len(danh_sach_tep) > SO_TEP_MOI_TIN_TOI_DA:
        raise SigningError(code="qua_so_luong_tep", detail=f"Mỗi tin nhắn tối đa {SO_TEP_MOI_TIN_TOI_DA} tệp.",
                           fields={"tep": [f"Tối đa {SO_TEP_MOI_TIN_TOI_DA} tệp."]})
    binh_luan = SigningComment.objects.create(trinh_ky=ho_so, nguoi_gui=nguoi, noi_dung=noi_dung)
    ghi_nhieu_tep(danh_sach_tep, THU_MUC_TEP_TRAO_DOI,
                  partial(SigningCommentFile.objects.create, binh_luan=binh_luan))
    return binh_luan
