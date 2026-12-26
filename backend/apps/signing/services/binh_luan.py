"""Trao đổi (chat) trên hồ sơ trình ký: tin nhắn kèm tệp."""

from functools import partial

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q

from ..errors import SigningError
from ..models import SigningComment, SigningCommentFile, SigningRequestStepSigner
from . import thong_bao
from .trinh_ky import ghi_nhieu_tep, luot_hien_hanh, trao_doi_xem_duoc

THU_MUC_TEP_TRAO_DOI = "tep_trao_doi"
SO_TEP_MOI_TIN_TOI_DA = 5


def nguoi_lien_quan(ho_so):
    """Người được báo khi có trao đổi: người tạo, người ký đã được mở ở lượt hiện hành và người từng trao đổi. Chỉ gồm
    tài khoản đang hoạt động và còn xem được trao đổi của hồ sơ."""
    da_mo = SigningRequestStepSigner.objects.filter(
        buoc_ky__luot_trinh=luot_hien_hanh(ho_so), thoi_diem_mo__isnull=False).values("nguoi_ky_id")
    da_trao_doi = SigningComment.objects.filter(trinh_ky=ho_so).values("nguoi_gui_id")
    ds = get_user_model().objects.filter(
        Q(pk=ho_so.create_by_id) | Q(pk__in=da_mo) | Q(pk__in=da_trao_doi), is_active=True).order_by("pk")
    return [u for u in ds if trao_doi_xem_duoc(u).filter(pk=ho_so.pk).exists()]


@transaction.atomic
def gui_binh_luan(ho_so, nguoi, *, noi_dung="", danh_sach_tep=()):
    """Gửi một tin nhắn; phải có nội dung hoặc ít nhất một tệp. Quyền xem trao đổi do view kiểm."""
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
    thong_bao.binh_luan(binh_luan, [u for u in nguoi_lien_quan(ho_so) if u.pk != nguoi.pk])
    return binh_luan
