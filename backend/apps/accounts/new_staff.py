"""
Giới thiệu nhân sự mới (#872): ghép áp phích từ ảnh chân dung, gửi thư tới các hộp thư nhóm.

Ảnh chân dung chỉ dùng trong bộ nhớ để ghép áp phích, không lưu trên máy chủ.
"""
import html
import io
import logging
from email.utils import make_msgid

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError

from .otp_service import _mail_connection

logger = logging.getLogger(__name__)

EMAIL_SUBJECT = "TCT CP BAO HIEM BAO LONG GIOI THIEU NHAN SU MOI"
MAX_RECIPIENTS = 20
MAX_PHOTO_BYTES = 2 * 1024 * 1024
MAX_PHOTO_PIXELS = 25_000_000
ALLOWED_PHOTO_FORMATS = ("JPEG", "PNG")

POSTER_SIZE = (800, 1060)
PHOTO_BOX = (80, 60, 720, 920)
BAND_TOP = 920
SALUTATION_LABELS = {"ONG": "ÔNG", "BA": "BÀ"}


class NewStaffError(Exception):
    """Lỗi nghiệp vụ; `key` là khóa i18n hiển thị trên giao diện."""

    def __init__(self, key):
        super().__init__(key)
        self.key = key


def parse_recipients(raw):
    """Tách chuỗi "a@x; b@y" thành danh sách địa chỉ không trùng, đã kiểm định dạng."""
    addresses = []
    for part in str(raw or "").split(";"):
        address = part.strip().lower()
        if not address or address in addresses:
            continue
        try:
            validate_email(address)
        except DjangoValidationError:
            raise NewStaffError("employees.messages.newStaffRecipientInvalid") from None
        addresses.append(address)
    if not addresses:
        raise NewStaffError("employees.messages.newStaffRecipientsRequired")
    if len(addresses) > MAX_RECIPIENTS:
        raise NewStaffError("employees.messages.newStaffTooManyRecipients")
    return addresses


def load_photo(upload):
    """Đọc và kiểm ảnh tải lên (JPG/PNG, tối đa 2 MB), xoay theo EXIF."""
    if upload is None:
        raise NewStaffError("employees.messages.newStaffPhotoRequired")
    if upload.size > MAX_PHOTO_BYTES:
        raise NewStaffError("employees.messages.newStaffPhotoTooLarge")
    try:
        image = Image.open(upload)
        if image.format not in ALLOWED_PHOTO_FORMATS:
            raise NewStaffError("employees.messages.newStaffPhotoInvalid")
        if image.width * image.height > MAX_PHOTO_PIXELS:
            raise NewStaffError("employees.messages.newStaffPhotoTooLarge")
        image.load()
        return ImageOps.exif_transpose(image).convert("RGBA")
    except NewStaffError:
        raise
    # SyntaxError: Pillow ném khi đọc PNG hỏng khối dữ liệu ("broken PNG file")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise NewStaffError("employees.messages.newStaffPhotoInvalid") from None


def _font_paths():
    # Dùng chung cơ chế tìm phông tiếng Việt của phân hệ Trình ký (SIGNING_PDF_FONT hoặc phông hệ thống).
    from signing.pdf_hoan_tat import tim_phong_chu

    paths = tim_phong_chu()
    if paths is None:
        raise NewStaffError("employees.messages.newStaffFontMissing")
    return paths


def _background():
    """Ảnh nền chính thức nếu có cấu hình NEW_STAFF_POSTER_BACKGROUND, ngược lại vẽ nền vàng mặc định."""
    path = getattr(settings, "NEW_STAFF_POSTER_BACKGROUND", "")
    if path:
        try:
            return ImageOps.fit(Image.open(path).convert("RGBA"), POSTER_SIZE)
        except (OSError, UnidentifiedImageError):
            logger.warning("Không đọc được ảnh nền áp phích, dùng nền mặc định.")

    width, height = POSTER_SIZE
    stops = [(138, 106, 28), (226, 185, 74), (246, 220, 138), (201, 154, 46), (110, 82, 23)]
    strip = Image.new("RGB", (len(stops), 1))
    strip.putdata(stops)
    gradient = strip.resize((width, height), Image.BILINEAR).convert("RGBA")
    grid = Image.new("RGBA", POSTER_SIZE, (0, 0, 0, 0))
    draw = ImageDraw.Draw(grid)
    for x in range(0, width, 120):
        draw.line([(x, 0), (x, height)], fill=(255, 255, 255, 45), width=3)
    for y in range(0, height, 140):
        draw.line([(0, y), (width, y)], fill=(255, 255, 255, 32), width=3)
    return Image.alpha_composite(gradient, grid)


