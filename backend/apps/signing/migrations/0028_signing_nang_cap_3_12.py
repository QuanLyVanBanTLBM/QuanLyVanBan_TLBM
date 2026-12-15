# Generated for signing upgrades (items 3-12)

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


FORWARD_SQL = [
    """
    ALTER TABLE signing_process
        ADD COLUMN IF NOT EXISTS so_ngay_xu_ly INTEGER CHECK (so_ngay_xu_ly >= 0);
    """,
    """
    ALTER TABLE signing_process_step_signer
        ADD COLUMN IF NOT EXISTS nhom_quyen_id BIGINT;
    """,
    """
    ALTER TABLE signing_process_step_signer
        DROP CONSTRAINT IF EXISTS chk_signing_process_step_signer_mot_doi_tuong;
    """,
    """
    ALTER TABLE signing_process_step_signer
        ADD CONSTRAINT chk_signing_process_step_signer_mot_doi_tuong CHECK (
            (nguoi_ky_id IS NOT NULL AND chuc_vu_id IS NULL AND nhom_quyen_id IS NULL) OR
            (nguoi_ky_id IS NULL AND chuc_vu_id IS NOT NULL AND nhom_quyen_id IS NULL) OR
            (nguoi_ky_id IS NULL AND chuc_vu_id IS NULL AND nhom_quyen_id IS NOT NULL)
        );
    """,
    """
    ALTER TABLE signing_request
        ADD COLUMN IF NOT EXISTS don_vi_id BIGINT REFERENCES organizations_donvi (id) ON DELETE RESTRICT;
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_signing_request_don_vi ON signing_request (don_vi_id);
    """,
    """
    ALTER TABLE signing_request_step_signer
        ADD COLUMN IF NOT EXISTS cau_hinh_nguoi_ky_id BIGINT REFERENCES signing_process_step_signer (id) ON DELETE RESTRICT,
        ADD COLUMN IF NOT EXISTS la_nhom_dai_dien BOOLEAN NOT NULL DEFAULT false;
    """,
    """
    CREATE TABLE IF NOT EXISTS signing_comment (
        id BIGSERIAL PRIMARY KEY,
        trinh_ky_id BIGINT NOT NULL REFERENCES signing_request (id) ON DELETE RESTRICT,
        nguoi_gui_id BIGINT NOT NULL REFERENCES accounts_employee (id) ON DELETE RESTRICT,
        noi_dung TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_signing_comment_trinh_ky ON signing_comment (trinh_ky_id);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_signing_comment_nguoi_gui ON signing_comment (nguoi_gui_id);
    """,
    """
    CREATE TABLE IF NOT EXISTS signing_reference_file (
        id BIGSERIAL PRIMARY KEY,
        trinh_ky_id BIGINT NOT NULL REFERENCES signing_request (id) ON DELETE RESTRICT,
        ten_tep VARCHAR(255) NOT NULL,
        vi_tri_luu_tep VARCHAR(500) NOT NULL,
        loai_noi_dung VARCHAR(150) NOT NULL DEFAULT '',
        kich_thuoc BIGINT NOT NULL,
        ma_bam VARCHAR(64) NOT NULL,
        nguoi_tai_len_id BIGINT NOT NULL REFERENCES accounts_employee (id) ON DELETE RESTRICT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT chk_signing_ref_file_ma_bam_sha256 CHECK (ma_bam ~ '^[0-9a-f]{64}$')
    );
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_signing_ref_file_trinh_ky ON signing_reference_file (trinh_ky_id);
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_signing_ref_file_nguoi_tai_len ON signing_reference_file (nguoi_tai_len_id);
    """,
]

REVERSE_SQL = [
    "DROP TABLE IF EXISTS signing_reference_file;",
    "DROP TABLE IF EXISTS signing_comment;",
    """
    ALTER TABLE signing_request_step_signer
        DROP COLUMN IF EXISTS la_nhom_dai_dien,
        DROP COLUMN IF EXISTS cau_hinh_nguoi_ky_id;
    """,
    "DROP INDEX IF EXISTS idx_signing_request_don_vi;",
    "ALTER TABLE signing_request DROP COLUMN IF EXISTS don_vi_id;",
    """
    ALTER TABLE signing_process_step_signer
        DROP CONSTRAINT IF EXISTS chk_signing_process_step_signer_mot_doi_tuong;
    """,
    "DELETE FROM signing_process_step_signer WHERE nhom_quyen_id IS NOT NULL;",
    "ALTER TABLE signing_process_step_signer DROP COLUMN IF EXISTS nhom_quyen_id;",
    """
    ALTER TABLE signing_process_step_signer
        ADD CONSTRAINT chk_signing_process_step_signer_mot_doi_tuong CHECK (
            (chuc_vu_id IS NULL AND nguoi_ky_id IS NOT NULL) OR
            (chuc_vu_id IS NOT NULL AND nguoi_ky_id IS NULL)
        );
    """,
    "ALTER TABLE signing_process DROP COLUMN IF EXISTS so_ngay_xu_ly;",
]


