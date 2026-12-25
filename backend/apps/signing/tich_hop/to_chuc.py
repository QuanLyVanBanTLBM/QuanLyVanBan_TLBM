"""
Tích hợp tổ chức, nhân sự (Nhóm 7).

Hợp đồng:
- `ten_hien_thi(nguoi_dung)`, `ten_chuc_vu(nguoi_dung)`: dữ liệu chụp vào snapshot người ký.
- `tim_ung_vien_theo_chuc_vu(chuc_vu_id, pham_vi_chuc_vu, nguoi_tao, don_vi_co_dinh_id)`: danh sách tài khoản
  đang hoạt động giữ chức vụ trong phạm vi (plan mục 3.2). Một ứng viên thì tự gán; nhiều ứng viên thì người tạo
  chọn; không có ai thì chặn gửi.

Dữ liệu thật của Nhóm 7 trên staging: Employee (`ho_ten`, `chuc_vu`, `don_vi`), `accounts.Position`,
`organizations.DonVi`. Các cột `chuc_vu_id`, `don_vi_id`, `don_vi_ap_dung_id` của Trình ký là FK theo DDL
(migration 0010). Model người dùng thiếu `chuc_vu`/`don_vi` thì người ký theo chức vụ không có ứng viên.
"""

import logging

from django.apps import apps
from django.contrib.auth import get_user_model
from organizations.models import DonVi

from .. import enums
from ..permissions import QUAN_LY_QUY_TRINH, TAO_TRINH_KY, co_quyen

logger = logging.getLogger(__name__)


def ten_hien_thi(nguoi_dung):
    return (getattr(nguoi_dung, "ho_ten", "") or nguoi_dung.get_full_name() or nguoi_dung.get_username()).strip()


def ten_chuc_vu(nguoi_dung):
    chuc_vu = getattr(nguoi_dung, "chuc_vu", None)
    return (getattr(chuc_vu, "name", "") or getattr(chuc_vu, "ten", "") or "") if chuc_vu else ""


def ten_don_vi(nguoi_dung):
    don_vi = getattr(nguoi_dung, "don_vi", None)
    return getattr(don_vi, "ten", "") or "" if don_vi else ""


def _co_du_lieu_to_chuc():
    fields = {f.name for f in get_user_model()._meta.get_fields()}
    return {"chuc_vu", "don_vi"} <= fields


def can_bo_giu_chuc_vu(chuc_vu_id, don_vi_id=None):
    """Cán bộ đang làm việc (is_active, trang_thai LAM_VIEC) giữ chức vụ (chính thức hoặc kiêm nhiệm); `don_vi_id` thì chỉ trong đơn vị đó."""
    from django.db.models import Q

    if not _co_du_lieu_to_chuc():
        return get_user_model().objects.none()
    User = get_user_model()
    co_kiem_nhiem = any(f.name == "assignments" for f in User._meta.get_fields())
    if don_vi_id is not None:
        dieu_kien = Q(chuc_vu_id=chuc_vu_id, don_vi_id=don_vi_id)
        if co_kiem_nhiem:
            dieu_kien |= Q(assignments__chuc_vu_id=chuc_vu_id, assignments__don_vi_id=don_vi_id)
    else:
        dieu_kien = Q(chuc_vu_id=chuc_vu_id)
        if co_kiem_nhiem:
            dieu_kien |= Q(assignments__chuc_vu_id=chuc_vu_id)
    queryset = User.objects.filter(is_active=True).filter(dieu_kien)
    if hasattr(User, "trang_thai"):
        queryset = queryset.filter(trang_thai="LAM_VIEC")
    return queryset.distinct()


def can_bo_thuoc_nhom_quyen(nhom_quyen_id, don_vi_id=None):
    """Cán bộ đang làm việc thuộc nhóm quyền `auth_group`; `don_vi_id` thì chỉ trong đơn vị đó (chính hoặc kiêm nhiệm)."""
    from django.db.models import Q

    User = get_user_model()
    queryset = User.objects.filter(is_active=True, groups__id=nhom_quyen_id)
    if don_vi_id is not None and _co_du_lieu_to_chuc():
        co_kiem_nhiem = any(f.name == "assignments" for f in User._meta.get_fields())
        dieu_kien_dv = Q(don_vi_id=don_vi_id)
        if co_kiem_nhiem:
            dieu_kien_dv |= Q(assignments__don_vi_id=don_vi_id)
        queryset = queryset.filter(dieu_kien_dv)
    if hasattr(User, "trang_thai"):
        queryset = queryset.filter(trang_thai="LAM_VIEC")
    return queryset.distinct()


