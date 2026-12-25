"""Chuẩn hóa họ tên và chức danh CBNV để danh bạ, thư và thiệp hiển thị đồng nhất."""
import re
import unicodedata

# Ngoài chữ cái Latin và chữ số, họ tên chỉ nhận các dấu này (ví dụ "H'Hen Niê", "Y-Bhăm").
_NAME_PUNCTUATION = set(" '’-.,()_")


def _clean(value: str) -> str:
    # NFKC gộp dấu tổ hợp thành ký tự dựng sẵn và đưa chữ kiểu (toàn độ rộng, đậm, nghiêng toán học) về chữ thường.
    text = unicodedata.normalize("NFKC", value)
    text = "".join(char for char in text if unicodedata.category(char) != "Cf")
    return " ".join(text.split())


def _capitalize(match: re.Match) -> str:
    part = match[0]
    if part[0].isupper() and part[1:2].islower():
        return part
    return part[0].upper() + part[1:].lower()


def normalize_person_name(value: str) -> str:
    """Bỏ khoảng trắng thừa, viết hoa chữ cái đầu mỗi từ: "trần  THỊ my" thành "Trần Thị My"."""
    return re.sub(r"[^\W\d_]+", _capitalize, _clean(value))


def has_unsupported_name_characters(name: str) -> bool:
    """Phát hiện chữ không phải Unicode tiếng Việt, ví dụ dán từ văn bản dùng phông .VnTime ("V¨n")."""
    return any(
        not (char in _NAME_PUNCTUATION or char.isdecimal() or unicodedata.name(char, "").startswith("LATIN "))
        for char in name
    )


def normalize_job_title(value: str) -> str:
    """Bỏ khoảng trắng thừa và viết hoa chữ cái đầu tiên; giữ nguyên phần còn lại vì có thể chứa chữ viết tắt."""
    text = _clean(value)
    return text[:1].upper() + text[1:]
