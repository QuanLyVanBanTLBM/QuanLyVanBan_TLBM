"""
Số liệu cho trang Tổng quan công việc (dashboard) — GET /api/work/tasks/thong-ke/.

Mọi con số tính trên đúng tập công việc người dùng được xem (queryset truyền vào đã qua
visible_to + with_status), nên dashboard không bao giờ lộ việc mà danh sách không cho thấy.
"""

import datetime

from django.utils import timezone

from work.models import ParticipantRole, TaskDonVi, TaskParticipant, TaskStatus
from work.serializers import employee_full_name

DUE_SOON_DAYS = 7
TREND_MONTHS = 6
ATTENTION_LIMIT = 5

# Nhóm trạng thái dùng trên dashboard.
OPEN_STATUSES = {TaskStatus.CHO_XU_LY, TaskStatus.DANG_XU_LY}
LATE_STATUSES = {TaskStatus.QUA_HAN, TaskStatus.CHUA_HOAN_THANH}


def recent_months(today, count=TREND_MONTHS):
    """(năm, tháng) của `count` tháng gần nhất, cũ → mới, tính cả tháng hiện tại."""
    year, month = today.year, today.month
    months = []
    for _ in range(count):
        months.append((year, month))
        month -= 1
        if month == 0:
            year, month = year - 1, 12
    return list(reversed(months))


def _local_date(value):
    if timezone.is_aware(value):
        return timezone.localdate(value)
    return value.date()


def _attention_items(queryset):
    tasks = list(queryset.values("id", "title", "due_date", "status"))
    ids = [task["id"] for task in tasks]
    hosts = {}
    for participant in (
        TaskParticipant.objects.filter(task_id__in=ids, role=ParticipantRole.CHU_TRI)
        .select_related("user")
        .order_by("id")
    ):
        hosts.setdefault(participant.task_id, []).append(employee_full_name(participant.user))
    return [
        {
            "id": task["id"],
            "title": task["title"],
            "dueDate": task["due_date"].isoformat(),
            "status": task["status"],
            "hosts": hosts.get(task["id"], []),
        }
        for task in tasks
    ]


def build_task_statistics(queryset, don_vi_id=None, today=None):
    """
    queryset: Task đã visible_to(...).with_status() và đã áp bộ lọc của dashboard.
    don_vi_id: phòng ban đang lọc (nếu có) — bảng theo phòng ban chỉ giữ đúng phòng đó,
    tránh hiện số liệu của phòng phối hợp làm người xem hiểu nhầm.
    """
    today = today or timezone.localdate()
    due_soon_until = today + datetime.timedelta(days=DUE_SOON_DAYS)

    by_status = {choice.value: 0 for choice in TaskStatus}
    months = recent_months(today)
    monthly = {key: {"created": 0, "completed": 0} for key in months}
    completed_on_time = completed_late = due_soon = 0
    status_of = {}

    rows = queryset.values_list("id", "status", "due_date", "created_date", "approved_at")
    for task_id, status, due_date, created_date, approved_at in rows:
        status_of[task_id] = status
        by_status[status] = by_status.get(status, 0) + 1

        created_key = (created_date.year, created_date.month)
        if created_key in monthly:
            monthly[created_key]["created"] += 1

        if approved_at is not None:
            done_date = _local_date(approved_at)
            if done_date <= due_date:
                completed_on_time += 1
            else:
                completed_late += 1
            done_key = (done_date.year, done_date.month)
            if done_key in monthly:
                monthly[done_key]["completed"] += 1

        if status in OPEN_STATUSES and today <= due_date <= due_soon_until:
            due_soon += 1

    # ----- Theo phòng ban -----
    units = {}
    tasks_with_unit = set()
    links = TaskDonVi.objects.filter(task__in=queryset.values("pk"))
    if don_vi_id is not None:
        links = links.filter(don_vi_id=don_vi_id)
    for task_id, unit_id, unit_name in links.values_list("task_id", "don_vi_id", "don_vi__ten"):
        status = status_of.get(task_id)
        if status is None:
            continue
        tasks_with_unit.add(task_id)
        unit = units.setdefault(unit_id, {
            "id": unit_id,
            "ten": (unit_name or "").strip(),
            "total": 0,
            "open": 0,
            "pendingApproval": 0,
            "late": 0,
            "completed": 0,
        })
        unit["total"] += 1
        if status in OPEN_STATUSES:
            unit["open"] += 1
        elif status == TaskStatus.CHO_DUYET:
            unit["pendingApproval"] += 1
        elif status in LATE_STATUSES:
            unit["late"] += 1
        elif status == TaskStatus.HOAN_THANH:
            unit["completed"] += 1
    by_don_vi = sorted(units.values(), key=lambda unit: (-unit["total"], unit["ten"]))

    overdue_qs = queryset.filter(status__in=LATE_STATUSES).order_by("due_date", "id")[:ATTENTION_LIMIT]
    due_soon_qs = queryset.filter(
        status__in=OPEN_STATUSES, due_date__gte=today, due_date__lte=due_soon_until
    ).order_by("due_date", "id")[:ATTENTION_LIMIT]

    return {
        "today": today.isoformat(),
        "total": len(status_of),
        "byStatus": by_status,
        "completedOnTime": completed_on_time,
        "completedLate": completed_late,
        "dueSoon": due_soon,
        "dueSoonDays": DUE_SOON_DAYS,
        "monthly": [
            {"month": f"{year:04d}-{month:02d}", **monthly[(year, month)]}
            for year, month in months
        ],
        "byDonVi": by_don_vi,
        "withoutDonVi": len(status_of) - len(tasks_with_unit) if don_vi_id is None else 0,
        "attention": {
            "overdue": _attention_items(overdue_qs),
            "dueSoon": _attention_items(due_soon_qs),
        },
    }