def danh_sach_nhom_quyen():
    """Danh sách nhóm quyền của hệ thống kèm mã nhóm quyền (nếu có trong authorization.GroupInfo)."""
    from django.contrib.auth.models import Group

    groups = list(Group.objects.order_by("name", "id"))
    ma_map = {}
    if apps.is_installed("authorization"):
        try:
            group_info = apps.get_model("authorization", "GroupInfo")
            ma_map = dict(
                group_info.objects.filter(pk__in=[g.pk for g in groups]).values_list("pk", "ma_nhom_quyen")
            )
        except LookupError:
            ma_map = {}
    return [
        {"id": g.pk, "ten": g.name, "name": g.name, "ma_nhom_quyen": ma_map.get(g.pk)}
        for g in groups
    ]


def tim_ung_vien_theo_chuc_vu(chuc_vu_id, pham_vi_chuc_vu, nguoi_tao, don_vi_co_dinh_id=None):
    don_vi_id = None
    if pham_vi_chuc_vu == enums.PhamViChucVu.DON_VI_NGUOI_TAO:
        don_vi_id = getattr(nguoi_tao, "don_vi_id", None)
        if don_vi_id is None:
            return []
    elif pham_vi_chuc_vu == enums.PhamViChucVu.DON_VI_CO_DINH:
        don_vi_id = don_vi_co_dinh_id
        if don_vi_id is None:
            return []
    return list(can_bo_giu_chuc_vu(chuc_vu_id, don_vi_id).order_by("pk"))


def tim_ung_vien_theo_nhom_quyen(nhom_quyen_id, pham_vi_chuc_vu, nguoi_tao, don_vi_co_dinh_id=None):
    don_vi_id = None
    if pham_vi_chuc_vu == enums.PhamViChucVu.DON_VI_NGUOI_TAO:
        don_vi_id = getattr(nguoi_tao, "don_vi_id", None)
        if don_vi_id is None:
            return []
    elif pham_vi_chuc_vu == enums.PhamViChucVu.DON_VI_CO_DINH:
        don_vi_id = don_vi_co_dinh_id
        if don_vi_id is None:
            return []
    return list(can_bo_thuoc_nhom_quyen(nhom_quyen_id, don_vi_id).order_by("pk"))


# ── Đơn vị và vai trò quản lý quy trình (#80 mục A, plan mục 3.1, 8) ────────
# Quy trình CONG_TY do quản trị quản lý; quy trình PHONG_BAN do lãnh đạo đơn vị áp dụng (có
# manage_signing_process) hoặc quản trị quản lý. Mã nhóm quyền (`auth_group.ma_nhom_quyen`, DDL) đọc qua
# `authorization.GroupInfo` của Nhóm 7. Chưa có model đó thì không phân biệt được quản trị với lãnh đạo:
# người có manage_signing_process được coi là quản trị (giữ hành vi Phase 6b) và chưa có lãnh đạo đơn vị.
# Khi Nhóm 7 có khái niệm lãnh đạo đơn vị riêng, thay thân `la_lanh_dao_don_vi`.

MA_NHOM_QUAN_TRI = "ADMIN"
MA_NHOM_LANH_DAO_DON_VI = "TP"
MA_NHOM_BAN_GIAM_DOC = "BGD"


def don_vi_cua(nguoi_dung):
    return getattr(nguoi_dung, "don_vi_id", None)


def ids_don_vi_cua(nguoi_dung):
    """Tập id đơn vị phòng ban của người dùng: đơn vị chính và các đơn vị kiêm nhiệm."""
    ids = {don_vi_cua(nguoi_dung)}
    if any(f.name == "assignments" for f in type(nguoi_dung)._meta.get_fields()):
        ids.update(nguoi_dung.assignments.values_list("don_vi_id", flat=True))
    return ids - {None}


