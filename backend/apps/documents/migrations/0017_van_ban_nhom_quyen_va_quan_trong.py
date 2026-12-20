"""Add quan_trong flag and restricted document group M2M tables; align ai_vanbanden/ai_vanbandi views."""

from django.db import migrations, models
import django.db.models.deletion


FORWARD_SQL = [
    """
    ALTER TABLE documents_vanbanden
        ADD COLUMN IF NOT EXISTS quan_trong BOOLEAN NOT NULL DEFAULT FALSE;
    """,
    """
    ALTER TABLE documents_vanbandi
        ADD COLUMN IF NOT EXISTS quan_trong BOOLEAN NOT NULL DEFAULT FALSE;
    """,
    """
    CREATE TABLE IF NOT EXISTS documents_vanbanden_nhomquyen (
        vanbanden_id BIGINT NOT NULL REFERENCES documents_vanbanden (id) ON DELETE CASCADE,
        group_id BIGINT NOT NULL REFERENCES auth_group (id) ON DELETE CASCADE,
        PRIMARY KEY (vanbanden_id, group_id)
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_vanbanden_nhomquyen_group
        ON documents_vanbanden_nhomquyen (group_id);
    """,
    """
    CREATE TABLE IF NOT EXISTS documents_vanbandi_nhomquyen (
        vanbandi_id BIGINT NOT NULL REFERENCES documents_vanbandi (id) ON DELETE CASCADE,
        group_id BIGINT NOT NULL REFERENCES auth_group (id) ON DELETE CASCADE,
        PRIMARY KEY (vanbandi_id, group_id)
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_vanbandi_nhomquyen_group
        ON documents_vanbandi_nhomquyen (group_id);
    """,
    """
    CREATE OR REPLACE VIEW ai_vanbanden WITH (security_barrier) AS
        SELECT vb.id, vb.so_hieu, vb.so_thu_tu, vb.nam, vb.ngay_den, vb.trich_yeu, vb.noi_ban_hanh,
               vb.ngay_van_ban, vb.nguoi_ky, vb.chuc_vu, vb.hieu_luc, vb.ngay_het_hieu_luc,
               vb.ghi_chu, vb.updated_at
        FROM documents_vanbanden vb
        WHERE (
            (vb.pham_vi = 'NOI_BO'
             AND (current_setting('qlvb.can_view_vanbanden', true) = 'on'
                  OR vb.nguoi_tao_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint))
            OR (vb.pham_vi = 'HAN_CHE' AND (
                vb.nguoi_tao_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                OR EXISTS (
                    SELECT 1 FROM documents_vanbanden_nguoinhan nn
                    WHERE nn.vanbanden_id = vb.id
                      AND nn.employee_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                )
                OR EXISTS (
                    SELECT 1
                    FROM documents_vanbanden_nhomquyen nq
                    JOIN accounts_employee_groups eg ON eg.group_id = nq.group_id
                    WHERE nq.vanbanden_id = vb.id
                      AND eg.employee_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                )
                OR (NOT EXISTS (
                    SELECT 1 FROM documents_vanbanden_nguoinhan nn
                    WHERE nn.vanbanden_id = vb.id
                ) AND EXISTS (
                    SELECT 1 FROM documents_vanbanden_donvinhan dv
                    JOIN accounts_employee e ON e.don_vi_id = dv.donvi_id
                    WHERE dv.vanbanden_id = vb.id
                      AND e.id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                ))
            ) OR (vb.hieu_luc::text NOT IN ('CON_HIEU_LUC', 'CON_HIEU_LUC_1_PHAN')
                  AND current_setting('qlvb.can_view_expired_vanbanden', true) = 'on'))
        ) AND (
            vb.hieu_luc::text IN ('CON_HIEU_LUC', 'CON_HIEU_LUC_1_PHAN')
            OR current_setting('qlvb.can_view_expired_vanbanden', true) = 'on'
        );
    """,
    """
    CREATE OR REPLACE VIEW ai_vanbandi WITH (security_barrier) AS
        SELECT vb.id, vb.so_hieu, vb.so_thu_tu, vb.nam, vb.ngay_ban_hanh,
               vb.trich_yeu,
               (
                   SELECT string_agg(dv.ten, ', ' ORDER BY dv.ten)
                   FROM documents_vanbandi_noibanhanh nb
                   JOIN organizations_donvi dv ON dv.id = nb.donvi_id
                   WHERE nb.vanbandi_id = vb.id
               ) AS noi_ban_hanh,
               vb.ngay_van_ban, vb.nguoi_ky, vb.chuc_vu, vb.hieu_luc,
               vb.ngay_het_hieu_luc, vb.ghi_chu, vb.updated_at
        FROM documents_vanbandi vb
        WHERE (
            (vb.pham_vi = 'NOI_BO'
             AND (current_setting('qlvb.can_view_vanbandi', true) = 'on'
                  OR vb.nguoi_tao_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint))
            OR (vb.pham_vi = 'HAN_CHE' AND (
                vb.nguoi_tao_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                OR EXISTS (
                    SELECT 1 FROM documents_vanbandi_nguoinhan nn
                    WHERE nn.vanbandi_id = vb.id
                      AND nn.employee_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                )
                OR EXISTS (
                    SELECT 1
                    FROM documents_vanbandi_nhomquyen nq
                    JOIN accounts_employee_groups eg ON eg.group_id = nq.group_id
                    WHERE nq.vanbandi_id = vb.id
                      AND eg.employee_id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                )
                OR (NOT EXISTS (
                    SELECT 1 FROM documents_vanbandi_nguoinhan nn
                    WHERE nn.vanbandi_id = vb.id
                ) AND EXISTS (
                    SELECT 1 FROM documents_vanbandi_donvinhan dv
                    JOIN accounts_employee e ON e.don_vi_id = dv.donvi_id
                    WHERE dv.vanbandi_id = vb.id
                      AND e.id = NULLIF(current_setting('qlvb.employee_id', true), '')::bigint
                ))
            ) OR (vb.hieu_luc::text NOT IN ('CON_HIEU_LUC', 'CON_HIEU_LUC_1_PHAN')
                  AND current_setting('qlvb.can_view_expired_vanbandi', true) = 'on'))
        ) AND (
            vb.hieu_luc::text IN ('CON_HIEU_LUC', 'CON_HIEU_LUC_1_PHAN')
            OR current_setting('qlvb.can_view_expired_vanbandi', true) = 'on'
        );
    """,
    """
    DO $$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qlvb_readonly') THEN
            REVOKE SELECT ON documents_vanbanden_nhomquyen, documents_vanbandi_nhomquyen FROM qlvb_readonly;
        END IF;
    END
    $$;
    """,
]


