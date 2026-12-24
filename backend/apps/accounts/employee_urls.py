"""
URL Routing cho phân hệ Quản lý Cán bộ Nhân viên (CBNV - Issue #24).
Tác giả: Lê Duy Khánh (leduykhanhdevs).
"""
from django.urls import path, include
from rest_framework.routers import DefaultRouter

from .views_employee import EmployeeViewSet, GroupViewSet
from .views_new_staff import new_staff_card_view, new_staff_greetings_view, new_staff_view

app_name = "employee_management"

router = DefaultRouter()
router.register(r"employees", EmployeeViewSet, basename="employee")
router.register(r"groups", GroupViewSet, basename="group")

urlpatterns = [
    path("new-staff/", new_staff_view, name="new_staff"),
    path("new-staff/card/", new_staff_card_view, name="new_staff_card"),
    path("new-staff/greetings/", new_staff_greetings_view, name="new_staff_greetings"),
    path("", include(router.urls)),
]
