from datetime import datetime
from urllib.parse import quote
import base64
from collections.abc import Mapping

from django.contrib.auth import get_user_model
from django.db.models import Count, Exists, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce, ExtractMonth, ExtractYear
from django.utils import timezone
from django.utils.dateparse import parse_date
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.decorators import api_view
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from authorization.permissions import is_system_admin

from . import crypto, enums, selectors, tim_kiem
from .errors import ConflictError, SigningAPIView, SigningError
from .models import (
    SigningAttempt,
    SigningComment,
    SigningCommentFile,
    SigningCoordinatingUnit,
    SigningNotification,
    SigningProcess,
    SigningReferenceFile,
    SigningRequest,
    SigningRequestStep,
    SigningRequestStepSigner,
    SigningPinCredential,
    SigningRightLock,
    SigningSignature,
    SigningUserSignature,
)
from .permissions import (
    GUI_TRINH_KY, HUY_TRINH_KY, KY_TRINH_KY, QUAN_LY_QUY_TRINH, TAO_TRINH_KY, XEM_NHAT_KY, XEM_TAT_CA,
    XEM_TRINH_KY, co_quyen, yeu_cau_quyen,
)
from .serializers import (
    BatLaiQuyenKySerializer, BinhLuanHoSoSerializer, BinhLuanInputSerializer, CauHinhOtpKySerializer, ChuyenDonViSerializer,
    ChuyenVanBanDiDuThaoSerializer, DON_VI_NAP_TRUOC, GiaiQuyetSerializer,
    GuiTrinhKySerializer, HuyTrinhKySerializer,
    KhoaQuyenKySerializer, KySerializer, LienKetVanBanDiSerializer, PinOtpHuySerializer, PinOtpYeuCauSerializer,
    PinOtpXacNhanSerializer, QuyTrinhInputSerializer, QuyTrinhSerializer, TaiLieuThamKhaoSerializer,
    TIEN_TRINH_NAP_TRUOC, TiepNhanChuyenDonViSerializer, TraLaiChuyenDonViSerializer,
    TrinhKyChiTietSerializer,
    TrinhKySerializer, TrinhKySuaSerializer, ThayNguoiKySerializer, TrinhKyTaoSerializer, TrinhLaiSerializer,
    TinNhanInputSerializer, TinNhanSerializer, TuChoiSerializer, YeuCauOtpKySerializer, YeuCauSuaSerializer,
    YeuCauSuaThreadSerializer,
)
from .services import bang_chung as bang_chung_service
from .services import binh_luan as binh_luan_service
from .services import chuyen_don_vi as chuyen_don_vi_service
from .services import hanh_dong_ky as hanh_dong_service
from .services import otp_ky
from .services import pin as pin_service
from .services import pin_otp as pin_otp_service
from .services import quyen_ky as quyen_ky_service
from .services import thay_nguoi_ky as thay_nguoi_ky_service
from .services import thong_ke as thong_ke_service
from .services import process as process_service
from .services import thong_bao as thong_bao_service
from .services import tep_hoan_tat as tep_hoan_tat_service
from .services import trinh_ky as trinh_ky_service
from .services import yeu_cau_sua as yeu_cau_sua_service
from .storage import THU_MUC_ANH_CA_NHAN, StorageError, get_storage, xoa_tep_sau_commit
from .tich_hop import to_chuc
from .tich_hop.van_ban import co_quyen_tao_van_ban_di, id_van_ban_khop, mo_ta_nhieu_ho_so, tim_van_ban_di


@api_view(["GET"])
def ping_view(request):
    """GET /api/v1/signing/ping/ — yêu cầu đăng nhập (permission mặc định IsAuthenticated)."""
    return Response({"module": "signing", "status": "ok"})


def _ip(request):
    return request.META.get("REMOTE_ADDR") or None


# ── Quy trình ────────────────────────────────────────────────────────────────
# Phase 6b + #80 mục A (plan mục 3.1, 8): tạo, kích hoạt, ngừng, nhân bản cần manage_signing_process kèm
# phạm vi: quy trình CONG_TY do quản trị quản lý, quy trình PHONG_BAN do lãnh đạo đơn vị áp dụng hoặc
# quản trị. Xem: quản trị thấy mọi quy trình; lãnh đạo đơn vị thấy quy trình đơn vị mình; người có
# view_trinhky thấy quy trình đang hoạt động mình dùng được (CONG_TY và PHONG_BAN của đơn vị mình).


def _quy_trinh_xem_duoc(user):
    if not (co_quyen(user, XEM_TRINH_KY) or co_quyen(user, QUAN_LY_QUY_TRINH)):
        yeu_cau_quyen(user, XEM_TRINH_KY)
    return (process_service.quy_trinh_xem_duoc(user).select_related("don_vi_ap_dung")
            .prefetch_related(
                "cap_ky_set__nguoi_ky_set__nguoi_ky__chuc_vu",
                "cap_ky_set__nguoi_ky_set__chuc_vu",
                "cap_ky_set__nguoi_ky_set__nhom_quyen",
            ))


class QuyTrinhListCreateView(SigningAPIView):
    def get(self, request):
        queryset = _quy_trinh_xem_duoc(request.user).order_by("ma_quy_trinh", "-phien_ban")
        trang_thai = request.query_params.get("trang_thai", "").replace("\x00", "")
        if trang_thai:
            queryset = queryset.filter(trang_thai=trang_thai)
        return Response(QuyTrinhSerializer(queryset, many=True).data)

    def post(self, request):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        data = QuyTrinhInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        process_service.yeu_cau_quan_ly(request.user, data.validated_data["pham_vi"],
                                        data.validated_data.get("don_vi_ap_dung_id"))
        process = process_service.tao_quy_trinh(request.user, **data.validated_data)
        process = _quy_trinh_xem_duoc(request.user).get(pk=process.pk)
        return Response(QuyTrinhSerializer(process).data, status=status.HTTP_201_CREATED)


