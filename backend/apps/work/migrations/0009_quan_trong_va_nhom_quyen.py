"""Thêm cột quan_trong cho task_congviec và bảng nối task_congviec_nhomquyen (đồng bộ DDL PostgreSQL)."""

import django.db.models.deletion
from django.db import migrations, models


def _is_postgres(schema_editor):
    return schema_editor.connection.vendor == "postgresql"


def _fk_constraint_name(schema_editor, table, column):
    with schema_editor.connection.cursor() as cur:
        cur.execute(
            """
            SELECT con.conname
            FROM pg_constraint con
            JOIN pg_attribute att ON att.attnum = ANY(con.conkey)
                AND att.attrelid = con.conrelid
            WHERE con.conrelid = %s::regclass
                AND att.attname = %s
                AND con.contype = 'f'
            LIMIT 1
            """,
            [table, column],
        )
        row = cur.fetchone()
        return row[0] if row else None


def forward_align_pg(apps, schema_editor):
    if not _is_postgres(schema_editor):
        return
    schema_editor.execute(
        "ALTER TABLE task_congviec_nhomquyen ALTER COLUMN created_at SET DEFAULT now();"
    )
    for col, ref_table in (("cong_viec", "task_congviec"), ("group_id", "auth_group")):
        old_name = _fk_constraint_name(schema_editor, "task_congviec_nhomquyen", col)
        if not old_name:
            continue
        new_name = f"fk_task_congviec_nhomquyen_{col}"
        schema_editor.execute(
            f"ALTER TABLE task_congviec_nhomquyen DROP CONSTRAINT {old_name};"
        )
        schema_editor.execute(
            f"ALTER TABLE task_congviec_nhomquyen ADD CONSTRAINT {new_name} "
            f"FOREIGN KEY ({col}) REFERENCES {ref_table} (id) ON DELETE CASCADE;"
        )


def reverse_align_pg(apps, schema_editor):
    if not _is_postgres(schema_editor):
        return
    schema_editor.execute(
        "ALTER TABLE task_congviec_nhomquyen ALTER COLUMN created_at DROP DEFAULT;"
    )


class Migration(migrations.Migration):

    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
        ("authorization", "0005_align_rbac_structure_with_ddl"),
        ("work", "0008_tep_dinh_kem_kho_dung_chung"),
    ]

    operations = [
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
        migrations.RunPython(forward_align_pg, reverse_align_pg),
    ]

