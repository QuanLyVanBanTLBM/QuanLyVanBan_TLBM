"""Tệp đính kèm trong trao đổi (chat) của hồ sơ trình ký: bảng `signing_comment_file`."""

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("signing", "0029_otp_ky_theo_tai_khoan"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(
                    sql="""
CREATE TABLE signing_comment_file (
    id BIGSERIAL PRIMARY KEY,
    binh_luan_id BIGINT NOT NULL REFERENCES signing_comment (id) ON DELETE RESTRICT,
    ten_tep VARCHAR(255) NOT NULL,
    vi_tri_luu_tep VARCHAR(500) NOT NULL,
    loai_noi_dung VARCHAR(150) NOT NULL DEFAULT '',
    kich_thuoc BIGINT NOT NULL,
    ma_bam VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_signing_comment_file_ma_bam_sha256 CHECK (ma_bam ~ '^[0-9a-f]{64}$')
);
CREATE INDEX idx_signing_comment_file_binh_luan ON signing_comment_file (binh_luan_id);
""",
                    reverse_sql="DROP TABLE signing_comment_file;",
                ),
            ],
            state_operations=[
                migrations.CreateModel(
                    name="SigningCommentFile",
                    fields=[
                        ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                        ("ten_tep", models.CharField(max_length=255)),
                        ("vi_tri_luu_tep", models.CharField(max_length=500)),
                        ("loai_noi_dung", models.CharField(blank=True, db_default="", default="", max_length=150)),
                        ("kich_thuoc", models.BigIntegerField()),
                        ("ma_bam", models.CharField(max_length=64)),
                        ("created_at", models.DateTimeField(
                            auto_now_add=True,
                            db_default=models.Func(function="now", output_field=models.DateTimeField()),
                        )),
                        ("binh_luan", models.ForeignKey(
                            on_delete=django.db.models.deletion.PROTECT,
                            related_name="tep_dinh_kem_set",
                            to="signing.signingcomment",
                        )),
                    ],
                    options={
                        "db_table": "signing_comment_file",
                        "ordering": ["id"],
                        "constraints": [
                            models.CheckConstraint(
                                condition=models.Q(("ma_bam__regex", "^[0-9a-f]{64}$")),
                                name="chk_signing_comment_file_ma_bam_sha256",
                            ),
                        ],
                    },
                ),
            ],
        ),
    ]
