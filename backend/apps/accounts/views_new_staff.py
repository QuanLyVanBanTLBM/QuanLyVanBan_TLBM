"""API giới thiệu nhân sự mới (#872)."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import Employee, NewStaffAnnouncement
from .new_staff import NewStaffError, load_photo, parse_recipients, render_poster, send_announcement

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
        if employee.trang_thai != Employee.Status.LAM_VIEC or not employee.is_active:
            raise NewStaffError("employees.messages.newStaffNotWorking")
        photo = load_photo(files.get("photo"))
        subtitle = f"{employee.chuc_vu.name} {employee.don_vi.ten}"
        poster = render_poster(photo, salutation, employee.ho_ten, subtitle)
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
        sent = send_announcement(recipients, salutation, employee.ho_ten, subtitle, poster)
        record.trang_thai = (
            NewStaffAnnouncement.Status.DA_GUI if sent else NewStaffAnnouncement.Status.LOI
        )
        record.thoi_diem_gui = timezone.now() if sent else None
        record.save(update_fields=["email_nhan", "danh_xung", "trang_thai", "thoi_diem_gui"])

    if not sent:
        return _error("employees.messages.newStaffSendFailed", status.HTTP_502_BAD_GATEWAY)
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