def nguoi_nhan_chuyen_don_vi(don_vi_id):
    """
    Người được báo khi hồ sơ chuyển đến đơn vị: lãnh đạo đơn vị có quyền tạo hồ sơ; đơn vị chưa có lãnh đạo như vậy
    thì mọi người trong đơn vị (chính hoặc kiêm nhiệm) có quyền tạo hồ sơ.
    """
    from django.db.models import Q

    User = get_user_model()
    dieu_kien = Q(don_vi_id=don_vi_id)
    if any(f.name == "assignments" for f in User._meta.get_fields()):
        dieu_kien |= Q(assignments__don_vi_id=don_vi_id)
    ds = [u for u in User.objects.filter(is_active=True).filter(dieu_kien).distinct().order_by("pk")
          if co_quyen(u, TAO_TRINH_KY)]
    return [u for u in ds if MA_NHOM_LANH_DAO_DON_VI in (ma_nhom_cua(u) or ())] or ds


def _thuoc_nhom(ma_nhom, **loc):
    """Tài khoản đang hoạt động thuộc nhóm quyền có mã `ma_nhom`."""
    return [u for u in get_user_model().objects.filter(is_active=True, groups__isnull=False, **loc).distinct()
            .order_by("pk") if ma_nhom in (ma_nhom_cua(u) or ())]


def cap_tren_cua(cac_nguoi):
    """
    Người đôn đốc khi `cac_nguoi` quá hạn ký: trưởng đơn vị của họ, không kể chính họ; không có ai (chính trưởng đơn vị
    quá hạn hoặc đơn vị chưa có trưởng) thì Ban Giám đốc.
    """
    ids = {u.pk for u in cac_nguoi}
    don_vi = {don_vi_cua(u) for u in cac_nguoi} - {None}
    truong = [u for u in _thuoc_nhom(MA_NHOM_LANH_DAO_DON_VI, don_vi_id__in=don_vi) if u.pk not in ids] if don_vi else []
    return truong or [u for u in _thuoc_nhom(MA_NHOM_BAN_GIAM_DOC) if u.pk not in ids]


def nguoi_co_quyen(codename):
    """Tài khoản đang hoạt động được gán quyền `codename` (trực tiếp hoặc qua nhóm); không kể superuser."""
    from django.db.models import Q

    return (get_user_model().objects.filter(is_active=True)
            .filter(Q(user_permissions__codename=codename) | Q(groups__permissions__codename=codename))
            .distinct().order_by("pk"))


def danh_sach_ban():
    """Danh sách Ban/Đơn vị công khai của hệ thống để chọn khi tạo hồ sơ và thống kê."""
    return list(DonVi.objects.filter(is_public=True).select_related("khoi").order_by("stt_uu_tien", "pk"))


def don_vi_theo_ids(ids):
    """Đơn vị theo id kèm khối, gồm cả đơn vị không công khai."""
    return list(DonVi.objects.filter(pk__in=ids).select_related("khoi").order_by("pk")) if ids else []


# ── Ảnh chữ ký cá nhân (plan mục 3.4; #80 mục D; #424; #459) ───────────────────
# Nguồn đọc duy nhất của Trình ký. Thứ tự ưu tiên: trường `anh_chu_ky` của hồ sơ cá nhân Nhóm 7 (ImageField hoặc
# FileField, PNG nền trong suốt, tối đa 2 MB; chưa có thì bỏ qua), rồi ảnh trong `signing_user_signature` của Nhóm 5.
# Cờ có ảnh, tệp preview và snapshot lúc ký đều đi qua `anh_chu_ky()` và `co_anh_chu_ky()`.

ANH_CHU_KY_TOI_DA = 2 * 1024 * 1024
CHU_KY_PNG = b"\x89PNG\r\n\x1a\n"


def _la_png_hop_le(du_lieu, nguoi_dung):
    if len(du_lieu) <= ANH_CHU_KY_TOI_DA and du_lieu.startswith(CHU_KY_PNG):
        return True
    logger.warning("Ảnh chữ ký của người dùng %s không phải PNG hoặc quá 2 MB", nguoi_dung.pk)
    return False


def _anh_tu_ho_so_nhom_7(nguoi_dung):
    tep = getattr(nguoi_dung, "anh_chu_ky", None)
    if not tep:
        return None
    try:
        with tep.open("rb") as f:
            du_lieu = f.read(ANH_CHU_KY_TOI_DA + 1)
    except (OSError, ValueError):
        logger.warning("Không đọc được ảnh chữ ký của người dùng %s", nguoi_dung.pk)
        return None
    return du_lieu if _la_png_hop_le(du_lieu, nguoi_dung) else None