class QuyTrinhDetailView(SigningAPIView):
    """GET chi tiết; PUT sửa quy trình nháp (thay toàn bộ cấp ký); DELETE xóa phiên bản chưa có hồ sơ nào dùng
    (409 kèm số hồ sơ khi còn hồ sơ)."""

    def get(self, request, pk):
        process = get_object_or_404(_quy_trinh_xem_duoc(request.user), pk=pk)
        return Response(QuyTrinhSerializer(process).data)

    def _quan_ly(self, request, pk):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        process = get_object_or_404(_quy_trinh_xem_duoc(request.user), pk=pk)
        process_service.yeu_cau_quan_ly(request.user, process.pham_vi, process.don_vi_ap_dung_id)
        return process

    def put(self, request, pk):
        process = self._quan_ly(request, pk)
        if not isinstance(request.data, Mapping):
            raise serializers.ValidationError({"non_field_errors": ["Invalid data. Expected a dictionary."]})
        data = QuyTrinhInputSerializer(data={**request.data, "ma_quy_trinh": process.ma_quy_trinh},
                                       context={"giu_ma_cu": True})
        data.is_valid(raise_exception=True)
        process_service.yeu_cau_quan_ly(request.user, data.validated_data["pham_vi"],
                                        data.validated_data.get("don_vi_ap_dung_id"))
        process = process_service.sua_quy_trinh(process, request.user, **data.validated_data)
        return Response(QuyTrinhSerializer(_quy_trinh_xem_duoc(request.user).get(pk=process.pk)).data)

    def delete(self, request, pk):
        process_service.xoa_quy_trinh(self._quan_ly(request, pk), request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class QuyTrinhActionView(SigningAPIView):
    """POST /quy-trinh/<pk>/<action>/ với action = kich-hoat | ngung | tiep-tuc | nhan-ban."""

    actions = {
        "kich-hoat": process_service.kich_hoat,
        "ngung": process_service.ngung,
        "tiep-tuc": process_service.tiep_tuc,
        "nhan-ban": process_service.nhan_ban,
    }
    action = None

    def post(self, request, pk):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        process = get_object_or_404(_quy_trinh_xem_duoc(request.user), pk=pk)
        process_service.yeu_cau_quan_ly(request.user, process.pham_vi, process.don_vi_ap_dung_id)
        result = self.actions[self.action](process, request.user)
        result = _quy_trinh_xem_duoc(request.user).get(pk=result.pk)
        code = status.HTTP_201_CREATED if self.action == "nhan-ban" else status.HTTP_200_OK
        return Response(QuyTrinhSerializer(result).data, status=code)


# ── PIN ký và xác minh OTP ───────────────────────────────────────────────────


class PinTrangThaiView(SigningAPIView):
    def get(self, request):
        credential = SigningPinCredential.objects.filter(nguoi_dung=request.user).first()
        return Response({
            "da_dat_pin": credential is not None,
            "so_lan_sai_ngay": credential.so_lan_sai_ngay if credential else 0,
            "so_lan_con_lai": max(0, pin_service.SO_LAN_SAI_MOI_CHU_KY - credential.so_lan_sai_chu_ky)
            if credential else pin_service.SO_LAN_SAI_MOI_CHU_KY,
            "khoa_den": credential.khoa_den if credential else None,
        })


class PinOtpYeuCauView(SigningAPIView):
    """POST /pin/yeu-cau/: gửi OTP SMS mặc định hoặc email để tạo/khôi phục PIN."""

    def post(self, request):
        data = PinOtpYeuCauSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        challenge = pin_otp_service.yeu_cau_ma(
            request.user, data.validated_data["pin_moi"], data.validated_data["pin_xac_nhan"],
            data.validated_data["kenh"], dia_chi_ip=_ip(request),
        )
        response = Response({
            "challenge_id": challenge.pk,
            "kenh": challenge.kenh,
            "het_han": challenge.het_han,
            "gian_cach_giay": int(pin_otp_service.GIAN_CACH_GUI.total_seconds()),
        }, status=status.HTTP_201_CREATED)
        response["Cache-Control"] = "no-store"
        return response


class PinOtpXacNhanView(SigningAPIView):
    def post(self, request):
        data = PinOtpXacNhanSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        pin_otp_service.xac_nhan_ma(
            request.user, data.validated_data["challenge_id"], data.validated_data["ma"], dia_chi_ip=_ip(request),
        )
        response = Response({"da_dat_pin": True})
        response["Cache-Control"] = "no-store"
        return response


class PinOtpHuyView(SigningAPIView):
    def post(self, request):
        data = PinOtpHuySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        pin_otp_service.huy_yeu_cau(request.user, data.validated_data["challenge_id"], dia_chi_ip=_ip(request))
        return Response({"da_huy": True})

# ── Hồ sơ trình ký (Phase 7, #80; plan mục 3.3, 6.1, 7.2) ────────────────────
# Xem: người tạo, người ký, người thuộc đơn vị phòng ban của hồ sơ, giám sát (view_signing_audit); Văn thư
# (view_all_trinhky) xem thêm hồ sơ đã ký xong; xem
# `trinh_ky_xem_duoc`. Tạo: add_trinhky.
# Gửi, trình lại: send_trinhky + là người tạo. Hủy: người tạo, hoặc cancel_trinhky (bắt buộc lý do).
# Thao tác đổi trạng thái bắt buộc header Idempotency-Key (plan mục 7.5).

MAX_KHOA_CHONG_TRUNG = 200


def _khoa_chong_trung(request):
    khoa = request.headers.get("Idempotency-Key", "").strip()
    if not khoa or len(khoa) > MAX_KHOA_CHONG_TRUNG:
        raise SigningError(code="thieu_khoa_chong_trung",
                           detail=f"Cần header Idempotency-Key (1–{MAX_KHOA_CHONG_TRUNG} ký tự).")
    # Gắn với người gửi để khóa của hai người không trùng nhau
    return f"{request.user.pk}:{khoa}"


def _ho_so_xem_duoc(request, pk):
    return get_object_or_404(trinh_ky_service.trinh_ky_xem_duoc(request.user), pk=pk)


def _ho_so_xem_trao_doi(request, pk):
    """Hồ sơ người dùng xem được cả trao đổi nội bộ; chỉ xem được nội dung văn bản thì trả 403."""
    ho_so = _ho_so_xem_duoc(request, pk)
    if not trinh_ky_service.trao_doi_xem_duoc(request.user).filter(pk=ho_so.pk).exists():
        raise SigningError(code="khong_co_quyen", detail="Trao đổi nội bộ chỉ dành cho đơn vị và người xử lý hồ sơ.",
                           status_code=status.HTTP_403_FORBIDDEN)
    return ho_so


# Bộ lọc trạng thái của danh sách (#275 mục 5): bốn nhóm loại trừ nhau. Hồ sơ nháp, không đồng ý, đã hủy không có
# thẻ riêng, vẫn hiện ở "Tất cả".
NHANH = ("cho_ky", "qua_han", "hoan_thanh", "tra_lai")


def _dieu_kien_nhanh():
    """Điều kiện của từng thẻ lọc nhanh; cần queryset đã gắn `trang_thai_luot_cuoi` (`_gan_luot_cuoi`).
    Đang chờ ký: lượt hiện hành chờ ký, chưa quá hạn. Quá hạn: lượt hiện hành chờ ký, đã qua hạn chót hoặc có cấp
    đang ký đã qua hạn xử lý. Đã ký xong: hoàn tất. Trả lại để sửa: lượt hiện hành đang trả sửa."""
    tt, luot = enums.TrangThaiYeuCau, enums.TrangThaiLuotTrinh
    bay_gio = timezone.now()
    qua_han_cap = Exists(SigningRequestStep.objects.filter(
        luot_trinh__trinh_ky=OuterRef("pk"), trang_thai=enums.TrangThaiCapKy.DANG_KY, han_xu_ly__lt=bay_gio))
    dang_cho = Q(trang_thai=tt.CHO_KY, trang_thai_luot_cuoi=luot.CHO_KY)
    qua_han = Q(han_chot__lt=bay_gio) | qua_han_cap
    return {
        "cho_ky": dang_cho & ~qua_han,
        "qua_han": dang_cho & qua_han,
        "hoan_thanh": Q(trang_thai=tt.HOAN_THANH),
        "tra_lai": Q(trang_thai=tt.CHO_KY, trang_thai_luot_cuoi=luot.YEU_CAU_SUA),
    }


def _gan_luot_cuoi(queryset):
    luot_cuoi = SigningAttempt.objects.filter(trinh_ky=OuterRef("pk")).order_by("-so_luot").values("trang_thai")[:1]
    return queryset.annotate(trang_thai_luot_cuoi=Subquery(luot_cuoi))


def _ho_so_theo_hop(request):
    hop = request.query_params.get("hop", "tat_ca")
    if hop == "can_toi_ky":
        return trinh_ky_service.dang_cho_toi_ky(request.user)
    if hop == "toi_gui":
        return SigningRequest.objects.filter(create_by=request.user)
    if hop == "tat_ca":
        return trinh_ky_service.trinh_ky_xem_duoc(request.user)
    raise SigningError(code="tham_so_khong_hop_le", detail="hop phải là can_toi_ky, toi_gui hoặc tat_ca.",
                       fields={"hop": ["Giá trị không hợp lệ."]})


def _doc_khoang_ngay(tham_so):
    """Đọc khoảng ngày lọc `tu_ngay`/`den_ngay` (YYYY-MM-DD); sai định dạng hoặc `tu_ngay` > `den_ngay` thì trả 400."""
    khoang = {}
    for ten in ("tu_ngay", "den_ngay"):
        if tham_so.get(ten):
            try:
                khoang[ten] = parse_date(tham_so[ten])
            except ValueError:  # đúng dạng nhưng không có trong lịch (tháng 13, 30/02)
                khoang[ten] = None
            if khoang[ten] is None:
                raise SigningError(code="tham_so_khong_hop_le", detail=f"{ten} phải có dạng YYYY-MM-DD.",
                                   fields={ten: ["Ngày không hợp lệ."]})
    if khoang.get("tu_ngay") and khoang.get("den_ngay") and khoang["tu_ngay"] > khoang["den_ngay"]:
        raise SigningError(code="tham_so_khong_hop_le", detail="Từ ngày không được lớn hơn Đến ngày.",
                           fields={"tu_ngay": ["Từ ngày không được lớn hơn Đến ngày."]})
    return khoang


def _doc_tep_hoan_tat_cho(request, ho_so, luot):
    """Tệp hoàn tất theo người xem: người không được xem trao đổi nội bộ (đơn vị nhận chuyển đến) nhận bản không ghi chú
    khi ký."""
    if trinh_ky_service.trao_doi_xem_duoc(request.user).filter(pk=ho_so.pk).exists():
        return tep_hoan_tat_service.doc_tep_hoan_tat(luot)
    return tep_hoan_tat_service.tep_khong_ghi_chu(luot)[0]


def _du_lieu_chi_tiet_trinh_ky(ho_so, request):
    return TrinhKyChiTietSerializer(ho_so, context={"request": request}).data


def tu_khoa_tim_kiem(gia_tri):
    """Từ khóa tìm kiếm: bỏ ký tự NUL (PostgreSQL không nhận trong văn bản), cắt khoảng trắng, tối đa 100 ký tự."""
    return (gia_tri or "").replace("\x00", "").strip()[:100]


BIGINT_TOI_DA = 9223372036854775807
BIGINT_SO_CHU_SO = len(str(BIGINT_TOI_DA))


def _doc_so_nguyen(gia_tri, ten):
    """Đọc tham số truy vấn là số nguyên dương: chỉ nhận chữ số ASCII 0-9 (`str.isdigit()` còn nhận chữ số Unicode mà
    `int()` hoặc cột bigint xử lý sai) và không vượt giới hạn bigint; sai thì trả 400 `tham_so_khong_hop_le`."""
    if not (gia_tri.isascii() and gia_tri.isdigit()):
        raise SigningError(code="tham_so_khong_hop_le", detail=f"{ten} phải là số.",
                           fields={ten: ["Giá trị không hợp lệ."]})
    so = int(gia_tri) if len(gia_tri) <= BIGINT_SO_CHU_SO else BIGINT_TOI_DA + 1  # tránh giới hạn 4300 chữ số của int()
    if so > BIGINT_TOI_DA:
        raise SigningError(code="tham_so_khong_hop_le", detail=f"{ten} vượt giới hạn.",
                           fields={ten: ["Giá trị vượt giới hạn cho phép."]})
    return so


def _loc_ho_so(queryset, tham_so):
    """Lọc trạng thái, quy trình/đơn vị áp dụng (ID), từ khóa và ngày tạo. Từ khóa tìm trong văn bản, quy trình,
    ghi chú, mã hồ sơ, đơn vị phòng ban (chính và phối hợp), người trình, người ký và tên tệp tham khảo."""
    if tham_so.get("trang_thai"):
        queryset = queryset.filter(trang_thai=tham_so["trang_thai"].replace("\x00", ""))
    if tham_so.get("nhanh"):
        if tham_so["nhanh"] not in NHANH:
            raise SigningError(code="tham_so_khong_hop_le", detail=f"nhanh phải là một trong {', '.join(NHANH)}.",
                               fields={"nhanh": ["Giá trị không hợp lệ."]})
        queryset = _gan_luot_cuoi(SigningRequest.objects.filter(pk__in=queryset.values("pk"))).filter(
            _dieu_kien_nhanh()[tham_so["nhanh"]])
    if tham_so.get("quy_trinh"):
        queryset = queryset.filter(quy_trinh_id=_doc_so_nguyen(tham_so["quy_trinh"], "quy_trinh"))
    if tham_so.get("don_vi_ap_dung"):
        don_vi_id = _doc_so_nguyen(tham_so["don_vi_ap_dung"], "don_vi_ap_dung")
        queryset = queryset.filter(quy_trinh__don_vi_ap_dung_id=don_vi_id)
    if tham_so.get("don_vi"):
        queryset = queryset.filter(don_vi_id=_doc_so_nguyen(tham_so["don_vi"], "don_vi"))
    tu_khoa = tu_khoa_tim_kiem(tham_so.get("q"))
    if tu_khoa:
        cot = ("quy_trinh__ten_quy_trinh", "quy_trinh__ma_quy_trinh", "ghi_chu", "so_hieu_van_ban", "trich_yeu_van_ban",
               "don_vi__ten", "create_by__ho_ten")
        dieu_kien = Q(van_ban_id__in=id_van_ban_khop(tu_khoa)) | tim_kiem.khop_khong_dau(tu_khoa, *cot)
        dieu_kien |= Q(pk__in=tim_kiem.loc_khong_dau(
            SigningRequestStepSigner.objects.all(), tu_khoa, "ten_nguoi_ky").values("buoc_ky__luot_trinh__trinh_ky"))
        dieu_kien |= Q(pk__in=tim_kiem.loc_khong_dau(
            SigningCoordinatingUnit.objects.all(), tu_khoa, "don_vi__ten").values("trinh_ky"))
        dieu_kien |= Q(pk__in=tim_kiem.loc_khong_dau(
            SigningReferenceFile.objects.all(), tu_khoa, "ten_tep").values("trinh_ky"))
        ma_ho_so = tu_khoa.lstrip("#")
        if (ma_ho_so.isascii() and ma_ho_so.isdigit() and len(ma_ho_so) <= BIGINT_SO_CHU_SO
                and int(ma_ho_so) <= BIGINT_TOI_DA):
            # Tìm theo số hiển thị: phiên bản chuyển đơn vị mang số của hồ sơ gốc
            dieu_kien |= Q(chuoi_goc_id=int(ma_ho_so)) | Q(pk=int(ma_ho_so), chuoi_goc__isnull=True)
        queryset = tim_kiem.chu_thich(queryset, *cot).filter(dieu_kien)
    khoang = _doc_khoang_ngay(tham_so)
    if khoang.get("tu_ngay"):
        queryset = queryset.filter(created_at__date__gte=khoang["tu_ngay"])
    if khoang.get("den_ngay"):
        queryset = queryset.filter(created_at__date__lte=khoang["den_ngay"])
    return queryset


class TrangHoSo(PageNumberPagination):
    """Phân trang danh sách hồ sơ theo cách các module khác đang dùng: `page`, `page_size` (mặc định 10, tối đa 100);
    trả {count, next, previous, results}."""

    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 100


class TrinhKyListCreateView(SigningAPIView):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        queryset = _loc_ho_so(_ho_so_theo_hop(request), request.query_params)
        queryset = (
            queryset.select_related("quy_trinh", "create_by", "don_vi")
            .prefetch_related(TIEN_TRINH_NAP_TRUOC, *DON_VI_NAP_TRUOC)
            .order_by("-created_at", "-pk")
        )
        trang = TrangHoSo()
        ho_so = trang.paginate_queryset(queryset, request, view=self)
        xem_trao_doi = set(trinh_ky_service.trao_doi_xem_duoc(request.user).filter(
            pk__in=[h.pk for h in ho_so]).values_list("pk", flat=True)) if ho_so else set()
        dem_map = dict(
            SigningComment.objects.filter(trinh_ky_id__in=xem_trao_doi)
            .values("trinh_ky_id")
            .annotate(c=Count("id"))
            .values_list("trinh_ky_id", "c")
        ) if ho_so else {}
        return trang.get_paginated_response(
            TrinhKySerializer(ho_so, many=True, context={"so_binh_luan_map": dem_map, "ids_xem_trao_doi": xem_trao_doi}).data
        )

    def post(self, request):
        yeu_cau_quyen(request.user, TAO_TRINH_KY)
        data = TrinhKyTaoSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ds_tham_khao = request.FILES.getlist("tai_lieu_tham_khao") if hasattr(request.FILES, "getlist") else []
        ho_so = trinh_ky_service.tao_nhap(
            request.user,
            dia_chi_ip=_ip(request),
            tai_lieu_tham_khao=ds_tham_khao,
            **data.validated_data,
        )
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request), status=status.HTTP_201_CREATED)


