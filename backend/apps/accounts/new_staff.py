"""
Giới thiệu nhân sự mới (#872): gửi thư chào mừng kèm ảnh chân dung tới các hộp thư nhóm.

Thư dùng cùng khung với thư chúc mừng sinh nhật. Ảnh gốc không lưu; bản thu nhỏ giữ trong thư mục riêng tư
30 ngày để hiện trên thiệp 3D.
"""
import base64
import io
import logging
import time
from email.utils import make_msgid
from pathlib import Path
from typing import NamedTuple
from urllib.parse import urlencode

from django.conf import settings
from django.core import signing
from django.core.exceptions import ImproperlyConfigured, ValidationError as DjangoValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.template.loader import render_to_string
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError

from birthdays.services import build_card_url
from birthdays.templates_service import EMAIL_LAYOUT_THEMES

from .models import Employee, NewStaffAnnouncement
from .otp_service import _mail_connection

logger = logging.getLogger(__name__)

EMAIL_SUBJECT = "TCT CP BAO HIEM BAO LONG GIOI THIEU NHAN SU MOI"
MAX_RECIPIENTS = 20
MAX_PHOTO_BYTES = 2 * 1024 * 1024
MAX_PHOTO_PIXELS = 25_000_000
ALLOWED_PHOTO_FORMATS = ("JPEG", "PNG")

# Kích thước ảnh hiển thị trong thư (px); tệp ảnh gấp đôi để vẫn nét trên màn hình mật độ cao.
PHOTO_DISPLAY_SIZE = (168, 190)
PHOTO_SCALE = 2
CARD_PAGE = "new-staff"
CARD_TOKEN_SALT = "accounts.new-staff-card"
CARD_TOKEN_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
CONSOLE_BACKEND = "django.core.mail.backends.console.EmailBackend"
# Mã lưu trong bảng là ONG/BA theo DDL; trong thư và thiệp dùng cách gọi thân mật.
SALUTATION_LABELS = {"ONG": "anh", "BA": "chị"}

# Bộ màu của thư sinh nhật; mã 10 đổi sang tím vì màu gốc gần trùng mã 04, khó phân biệt hai mẫu.
EMAIL_THEMES = {**EMAIL_LAYOUT_THEMES, "10": {"header": "#5B2A86", "accent": "#F2C94C", "surface": "#F8F3FC"}}


class Greeting(NamedTuple):
    """Một mẫu thư. `text` là câu giới thiệu với mọi người trong thư, `card_text` là lời nói với người mới trên thiệp."""

    label: str
    title: str
    look: str  # Mã màu trong EMAIL_THEMES, cũng là mã kiểu thiệp trong new-staff.html.
    photo_side: str  # Vị trí ảnh trong thư: right, left, center.
    is_dark: bool  # Đầu thư nền đậm chữ trắng hay nền nhạt chữ đậm.
    text: str
    card_text: str