def _anh_tu_trinh_ky(nguoi_dung):
    from ..models import SigningUserSignature
    from ..storage import get_storage

    sig = SigningUserSignature.objects.filter(nguoi_dung=nguoi_dung).first()
    if sig is None:
        return None
    try:
        du_lieu = get_storage().read_bytes(sig.vi_tri_tep)
    except Exception:  # noqa: BLE001 — lỗi lưu trữ không được làm hỏng luồng gọi
        logger.exception("Không đọc được ảnh chữ ký của người dùng %s từ signing_user_signature", nguoi_dung.pk)
        return None
    return du_lieu if _la_png_hop_le(du_lieu, nguoi_dung) else None


def anh_chu_ky(nguoi_dung):
    """Bytes PNG ảnh chữ ký hiện hành của người dùng; None khi chưa có hoặc ảnh không đọc được/không hợp lệ."""
    return _anh_tu_ho_so_nhom_7(nguoi_dung) or _anh_tu_trinh_ky(nguoi_dung)


def _tep_ho_so_ton_tai(nguoi_dung):
    tep = getattr(nguoi_dung, "anh_chu_ky", None)
    if not tep:
        return False
    try:
        return bool(tep.storage.exists(tep.name))
    except Exception:  # noqa: BLE001 — lỗi lưu trữ coi như chưa có ảnh
        return False


def tep_trinh_ky_ton_tai(nguoi_dung):
    from ..models import SigningUserSignature
    from ..storage import get_storage

    vi_tri = SigningUserSignature.objects.filter(nguoi_dung=nguoi_dung).values_list("vi_tri_tep", flat=True).first()
    if not vi_tri:
        return False
    try:
        get_storage().metadata(vi_tri)
    except Exception:  # noqa: BLE001 — bản ghi còn nhưng tệp mất/không đọc được: coi như chưa có ảnh
        logger.warning("Bản ghi ảnh chữ ký của người dùng %s trỏ tới tệp không tồn tại", nguoi_dung.pk)
        return False
    return True


def co_anh_chu_ky(nguoi_dung):
    """Người dùng đã có ảnh chữ ký: bản ghi có giá trị và tệp tồn tại trong kho lưu trữ (không đọc nội dung ảnh)."""
    return _tep_ho_so_ton_tai(nguoi_dung) or tep_trinh_ky_ton_tai(nguoi_dung)


def ma_nhom_cua(nguoi_dung):
    """Tập mã nhóm quyền của người dùng; None khi hệ thống chưa có mã nhóm (chưa có Nhóm 7)."""
    if not apps.is_installed("authorization"):
        return None
    try:
        group_info = apps.get_model("authorization", "GroupInfo")
    except LookupError:
        return None
    nhom = list(nguoi_dung.groups.values_list("pk", flat=True))
    if not nhom:
        return None
    ma = set(group_info.objects.filter(pk__in=nhom).exclude(ma_nhom_quyen=None)
             .values_list("ma_nhom_quyen", flat=True))
    return ma if ma else None


def la_quan_tri(nguoi_dung):
    if nguoi_dung.is_superuser:
        return True
    if not co_quyen(nguoi_dung, QUAN_LY_QUY_TRINH):
        return False
    ma_nhom = ma_nhom_cua(nguoi_dung)
    return ma_nhom is None or MA_NHOM_QUAN_TRI in ma_nhom


def don_vi_quan_ly_duoc(nguoi_dung):
    """Đơn vị người dùng được chọn làm đơn vị áp dụng quy trình PHONG_BAN: quản trị mọi đơn vị, lãnh đạo đơn vị
    chỉ đơn vị mình."""
    if la_quan_tri(nguoi_dung):
        return DonVi.objects.order_by("stt_uu_tien", "pk")
    don_vi_id = don_vi_cua(nguoi_dung)
    if la_lanh_dao_don_vi(nguoi_dung, don_vi_id):
        return DonVi.objects.filter(pk=don_vi_id)
    return DonVi.objects.none()


def la_lanh_dao_don_vi(nguoi_dung, don_vi_id):
    if don_vi_id is None or don_vi_cua(nguoi_dung) != don_vi_id or not co_quyen(nguoi_dung, QUAN_LY_QUY_TRINH):
        return False
    ma_nhom = ma_nhom_cua(nguoi_dung)
    return ma_nhom is not None and MA_NHOM_LANH_DAO_DON_VI in ma_nhom