class TrinhKyDetailView(SigningAPIView):
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request, pk):
        return Response(_du_lieu_chi_tiet_trinh_ky(_ho_so_xem_duoc(request, pk), request))

    def patch(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = TrinhKySuaSerializer(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        ho_so = trinh_ky_service.cap_nhat_nhap(ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data)
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request))


class TrinhKyLienKetVanBanDiView(SigningAPIView):
    """Liên kết hồ sơ hoàn tất với bản ghi văn bản đi đã đăng ký."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = LienKetVanBanDiSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ho_so = trinh_ky_service.lien_ket_van_ban_di(
            ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data,
        )
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request))


class TrinhKyChuyenVanBanDiDuThaoView(SigningAPIView):
    """POST /trinh-ky/<pk>/chuyen-van-ban-di-du-thao/: tạo văn bản đi dự thảo từ hồ sơ đã ký xong."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = ChuyenVanBanDiDuThaoSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ho_so = trinh_ky_service.chuyen_van_ban_di_du_thao(
            ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data,
        )
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request), status=status.HTTP_201_CREATED)


class ChuyenDonViView(SigningAPIView):
    """
    /trinh-ky/<pk>/chuyen-don-vi/ (#901). POST {don_vi_nhan, ghi_chu}: chuyển hồ sơ đã ký xong sang đơn vị phòng ban khác.
    DELETE: thu hồi lượt chuyển khi đơn vị nhận chưa tiếp nhận.
    """

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = ChuyenDonViSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ho_so = chuyen_don_vi_service.chuyen(ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data)
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request), status=status.HTTP_201_CREATED)

    def delete(self, request, pk):
        ho_so = chuyen_don_vi_service.thu_hoi(_ho_so_xem_duoc(request, pk), request.user, dia_chi_ip=_ip(request))
        return Response(_du_lieu_chi_tiet_trinh_ky(ho_so, request))


class TiepNhanChuyenDonViView(SigningAPIView):
    """POST /trinh-ky/<pk>/tiep-nhan/ {quy_trinh}: đơn vị nhận tạo hồ sơ nháp phiên bản kế tiếp; trả hồ sơ mới."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = TiepNhanChuyenDonViSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        moi = chuyen_don_vi_service.tiep_nhan(ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data)
        return Response(_du_lieu_chi_tiet_trinh_ky(moi, request), status=status.HTTP_201_CREATED)


class TraLaiChuyenDonViView(SigningAPIView):
    """POST /trinh-ky/<pk>/tra-lai-chuyen/ {ly_do}: đơn vị nhận trả hồ sơ về đơn vị chuyển. Không trả dữ liệu hồ sơ vì
    đơn vị nhận hết quyền xem."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = TraLaiChuyenDonViSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        chuyen_don_vi_service.tra_lai(ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data)
        return Response(status=status.HTTP_204_NO_CONTENT)


class BinhLuanHoSoView(SigningAPIView):
    """GET/POST /trinh-ky/<pk>/binh-luan/: chat trao đổi trong hồ sơ (chung cho chi tiết và danh sách)."""

    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request, pk):
        ho_so = _ho_so_xem_trao_doi(request, pk)
        User = get_user_model()
        lien_quan = [f"nguoi_gui__{f}" for f in ("chuc_vu",) if any(x.name == f for x in User._meta.get_fields())]
        ds = (SigningComment.objects.filter(trinh_ky=ho_so).select_related("nguoi_gui", *lien_quan)
              .prefetch_related("tep_dinh_kem_set").order_by("created_at", "id"))
        return Response(BinhLuanHoSoSerializer(ds, many=True).data)

    def post(self, request, pk):
        ho_so = _ho_so_xem_trao_doi(request, pk)
        data = BinhLuanInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        bl = binh_luan_service.gui_binh_luan(
            ho_so, request.user, danh_sach_tep=request.FILES.getlist("tep"), **data.validated_data,
        )
        return Response(BinhLuanHoSoSerializer(bl).data, status=status.HTTP_201_CREATED)