def apply_forward_ddl(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        raise RuntimeError("documents 0017 requires PostgreSQL.")
    with schema_editor.connection.cursor() as cursor:
        for statement in FORWARD_SQL:
            cursor.execute(statement)


class Migration(migrations.Migration):
    atomic = True

    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
        ("authorization", "0005_align_rbac_structure_with_ddl"),
        ("documents", "0016_ai_rag_domain_standards"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunPython(apply_forward_ddl, migrations.RunPython.noop),
            ],
            state_operations=[
                migrations.AddField(
                    model_name="vanbanden",
                    name="quan_trong",
                    field=models.BooleanField(
                        db_default=False,
                        default=False,
                        help_text="Đánh dấu văn bản quan trọng để nổi bật tông nền đỏ trên danh sách.",
                        verbose_name="Văn bản quan trọng",
                    ),
                ),
                migrations.AddField(
                    model_name="vanbandi",
                    name="quan_trong",
                    field=models.BooleanField(
                        db_default=False,
                        default=False,
                        help_text="Đánh dấu văn bản quan trọng để nổi bật tông nền đỏ trên danh sách.",
                        verbose_name="Văn bản quan trọng",
                    ),
                ),
                migrations.CreateModel(
                    name="VanBanDenNhomQuyen",
                    fields=[
                        (
                            "pk",
                            models.CompositePrimaryKey(
                                "vanbanden",
                                "group",
                                blank=True,
                                editable=False,
                                primary_key=True,
                                serialize=False,
                            ),
                        ),
                        (
                            "vanbanden",
                            models.ForeignKey(
                                db_column="vanbanden_id",
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="nhomquyen_links",
                                to="documents.vanbanden",
                            ),
                        ),
                        (
                            "group",
                            models.ForeignKey(
                                db_column="group_id",
                                db_index=False,
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="+",
                                to="auth.group",
                            ),
                        ),
                    ],
                    options={
                        "verbose_name": "Nhóm quyền văn bản đến",
                        "verbose_name_plural": "Nhóm quyền văn bản đến",
                        "db_table": "documents_vanbanden_nhomquyen",
                    },
                ),
                migrations.AddIndex(
                    model_name="vanbandennhomquyen",
                    index=models.Index(
                        fields=["group"],
                        name="idx_vanbanden_nhomquyen_group",
                    ),
                ),
                migrations.AddField(
                    model_name="vanbanden",
                    name="nhom_quyen",
                    field=models.ManyToManyField(
                        blank=True,
                        help_text="Nhóm quyền bổ sung được phép xem văn bản đến hạn chế.",
                        related_name="vanbanden_restricted_access",
                        through="documents.VanBanDenNhomQuyen",
                        to="auth.group",
                        verbose_name="Nhóm quyền được xem",
                    ),
                ),
                migrations.CreateModel(
                    name="VanBanDiNhomQuyen",
                    fields=[
                        (
                            "pk",
                            models.CompositePrimaryKey(
                                "vanbandi",
                                "group",
                                blank=True,
                                editable=False,
                                primary_key=True,
                                serialize=False,
                            ),
                        ),
                        (
                            "vanbandi",
                            models.ForeignKey(
                                db_column="vanbandi_id",
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="nhomquyen_links",
                                to="documents.vanbandi",
                            ),
                        ),
                        (
                            "group",
                            models.ForeignKey(
                                db_column="group_id",
                                db_index=False,
                                on_delete=django.db.models.deletion.CASCADE,
                                related_name="+",
                                to="auth.group",
                            ),
                        ),
                    ],
                    options={
                        "verbose_name": "Nhóm quyền văn bản đi",
                        "verbose_name_plural": "Nhóm quyền văn bản đi",
                        "db_table": "documents_vanbandi_nhomquyen",
                    },
                ),
                migrations.AddIndex(
                    model_name="vanbandinhomquyen",
                    index=models.Index(
                        fields=["group"],
                        name="idx_vanbandi_nhomquyen_group",
                    ),
                ),
                migrations.AddField(
                    model_name="vanbandi",
                    name="nhom_quyen",
                    field=models.ManyToManyField(
                        blank=True,
                        help_text="Nhóm quyền bổ sung được phép xem văn bản đi hạn chế.",
                        related_name="vanbandi_restricted_access",
                        through="documents.VanBanDiNhomQuyen",
                        to="auth.group",
                        verbose_name="Nhóm quyền được xem",
                    ),
                ),
            ],
        ),
    ]

