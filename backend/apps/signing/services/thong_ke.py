"""Thống kê thời gian ký theo từng cấp của quy trình, để thấy hồ sơ thường dừng ở đâu."""

from django.db.models import Q
from django.utils import timezone

from .. import enums
from ..models import SigningRequestStep
from . import lich_lam_viec


def _tom_tat(muc):
    """Thay các tổng cộng dồn bằng số trung bình và tỷ lệ; None khi chưa có cấp nào ký xong."""
    giay = muc.pop("tong_giay")
    xet = muc["da_ky"] + muc.pop("cho_tre")
    muc["gio_trung_binh"] = round(giay / muc["da_ky"] / 3600, 1) if muc["da_ky"] else None
    muc["ty_le_tre"] = round(muc["tre_han"] * 100 / xet, 1) if xet else 0.0
    return muc


def thoi_gian_ky(ho_so, bay_gio=None):
    """
    Thời gian ký của các cấp thuộc `ho_so` (queryset hồ sơ), mọi lượt trình, tính theo giờ làm việc.

    - Trung bình chỉ gồm cấp đã ký xong, từ lúc mở tới lúc xong; cấp dừng vì trả lại, từ chối hay hủy không tính.
    - Trễ hạn gồm cấp ký xong sau hạn và cấp đang chờ đã quá hạn; tỷ lệ tính trên cấp đã ký xong và cấp đang chờ đã
      quá hạn, để cấp còn trong hạn không làm loãng.
    - Các phiên bản của một quy trình gộp chung khi cấp cùng thứ tự và cùng tên.
    """
    bay_gio = bay_gio or timezone.now()
    cap = (SigningRequestStep.objects.filter(luot_trinh__trinh_ky__in=ho_so.values("pk"), thoi_diem_mo__isnull=False)
           .filter(Q(trang_thai=enums.TrangThaiCapKy.HOAN_THANH, thoi_diem_hoan_thanh__isnull=False)
                   | Q(trang_thai=enums.TrangThaiCapKy.DANG_KY, luot_trinh__trang_thai=enums.TrangThaiLuotTrinh.CHO_KY))
           .order_by("luot_trinh__trinh_ky__quy_trinh__phien_ban", "pk")
           .values_list("luot_trinh__trinh_ky__quy_trinh__ma_quy_trinh", "luot_trinh__trinh_ky__quy_trinh__ten_quy_trinh",
                        "thu_tu", "ten_cap_ky", "thoi_diem_mo", "thoi_diem_hoan_thanh", "han_xu_ly", "trang_thai"))

    def muc_moi():
        return {"da_ky": 0, "dang_cho": 0, "tre_han": 0, "cho_tre": 0, "tong_giay": 0.0}

    chung, theo_cap = muc_moi(), {}
    for ma, ten, thu_tu, ten_cap, mo, xong, han, trang_thai in cap.iterator():
        muc = theo_cap.setdefault((ma, thu_tu, ten_cap), muc_moi())
        muc.update(ma_quy_trinh=ma, ten_quy_trinh=ten, thu_tu=thu_tu, ten_cap_ky=ten_cap)  # tên theo phiên bản mới nhất
        da_xong = trang_thai == enums.TrangThaiCapKy.HOAN_THANH
        tre = han is not None and (xong if da_xong else bay_gio) > han
        giay = lich_lam_viec.khoang_cach(mo, xong).total_seconds() if da_xong else 0
        for dich in (chung, muc):
            dich["da_ky" if da_xong else "dang_cho"] += 1
            dich["tre_han"] += tre
            dich["cho_tre"] += tre and not da_xong
            dich["tong_giay"] += giay
    ds = [_tom_tat(m) for m in theo_cap.values()]
    ds.sort(key=lambda m: (-(m["gio_trung_binh"] or 0), -m["tre_han"], m["ten_quy_trinh"], m["thu_tu"]))
    return {**_tom_tat(chung), "theo_cap": ds}
