"""Thêm cột quan_trong cho task_congviec và bảng nối task_congviec_nhomquyen (đồng bộ DDL PostgreSQL)."""

import django.db.models.deletion
from django.db import migrations, models

FORWARD_SQL = [
    """
    ALTER TABLE task_congviec
        ADD COLUMN IF NOT EXISTS quan_trong BOOLEAN NOT NULL DEFAULT FALSE;
    """,
    """
    CREATE TABLE IF NOT EXISTS task_congviec_nhomquyen (
        id BIGSERIAL PRIMARY KEY,
        cong_viec BIGINT NOT NULL REFERENCES task_congviec (id) ON DELETE CASCADE,
        group_id BIGINT NOT NULL REFERENCES auth_group (id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT uq_task_congviec_nhomquyen UNIQUE (cong_viec, group_id)
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_task_nhomquyen_congviec
        ON task_congviec_nhomquyen (cong_viec);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_task_nhomquyen_group
        ON task_congviec_nhomquyen (group_id);
    """,
]

REVERSE_SQL = [
    "DROP TABLE IF EXISTS task_congviec_nhomquyen;",
    "ALTER TABLE task_congviec DROP COLUMN IF EXISTS quan_trong;",
]


def forward_ddl(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        raise RuntimeError("work 0009 requires PostgreSQL.")
    with schema_editor.connection.cursor() as cursor:
        for statement in FORWARD_SQL:
            cursor.execute(statement)


def reverse_ddl(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    with schema_editor.connection.cursor() as cursor:
        for statement in REVERSE_SQL:
            cursor.execute(statement)


class Migration(migrations.Migration):
    atomic = True

    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
        ("authorization", "0005_align_rbac_structure_with_ddl"),
        ("work", "0008_tep_dinh_kem_kho_dung_chung"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(forward_ddl, reverse_ddl),
            ],
            state_operations=[
                migrations.AddField(
                    model_name="task",
                    name="is_important",
                    field=models.BooleanField(
                        db_column="quan_trong",
                        db_default=False,
                        default=False,
                        verbose_name="Công việc quan trọng",
                    ),
                ),
                migrations.CreateModel(
                    name="TaskNhomQuyen",
                    fields=[
                        (
                            "id",
                            models.BigAutoField(
                                auto_created=True,
                                primary_key=True,
                                serialize=False,
                                verbose_name="ID",
                            ),
                        ),
                        (
                            "created_at",
                            models.DateTimeField(auto_now_add=True, verbose_name="Gắn lúc"),
                        ),
                        (
                            "group",
                            models.ForeignKey(
                                db_column="group_id",
                                db_index=False,
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="work_task_links",
                                to="auth.group",
                                verbose_name="Nhóm quyền",
                            ),
                        ),
                        (
                            "task",
                            models.ForeignKey(
                                db_column="cong_viec",
                                db_index=False,
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="nhom_quyen_links",
                                to="work.task",
                                verbose_name="Công việc",
                            ),
                        ),
                    ],
                    options={
                        "verbose_name": "Nhóm quyền của công việc",
                        "verbose_name_plural": "Nhóm quyền của công việc",
                        "db_table": "task_congviec_nhomquyen",
                    },
                ),
                migrations.AddIndex(
                    model_name="tasknhomquyen",
                    index=models.Index(
                        fields=["task"],
                        name="idx_task_nhomquyen_congviec",
                    ),
                ),
                migrations.AddIndex(
                    model_name="tasknhomquyen",
                    index=models.Index(
                        fields=["group"],
                        name="idx_task_nhomquyen_group",
                    ),
                ),
                migrations.AddConstraint(
                    model_name="tasknhomquyen",
                    constraint=models.UniqueConstraint(
                        fields=("task", "group"),
                        name="uq_task_congviec_nhomquyen",
                        violation_error_message="Nhóm quyền này đã được gắn cho công việc. Hãy bỏ bớt nhóm quyền trùng.",
                    ),
                ),
            ],
        ),
    ]
