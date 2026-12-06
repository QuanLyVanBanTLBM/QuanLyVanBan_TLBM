from django.db import migrations

# release_DDL.sql khai ON DELETE ở mức DB cho hai khóa ngoại; Django tạo FK không có ON DELETE.
FOREIGN_KEYS = [("employee_id", "CASCADE"), ("created_by_id", "SET NULL")]


def set_foreign_key_actions(apps, schema_editor):
    table = "accounts_new_staff_announcement"
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "SELECT c.conname, a.attname, pg_get_constraintdef(c.oid) FROM pg_constraint c "
            "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1] "
            "WHERE c.conrelid = %s::regclass AND c.contype = 'f'",
            [table],
        )
        existing = {column: (name, definition) for name, column, definition in cursor.fetchall()}
        for column, action in FOREIGN_KEYS:
            name, definition = existing[column]
            if f"ON DELETE {action}" in definition:
                continue
            cursor.execute(f'ALTER TABLE {table} DROP CONSTRAINT "{name}"')
            cursor.execute(
                f'ALTER TABLE {table} ADD CONSTRAINT "{name}" FOREIGN KEY ({column}) '
                f"REFERENCES accounts_employee (id) ON DELETE {action} DEFERRABLE INITIALLY DEFERRED"
            )


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0018_new_staff_announcement"),
    ]

    operations = [
        migrations.RunPython(set_foreign_key_actions, migrations.RunPython.noop),
    ]