def _fit_font(draw, text, path, size, max_width):
    font = ImageFont.truetype(path, size)
    while size > 16 and draw.textlength(text, font=font) > max_width:
        size -= 2
        font = ImageFont.truetype(path, size)
    return font


def render_poster(photo, salutation, full_name, subtitle):
    """Trả về áp phích JPEG (bytes): ảnh chân dung trên nền, dải dưới ghi danh xưng, họ tên, chức vụ."""
    regular, bold = _font_paths()
    poster = _background()

    box_width, box_height = PHOTO_BOX[2] - PHOTO_BOX[0], PHOTO_BOX[3] - PHOTO_BOX[1]
    portrait = ImageOps.fit(photo, (box_width, box_height), centering=(0.5, 0.2))
    poster.paste(portrait, PHOTO_BOX[:2], portrait)

    band = Image.new("RGBA", (POSTER_SIZE[0], POSTER_SIZE[1] - BAND_TOP), (40, 28, 6, 222))
    poster.alpha_composite(band, (0, BAND_TOP))

    draw = ImageDraw.Draw(poster)
    max_width = POSTER_SIZE[0] - 60
    name_line = f"{SALUTATION_LABELS[salutation]} {full_name}".upper()
    center = POSTER_SIZE[0] / 2
    draw.text((center, BAND_TOP + 48), name_line, anchor="mm", fill=(246, 220, 138),
              font=_fit_font(draw, name_line, bold, 44, max_width))
    draw.text((center, BAND_TOP + 103), subtitle, anchor="mm", fill=(255, 255, 255),
              font=_fit_font(draw, subtitle, regular, 30, max_width))

    output = io.BytesIO()
    poster.convert("RGB").save(output, format="JPEG", quality=90)
    return output.getvalue()


class _PosterEmail(EmailMultiAlternatives):
    """Thư HTML có ảnh áp phích nhúng (multipart/related)."""

    poster = b""
    poster_cid = ""

    def message(self, *args, **kwargs):
        message = super().message(*args, **kwargs)
        message.get_body(preferencelist=("html",)).add_related(
            self.poster, maintype="image", subtype="jpeg", cid=self.poster_cid,
            disposition="inline", filename="nhan-su-moi.jpg",
        )
        return message


def send_announcement(recipients, salutation, full_name, subtitle, poster):
    """Gửi một thư tới toàn bộ địa chỉ nhóm. Trả về True khi máy chủ thư nhận."""
    caption = f"{SALUTATION_LABELS[salutation]} {full_name.upper()} - {subtitle}"
    cid = make_msgid(domain="qlvb")
    email = _PosterEmail(
        subject=EMAIL_SUBJECT,
        body=caption,
        from_email=getattr(settings, "NEW_STAFF_EMAIL_FROM", "") or None,
        to=recipients,
        connection=_mail_connection(),
    )
    email.attach_alternative(
        f'<p style="margin:0;text-align:center"><img src="cid:{cid[1:-1]}" '
        f'alt="{html.escape(caption)}" style="max-width:100%;height:auto"></p>',
        "text/html",
    )
    email.poster = poster
    email.poster_cid = cid
    try:
        return email.send() == 1
    except Exception as exc:  # noqa: BLE001 — mọi lỗi SMTP đều báo "gửi lỗi", không lộ chi tiết máy chủ
        logger.warning("New staff announcement delivery failed (%s)", type(exc).__name__)
        return False
