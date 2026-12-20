import os
from zoneinfo import ZoneInfo

from celery import Celery
from celery.beat import BeatLazyFunc
from celery.schedules import crontab
from django.utils import timezone

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

_FALSY_VALUES = {"0", "false", "no", "off"}
_TRUTHY_VALUES = {"1", "true", "yes", "on"}

BIRTHDAY_PRIMARY_BEAT_ENTRY = "birthday-email-primary"
BIRTHDAY_RECOVERY_BEAT_ENTRY = "birthday-email-recovery"
SIGNING_DEADLINE_BEAT_ENTRY = "signing-deadline-reminder"
SIGNING_OUTBOX_BEAT_ENTRY = "signing-notification-retry"


def _env_schedule_enabled(name: str, default: bool = True) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    cleaned = raw.strip().lower()
    if cleaned in _FALSY_VALUES:
        return False
    if cleaned in _TRUTHY_VALUES:
        return True
    return default


def _birthday_target_date() -> str:
    return timezone.localdate(
        timezone=ZoneInfo("Asia/Ho_Chi_Minh"),
    ).isoformat()


def build_periodic_beat_schedule() -> dict:
    """Tổng hợp toàn bộ lịch chạy định kỳ trên từng môi trường độc lập (Staging/Production)."""
    try:
        from backend.services.ai_sync_schedule import build_ai_beat_schedule
    except ImportError:
        from services.ai_sync_schedule import build_ai_beat_schedule

    schedule: dict = {}
    schedule.update(build_ai_beat_schedule())

    if _env_schedule_enabled("BIRTHDAY_EMAIL_SCHEDULE_ENABLED", True):
        # 07:00 và lượt chạy bù 07:37 theo giờ Asia/Ho_Chi_Minh.
        schedule[BIRTHDAY_PRIMARY_BEAT_ENTRY] = {
            "task": "birthdays.send_scheduled_birthday_emails",
            "schedule": crontab(hour=7, minute=0),
            "kwargs": {
                "trigger_source": "SCHEDULED",
                "scheduled_slot": "07:00",
                "target_date": BeatLazyFunc(_birthday_target_date),
            },
        }
        schedule[BIRTHDAY_RECOVERY_BEAT_ENTRY] = {
            "task": "birthdays.send_scheduled_birthday_emails",
            "schedule": crontab(hour=7, minute=37),
            "kwargs": {
                "trigger_source": "RECOVERY",
                "scheduled_slot": "07:37",
                "target_date": BeatLazyFunc(_birthday_target_date),
            },
        }

    if _env_schedule_enabled("SIGNING_SCHEDULER_ENABLED", True):
        # Nhắc hạn ký mỗi giờ tại phút :15; gửi lại outbox email lỗi mỗi 10 phút.
        schedule[SIGNING_DEADLINE_BEAT_ENTRY] = {
            "task": "signing.nhac_han_trinh_ky",
            "schedule": crontab(minute=15),
        }
        schedule[SIGNING_OUTBOX_BEAT_ENTRY] = {
            "task": "signing.gui_thong_bao_trinh_ky",
            "schedule": crontab(minute="*/10"),
        }

    return schedule


app = Celery("config")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

_beat_schedule = dict(getattr(app.conf, "beat_schedule", None) or {})
_beat_schedule.update(build_periodic_beat_schedule())
app.conf.beat_schedule = _beat_schedule