def _tra_tep_dinh_kem(ban_ghi):
    """Trả tệp đã lưu của một bản ghi đính kèm (`ten_tep`, `vi_tri_luu_tep`) dưới dạng tải xuống."""
    try:
        data = get_storage().read_bytes(ban_ghi.vi_tri_luu_tep)
    except StorageError as exc:
        raise SigningError(
            code="khong_doc_duoc_tep",
            detail=str(exc),
            status_code=status.HTTP_404_NOT_FOUND,
        )
    # Luôn ép application/octet-stream khi tải xuống đính kèm để chặn trình duyệt thực thi nội dung nguy hiểm (XSS).
    response = HttpResponse(data, content_type="application/octet-stream")
    response["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(ban_ghi.ten_tep)}"
    response["Cache-Control"] = "private, no-cache"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class TepBinhLuanView(SigningAPIView):
    """GET /trinh-ky/<pk>/binh-luan/tep/<tep_id>/: tải tệp đính kèm trong trao đổi (người xem được trao đổi)."""

    def get(self, request, pk, tep_id):
        ho_so = _ho_so_xem_trao_doi(request, pk)
        return _tra_tep_dinh_kem(get_object_or_404(SigningCommentFile, binh_luan__trinh_ky=ho_so, pk=tep_id))


class TaiLieuThamKhaoListCreateView(SigningAPIView):
    """GET/POST /trinh-ky/<pk>/tham-khao/: danh sách hoặc tải lên tài liệu tham khảo/liên quan của hồ sơ."""

    parser_classes = [MultiPartParser, FormParser]

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        ds = SigningReferenceFile.objects.filter(trinh_ky=ho_so).select_related("nguoi_tai_len").order_by("created_at", "id")
        return Response(TaiLieuThamKhaoSerializer(ds, many=True).data)

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        ds_tep = request.FILES.getlist("tai_lieu_tham_khao") if hasattr(request.FILES, "getlist") else []
        if not ds_tep and "tep" in request.FILES:
            ds_tep = request.FILES.getlist("tep")
        da_luu = trinh_ky_service.them_tai_lieu_tham_khao(ho_so, request.user, ds_tep)
        return Response(TaiLieuThamKhaoSerializer(da_luu, many=True).data, status=status.HTTP_201_CREATED)


class TaiLieuThamKhaoDetailView(SigningAPIView):
    """GET/DELETE /trinh-ky/<pk>/tham-khao/<tep_id>/: tải xuống hoặc xóa tài liệu tham khảo."""

    def get(self, request, pk, tep_id):
        ho_so = _ho_so_xem_duoc(request, pk)
        return _tra_tep_dinh_kem(get_object_or_404(SigningReferenceFile, trinh_ky=ho_so, pk=tep_id))

    def delete(self, request, pk, tep_id):
        ho_so = _ho_so_xem_duoc(request, pk)
        trinh_ky_service.xoa_tai_lieu_tham_khao(ho_so, request.user, tep_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TrinhKyActionView(SigningAPIView):
    """POST /trinh-ky/<pk>/<action>/ với action = gui | huy | trinh-lai."""

    action = None

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        khoa = _khoa_chong_trung(request)
        ip = _ip(request)
        if self.action == "gui":
            yeu_cau_quyen(request.user, GUI_TRINH_KY)
            data = GuiTrinhKySerializer(data=request.data)
            data.is_valid(raise_exception=True)
            ket_qua = trinh_ky_service.gui(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip,
                                           chon_nguoi_ky=data.validated_data["chon_nguoi_ky"],
                                           vi_tri_ky=data.validated_data["vi_tri_ky"],
                                           noi_dung_sua=data.validated_data["noi_dung_sua"])
            code = status.HTTP_200_OK
        elif self.action == "huy":
            data = HuyTrinhKySerializer(data=request.data)
            data.is_valid(raise_exception=True)
            ket_qua = trinh_ky_service.huy(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip,
                                           ly_do=data.validated_data["ly_do"])
            code = status.HTTP_200_OK
        else:  # trinh-lai
            yeu_cau_quyen(request.user, GUI_TRINH_KY)
            data = TrinhLaiSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            ket_qua = trinh_ky_service.trinh_lai(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip,
                                                 han_chot=data.validated_data.get("han_chot"))
            code = status.HTTP_201_CREATED
        return Response(_du_lieu_chi_tiet_trinh_ky(ket_qua, request), status=code)


class ThayNguoiKyView(SigningAPIView):
    """
    POST /trinh-ky/<pk>/thay-nguoi-ky/ {nguoi_ky_id, nguoi_ky_moi_id, ly_do}: người tạo hoặc quản trị viên thay người
    ký đang chờ ở cấp đang ký (vắng mặt, quá hạn, bị khóa quyền ký; #499). Chữ ký đã có giữ nguyên.
    GET /trinh-ky/<pk>/thay-nguoi-ky/?nguoi_ky_id=&q=: tài khoản có thể thay người ký đó (tối đa 30).
    """

    @staticmethod
    def _ho_so(request, pk):
        if to_chuc.la_quan_tri(request.user):
            return get_object_or_404(SigningRequest, pk=pk)
        return _ho_so_xem_duoc(request, pk)

    def get(self, request, pk):
        ho_so = self._ho_so(request, pk)
        nguoi_ky_id = _doc_so_nguyen(request.query_params.get("nguoi_ky_id", "").strip(), "nguoi_ky_id")
        return Response(thay_nguoi_ky_service.ung_vien_thay(
            ho_so, request.user, nguoi_ky_id, tu_khoa_tim_kiem(request.query_params.get("q"))))

    def post(self, request, pk):
        ho_so = self._ho_so(request, pk)
        data = ThayNguoiKySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ket_qua = thay_nguoi_ky_service.thay_nguoi_ky(ho_so, request.user, dia_chi_ip=_ip(request),
                                                      **data.validated_data)
        return Response(_du_lieu_chi_tiet_trinh_ky(ket_qua, request))


class TrinhKyTepView(SigningAPIView):
    """
    GET /trinh-ky/<pk>/tep/: tệp của lượt trình hiện hành (hoặc dự thảo khi còn nháp), kiểm quyền xem.
    `?luot=<id>`: tệp của một lượt trình cụ thể của hồ sơ (trang tài liệu: mọi phiên bản đã trình).
    """

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        if request.query_params.get("da_ky") == "1":
            return TrinhKyTepDaKyView().get(request, pk)
        luot_id = request.query_params.get("luot")
        if luot_id:
            luot = get_object_or_404(ho_so.luot_trinh_set, pk=_doc_so_nguyen(luot_id, "luot"))
            vi_tri = luot.vi_tri_luu_tep
            ten_tep = f"trinh-ky-{ho_so.ma_tep}-luot-{luot.so_luot}.pdf"
        else:
            luot = trinh_ky_service.luot_hien_hanh(ho_so)
            if luot and ho_so.trang_thai == enums.TrangThaiYeuCau.HOAN_THANH:
                if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG:
                    if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.DANG_XU_LY:
                        luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
                        luot.save(update_fields=["trang_thai_tep_hoan_tat", "update_at"])
                    tep_hoan_tat_service.tao_tep_hoan_tat(luot.pk, request.user.pk)
                    luot.refresh_from_db()
                if luot.trang_thai_tep_hoan_tat == enums.TrangThaiTepHoanTat.THANH_CONG and luot.vi_tri_tep_hoan_tat:
                    vi_tri = luot.vi_tri_tep_hoan_tat
                    ten_tep = f"trinh-ky-{ho_so.ma_tep}-da-ky.pdf"
                else:
                    vi_tri = luot.vi_tri_luu_tep
                    ten_tep = f"trinh-ky-{ho_so.ma_tep}.pdf"
            else:
                vi_tri = luot.vi_tri_luu_tep if luot else ho_so.vi_tri_luu_tep
                ten_tep = f"trinh-ky-{ho_so.ma_tep}-luot-{luot.so_luot}.pdf" if luot else f"trinh-ky-{ho_so.ma_tep}.pdf"
        try:
            if luot and vi_tri == luot.vi_tri_tep_hoan_tat:
                data = _doc_tep_hoan_tat_cho(request, ho_so, luot)
            else:
                data = get_storage().read_bytes(vi_tri)
        except StorageError:
            raise SigningError(code="khong_doc_duoc_tep", detail="Không đọc được tệp của hồ sơ.",
                               status_code=status.HTTP_404_NOT_FOUND)
        response = HttpResponse(data, content_type="application/pdf")
        response["Content-Disposition"] = f'inline; filename="{ten_tep}"'
        response["Cache-Control"] = "no-store"
        return response


# ── Hành động người ký (Phase 8, #80; plan mục 6.2) ─────────────────────────
# Người ký của cấp đang mở (sign_trinhky); bắt buộc Idempotency-Key.


class YeuCauOtpKyView(SigningAPIView):
    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        yeu_cau_quyen(request.user, KY_TRINH_KY)
        data = YeuCauOtpKySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        challenge_id = hanh_dong_service.yeu_cau_otp(ho_so, request.user, dia_chi_ip=_ip(request), **data.validated_data)
        return Response({"challenge_id": str(challenge_id)}, headers={"Cache-Control": "no-store"})


class HanhDongKyView(SigningAPIView):
    """POST /trinh-ky/<pk>/<action>/ với action = ky | tu-choi | thu-hoi."""

    action = None

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        yeu_cau_quyen(request.user, KY_TRINH_KY)
        khoa = _khoa_chong_trung(request)
        ip = _ip(request)
        if self.action == "ky":
            data = KySerializer(data=request.data)
            data.is_valid(raise_exception=True)
            ket_qua = hanh_dong_service.ky(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip,
                                           **data.validated_data)
        elif self.action == "tu-choi":
            data = TuChoiSerializer(data=request.data)
            data.is_valid(raise_exception=True)
            ket_qua = hanh_dong_service.tu_choi(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip,
                                                ly_do_tu_choi=data.validated_data["ly_do_tu_choi"])
        else:  # thu-hoi
            ket_qua = hanh_dong_service.thu_hoi(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=ip)
        response = Response(_du_lieu_chi_tiet_trinh_ky(ket_qua, request))
        if self.action == "ky":
            response["Cache-Control"] = "no-store"
        return response


# ── Trả lại để sửa (lõi Phase 9, #80; plan mục 3.3 "Nhánh 2") ───────────────


class YeuCauSuaView(SigningAPIView):
    """POST /trinh-ky/<pk>/yeu-cau-sua/: người ký đang được mở trả lại để sửa (sign_trinhky)."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        yeu_cau_quyen(request.user, KY_TRINH_KY)
        khoa = _khoa_chong_trung(request)
        data = YeuCauSuaSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ket_qua = yeu_cau_sua_service.yeu_cau_sua(ho_so, request.user, khoa_chong_trung=khoa, dia_chi_ip=_ip(request),
                                                  **data.validated_data)
        return Response(_du_lieu_chi_tiet_trinh_ky(ket_qua, request))


class TraoDoiView(SigningAPIView):
    """
    GET /trinh-ky/<pk>/trao-doi/: thread yêu cầu sửa gần nhất của lượt hiện hành và tin nhắn.
    POST: gửi tin nhắn vào thread đang mở. Người tạo hồ sơ và người yêu cầu sửa trao đổi;
    kiểm toán (view_signing_audit) chỉ đọc.
    """

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        luot = trinh_ky_service.luot_hien_hanh(ho_so)
        thread = luot.yeu_cau_sua_set.order_by("-id").first() if luot else None
        if thread is None:
            return Response({"thread": None, "tin_nhan": []})
        if not (yeu_cau_sua_service.duoc_trao_doi(thread, request.user) or co_quyen(request.user, XEM_NHAT_KY)):
            raise SigningError(code="khong_co_quyen", detail="Chỉ người tạo hồ sơ và người yêu cầu sửa xem trao đổi.",
                               status_code=status.HTTP_403_FORBIDDEN)
        tin_nhan = thread.tin_nhan_set.select_related("nguoi_viet").order_by("id")
        return Response({"thread": YeuCauSuaThreadSerializer(thread).data,
                         "tin_nhan": TinNhanSerializer(tin_nhan, many=True).data})

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        data = TinNhanInputSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        tin = yeu_cau_sua_service.gui_tin_nhan(ho_so, request.user, noi_dung=data.validated_data["noi_dung"])
        return Response(TinNhanSerializer(tin).data, status=status.HTTP_201_CREATED)


class GiaiQuyetView(SigningAPIView):
    """POST /trinh-ky/<pk>/giai-quyet/ (multipart `tep`, `noi_dung_sua`): người tạo tải bản sửa, tạo lượt trình mới."""

    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        yeu_cau_quyen(request.user, GUI_TRINH_KY)
        khoa = _khoa_chong_trung(request)
        data = GiaiQuyetSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ket_qua = yeu_cau_sua_service.giai_quyet(ho_so, request.user, tep=data.validated_data["tep"],
                                                 noi_dung_sua=data.validated_data["noi_dung_sua"],
                                                 vi_tri_ky=data.validated_data["vi_tri_ky"],
                                                 khoa_chong_trung=khoa, dia_chi_ip=_ip(request))
        return Response(_du_lieu_chi_tiet_trinh_ky(ket_qua, request))


# ── Bằng chứng tổng hợp và tệp hoàn tất (lõi Phase 10, #80 mục D) ──────────
# Người xem được hồ sơ (người tạo, người ký, kiểm toán) xem bằng chứng và tải tệp hoàn tất.


class BangChungView(SigningAPIView):
    """GET /trinh-ky/<pk>/bang-chung/: bằng chứng đã chốt của lượt hiện hành và kết quả xác minh lại."""

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        manifest = bang_chung_service.bang_chung_cua(trinh_ky_service.luot_hien_hanh(ho_so))
        if manifest is None:
            raise ConflictError(code="chua_co_bang_chung", detail="Hồ sơ chưa hoàn tất duyệt, chưa có bằng chứng.")
        noi_dung = manifest.noi_dung_chuan_hoa
        if not trinh_ky_service.trao_doi_xem_duoc(request.user).filter(pk=ho_so.pk).exists():
            noi_dung = bang_chung_service.bo_ghi_chu_ky(noi_dung)
        return Response({
            "luot_trinh": manifest.luot_trinh_id, "phien_ban_bang_chung": manifest.phien_ban_bang_chung,
            "ma_bam_bang_chung": manifest.ma_bam_bang_chung, "thoi_diem_chot": manifest.thoi_diem_chot,
            "noi_dung_chuan_hoa": noi_dung, "xac_minh": bang_chung_service.xac_minh(manifest),
        })


class TepHoanTatView(SigningAPIView):
    """GET /trinh-ky/<pk>/tep-hoan-tat/: tệp PDF hoàn tất (bản duyệt nội bộ, chưa phát hành), kiểm mã băm."""

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        luot = trinh_ky_service.luot_hien_hanh(ho_so)
        if luot and ho_so.trang_thai == enums.TrangThaiYeuCau.HOAN_THANH:
            if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG:
                if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.DANG_XU_LY:
                    luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
                    luot.save(update_fields=["trang_thai_tep_hoan_tat", "update_at"])
                tep_hoan_tat_service.tao_tep_hoan_tat(luot.pk, request.user.pk)
                luot.refresh_from_db()
        data = _doc_tep_hoan_tat_cho(request, ho_so, luot)
        response = HttpResponse(data, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="trinh-ky-{ho_so.ma_tep}-ban-duyet-noi-bo.pdf"'
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class TrinhKyTepDaKyView(SigningAPIView):
    """
    GET /trinh-ky/<pk>/tep-da-ky/: tệp PDF chứa chữ ký lũy kế tính đến giai đoạn hiện tại.
    - Đã HOAN_THANH: trả về tệp hoàn tất (có trang phê duyệt cuối).
    - Đang ký (CHO_DUYET) và có chữ ký: trả về tệp dán các chữ ký hiện có, các cấp chưa ký để trống.
    - Chưa có chữ ký nào: trả về tệp gốc.
    """

    def get(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        luot = trinh_ky_service.luot_hien_hanh(ho_so)
        if luot and ho_so.trang_thai == enums.TrangThaiYeuCau.HOAN_THANH:
            if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.THANH_CONG:
                if luot.trang_thai_tep_hoan_tat != enums.TrangThaiTepHoanTat.DANG_XU_LY:
                    luot.trang_thai_tep_hoan_tat = enums.TrangThaiTepHoanTat.DANG_XU_LY
                    luot.save(update_fields=["trang_thai_tep_hoan_tat", "update_at"])
                tep_hoan_tat_service.tao_tep_hoan_tat(luot.pk, request.user.pk)
                luot.refresh_from_db()
            data = _doc_tep_hoan_tat_cho(request, ho_so, luot)
            ten_tep = f"trinh-ky-{ho_so.ma_tep}-ban-duyet-noi-bo.pdf"
        elif luot and SigningSignature.objects.filter(luot_trinh=luot).exists():
            data = tep_hoan_tat_service.sinh_tep_da_ky_tien_trinh(luot)
            ten_tep = f"trinh-ky-{ho_so.ma_tep}-da-ky.pdf"
        else:
            vi_tri = luot.vi_tri_luu_tep if luot else ho_so.vi_tri_luu_tep
            try:
                data = get_storage().read_bytes(vi_tri)
            except StorageError:
                raise SigningError(code="khong_doc_duoc_tep", detail="Không đọc được tệp của hồ sơ.",
                                   status_code=status.HTTP_404_NOT_FOUND)
            ten_tep = f"trinh-ky-{ho_so.ma_tep}.pdf"
        response = HttpResponse(data, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{ten_tep}"'
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response



class TaoLaiTepHoanTatView(SigningAPIView):
    """POST /trinh-ky/<pk>/tao-lai-tep-hoan-tat/: thử lại khi tạo tệp lỗi; người tạo hồ sơ hoặc kiểm toán."""

    def post(self, request, pk):
        ho_so = _ho_so_xem_duoc(request, pk)
        tep_hoan_tat_service.tao_lai_tep_hoan_tat(ho_so, request.user)
        return Response(_du_lieu_chi_tiet_trinh_ky(SigningRequest.objects.get(pk=ho_so.pk), request))


class AnhChuKyView(SigningAPIView):
    """GET /trinh-ky/<pk>/anh-chu-ky/<chu_ky_id>/: ảnh snapshot lúc ký để UI vẽ lớp phủ (#80 mục D)."""

    def get(self, request, pk, chu_ky_id):
        ho_so = _ho_so_xem_duoc(request, pk)
        chu_ky = get_object_or_404(SigningSignature, pk=chu_ky_id, luot_trinh__trinh_ky=ho_so)
        if not chu_ky.vi_tri_anh_chu_ky:
            raise SigningError(code="khong_co_anh_chu_ky", detail="Chữ ký không có ảnh snapshot.",
                               status_code=status.HTTP_404_NOT_FOUND)
        try:
            data = get_storage().read_bytes(chu_ky.vi_tri_anh_chu_ky)
        except StorageError:
            raise SigningError(code="khong_doc_duoc_tep", detail="Không đọc được ảnh chữ ký.",
                               status_code=status.HTTP_404_NOT_FOUND)
        if crypto.sha256_hex(data) != chu_ky.ma_bam_anh_chu_ky:
            raise ConflictError(code="anh_chu_ky_bi_thay_doi", detail="Ảnh chữ ký không khớp mã băm đã lưu.")
        response = HttpResponse(data, content_type="image/png")
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class ThongKeHoSoView(SigningAPIView):
    """
    GET /trinh-ky/thong-ke/?hop=: số hồ sơ theo từng thẻ lọc nhanh của hộp. Nhận cùng các bộ lọc khác của danh sách
    (`q`, `quy_trinh`, `don_vi_ap_dung`, `tu_ngay`, `den_ngay`) để số trên thẻ khớp với danh sách đang xem; `nhanh`
    không áp dụng vì mỗi thẻ chính là một giá trị của `nhanh`.
    """

    def get(self, request):
        loc = {k: v for k, v in request.query_params.items() if k not in ("nhanh", "trang_thai")}
        # Hộp có thể là queryset distinct qua nhiều bảng: lấy tập id trước rồi đếm trên bảng hồ sơ
        queryset = _gan_luot_cuoi(SigningRequest.objects.filter(
            pk__in=_loc_ho_so(_ho_so_theo_hop(request), loc).values("pk")))
        dem = {"tat_ca": queryset.count(), **{k: queryset.filter(v).count() for k, v in _dieu_kien_nhanh().items()}}
        return Response(dem)


class DonViApDungHoSoView(SigningAPIView):
    """GET /trinh-ky/don-vi-ap-dung/?hop=: đơn vị áp dụng có trong các hồ sơ của hộp hiện tại."""

    def get(self, request):
        ho_so = _ho_so_theo_hop(request)
        cac_don_vi = SigningProcess.objects.filter(
            pk__in=ho_so.values("quy_trinh_id"), don_vi_ap_dung__isnull=False,
        ).values(
            "don_vi_ap_dung_id", "don_vi_ap_dung__ten", "don_vi_ap_dung__khoi__ten",
        ).distinct().order_by("don_vi_ap_dung__khoi__ten", "don_vi_ap_dung__ten", "don_vi_ap_dung_id")
        return Response([{
            "id": dv["don_vi_ap_dung_id"],
            "ten": dv["don_vi_ap_dung__ten"],
            "ten_khoi": dv["don_vi_ap_dung__khoi__ten"],
        } for dv in cac_don_vi])


class TaiLieuView(SigningAPIView):
    """
    GET /tai-lieu/: trang tài liệu — mọi tệp của các hồ sơ người dùng được xem: bản dự thảo (hồ sơ chưa gửi), tệp của
    từng lượt trình, tệp hoàn tất. Lọc `q` (như danh sách hồ sơ), `loai` (DU_THAO | LUOT | HOAN_TAT), `tu_ngay`,
    `den_ngay`; mới nhất trước. Phân trang như danh sách hồ sơ (`page`, `page_size`; trả {count, next, previous,
    results}). Tải tệp qua `tep/`, `tep/?luot=`, `tep-hoan-tat/` (kiểm quyền từng hồ sơ).
    """

    LOAI = ("DU_THAO", "LUOT", "HOAN_TAT")

    def get(self, request):
        ts = request.query_params
        loai = ts.get("loai", "")
        if loai and loai not in self.LOAI:
            raise SigningError(code="tham_so_khong_hop_le", detail="loai phải là DU_THAO, LUOT hoặc HOAN_TAT.",
                               fields={"loai": ["Giá trị không hợp lệ."]})
        khoang = _doc_khoang_ngay(ts)
        xem_duoc = _loc_ho_so(trinh_ky_service.trinh_ky_xem_duoc(request.user), {"q": ts.get("q", "")})
        ho_so = list(SigningRequest.objects.filter(pk__in=xem_duoc.values("pk")).select_related("quy_trinh")
                     .prefetch_related("luot_trinh_set").order_by("-created_at")[:500])
        mo_ta = mo_ta_nhieu_ho_so(ho_so)
        tep = []
        for h in ho_so:
            chung = {"trinh_ky": h.pk, "so_ho_so": h.so_ho_so, "so_ban_chuyen": h.so_ban_chuyen, "trang_thai_ho_so": h.trang_thai, "ten_quy_trinh": h.quy_trinh.ten_quy_trinh,
                     "van_ban": mo_ta.get(h.pk, {})}
            cac_luot = sorted(h.luot_trinh_set.all(), key=lambda x: x.so_luot)
            if not cac_luot and h.vi_tri_luu_tep:
                tep.append({**chung, "loai": "DU_THAO", "luot": None, "so_luot": None, "phien_ban": h.phien_ban_van_ban,
                            "ma_bam": h.ma_bam_tai_lieu, "thoi_diem": h.created_at,
                            "ten_tep": f"trinh-ky-{h.ma_tep}-du-thao.pdf"})
            for luot in cac_luot:
                tep.append({**chung, "loai": "LUOT", "luot": luot.pk, "so_luot": luot.so_luot,
                            "phien_ban": luot.phien_ban_van_ban, "ma_bam": luot.ma_bam_tai_lieu,
                            "thoi_diem": luot.thoi_diem_gui or luot.created_at,
                            "ten_tep": f"trinh-ky-{h.ma_tep}-luot-{luot.so_luot}.pdf"})
                if luot.trang_thai_tep_hoan_tat == enums.TrangThaiTepHoanTat.THANH_CONG and luot.vi_tri_tep_hoan_tat:
                    tep.append({**chung, "loai": "HOAN_TAT", "luot": luot.pk, "so_luot": luot.so_luot,
                                "phien_ban": luot.phien_ban_van_ban, "ma_bam": luot.ma_bam_tep_hoan_tat,
                                "thoi_diem": luot.thoi_diem_hoan_thanh or luot.created_at,
                                "ten_tep": f"trinh-ky-{h.ma_tep}-ban-duyet-noi-bo.pdf"})
        if loai:
            tep = [x for x in tep if x["loai"] == loai]
        if khoang.get("tu_ngay"):
            tep = [x for x in tep if timezone.localdate(x["thoi_diem"]) >= khoang["tu_ngay"]]
        if khoang.get("den_ngay"):
            tep = [x for x in tep if timezone.localdate(x["thoi_diem"]) <= khoang["den_ngay"]]
        tep.sort(key=lambda x: x["thoi_diem"], reverse=True)
        trang = TrangHoSo()
        return trang.get_paginated_response(trang.paginate_queryset(tep, request, view=self))


def gio_dia_phuong(gia_tri):
    """Cùng định dạng giờ địa phương (+07:00) như các API khác; DRF để nguyên UTC với datetime trong dict thuần."""
    return serializers.DateTimeField().to_representation(gia_tri) if gia_tri else None


class ThongBaoView(SigningAPIView):
    """GET /thong-bao/: thông báo trong ứng dụng của người dùng hiện tại, mới nhất trước. Nhận `q` (tìm theo văn bản,
    quy trình, người thực hiện, lý do — không phân biệt hoa thường/dấu), `loai_thong_bao` (khóa của `TEN_LOAI`,
    nhiều loại cách nhau bằng dấu phẩy)
    và phân trang `page`, `page_size` (mặc định 10, tối đa 100, như danh sách hồ sơ). `han_xu_ly`: hạn của cấp ký với
    thông báo cần ký, nhắc hạn, quá hạn."""

    GIOI_HAN = 500  # đủ cho lọc/tìm kiếm/phân trang trên lịch sử gần, tránh quét toàn bộ bảng

    def get(self, request):
        ts = request.query_params
        loai_loc = [x.strip() for x in ts.get("loai_thong_bao", "").split(",") if x.strip()]
        if not set(loai_loc) <= set(thong_bao_service.TEN_LOAI):
            raise SigningError(code="tham_so_khong_hop_le", detail="loai_thong_bao không hợp lệ.",
                               fields={"loai_thong_bao": ["Giá trị không hợp lệ."]})
        tu_khoa_goc = tu_khoa_tim_kiem(ts.get("q"))
        trang = TrangHoSo()
        ket_qua = []
        danh_sach = list(thong_bao_service.cua_toi(request.user, gioi_han=self.GIOI_HAN, loai=loai_loc))
        if not tu_khoa_goc:  # chỉ dựng nội dung cho trang đang xem
            danh_sach = trang.paginate_queryset(danh_sach, request, view=self)
        email_keys = [
            tb.khoa_chong_gui_trung[:-7] + ":EMAIL"
            for tb in danh_sach
            if tb.khoa_chong_gui_trung.endswith(":IN_APP")
        ]
        email_map = {
            nb.khoa_chong_gui_trung: nb
            for nb in SigningNotification.objects.filter(
                khoa_chong_gui_trung__in=email_keys,
                kenh=enums.KenhThongBao.EMAIL,
            )
        }
        for tb in danh_sach:
            _, _, ten_van_ban = thong_bao_service.noi_dung(tb)
            nguoi_thao_tac, ly_do = thong_bao_service.thao_tac(tb)
            email_key = (
                tb.khoa_chong_gui_trung[:-7] + ":EMAIL"
                if tb.khoa_chong_gui_trung.endswith(":IN_APP")
                else None
            )
            email_nb = email_map.get(email_key) if email_key else None
            ket_qua.append({
                "id": tb.pk,
                "loai_thong_bao": tb.loai_thong_bao,
                "trinh_ky": tb.trinh_ky_id,
                "van_ban": ten_van_ban,
                "trang_thai_ho_so": tb.trinh_ky.trang_thai if tb.trinh_ky else None,
                "ten_quy_trinh": tb.trinh_ky.quy_trinh.ten_quy_trinh if tb.trinh_ky else None,
                "created_at": gio_dia_phuong(tb.created_at),
                "kenh_in_app": True,
                "email_da_gui": email_nb.trang_thai == enums.TrangThaiThongBao.DA_GUI if email_nb else False,
                "email_trang_thai": email_nb.trang_thai if email_nb else None,
                "email_nguoi_nhan": tb.nguoi_nhan.email or None,
                "nguoi_thao_tac": nguoi_thao_tac or None,
                "ly_do": ly_do or None,
                "han_xu_ly": gio_dia_phuong(thong_bao_service.han_xu_ly(tb)),
            })
        if tu_khoa_goc:
            tu_khoa = tim_kiem.bo_dau(tu_khoa_goc)
            ket_qua = [
                tb for tb in ket_qua
                if tu_khoa in tim_kiem.bo_dau(" ".join(filter(
                    None, (tb["van_ban"], tb["ten_quy_trinh"], tb["nguoi_thao_tac"], tb["ly_do"]))))
            ]
            ket_qua = trang.paginate_queryset(ket_qua, request, view=self)
        return trang.get_paginated_response(ket_qua)


class DonViView(SigningAPIView):
    """GET /don-vi/: đơn vị chọn được làm đơn vị áp dụng quy trình PHONG_BAN (manage_signing_process)."""

    def get(self, request):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        return Response([{"id": d.pk, "ten": d.ten} for d in to_chuc.don_vi_quan_ly_duoc(request.user)])


class DanhSachBanView(SigningAPIView):
    """GET /ban/: danh sách Ban công khai để chọn bắt buộc khi tạo hồ sơ trình ký và lọc thống kê."""

    def get(self, request):
        return Response([
            {"id": d.pk, "ten": d.ten, "ten_khoi": d.khoi.ten if d.khoi_id else None}
            for d in to_chuc.danh_sach_ban()
        ])


class ChucVuView(SigningAPIView):
    """GET /chuc-vu/: danh sách chức vụ công khai từ phân hệ Cán bộ Nhân viên (accounts.Position) để cấu hình người ký (QUAN_LY_QUY_TRINH)."""

    def get(self, request):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        from accounts.models import Position
        positions = Position.objects.filter(is_public=True).order_by("display_order", "name", "id")
        return Response([
            {"id": p.pk, "ten": p.name, "name": p.name, "stt": p.display_order, "display_order": p.display_order}
            for p in positions
        ])


class NguoiDungView(SigningAPIView):
    """
    GET /nguoi-dung/?q=: tìm tài khoản đang hoạt động để chọn người ký khi cấu hình quy trình (manage_signing_process).
    Tìm theo họ tên, tên đăng nhập, chức vụ, đơn vị; không phân biệt hoa thường và dấu tiếng Việt. Chỉ trả thông tin
    hiển thị; danh bạ đầy đủ do Nhóm 7 cung cấp.
    """

    TOI_DA = 500

    def get(self, request):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        tu_khoa = tim_kiem.bo_dau(tu_khoa_tim_kiem(request.query_params.get("q")))
        User = get_user_model()
        lien_quan = [f for f in ("chuc_vu", "don_vi") if any(x.name == f for x in User._meta.get_fields())]
        ket_qua = []
        users = User.objects.filter(is_active=True)
        for u in users.select_related(*lien_quan).order_by("pk").iterator(chunk_size=500):
            ten, chuc_vu, don_vi = to_chuc.ten_hien_thi(u), to_chuc.ten_chuc_vu(u), to_chuc.ten_don_vi(u)
            chuc_danh = getattr(u, "chuc_danh", "") or ""
            if tu_khoa and tu_khoa not in tim_kiem.bo_dau(" ".join((ten, u.get_username(), chuc_vu, chuc_danh, don_vi))):
                continue
            ket_qua.append({"id": u.pk, "ten": ten, "ten_dang_nhap": u.get_username(),
                            "chuc_vu_id": getattr(u, "chuc_vu_id", None), "chuc_vu": chuc_vu or None,
                            "don_vi_id": to_chuc.don_vi_cua(u), "don_vi": don_vi or None})
            if len(ket_qua) >= self.TOI_DA:
                break
        return Response(ket_qua)


class NguoiKyCoQuyenView(SigningAPIView):
    """
    GET /nguoi-ky-co-quyen/: id tài khoản đang hoạt động có quyền ký (`sign_trinhky`) để form cấu hình quy trình
    vô hiệu người không ký được; cần quyền quản lý quy trình. Backend vẫn chặn lúc gửi hồ sơ (`nguoi_ky_thieu_quyen_ky`).
    """

    def get(self, request):
        yeu_cau_quyen(request.user, QUAN_LY_QUY_TRINH)
        users = get_user_model().objects.filter(is_active=True).exclude(pk__in=quyen_ky_service.ids_dang_bi_khoa())
        return Response({"ids": [u.pk for u in users.order_by("pk").iterator(chunk_size=500)
                                 if co_quyen(u, KY_TRINH_KY)]})


class CanBoTheoChucVuView(SigningAPIView):
    """
    GET /can-bo-theo-chuc-vu/?chuc_vu=<id>[&don_vi=<id>]: cán bộ đang làm việc giữ chức vụ (trong đơn vị nếu có) để
    form và trang chi tiết quy trình hiện tên những người khớp người ký cấu hình theo chức vụ (#275 mục 8). Dữ liệu
    nhân sự của phân hệ CBNV, cùng phạm vi danh bạ `/api/accounts/staffs/`; cần quyền xem hoặc quản lý quy trình.
    Trả {"count", "results": [{id, ten, username, chuc_vu_id, chuc_vu, don_vi_id, don_vi}]}.
    """

    TOI_DA = 500

    def get(self, request):
        if not co_quyen(request.user, QUAN_LY_QUY_TRINH):
            yeu_cau_quyen(request.user, XEM_TRINH_KY)
        tham_so = {}
        for ten, bat_buoc in (("chuc_vu", True), ("don_vi", False)):
            gia_tri = request.query_params.get(ten, "").strip()
            if not gia_tri and not bat_buoc:
                continue
            tham_so[ten] = _doc_so_nguyen(gia_tri, ten)
        queryset = to_chuc.can_bo_giu_chuc_vu(tham_so["chuc_vu"], tham_so.get("don_vi"))
        can_bo = list(queryset.select_related("chuc_vu", "don_vi")
                      .order_by("don_vi__stt_uu_tien", "ho_ten", "pk")[: self.TOI_DA])
        return Response({"count": queryset.count(), "results": [
            {"id": u.pk, "ten": to_chuc.ten_hien_thi(u), "username": u.get_username(),
             "chuc_vu_id": getattr(u, "chuc_vu_id", None), "chuc_vu": to_chuc.ten_chuc_vu(u) or None,
             "don_vi_id": to_chuc.don_vi_cua(u), "don_vi": to_chuc.ten_don_vi(u) or None} for u in can_bo]})


class NhomQuyenView(SigningAPIView):
    """GET /nhom-quyen/: danh sách nhóm quyền hệ thống để cấu hình người ký theo nhóm quyền."""

    def get(self, request):
        if not co_quyen(request.user, QUAN_LY_QUY_TRINH):
            yeu_cau_quyen(request.user, XEM_TRINH_KY)
        return Response(to_chuc.danh_sach_nhom_quyen())


class CanBoTheoNhomQuyenView(SigningAPIView):
    """GET /can-bo-theo-nhom-quyen/?nhom_quyen=<id>[&don_vi=<id>]: cán bộ đang làm việc thuộc nhóm quyền."""

    TOI_DA = 500

    def get(self, request):
        if not co_quyen(request.user, QUAN_LY_QUY_TRINH):
            yeu_cau_quyen(request.user, XEM_TRINH_KY)
        tham_so = {}
        for ten, bat_buoc in (("nhom_quyen", True), ("don_vi", False)):
            gia_tri = request.query_params.get(ten, "").strip()
            if not gia_tri and not bat_buoc:
                continue
            tham_so[ten] = _doc_so_nguyen(gia_tri, ten)
        queryset = to_chuc.can_bo_thuoc_nhom_quyen(tham_so["nhom_quyen"], tham_so.get("don_vi"))
        lien_quan = [f for f in ("chuc_vu", "don_vi") if any(x.name == f for x in get_user_model()._meta.get_fields())]
        sap_xep = ("don_vi__stt_uu_tien", "ho_ten", "pk") if "don_vi" in lien_quan else ("pk",)
        can_bo = list(queryset.select_related(*lien_quan).order_by(*sap_xep)[: self.TOI_DA])
        return Response({"count": queryset.count(), "results": [
            {"id": u.pk, "ten": to_chuc.ten_hien_thi(u), "username": u.get_username(),
             "chuc_vu_id": getattr(u, "chuc_vu_id", None), "chuc_vu": to_chuc.ten_chuc_vu(u) or None,
             "don_vi_id": to_chuc.don_vi_cua(u), "don_vi": to_chuc.ten_don_vi(u) or None} for u in can_bo]})


class DashboardView(SigningAPIView):
    """
    GET /dashboard/: số hồ sơ đang chờ người dùng hiện tại ký và 5 phiếu gần nhất liên quan tới người đó (tạo hoặc
    có tên trong luồng ký) cho Dashboard/Header (Nhóm 1). Chỉ đọc, chỉ dữ liệu của chính người dùng.
    """

    def get(self, request):
        return Response(selectors.tong_quan_dashboard(request.user))


class ThongKeBanView(SigningAPIView):
    """GET /thong-ke-ban/?nam=&thang=&don_vi=: thống kê hồ sơ trình ký xem được theo Ban, tháng, năm."""

    def get(self, request):
        hom_nay = timezone.localdate()
        nam_str = request.query_params.get("nam", "").strip()
        thang_str = request.query_params.get("thang", "").strip()
        don_vi_str = request.query_params.get("don_vi", "").strip()

        nam = _doc_so_nguyen(nam_str, "nam") if nam_str else hom_nay.year
        if nam < 1900 or nam > 2100:
            raise SigningError(code="tham_so_khong_hop_le", detail="nam phải từ 1900 đến 2100.",
                               fields={"nam": ["Năm không hợp lệ."]})
        thang = _doc_so_nguyen(thang_str, "thang") if thang_str else None
        if thang is not None and (thang < 1 or thang > 12):
            raise SigningError(code="tham_so_khong_hop_le", detail="thang phải từ 1 đến 12.",
                               fields={"thang": ["Tháng không hợp lệ."]})
        don_vi_loc = _doc_so_nguyen(don_vi_str, "don_vi") if don_vi_str else None

        xem_duoc = trinh_ky_service.trinh_ky_xem_duoc(request.user)
        User = get_user_model()
        co_don_vi_user = any(x.name == "don_vi" for x in User._meta.get_fields())

        tz_hien_tai = timezone.get_current_timezone()
        dau_nam = timezone.make_aware(datetime(nam, 1, 1, 0, 0, 0), tz_hien_tai)
        dau_nam_sau = timezone.make_aware(datetime(nam + 1, 1, 1, 0, 0, 0), tz_hien_tai)

        xem_duoc_pks = xem_duoc.values("pk")
        cac_nam_db = (
            SigningRequest.objects.filter(pk__in=xem_duoc_pks)
            .annotate(nam_tao=ExtractYear("created_at", tzinfo=tz_hien_tai))
            .values_list("nam_tao", flat=True)
            .distinct()
        )
        cac_nam_set = {hom_nay.year, nam, *(int(y) for y in cac_nam_db if y is not None)}

        dv_id_expr = (
            Coalesce("don_vi_id", "quy_trinh__don_vi_ap_dung_id", "create_by__don_vi_id")
            if co_don_vi_user
            else Coalesce("don_vi_id", "quy_trinh__don_vi_ap_dung_id")
        )
        # Cùng điều kiện với thẻ lọc nhanh của danh sách để số thống kê khớp danh sách hồ sơ
        nhanh = _dieu_kien_nhanh()
        qs_nam = _gan_luot_cuoi(SigningRequest.objects.filter(
            pk__in=xem_duoc_pks,
            created_at__gte=dau_nam,
            created_at__lt=dau_nam_sau,
        )).annotate(
            dv_id=dv_id_expr,
            thang_tao=ExtractMonth("created_at", tzinfo=tz_hien_tai),
        )
        if don_vi_loc is not None:
            qs_nam = qs_nam.filter(dv_id=don_vi_loc)

        nhom_hang = (
            qs_nam.values("thang_tao", "dv_id")
            .annotate(
                tong=Count("id"),
                nhap=Count("id", filter=Q(trang_thai=enums.TrangThaiYeuCau.NHAP)),
                cho_ky_tong=Count("id", filter=Q(trang_thai=enums.TrangThaiYeuCau.CHO_KY)),
                qua_han=Count("id", filter=nhanh["qua_han"]),
                tra_lai=Count("id", filter=nhanh["tra_lai"]),
                hoan_thanh=Count("id", filter=Q(trang_thai=enums.TrangThaiYeuCau.HOAN_THANH)),
                tu_choi=Count("id", filter=Q(trang_thai=enums.TrangThaiYeuCau.TU_CHOI)),
                huy=Count("id", filter=Q(trang_thai=enums.TrangThaiYeuCau.HUY)),
            )
            .order_by("thang_tao", "dv_id")
        )

        nhom_hang = list(nhom_hang)

        def _so_khong():
            return {"tong": 0, "nhap": 0, "cho_ky": 0, "qua_han": 0, "tra_lai": 0, "hoan_thanh": 0,
                    "tu_choi": 0, "huy": 0, "ty_le_hoan_thanh": 0.0}

        # Ban công khai, cộng đơn vị không công khai nhưng có hồ sơ trong kỳ
        ds_ban = to_chuc.danh_sach_ban()
        da_co = {d.pk for d in ds_ban}
        ds_ban += to_chuc.don_vi_theo_ids({h["dv_id"] for h in nhom_hang if h["dv_id"] is not None} - da_co)
        ban_map = {
            d.pk: {"don_vi_id": d.pk, "ten_don_vi": d.ten, "ten_khoi": d.khoi.ten if d.khoi_id else None, **_so_khong()}
            for d in ds_ban
        }
        ban_map[None] = {"don_vi_id": None, "ten_don_vi": "", "ten_khoi": None, **_so_khong()}

        theo_thang = [
            {"thang": m, "tong": 0, "hoan_thanh": 0, "cho_ky": 0, "qua_han": 0, "tra_lai": 0, "tu_choi_huy": 0}
            for m in range(1, 13)
        ]
        tong_quan = _so_khong()

        def _cong_nhom(dich, hang, cho_ky_con_han):
            dich["tong"] += hang["tong"]
            dich["nhap"] += hang["nhap"]
            dich["cho_ky"] += cho_ky_con_han
            dich["qua_han"] += hang["qua_han"]
            dich["tra_lai"] += hang["tra_lai"]
            dich["hoan_thanh"] += hang["hoan_thanh"]
            dich["tu_choi"] += hang["tu_choi"]
            dich["huy"] += hang["huy"]

        for hang in nhom_hang:
            thang_hang = int(hang["thang_tao"])
            dv_id = hang["dv_id"]
            cho_ky_con_han = hang["cho_ky_tong"] - hang["qua_han"] - hang["tra_lai"]

            # Biểu đồ 12 tháng theo năm + Ban đang chọn (không cắt theo tháng để giữ đủ 12 cột so sánh)
            dong_thang = theo_thang[thang_hang - 1]
            dong_thang["tong"] += hang["tong"]
            dong_thang["hoan_thanh"] += hang["hoan_thanh"]
            dong_thang["cho_ky"] += cho_ky_con_han
            dong_thang["qua_han"] += hang["qua_han"]
            dong_thang["tra_lai"] += hang["tra_lai"]
            dong_thang["tu_choi_huy"] += hang["tu_choi"] + hang["huy"]

            if thang is not None and thang_hang != thang:
                continue

            _cong_nhom(tong_quan, hang, cho_ky_con_han)
            _cong_nhom(ban_map[dv_id], hang, cho_ky_con_han)

        if tong_quan["tong"] > 0:
            tong_quan["ty_le_hoan_thanh"] = round(tong_quan["hoan_thanh"] * 100.0 / tong_quan["tong"], 1)

        danh_sach_theo_ban = []
        for khoa_ban, muc in ban_map.items():
            if don_vi_loc is not None and muc["don_vi_id"] != don_vi_loc:
                continue
            if khoa_ban is None and muc["tong"] == 0:
                continue
            if muc["tong"] > 0:
                muc["ty_le_hoan_thanh"] = round(muc["hoan_thanh"] * 100.0 / muc["tong"], 1)
            danh_sach_theo_ban.append(muc)
        danh_sach_theo_ban.sort(key=lambda x: (-x["tong"], x["don_vi_id"] is None, x["ten_don_vi"], x["ten_khoi"] or ""))

        return Response({
            "nam_chon": nam,
            "thang_chon": thang,
            "don_vi_chon": don_vi_loc,
            "cac_nam": sorted(cac_nam_set, reverse=True),
            "tong_quan": tong_quan,
            "theo_thang": theo_thang,
            "theo_ban": danh_sach_theo_ban,
            "thoi_gian_ky": thong_ke_service.thoi_gian_ky(
                qs_nam.filter(thang_tao=thang) if thang is not None else qs_nam),
        })


class ToiView(SigningAPIView):
    """GET /toi/: người dùng hiện tại và quyền Trình ký để UI ẩn/hiện thao tác (server vẫn kiểm từng thao tác)."""

    def get(self, request):
        u = request.user
        don_vi = to_chuc.don_vi_cua(u)
        return Response({
            "id": u.pk, "ten": to_chuc.ten_hien_thi(u), "don_vi_id": don_vi,
            "quyen": {
                **{ma: co_quyen(u, ma) for ma in (XEM_TRINH_KY, TAO_TRINH_KY, GUI_TRINH_KY, KY_TRINH_KY,
                                                  HUY_TRINH_KY, XEM_NHAT_KY, XEM_TAT_CA, QUAN_LY_QUY_TRINH)},
                "add_vanbandi": co_quyen_tao_van_ban_di(u),
            },
            "la_quan_tri": to_chuc.la_quan_tri(u), "la_lanh_dao_don_vi": to_chuc.la_lanh_dao_don_vi(u, don_vi),
            "co_anh_chu_ky": to_chuc.co_anh_chu_ky(u),
            "da_dat_pin": SigningPinCredential.objects.filter(nguoi_dung=u).exists(),
            "ky_bang_otp": otp_ky.dang_bat(u),
            "khoa_quyen_ky": (lambda k: {"khoa_den": k.khoa_den} if k else None)(quyen_ky_service.khoa_dang_hieu_luc(u)),
        })


class VanBanDiView(SigningAPIView):
    """GET /van-ban-di/?q=: văn bản đi (thường, xem được) để chọn khi tạo hồ sơ (add_trinhky)."""

    def get(self, request):
        yeu_cau_quyen(request.user, TAO_TRINH_KY)
        return Response(tim_van_ban_di(request.user, tu_khoa_tim_kiem(request.query_params.get("q"))))



# ── Ảnh chữ ký cá nhân (Issue #424) ──────────────────────────────────────────


class AnhChuKyCaNhanView(SigningAPIView):
    """
    Quản lý ảnh chữ ký cá nhân của người dùng hiện tại (Issue #424).
    GET: Lấy thông tin trạng thái ảnh chữ ký cá nhân.
    POST: Tải lên hoặc cập nhật ảnh chữ ký cá nhân (PNG, <= 2MB, nền trong suốt).
    DELETE: Xóa ảnh chữ ký cá nhân.
    """

    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        sig = SigningUserSignature.objects.filter(nguoi_dung=request.user).first()
        if not sig or not to_chuc.tep_trinh_ky_ton_tai(request.user):
            return Response({"co_anh": False})
        return Response({
            "co_anh": True,
            "ma_bam": sig.ma_bam,
            "dung_luong_bytes": sig.dung_luong_bytes,
            "url": "/api/v1/signing/anh-chu-ky-ca-nhan/tep/",
            "updated_at": sig.updated_at,
        })

    def post(self, request):
        yeu_cau_quyen(request.user, KY_TRINH_KY)
        data = None
        tep = request.FILES.get("tep") or request.FILES.get("file")
        if tep:
            if tep.size > to_chuc.ANH_CHU_KY_TOI_DA:
                raise SigningError(
                    code="tep_qua_lon",
                    detail="Tệp ảnh chữ ký vượt quá dung lượng tối đa 2 MB.",
                    fields={"tep": ["Dung lượng vượt quá 2 MB."]},
                )
            data = tep.read()
        elif "du_lieu_base64" in request.data:
            raw = request.data["du_lieu_base64"]
            if "," in raw:
                raw = raw.split(",", 1)[1]
            try:
                data = base64.b64decode(raw)
            except Exception:
                raise SigningError(
                    code="dinh_dang_khong_hop_le",
                    detail="Dữ liệu Base64 ảnh chữ ký không hợp lệ.",
                    fields={"du_lieu_base64": ["Dữ liệu Base64 không hợp lệ."]},
                )
            if len(data) > to_chuc.ANH_CHU_KY_TOI_DA:
                raise SigningError(
                    code="tep_qua_lon",
                    detail="Tệp ảnh chữ ký vượt quá dung lượng tối đa 2 MB.",
                    fields={"du_lieu_base64": ["Dung lượng vượt quá 2 MB."]},
                )
        else:
            raise SigningError(
                code="thieu_tep_anh",
                detail="Vui lòng cung cấp tệp ảnh hoặc dữ liệu Base64 ảnh chữ ký.",
                fields={"tep": ["Thiếu tệp ảnh hoặc dữ liệu Base64."]},
            )

        if not data.startswith(to_chuc.CHU_KY_PNG):
            raise SigningError(
                code="dinh_dang_khong_hop_le",
                detail="Ảnh chữ ký bắt buộc phải có định dạng PNG.",
                fields={"tep": ["Chỉ chấp nhận định dạng PNG."]},
            )

        storage = get_storage()
        try:
            meta = storage.save_bytes(data, THU_MUC_ANH_CA_NHAN, "png")
        except StorageError as exc:
            raise SigningError(
                code="loi_luu_tep",
                detail="Không thể lưu tệp ảnh chữ ký lên hệ thống lưu trữ.",
            ) from exc

        ma_bam = crypto.sha256_hex(data)
        vi_tri_cu = SigningUserSignature.objects.filter(nguoi_dung=request.user).values_list(
            "vi_tri_tep", flat=True).first()
        sig, _ = SigningUserSignature.objects.update_or_create(
            nguoi_dung=request.user,
            defaults={
                "vi_tri_tep": meta.vi_tri_luu_tep,
                "ma_bam": ma_bam,
                "dung_luong_bytes": meta.kich_thuoc,
            },
        )
        if vi_tri_cu and vi_tri_cu != meta.vi_tri_luu_tep:
            xoa_tep_sau_commit(vi_tri_cu)
        return Response({
            "co_anh": True,
            "ma_bam": sig.ma_bam,
            "dung_luong_bytes": sig.dung_luong_bytes,
            "url": "/api/v1/signing/anh-chu-ky-ca-nhan/tep/",
            "updated_at": sig.updated_at,
        }, status=status.HTTP_200_OK)

    def delete(self, request):
        yeu_cau_quyen(request.user, KY_TRINH_KY)
        sig = SigningUserSignature.objects.filter(nguoi_dung=request.user).first()
        if sig is not None:
            vi_tri = sig.vi_tri_tep
            sig.delete()
            xoa_tep_sau_commit(vi_tri)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AnhChuKyCaNhanTepView(SigningAPIView):
    """GET /anh-chu-ky-ca-nhan/tep/: tải tệp ảnh chữ ký của người dùng hiện tại để hiển thị preview."""

    def get(self, request):
        data = to_chuc.anh_chu_ky(request.user)
        if not data:
            raise SigningError(
                code="chua_co_anh_chu_ky",
                detail="Người dùng chưa thiết lập ảnh chữ ký.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        response = HttpResponse(data, content_type="image/png")
        response["Cache-Control"] = "private, no-cache"
        response["X-Content-Type-Options"] = "nosniff"
        return response


# ── Quản trị PIN và quyền ký của tài khoản khác ──────────────────────────────


def _yeu_cau_quan_tri(user):
    if not to_chuc.la_quan_tri(user):
        raise SigningError(code="khong_co_quyen", detail="Chỉ quản trị viên được dùng chức năng này.",
                           status_code=status.HTTP_403_FORBIDDEN)


def _trang_thai_ky_cua(u, pin, khoa_quyen):
    return {
        "id": u.pk, "ten": to_chuc.ten_hien_thi(u), "ten_dang_nhap": u.get_username(),
        "chuc_vu": to_chuc.ten_chuc_vu(u) or None, "don_vi": to_chuc.ten_don_vi(u) or None,
        "co_quyen_ky": co_quyen(u, KY_TRINH_KY),
        "pin": ({
            "da_dat": True,
            "so_lan_sai_ngay": pin.so_lan_sai_ngay,
            "so_lan_sai_chu_ky": pin.so_lan_sai_chu_ky,
            "khoa_den": pin.khoa_den,
        } if pin else {"da_dat": False, "so_lan_sai_ngay": 0, "so_lan_sai_chu_ky": 0, "khoa_den": None}),
        "khoa_quyen_ky": ({"id": khoa_quyen.pk, "khoa_tu": khoa_quyen.khoa_tu, "khoa_den": khoa_quyen.khoa_den,
                           "ly_do": khoa_quyen.ly_do_khoa, "nguoi_khoa_id": khoa_quyen.nguoi_khoa_id}
                          if khoa_quyen else None),
    }


class QuanTriOtpKyView(SigningAPIView):
    def _kiem_tra_quan_tri(self, request):
        if not is_system_admin(request.user):
            raise SigningError(code="khong_co_quyen", detail="Chỉ quản trị viên được dùng chức năng này.",
                               status_code=status.HTTP_403_FORBIDDEN)

    def get(self, request, pk):
        self._kiem_tra_quan_tri(request)
        u = get_object_or_404(get_user_model().objects.filter(is_active=True), pk=pk)
        return Response(otp_ky.trang_thai_quan_tri(u), headers={"Cache-Control": "no-store"})

    def patch(self, request, pk):
        self._kiem_tra_quan_tri(request)
        data = CauHinhOtpKySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        bat = data.validated_data["bat"]
        otp_ky.dat_cau_hinh(pk, bat, request.user, dia_chi_ip=_ip(request))
        return Response({"bat": bat, "can_xac_nhan_sdt": False}, headers={"Cache-Control": "no-store"})


class QuanTriNguoiDungView(SigningAPIView):
    """GET /quan-tri/nguoi-dung/?q=: trạng thái PIN và quyền ký của tài khoản."""

    TOI_DA = 200

    def get(self, request):
        _yeu_cau_quan_tri(request.user)
        tu_khoa = tim_kiem.bo_dau(tu_khoa_tim_kiem(request.query_params.get("q")))
        User = get_user_model()
        lien_quan = [f for f in ("chuc_vu", "don_vi") if any(x.name == f for x in User._meta.get_fields())]
        active_users = User.objects.filter(is_active=True)
        pins = {p.nguoi_dung_id: p for p in SigningPinCredential.objects.filter(nguoi_dung_id__in=active_users.values("pk"))}
        thoi_diem = timezone.now()
        khoa_quyen = {
            k.nguoi_bi_khoa_id: k
            for k in SigningRightLock.objects.filter(bat_lai_luc__isnull=True)
            if k.khoa_den is None or k.khoa_den > thoi_diem
        }
        ket_qua = []
        for u in active_users.select_related(*lien_quan).order_by("pk").iterator(chunk_size=500):
            ten, chuc_vu, don_vi = to_chuc.ten_hien_thi(u), to_chuc.ten_chuc_vu(u), to_chuc.ten_don_vi(u)
            if tu_khoa and tu_khoa not in tim_kiem.bo_dau(" ".join((ten, u.get_username(), chuc_vu, don_vi))):
                continue
            ket_qua.append(_trang_thai_ky_cua(u, pins.get(u.pk), khoa_quyen.get(u.pk)))
            if len(ket_qua) >= self.TOI_DA:
                break
        return Response(ket_qua)


class QuanTriHanhDongView(SigningAPIView):
    """POST /quan-tri/nguoi-dung/<pk>/<action>/: khóa tạm hoặc bật lại quyền ký, có lý do và nhật ký."""

    action = None

    def post(self, request, pk):
        _yeu_cau_quan_tri(request.user)
        ip = _ip(request)
        if self.action == "khoa-quyen-ky":
            data = KhoaQuyenKySerializer(data=request.data)
            data.is_valid(raise_exception=True)
            quyen_ky_service.khoa_quyen(pk, request.user, dia_chi_ip=ip, **data.validated_data)
        elif self.action == "bat-lai-quyen-ky":
            data = BatLaiQuyenKySerializer(data=request.data)
            data.is_valid(raise_exception=True)
            quyen_ky_service.bat_lai_quyen(pk, request.user, dia_chi_ip=ip, **data.validated_data)
        else:
            raise SigningError(code="hanh_dong_khong_hop_le", detail="Thao tác quản trị không hợp lệ.")
        u = get_object_or_404(get_user_model().objects.filter(is_active=True), pk=pk)
        return Response(_trang_thai_ky_cua(
            u, SigningPinCredential.objects.filter(nguoi_dung=u).first(), quyen_ky_service.khoa_dang_hieu_luc(u),
        ))
