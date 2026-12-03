from pathlib import Path
import re
import sys
import unittest
from unittest.mock import patch


REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "backend"
APPS_DIR = BACKEND_DIR / "apps"
for _path in (REPO_ROOT, BACKEND_DIR, APPS_DIR):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

BIRTHDAY_WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "birthday-email.yml"
SIGNING_WORKFLOW_PATH = REPO_ROOT / ".github" / "workflows" / "signing-scheduler.yml"
BEAT_SERVICE_PATH = REPO_ROOT / "deploy" / "qlvb-celery-beat.service"
SETTINGS_PATH = BACKEND_DIR / "config" / "settings.py"


class PeriodicSchedulerConfigurationTests(unittest.TestCase):
    def test_celery_beat_registers_birthday_signing_and_ai_schedules(self):
        from backend.config.celery import (
            BIRTHDAY_PRIMARY_BEAT_ENTRY,
            BIRTHDAY_RECOVERY_BEAT_ENTRY,
            SIGNING_DEADLINE_BEAT_ENTRY,
            SIGNING_OUTBOX_BEAT_ENTRY,
            app as celery_app,
            build_periodic_beat_schedule,
        )
        from backend.services.ai_sync_schedule import AI_SYNC_BEAT_ENTRY

        with patch.dict(
            "os.environ",
            {
                "AI_SYNC_SCHEDULE_ENABLED": "true",
                "BIRTHDAY_EMAIL_SCHEDULE_ENABLED": "true",
                "SIGNING_SCHEDULER_ENABLED": "true",
            },
            clear=False,
        ):
            schedule = build_periodic_beat_schedule()

        self.assertIn(AI_SYNC_BEAT_ENTRY, schedule)
        self.assertEqual(schedule[AI_SYNC_BEAT_ENTRY]["task"], "sync_all_ai_documents")

        primary = schedule[BIRTHDAY_PRIMARY_BEAT_ENTRY]
        self.assertEqual(primary["task"], "birthdays.send_scheduled_birthday_emails")
        self.assertEqual(primary["schedule"].hour, {7})
        self.assertEqual(primary["schedule"].minute, {0})
        self.assertEqual(
            set(primary["kwargs"]),
            {"trigger_source", "scheduled_slot", "target_date"},
        )
        self.assertEqual(primary["kwargs"]["trigger_source"], "SCHEDULED")
        self.assertEqual(primary["kwargs"]["scheduled_slot"], "07:00")

        recovery = schedule[BIRTHDAY_RECOVERY_BEAT_ENTRY]
        self.assertEqual(recovery["task"], "birthdays.send_scheduled_birthday_emails")
        self.assertEqual(recovery["schedule"].hour, {7})
        self.assertEqual(recovery["schedule"].minute, {37})
        self.assertEqual(
            set(recovery["kwargs"]),
            {"trigger_source", "scheduled_slot", "target_date"},
        )
        self.assertEqual(recovery["kwargs"]["trigger_source"], "RECOVERY")
        self.assertEqual(recovery["kwargs"]["scheduled_slot"], "07:37")

        deadline = schedule[SIGNING_DEADLINE_BEAT_ENTRY]
        self.assertEqual(deadline["task"], "signing.nhac_han_trinh_ky")
        self.assertEqual(deadline["schedule"].minute, {15})

        outbox = schedule[SIGNING_OUTBOX_BEAT_ENTRY]
        self.assertEqual(outbox["task"], "signing.gui_thong_bao_trinh_ky")
        self.assertEqual(outbox["schedule"].minute, {0, 10, 20, 30, 40, 50})

        app_schedule = celery_app.conf.beat_schedule or {}
        for entry in (
            AI_SYNC_BEAT_ENTRY,
            BIRTHDAY_PRIMARY_BEAT_ENTRY,
            BIRTHDAY_RECOVERY_BEAT_ENTRY,
            SIGNING_DEADLINE_BEAT_ENTRY,
            SIGNING_OUTBOX_BEAT_ENTRY,
        ):
            self.assertIn(entry, app_schedule)

        settings_text = SETTINGS_PATH.read_text(encoding="utf-8")
        self.assertRegex(settings_text, r"(?m)^CELERY_TIMEZONE\s*=\s*TIME_ZONE\s*$")
        self.assertRegex(settings_text, r"(?m)^CELERY_ENABLE_UTC\s*=\s*False\s*$")

    def test_per_feature_env_toggles_disable_schedules_independently(self):
        from backend.config.celery import (
            BIRTHDAY_PRIMARY_BEAT_ENTRY,
            BIRTHDAY_RECOVERY_BEAT_ENTRY,
            SIGNING_DEADLINE_BEAT_ENTRY,
            SIGNING_OUTBOX_BEAT_ENTRY,
            build_periodic_beat_schedule,
        )

        with patch.dict(
            "os.environ",
            {
                "BIRTHDAY_EMAIL_SCHEDULE_ENABLED": "false",
                "SIGNING_SCHEDULER_ENABLED": "true",
            },
            clear=False,
        ):
            schedule = build_periodic_beat_schedule()
        self.assertNotIn(BIRTHDAY_PRIMARY_BEAT_ENTRY, schedule)
        self.assertNotIn(BIRTHDAY_RECOVERY_BEAT_ENTRY, schedule)
        self.assertIn(SIGNING_DEADLINE_BEAT_ENTRY, schedule)
        self.assertIn(SIGNING_OUTBOX_BEAT_ENTRY, schedule)

        with patch.dict(
            "os.environ",
            {
                "BIRTHDAY_EMAIL_SCHEDULE_ENABLED": "true",
                "SIGNING_SCHEDULER_ENABLED": "false",
            },
            clear=False,
        ):
            schedule = build_periodic_beat_schedule()
        self.assertIn(BIRTHDAY_PRIMARY_BEAT_ENTRY, schedule)
        self.assertIn(BIRTHDAY_RECOVERY_BEAT_ENTRY, schedule)
        self.assertNotIn(SIGNING_DEADLINE_BEAT_ENTRY, schedule)
        self.assertNotIn(SIGNING_OUTBOX_BEAT_ENTRY, schedule)

    def test_birthday_and_signing_tasks_delegate_to_existing_services(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock

        from birthdays.tasks import send_scheduled_birthday_emails
        from signing.tasks import (
            chay_gui_lai_thong_bao_trinh_ky,
            chay_nhac_han_trinh_ky,
        )

        with patch("birthdays.tasks.call_command") as mock_call:
            send_scheduled_birthday_emails(trigger_source="RECOVERY", scheduled_slot="07:37")
        mock_call.assert_called_once_with(
            "send_birthday_emails",
            trigger_source="RECOVERY",
            scheduled_slot="07:37",
        )

        mock_nhac_han = MagicMock(return_value=3)
        mock_gui_lai = MagicMock(return_value=(2, 0))
        fake_thong_bao = SimpleNamespace(
            nhac_han=mock_nhac_han,
            gui_lai_email_ton=mock_gui_lai,
        )
        with patch.dict(sys.modules, {"signing.services.thong_bao": fake_thong_bao}):
            self.assertEqual(chay_nhac_han_trinh_ky(), 3)
            self.assertEqual(chay_gui_lai_thong_bao_trinh_ky(), (2, 0))
        mock_nhac_han.assert_called_once_with()
        mock_gui_lai.assert_called_once_with()

    def test_birthday_schedule_preserves_date_across_worker_delay(self):
        from datetime import date
        import json

        from celery.beat import BeatLazyFunc, _evaluate_entry_kwargs

        from backend.config.celery import (
            BIRTHDAY_PRIMARY_BEAT_ENTRY,
            BIRTHDAY_RECOVERY_BEAT_ENTRY,
            build_periodic_beat_schedule,
        )
        from birthdays.tasks import send_scheduled_birthday_emails

        with patch.dict(
            "os.environ",
            {"BIRTHDAY_EMAIL_SCHEDULE_ENABLED": "true"},
        ):
            schedule = build_periodic_beat_schedule()

        for entry_name in (
            BIRTHDAY_PRIMARY_BEAT_ENTRY,
            BIRTHDAY_RECOVERY_BEAT_ENTRY,
        ):
            with self.subTest(entry=entry_name):
                entry_kwargs = schedule[entry_name]["kwargs"]
                self.assertIsInstance(
                    entry_kwargs["target_date"],
                    BeatLazyFunc,
                )

                # Beat phát tác vụ ngày 03/12.
                with patch(
                    "backend.config.celery.timezone.localdate",
                    return_value=date(2026, 12, 3),
                ):
                    payload = _evaluate_entry_kwargs(entry_kwargs)

                # Dữ liệu vào hàng đợi phải tuần tự hóa được bằng JSON.
                payload = json.loads(json.dumps(payload))
                self.assertEqual(payload["target_date"], "2026-12-03")

                # Worker xử lý ngày 04/12 vẫn dùng ngày đã nhận.
                with (
                    patch(
                        "backend.config.celery.timezone.localdate",
                        return_value=date(2026, 12, 4),
                    ),
                    patch("birthdays.tasks.call_command") as mock_call,
                ):
                    send_scheduled_birthday_emails(**payload)

                mock_call.assert_called_once_with(
                    "send_birthday_emails",
                    trigger_source=payload["trigger_source"],
                    scheduled_slot=payload["scheduled_slot"],
                    date="2026-12-03",
                )

                # Cùng lịch đó, ngày tiếp theo phải tạo ngày mới.
                with patch(
                    "backend.config.celery.timezone.localdate",
                    return_value=date(2026, 12, 4),
                ):
                    next_payload = _evaluate_entry_kwargs(entry_kwargs)

                self.assertEqual(
                    next_payload["target_date"],
                    "2026-12-04",
                )

    def test_github_workflows_are_manual_only_and_branch_isolated(self):
        for path in (BIRTHDAY_WORKFLOW_PATH, SIGNING_WORKFLOW_PATH):
            workflow = path.read_text(encoding="utf-8")
            self.assertNotRegex(workflow, r"(?m)^\s*schedule:\s*$", msg=path.name)
            self.assertNotRegex(workflow, r"(?m)^\s*-\s+cron:", msg=path.name)
            self.assertIn("workflow_dispatch:", workflow, msg=path.name)
            self.assertIn(
                "(inputs.target == 'staging' && github.ref == 'refs/heads/staging') || "
                "(inputs.target == 'production' && github.ref == 'refs/heads/main')",
                workflow,
                msg=path.name,
            )

        birthday_workflow = BIRTHDAY_WORKFLOW_PATH.read_text(encoding="utf-8")
        self.assertIn("timeout-minutes: 120", birthday_workflow)
        self.assertIn('flock --wait 3600 "$BASE/.deploy.lock"', birthday_workflow)
        self.assertNotRegex(birthday_workflow, r"(?m)^concurrency:")

    def test_systemd_beat_service_uses_persistent_schedule_and_tracks_backend(self):
        unit = BEAT_SERVICE_PATH.read_text(encoding="utf-8")
        self.assertIn("PartOf=qlvb-backend.service", unit)
        self.assertIn("WantedBy=qlvb-backend.service", unit)
        self.assertIn("ExecStartPre=/usr/bin/test -n ${REDIS_URL}", unit)
        self.assertIn("--schedule=/srv/qlvb/shared/celerybeat/celerybeat-schedule", unit)


if __name__ == "__main__":
    unittest.main()