# Trường thay thế trong câu: {name} (kèm danh xưng), {title} (danh xưng), {position}, {department}.
GREETINGS = {
    "1": Greeting(
        "Ngôi nhà chung", "Chào mừng đồng nghiệp mới", "02", "right", True,
        "Chào đón {name} đến với ngôi nhà chung mang tên Bảo Long. Từ nay {title} là {position} tại {department}. "
        "Chúc {title} nhiều niềm vui trong công việc.",
        "Ngôi nhà chung mang tên Bảo Long rất vui được đón {title}. Từ nay {title} là một thành viên của "
        "{department}, mọi người đều mong sớm được gặp và làm việc cùng {title}.",
    ),
    "2": Greeting(
        "Đồng nghiệp đầy tiềm năng", "Chào đón nhân sự mới", "01", "left", True,
        "Bảo Long vừa có thêm một đồng nghiệp đầy tiềm năng: {name}, {position} tại {department}. "
        "Rất mong được làm việc cùng {title}.",
        "Cả nhà rất vui được đón {title} về {department}. Mọi người tin {title} sẽ làm tốt công việc mới và có "
        "nhiều cơ hội phát huy khả năng của mình.",
    ),
    "3": Greeting(
        "Thêm một thành viên", "Chào mừng thành viên mới", "05", "center", True,
        "Đội ngũ Bảo Long vừa có thêm {name}, {position} tại {department}. Rất vui vì có {title} trong đội.",
        "Đội ngũ Bảo Long từ nay đông vui hơn vì có {title}. Mọi người ở {department} đang chờ được gặp và làm "
        "việc cùng {title}.",
    ),
    "4": Greeting(
        "Bạn đồng hành", "Chào bạn đồng hành mới", "07", "right", False,
        "Bảo Long có thêm một người bạn đồng hành: {name}, {position} tại {department}. "
        "Chúc {title} luôn tự tin và gắn bó lâu dài.",
        "Rất vui vì chặng đường sắp tới của Bảo Long có {title} cùng đi. Mọi người ở {department} sẽ luôn ở bên để "
        "cùng {title} làm việc và học hỏi.",
    ),
    "5": Greeting(
        "Gia đình Bảo Long", "Gia đình có thành viên mới", "04", "center", True,
        "Gia đình Bảo Long vừa đón {name}, {position} tại {department}. Mong {title} sớm thấy thân quen như ở nhà.",
        "Gia đình Bảo Long chào đón {title}. Ở {department}, mọi người xem nhau như người nhà, mong {title} sớm "
        "thấy thoải mái như ở nhà mình.",
    ),
    "6": Greeting(
        "Sẵn sàng hỗ trợ", "Xin chào đồng nghiệp mới", "06", "left", False,
        "Xin chào {name}, {position} tại {department}. Cần gì {title} cứ hỏi, mọi người luôn sẵn sàng hỗ trợ.",
        "Chào mừng {title} đến với {department}. Ở đây không ai phải làm một mình, lúc nào cũng có đồng nghiệp "
        "sẵn sàng hỗ trợ {title}.",
    ),
    "7": Greeting(
        "Đồng đội mới", "Chào đồng đội mới", "08", "right", True,
        "{department} vừa có thêm một đồng đội: {name}, {position}. Chúc {title} sớm bắt nhịp cùng mọi người.",
        "Rất vui được đón thêm một đồng đội ở {department}. Mọi người đều mong sớm được cùng {title} bắt tay vào việc.",
    ),
    "8": Greeting(
        "Rất vui được gặp", "Rất vui được làm quen", "10", "center", True,
        "Xin giới thiệu với cả nhà {name}, {position} tại {department}. Gặp {title}, mọi người nhớ chào một tiếng.",
        "Rất vui được làm quen với {title}. Mọi người ở {department} đều muốn sớm gặp mặt, trò chuyện và biết thêm "
        "về {title}.",
    ),
    "9": Greeting(
        "Cùng nhau phát triển", "Cùng nhau phát triển", "09", "left", False,
        "Bảo Long chào đón {name}, {position} tại {department}. Mong {title} gắn bó và cùng mọi người phát triển.",
        "Bảo Long chào đón {title} về {department}. Mong {title} gắn bó lâu dài, cùng mọi người học thêm điều mới "
        "và tiến bộ mỗi ngày.",
    ),
    "10": Greeting(
        "Đến với Bảo Long", "Chào mừng đến với Bảo Long", "03", "right", True,
        "Chào mừng {name} đến với Bảo Long trong vai trò {position} tại {department}. "
        "Chúc {title} mỗi ngày đi làm đều vui.",
        "Chào mừng {title} đến với Bảo Long. Từ nay {title} là một phần của {department}, chúc {title} mỗi ngày đi "
        "làm đều có một điều vui.",
    ),
}
DEFAULT_GREETING = "1"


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


def render_photo(photo):
    """Cắt và thu nhỏ ảnh chân dung theo khung trong thư, thêm viền trắng, trả về JPEG (bytes)."""
    size = tuple(side * PHOTO_SCALE for side in PHOTO_DISPLAY_SIZE)
    portrait = ImageOps.fit(photo, size, centering=(0.5, 0.2))
    # Ảnh PNG tách nền: đặt lên nền trắng, nếu không JPEG sẽ ra nền đen.
    canvas = Image.new("RGBA", size, "white")
    canvas.alpha_composite(portrait)
    ImageDraw.Draw(canvas).rectangle((0, 0, size[0] - 1, size[1] - 1), outline="white", width=3 * PHOTO_SCALE)
    output = io.BytesIO()
    canvas.convert("RGB").save(output, format="JPEG", quality=88)
    return output.getvalue()


