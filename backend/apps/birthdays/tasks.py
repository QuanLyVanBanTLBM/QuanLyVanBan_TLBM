import logging

from django.core.management import call_command

try:
    from celery import shared_task
except ImportError:  # pragma: no cover
    def shared_task(*_args, **_kwargs):
        def decorator(func):
            func.delay = func
            return func
        return decorator

logger = logging.getLogger(__name__)


@shared_task(
    name="birthdays.send_scheduled_birthday_emails",
    ignore_result=True,
)
def send_scheduled_birthday_emails(
    trigger_source: str = "SCHEDULED",
    scheduled_slot: str | None = None,
    *,
    target_date: str | None = None,
) -> None:
    """Chạy lệnh gửi email sinh nhật theo lịch Celery Beat trên từng môi trường độc lập."""
    kwargs = {"trigger_source": trigger_source}
    if scheduled_slot:
        kwargs["scheduled_slot"] = scheduled_slot
    if target_date is not None:
        kwargs["date"] = target_date
    logger.info(
        "Celery Beat chạy gửi email sinh nhật (trigger=%s, slot=%s)",
        trigger_source,
        scheduled_slot or "-",
    )
    call_command("send_birthday_emails", **kwargs)
