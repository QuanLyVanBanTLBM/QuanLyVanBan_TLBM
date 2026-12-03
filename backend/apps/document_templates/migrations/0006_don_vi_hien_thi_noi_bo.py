"""Add records_chitiettailieu_donvi M2M table for multi-department visibility and align ai_tailieu view."""

from django.db import migrations, models
import django.db.models.deletion


FORWARD_SQL = [
    """
    CREATE TABLE IF NOT EXISTS records_chitiettailieu_donvi (
        chitiettailieu_id BIGINT NOT NULL,
        donvi_id BIGINT NOT NULL,
        CONSTRAINT pk_chitiettailieu_donvi PRIMARY KEY (chitiettailieu_id, donvi_id),
        CONSTRAINT fk_chitiettailieu_donvi_chitiettailieu_id
            FOREIGN KEY (chitiettailieu_id) REFERENCES records_chitiettailieu (id) ON DELETE CASCADE,
        CONSTRAINT fk_chitiettailieu_donvi_donvi_id
            FOREIGN KEY (donvi_id) REFERENCES organizations_donvi (id) ON DELETE RESTRICT
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_chitiettailieu_donvi_unit
        ON records_chitiettailieu_donvi (donvi_id);
    """,
    """
    INSERT INTO records_chitiettailieu_donvi (chitiettailieu_id, donvi_id)
    SELECT t.id, t.don_vi_id
    FROM records_chitiettailieu t
    JOIN organizations_donvi d ON d.id = t.don_vi_id
    WHERE t.hien_thi = 'NOI_BO_PHONG_BAN'
      AND t.don_vi_id IS NOT NULL
    ON CONFLICT DO NOTHING;
    """,
    """
    CREATE OR REPLACE VIEW ai_tailieu WITH (security_barrier) AS
        SELECT t.id, t.ky_hieu, t.tieu_de, t.ngay_dang, t.noi_ban_hanh,
               t.hieu_luc, t.ngay_het_hieu_luc, t.ghi_chu, t.updated_at
        FROM records_chitiettailieu t
        WHERE (
            t.hien_thi::text = 'TAT_CA'
            OR EXISTS (
                SELECT 1
                FROM accounts_employee e
                WHERE e.id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                  AND e.is_active IS TRUE
                  AND e.trang_thai::text = 'LAM_VIEC'
                  AND (
                      t.nguoi_tao_id = e.id
                      OR (
                          t.hien_thi::text = 'NOI_BO_PHONG_BAN'
                          AND (
                              EXISTS (
                                  SELECT 1
                                  FROM records_chitiettailieu_donvi td
                                  WHERE td.chitiettailieu_id = t.id
                                    AND (
                                        td.donvi_id = e.don_vi_id
                                        OR EXISTS (
                                            SELECT 1
                                            FROM accounts_employee_assignment a
                                            WHERE a.employee_id = e.id
                                              AND a.don_vi_id = td.donvi_id
                                        )
                                    )
                              )
                              OR (
                                  NOT EXISTS (
                                      SELECT 1
                                      FROM records_chitiettailieu_donvi td_any
                                      WHERE td_any.chitiettailieu_id = t.id
                                  )
                                  AND (
                                      t.don_vi_id = e.don_vi_id
                                      OR EXISTS (
                                          SELECT 1
                                          FROM accounts_employee_assignment a
                                          WHERE a.employee_id = e.id
                                            AND a.don_vi_id = t.don_vi_id
                                      )
                                  )
                              )
                          )
                      )
                  )
            )
        ) AND (
            t.hieu_luc::text IN ('CON_HIEU_LUC', 'CON_HIEU_LUC_1_PHAN')
            OR current_setting('qlvb.can_view_expired_tailieu', true) = 'on'
        );
    """,
    """
    DO $$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qlvb_readonly') THEN
            REVOKE SELECT ON records_chitiettailieu_donvi FROM qlvb_readonly;
        END IF;
    END
    $$;
    """,
]


def apply_forward_ddl(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        raise RuntimeError("document_templates 0006 requires PostgreSQL.")
    with schema_editor.connection.cursor() as cursor:
        for statement in FORWARD_SQL:
            cursor.execute(statement)


class Migration(migrations.Migration):
    atomic = True

    dependencies = [
        ("document_templates", "0005_attachment_file_size_check"),
        ("documents", "0016_ai_rag_domain_standards"),
        ("organizations", "0005_reference_data_ddl"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(apply_forward_ddl, migrations.RunPython.noop),
            ],
            state_operations=[
                migrations.CreateModel(
                    name="ChiTietTaiLieuDonVi",
                    fields=[
                        (
                            "pk",
                            models.CompositePrimaryKey(
                                "chitiettailieu",
                                "donvi",
                                blank=True,
                                editable=False,
                                primary_key=True,
                                serialize=False,
                            ),
                        ),
                        (
                            "chitiettailieu",
                            models.ForeignKey(
                                db_column="chitiettailieu_id",
                                on_delete=django.db.models.deletion.CASCADE,
                                to="document_templates.tailieuchitiet",
                                verbose_name="Chi tiết tài liệu",
                            ),
                        ),
                        (
                            "donvi",
                            models.ForeignKey(
                                db_column="donvi_id",
                                db_index=False,
                                on_delete=django.db.models.deletion.RESTRICT,
                                to="organizations.donvi",
                                verbose_name="Đơn vị được hiển thị",
                            ),
                        ),
                    ],
                    options={
                        "verbose_name": "Chi tiết tài liệu - Phòng ban hiển thị",
                        "verbose_name_plural": "Chi tiết tài liệu - Phòng ban hiển thị",
                        "db_table": "records_chitiettailieu_donvi",
                    },
                ),
                migrations.AddIndex(
                    model_name="chitiettailieudonvi",
                    index=models.Index(
                        fields=["donvi"],
                        name="idx_chitiettailieu_donvi_unit",
                    ),
                ),
                migrations.AddField(
                    model_name="tailieuchitiet",
                    name="don_vi_hien_thi",
                    field=models.ManyToManyField(
                        blank=True,
                        related_name="tai_lieu_noi_bo_duoc_xem",
                        through="document_templates.ChiTietTaiLieuDonVi",
                        to="organizations.donvi",
                        verbose_name="Phòng ban được hiển thị",
                    ),
                ),
            ],
        ),
    ]