def _card_photo_dir():
    # nginx chặn /media/; ảnh chỉ đọc được qua token ký của thiệp.
    return Path(settings.MEDIA_ROOT) / ".private" / "new-staff"


def save_card_photo(employee_id, photo):
    """Giữ ảnh thu nhỏ cho thiệp và xóa ảnh đã quá hạn. Lỗi đĩa chỉ làm thiệp thiếu ảnh, không ảnh hưởng thư đã gửi."""
    try:
        directory = _card_photo_dir()
        directory.mkdir(parents=True, exist_ok=True)
        expired_before = time.time() - CARD_TOKEN_MAX_AGE_SECONDS
        for path in directory.glob("*.jpg"):
            if path.stat().st_mtime < expired_before:
                path.unlink(missing_ok=True)
        path = directory / f"{employee_id}.jpg"
        path.write_bytes(photo)
        # User deploy phải đọc được để sao lưu media trước mỗi lần deploy, giống file import CBNV.
        path.chmod(0o644)
        directory.chmod(0o755)
    except OSError:
        logger.exception("Không lưu được ảnh cho thiệp chào mừng.")


def _card_photo_data_uri(employee_id):
    try:
        content = (_card_photo_dir() / f"{employee_id}.jpg").read_bytes()
    except OSError:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(content).decode("ascii")


def load_card(token):
    """Kiểm token 30 ngày rồi lấy từ DB dữ liệu tối thiểu của thiệp chào mừng."""
    payload = signing.loads(token, salt=CARD_TOKEN_SALT, max_age=CARD_TOKEN_MAX_AGE_SECONDS)
    if not isinstance(payload, dict) or payload.get("greeting") not in GREETINGS:
        raise signing.BadSignature("Invalid new staff card payload")
    record = (
        NewStaffAnnouncement.objects.select_related("employee__chuc_vu", "employee__don_vi")
        .filter(employee_id=payload.get("employee_id"), employee__is_active=True, employee__trang_thai=Employee.Status.LAM_VIEC)
        .first()
    )
    if record is None:
        raise signing.BadSignature("New staff card recipient is no longer available")
    context = build_context(record.employee, record.danh_xung, payload["greeting"])
    return {
        "title": context["title"],
        "message": context["card_message"],
        "photo": _card_photo_data_uri(record.employee_id),
        "display_name": context["display_name"],
        "salutation": SALUTATION_LABELS[record.danh_xung],
        "position": context["position"],
        "department": context["department"],
        "job_title": context["chuc_danh"],
        "brand_name": context["brand_name"],
        "organization_name": context["organization_name"],
    }


def build_context(employee, salutation, greeting=DEFAULT_GREETING):
    """Dữ liệu dùng chung cho bản HTML, bản chữ của thư và thiệp."""
    title = SALUTATION_LABELS[salutation]
    template = GREETINGS[greeting]
    position, department = employee.chuc_vu.name, employee.don_vi.ten
    fields = {
        "name": f"{title} {employee.ho_ten}", "title": title, "position": position, "department": department,
    }
    brand_name = settings.BRAND_NAME
    message = "\n\n".join([
        "Cả nhà Bảo Long thân mến,",
        template.text.format(**fields),
        f"Mọi người giúp {title} làm quen trong những ngày đầu nhé.",
    ])
    return {
        "title": template.title,
        "display_name": employee.ho_ten,
        "position": position,
        "department": department,
        "chuc_danh": (employee.chuc_danh or "").strip(),
        "brand_name": brand_name,
        "organization_name": settings.ORGANIZATION_NAME,
        "message": message,
        "card_message": template.card_text.format(**fields),
    }


def list_greetings():
    """Mẫu lời chào cho ô chọn trên biểu mẫu; chỗ thay thế hiện dạng [Họ tên] để người gửi đọc trước."""
    sample = {"name": "anh/chị [Họ tên]", "title": "anh/chị", "position": "[Chức vụ]", "department": "[Đơn vị]"}
    return [
        {
            "key": key,
            "label": template.label,
            "title": template.title,
            "text": template.text.format(**sample),
            "color": EMAIL_THEMES[template.look]["header"],
        }
        for key, template in GREETINGS.items()
    ]


