"""API giới thiệu nhân sự mới (#872)."""
from datetime import timedelta

from django.core import signing
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import Employee, NewStaffAnnouncement
from .new_staff import (
    DEFAULT_GREETING,
    GREETINGS,
    NewStaffError,
    list_greetings,
    load_card,
    load_photo,
    parse_recipients,
    render_photo,
    save_card_photo,
    send_announcement,
)

NOTIFICATION_DAYS = 7
NOTIFICATION_LIMIT = 50


def _error(key, http_status=status.HTTP_400_BAD_REQUEST):
    return Response({"detail": key}, status=http_status)


def announce_employee(employee, data, files, actor):
    """
    Ghi lần giới thiệu và gửi thư. Mỗi CBNV chỉ gửi thành công một lần;
    gửi lỗi thì bản ghi ở trạng thái LOI và được gửi lại.
    """
    try:
        recipients = parse_recipients(data.get("recipients"))
        salutation = str(data.get("salutation", "")).strip().upper()
        if salutation not in NewStaffAnnouncement.Salutation.values:
            raise NewStaffError("employees.messages.newStaffSalutationRequired")
        greeting = str(data.get("greeting") or DEFAULT_GREETING).strip()
        if greeting not in GREETINGS:
            raise NewStaffError("employees.messages.newStaffGreetingInvalid")
        if employee.trang_thai != Employee.Status.LAM_VIEC or not employee.is_active:
            raise NewStaffError("employees.messages.newStaffNotWorking")
        photo = render_photo(load_photo(files.get("photo")))
    except NewStaffError as exc:
        return _error(exc.key)

    with transaction.atomic():
        NewStaffAnnouncement.objects.get_or_create(
            employee=employee,
            defaults={"email_nhan": "; ".join(recipients), "danh_xung": salutation, "created_by": actor},
        )
        # Khóa dòng trong lúc gửi để hai yêu cầu đồng thời không gửi hai thư.
        record = NewStaffAnnouncement.objects.select_for_update().get(employee=employee)
        if record.trang_thai == NewStaffAnnouncement.Status.DA_GUI:
            return _error("employees.messages.newStaffAlreadySent", status.HTTP_409_CONFLICT)

        record.email_nhan = "; ".join(recipients)
        record.danh_xung = salutation
        sent = send_announcement(recipients, employee, salutation, photo, greeting)
        record.trang_thai = (
            NewStaffAnnouncement.Status.DA_GUI if sent else NewStaffAnnouncement.Status.LOI
        )
        record.thoi_diem_gui = timezone.now() if sent else None
        record.save(update_fields=["email_nhan", "danh_xung", "trang_thai", "thoi_diem_gui"])

    if not sent:
        return _error("employees.messages.newStaffSendFailed", status.HTTP_502_BAD_GATEWAY)
    save_card_photo(employee.pk, photo)
    return Response({"detail": "employees.messages.newStaffSent", "recipients": len(recipients)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def new_staff_view(request):
    """Nhân sự mới được giới thiệu trong 7 ngày, hiển thị trên chuông thông báo của mọi người dùng."""
    since = timezone.now() - timedelta(days=NOTIFICATION_DAYS)
    records = (
        NewStaffAnnouncement.objects.filter(
            created_at__gte=since,
            employee__is_active=True,
            employee__trang_thai=Employee.Status.LAM_VIEC,
        )
        .select_related("employee__chuc_vu", "employee__don_vi")
        .order_by("-created_at", "-id")[:NOTIFICATION_LIMIT]
    )
    return Response({
        "results": [
            {
                "id": record.id,
                "ho_ten": record.employee.ho_ten,
                "chuc_vu": record.employee.chuc_vu.name,
                "don_vi": record.employee.don_vi.ten,
                "created_at": record.created_at,
            }
            for record in records
        ]
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def new_staff_greetings_view(request):
    """Các mẫu lời chào của thư giới thiệu để người gửi chọn."""
    return Response({"results": list_greetings()})


@api_view(["POST"])
@permission_classes([AllowAny])
def new_staff_card_view(request):
    """Dữ liệu tối thiểu cho thiệp chào mừng 3D theo token ký trong thư, không cần tài khoản."""
    token = request.data.get("token") if isinstance(request.data, dict) else None
    if not isinstance(token, str) or not token.strip():
        return Response({"error": "Thiếu liên kết thiệp hợp lệ."}, status=status.HTTP_400_BAD_REQUEST)
    try:
        card = load_card(token.strip())
    except signing.SignatureExpired:
        return Response({"error": "Liên kết thiệp đã hết hạn."}, status=status.HTTP_410_GONE)
    except signing.BadSignature:
        return Response({"error": "Liên kết thiệp không hợp lệ."}, status=status.HTTP_400_BAD_REQUEST)
    response = Response({"card": card})
    response["Cache-Control"] = "private, no-store"
    return response