class Migration(migrations.Migration):

    dependencies = [
        ("auth", "0012_alter_user_first_name_max_length"),
        ("authorization", "0005_align_rbac_structure_with_ddl"),
        ("organizations", "0001_initial"),
        ("signing", "0027_sms_otp_pin"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(sql=sql, reverse_sql=rev)
                for sql, rev in zip(FORWARD_SQL, reversed(REVERSE_SQL), strict=False)
            ]
            if len(FORWARD_SQL) == len(REVERSE_SQL)
            else [migrations.RunSQL(sql="\n".join(FORWARD_SQL), reverse_sql="\n".join(REVERSE_SQL))],
            state_operations=[
                migrations.AddField(
                    model_name="signingprocess",
                    name="so_ngay_xu_ly",
                    field=models.PositiveIntegerField(blank=True, null=True),
                ),
                migrations.RemoveConstraint(
                    model_name="signingprocessstepsigner",
                    name="chk_signing_process_step_signer_mot_doi_tuong",
                ),
                migrations.AddField(
                    model_name="signingprocessstepsigner",
                    name="nhom_quyen",
                    field=models.ForeignKey(
                        blank=True,
                        db_constraint=False,
                        db_index=False,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="+",
                        to="auth.group",
                    ),
                ),
                migrations.AddConstraint(
                    model_name="signingprocessstepsigner",
                    constraint=models.CheckConstraint(
                        condition=models.Q(
                            models.Q(
                                ("nguoi_ky__isnull", False),
                                ("chuc_vu_id__isnull", True),
                                ("nhom_quyen_id__isnull", True),
                            ),
                            models.Q(
                                ("nguoi_ky__isnull", True),
                                ("chuc_vu_id__isnull", False),
                                ("nhom_quyen_id__isnull", True),
                            ),
                            models.Q(
                                ("nguoi_ky__isnull", True),
                                ("chuc_vu_id__isnull", True),
                                ("nhom_quyen_id__isnull", False),
                            ),
                            _connector="OR",
                        ),
                        name="chk_signing_process_step_signer_mot_doi_tuong",
                    ),
                ),
                migrations.AddField(
                    model_name="signingrequest",
                    name="don_vi",
                    field=models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="+",
                        to="organizations.donvi",
                    ),
                ),
                migrations.AddField(
                    model_name="signingrequeststepsigner",
                    name="cau_hinh_nguoi_ky",
                    field=models.ForeignKey(
                        blank=True,
                        db_index=False,
                        null=True,
                        on_delete=django.db.models.deletion.PROTECT,
                        related_name="+",
                        to="signing.signingprocessstepsigner",
                    ),
                ),
                migrations.AddField(
                    model_name="signingrequeststepsigner",
                    name="la_nhom_dai_dien",
                    field=models.BooleanField(db_default=False, default=False),
                ),
                migrations.CreateModel(
                    name="SigningComment",
                    fields=[
                        (
                            "id",
                            models.BigAutoField(
                                auto_created=True, primary_key=True, serialize=False, verbose_name="ID"
                            ),
                        ),
                        ("noi_dung", models.TextField()),
                        (
                            "created_at",
                            models.DateTimeField(
                                auto_now_add=True,
                                db_default=models.Func(function="now", output_field=models.DateTimeField()),
                            ),
                        ),
                        (
                            "nguoi_gui",
                            models.ForeignKey(
                                on_delete=django.db.models.deletion.PROTECT,
                                related_name="+",
                                to=settings.AUTH_USER_MODEL,
                            ),
                        ),
                        (
                            "trinh_ky",
                            models.ForeignKey(
                                on_delete=django.db.models.deletion.PROTECT,
                                related_name="binh_luan_set",
                                to="signing.signingrequest",
                            ),
                        ),
                    ],
                    options={
                        "db_table": "signing_comment",
                        "ordering": ["created_at", "id"],
                    },
                ),
                migrations.CreateModel(
                    name="SigningReferenceFile",
                    fields=[
                        (
                            "id",
                            models.BigAutoField(
                                auto_created=True, primary_key=True, serialize=False, verbose_name="ID"
                            ),
                        ),
                        ("ten_tep", models.CharField(max_length=255)),
                        ("vi_tri_luu_tep", models.CharField(max_length=500)),
                        ("loai_noi_dung", models.CharField(blank=True, db_default="", default="", max_length=150)),
                        ("kich_thuoc", models.BigIntegerField()),
                        ("ma_bam", models.CharField(max_length=64)),
                        (
                            "created_at",
                            models.DateTimeField(
                                auto_now_add=True,
                                db_default=models.Func(function="now", output_field=models.DateTimeField()),
                            ),
                        ),
                        (
                            "nguoi_tai_len",
                            models.ForeignKey(
                                on_delete=django.db.models.deletion.PROTECT,
                                related_name="+",
                                to=settings.AUTH_USER_MODEL,
                            ),
                        ),
                        (
                            "trinh_ky",
                            models.ForeignKey(
                                on_delete=django.db.models.deletion.PROTECT,
                                related_name="tai_lieu_tham_khao_set",
                                to="signing.signingrequest",
                            ),
                        ),
                    ],
                    options={
                        "db_table": "signing_reference_file",
                        "ordering": ["created_at", "id"],
                        "constraints": [
                            models.CheckConstraint(
                                condition=models.Q(("ma_bam__regex", "^[0-9a-f]{64}$")),
                                name="chk_signing_ref_file_ma_bam_sha256",
                            ),
                        ],
                    },
                ),
            ],
        ),
    ]