def _tint(color, ratio=0.3):
    """Pha màu hex với nền trắng để làm nền nhạt cho đầu thư."""
    channels = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    return "#" + "".join(f"{round(255 - (255 - channel) * ratio):02X}" for channel in channels)


def _email_design(greeting):
    template = GREETINGS[greeting]
    theme = EMAIL_THEMES[template.look]
    return {
        "email_theme": theme,
        "photo_side": template.photo_side,
        "head_bg": theme["header"] if template.is_dark else _tint(theme["accent"]),
        "head_color": "#ffffff" if template.is_dark else theme["header"],
        "head_name_color": theme["accent"] if template.is_dark else theme["header"],
    }


def render_text(context):
    lines = [
        context["title"],
        context["display_name"],
        f"Chức vụ: {context['position']}",
        f"Đơn vị: {context['department']}",
    ]
    if context["chuc_danh"]:
        lines.append(f"Chức danh: {context['chuc_danh']}")
    lines += ["", context["message"], "", f"Mở thiệp chào mừng 3D: {context['card_url']}"]
    lines += ["", "Thân mến,", f"Ban Lãnh đạo và tập thể {context['brand_name']}"]
    return "\n".join(lines)


class _PhotoEmail(EmailMultiAlternatives):
    """Thư HTML có ảnh chân dung nhúng (multipart/related)."""

    photo = b""
    photo_cid = ""

    def message(self, *args, **kwargs):
        message = super().message(*args, **kwargs)
        message.get_body(preferencelist=("html",)).add_related(
            self.photo, maintype="image", subtype="jpeg", cid=self.photo_cid,
            disposition="inline", filename="nhan-su-moi.jpg",
        )
        return message


def _is_mail_configured():
    """Backend console chỉ in thư ra log: ngoài chế độ DEBUG thì không được coi là đã gửi."""
    mailers = getattr(settings, "MAILERS", None) or {}
    return settings.DEBUG or mailers.get("default", {}).get("BACKEND") != CONSOLE_BACKEND


def send_announcement(recipients, employee, salutation, photo, greeting=DEFAULT_GREETING):
    """Gửi một thư tới toàn bộ địa chỉ nhóm. Trả về True khi máy chủ thư nhận."""
    if not _is_mail_configured():
        logger.error("Chưa cấu hình EMAIL_HOST, không gửi được thư giới thiệu nhân sự mới.")
        return False
    try:
        card_url = build_card_url(CARD_PAGE, signing.dumps(
            {"employee_id": employee.pk, "greeting": greeting}, salt=CARD_TOKEN_SALT,
        ), query=urlencode({"mau": GREETINGS[greeting].look}))
    except ImproperlyConfigured as exc:
        logger.error("Không tạo được liên kết thiệp chào mừng: %s", exc)
        return False
    context = {**build_context(employee, salutation, greeting), "card_url": card_url}
    cid = make_msgid(domain="qlvb")
    email = _PhotoEmail(
        subject=EMAIL_SUBJECT,
        body=render_text(context),
        from_email=getattr(settings, "NEW_STAFF_EMAIL_FROM", "") or None,
        to=recipients,
        connection=_mail_connection(),
    )
    email.attach_alternative(
        render_to_string("accounts/new_staff_email.html", {
            **context,
            **_email_design(greeting),
            "photo_cid": cid[1:-1],
            "photo_width": PHOTO_DISPLAY_SIZE[0],
            "photo_height": PHOTO_DISPLAY_SIZE[1],
            # 1 px = 0,75 pt; đổi sang chuỗi để không bị định dạng số theo ngôn ngữ.
            "photo_width_pt": str(PHOTO_DISPLAY_SIZE[0] * 0.75),
            "photo_height_pt": str(PHOTO_DISPLAY_SIZE[1] * 0.75),
        }),
        "text/html",
    )
    email.photo = photo
    email.photo_cid = cid
    try:
        return email.send() == 1
    except Exception as exc:  # noqa: BLE001 — mọi lỗi SMTP đều báo "gửi lỗi", không lộ chi tiết máy chủ
        logger.warning("New staff announcement delivery failed (%s)", type(exc).__name__)
        return False
