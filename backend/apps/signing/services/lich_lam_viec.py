"""
Thời gian làm việc dùng để tính hạn ký: thứ Hai đến thứ Sáu, 08:00-12:00 và 13:00-17:00 theo giờ hệ thống, trừ ngày lễ.

Ngày lễ dương lịch cố định áp dụng mọi năm. Ngày nghỉ theo âm lịch và nghỉ bù thay đổi từng năm nên phải bổ sung vào
`NGAY_NGHI_THEO_NAM` khi có lịch nghỉ chính thức của năm đó; năm chưa bổ sung chỉ trừ ngày lễ cố định.
"""

from datetime import date, datetime, time, timedelta

from django.utils import timezone

CA_LAM_VIEC = ((time(8), time(12)), (time(13), time(17)))
MOT_NGAY = timedelta(hours=8)

# (tháng, ngày): Tết Dương lịch, 30/4, 1/5, 27/7, Quốc khánh, Ngày Văn hóa Việt Nam
NGAY_LE_CO_DINH = {(1, 1), (4, 30), (5, 1), (7, 27), (9, 2), (11, 24)}
NGAY_NGHI_THEO_NAM = {
    2027: {
        date(2027, 2, 4), date(2027, 2, 5), date(2027, 2, 8), date(2027, 2, 9), date(2027, 2, 10),  # Tết Nguyên đán
        date(2027, 4, 16),  # Giỗ Tổ Hùng Vương
        date(2027, 5, 3),  # nghỉ bù 1/5
        date(2027, 9, 3),  # Quốc khánh, ngày liền kề
    },
}


def la_ngay_lam_viec(ngay):
    return (ngay.weekday() < 5 and (ngay.month, ngay.day) not in NGAY_LE_CO_DINH
            and ngay not in NGAY_NGHI_THEO_NAM.get(ngay.year, ()))


def _cac_ca(tu):
    """Các ca làm việc (bắt đầu, kết thúc) từ thời điểm `tu` trở đi, ca đang diễn ra bị cắt từ `tu`."""
    tu = timezone.localtime(tu)
    ngay = tu.date()
    while True:
        if la_ngay_lam_viec(ngay):
            for bat_dau, ket_thuc in CA_LAM_VIEC:
                bat_dau, ket_thuc = (timezone.make_aware(datetime.combine(ngay, gio)) for gio in (bat_dau, ket_thuc))
                if ket_thuc > tu:
                    yield max(bat_dau, tu), ket_thuc
        ngay += timedelta(days=1)


def cong_thoi_gian(tu, thoi_luong):
    """Thời điểm sau `thoi_luong` thời gian làm việc kể từ `tu` (ngoài giờ thì tính từ đầu ca kế tiếp)."""
    if thoi_luong <= timedelta(0):
        return tu
    for bat_dau, ket_thuc in _cac_ca(tu):
        if thoi_luong <= ket_thuc - bat_dau:
            return bat_dau + thoi_luong
        thoi_luong -= ket_thuc - bat_dau


def cong_ngay(tu, so_ngay):
    return cong_thoi_gian(tu, MOT_NGAY * so_ngay)


def khoang_cach(tu, den):
    """Thời gian làm việc nằm giữa hai thời điểm; 0 khi `den` không sau `tu`."""
    tong = timedelta(0)
    if den <= tu:
        return tong
    for bat_dau, ket_thuc in _cac_ca(tu):
        if bat_dau >= den:
            return tong
        tong += min(ket_thuc, den) - bat_dau
