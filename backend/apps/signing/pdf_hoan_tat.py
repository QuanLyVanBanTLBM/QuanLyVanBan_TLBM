"""
Dựng tệp PDF hoàn tất của lượt trình — phần lõi Phase 10 (#80; plan mục 3.2 "Phẳng hóa").

Đầu vào: bytes tệp gốc đã khóa, nội dung bằng chứng đã chốt và mã băm bằng chứng. Đầu ra là tệp mới:
- giữ nguyên nội dung mọi trang gốc, thêm một dòng nhận diện "bản duyệt nội bộ, chưa phát hành" ở chân trang;
- nối trang phê duyệt (thông tin hồ sơ, mã băm tệp gốc, các cấp, người ký, thời điểm ký, dấu vân tay khóa);
- đính kèm `bang-chung-<lượt>.json` (JSON chuẩn hóa) để xác minh ngoại tuyến.

MVP chưa dán ảnh chữ ký theo tọa độ: chưa có nguồn ảnh chữ ký cá nhân (Nhóm 7, #67 mục 2) và chưa chốt hệ tọa độ.
Tệp không nhúng chữ ký số, không thay cho văn bản ban hành.

Phông chữ phải có dấu tiếng Việt: `SIGNING_PDF_FONT` (và `SIGNING_PDF_FONT_BOLD`, tùy chọn) hoặc tự dò phông hệ
thống phổ biến (DejaVu Sans, Noto Sans, Liberation Sans, Arial). Không có thì lỗi `thieu_phong_chu`.
"""

import hashlib
import io
import os
from datetime import datetime
from functools import lru_cache
from zoneinfo import ZoneInfo

from django.conf import settings

from .services.bang_chung import ma_hoa_chuan

KY_TU_KIEM_TRA = "ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ"

UNG_VIEN_PHONG_CHU = [
    # Ưu tiên phông Times New Roman chuẩn thể thức văn bản hành chính (Nghị định 30/2020/NĐ-CP)
    (r"C:\Windows\Fonts\times.ttf", r"C:\Windows\Fonts\timesbd.ttf"),
    ("/usr/share/fonts/truetype/msttcorefonts/times.ttf", "/usr/share/fonts/truetype/msttcorefonts/timesbd.ttf"),
    ("/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman.ttf",
     "/usr/share/fonts/truetype/msttcorefonts/Times_New_Roman_Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf",
     "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation2/LiberationSerif-Regular.ttf",
     "/usr/share/fonts/truetype/liberation2/LiberationSerif-Bold.ttf"),
    ("/System/Library/Fonts/Supplemental/Times New Roman.ttf",
     "/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf"),
    ("/Library/Fonts/Times New Roman.ttf", "/Library/Fonts/Times New Roman Bold.ttf"),
    # Phông dự phòng khi hệ thống chưa cài đặt Times New Roman:
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/dejavu/DejaVuSans.ttf", "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
     "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
    (r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\arialbd.ttf"),
    ("/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    ("/Library/Fonts/Arial.ttf", "/Library/Fonts/Arial Bold.ttf"),
]

VAI_TRO = {"KY_CHINH": "Ký chính"}

# Độ đệm nền trắng quanh khung ký (pt): 25% mỗi cạnh, tối thiểu 1,5, tối đa 20 (ngang) / 14 (dọc)
DEM_NEN_TI_LE = 0.25
DEM_NEN_TOI_THIEU = 1.5
DEM_NEN_TOI_DA_X = 20.0
DEM_NEN_TOI_DA_Y = 14.0


class LoiTaoTep(Exception):
    def __init__(self, ma, chi_tiet=""):
        super().__init__(f"{ma}: {chi_tiet}" if chi_tiet else ma)
        self.ma = ma


def _du_tieng_viet(path):
    from reportlab.pdfbase.ttfonts import TTFont

    try:
        bang_ma = TTFont("_kiem_tra", path).face.charToGlyph
    except Exception:  # noqa: BLE001 — tệp phông hỏng/không đọc được thì bỏ qua ứng viên
        return False
    return all(ord(c) in bang_ma for c in KY_TU_KIEM_TRA)


def tim_phong_chu():
    """(đường dẫn thường, đường dẫn đậm) hoặc None. Phông cấu hình được dùng nguyên; phông tự dò phải đủ dấu."""
    cau_hinh = getattr(settings, "SIGNING_PDF_FONT", "")
    if cau_hinh:
        if not os.path.isfile(cau_hinh):
            return None
        dam = getattr(settings, "SIGNING_PDF_FONT_BOLD", "") or cau_hinh
        return cau_hinh, dam if os.path.isfile(dam) else cau_hinh
    for thuong, dam in UNG_VIEN_PHONG_CHU:
        if os.path.isfile(thuong) and _du_tieng_viet(thuong):
            return thuong, dam if os.path.isfile(dam) else thuong
    return None


@lru_cache(maxsize=8)
def _dang_ky_phong(path):
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    ten = "SigningVN-" + hashlib.sha1(path.encode("utf-8")).hexdigest()[:10]
    pdfmetrics.registerFont(TTFont(ten, path))
    return ten


def _phong_chu():
    duong_dan = tim_phong_chu()
    if duong_dan is None:
        raise LoiTaoTep("thieu_phong_chu", "Không có phông chữ tiếng Việt (đặt SIGNING_PDF_FONT).")
    return _dang_ky_phong(duong_dan[0]), _dang_ky_phong(duong_dan[1])


# Lệnh tô nét -> lệnh tương đương không tô nét (giữ nguyên phần tô nền nếu có).
_BO_NET = {"S": "n", "s": "n", "B": "f", "B*": "f*", "b": "f", "b*": "f*"}
_LENH_DUONG = {"m", "l", "c", "v", "y", "re", "h"}
# Đường nét đứt có bao quanh lớn hơn tỉ lệ này diện tích trang không phải khung placeholder (vd. viền trang).
TI_LE_DIEN_TICH_TOI_DA = 0.5


def _nhan_ma_tran(a, b):
    """Ma trận PDF [a b c d e f] (hàng-vectơ): kết quả = a × b."""
    return [
        a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
    ]


def _diem(m, x, y):
    return m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]


def _toa_do_duong(lenh, toan_hang):
    """Các điểm (x, y) mà lệnh dựng đường tham chiếu, trong hệ tọa độ hiện hành (chưa nhân ma trận)."""
    v = [float(x) for x in toan_hang]
    if lenh in ("m", "l"):
        return [(v[0], v[1])]
    if lenh == "c":
        return [(v[0], v[1]), (v[2], v[3]), (v[4], v[5])]
    if lenh in ("v", "y"):
        return [(v[0], v[1]), (v[2], v[3])]
    if lenh == "re":
        return [(v[0], v[1]), (v[0] + v[2], v[1] + v[3])]
    return []


def _gao_nhau(hop, vung):
    return hop[0] <= vung[2] and hop[2] >= vung[0] and hop[1] <= vung[3] and hop[3] >= vung[1]


def go_net_dut_trong_vung(trang, vung_ky):
    """Bỏ lệnh tô nét của các đường NÉT ĐỨT (lệnh `d` có mảng khác rỗng) giao với một trong các vùng khung ký.

    `vung_ky`: [(x0, y0, x1, y1)] theo điểm PDF của trang. Chỉ sửa luồng nội dung của `trang` trong bản đang dựng
    (tệp gốc không đổi). Lệnh tô nét đổi thành `n` (hoặc `f` khi vừa tô vừa nét), nên chữ và đường liền lân cận
    giữ nguyên. Trả số đường đã bỏ nét.

    Giới hạn: chỉ xử lý nét đứt khai báo trực tiếp trong luồng nội dung của trang (`d`, hoặc `/D` trong ExtGState
    qua `gs`); nét đứt nằm trong Form XObject (`Do`) không bị đụng tới. Đường có bao quanh phủ hơn một nửa
    diện tích trang (viền trang) được giữ nguyên.
    """
    from pypdf.generic import ContentStream, NameObject

    if not vung_ky:
        return 0
    contents = trang.get_contents()
    if contents is None:
        return 0
    cs = ContentStream(contents, trang.pdf)
    hop_trang = trang.mediabox
    dien_tich_trang = float(hop_trang.width) * float(hop_trang.height)
    ext = {}
    tai_nguyen = trang.get("/Resources")
    if tai_nguyen is not None:
        ext = (tai_nguyen.get_object().get("/ExtGState") or {})
        ext = ext.get_object() if hasattr(ext, "get_object") else ext

    ma_tran, net_dut, ngan_xep = [1, 0, 0, 1, 0, 0], False, []
    diem, bat_dau, so_duong = [], None, 0
    thao_tac = cs.operations
    for i, (toan_hang, lenh) in enumerate(thao_tac):
        lenh = lenh.decode("latin1") if isinstance(lenh, bytes) else str(lenh)
        if lenh == "q":
            ngan_xep.append((ma_tran, net_dut))
        elif lenh == "Q":
            if ngan_xep:
                ma_tran, net_dut = ngan_xep.pop()
        elif lenh == "cm" and len(toan_hang) == 6:
            ma_tran = _nhan_ma_tran([float(x) for x in toan_hang], ma_tran)
        elif lenh == "d" and len(toan_hang) == 2:
            net_dut = len(toan_hang[0]) > 0 and any(float(x) > 0 for x in toan_hang[0])
        elif lenh == "gs" and toan_hang:
            try:
                dash = ext[toan_hang[0]].get_object().get("/D")
                if dash is not None:
                    net_dut = len(dash.get_object()[0]) > 0
            except (KeyError, AttributeError, IndexError, TypeError):
                pass
        elif lenh in _LENH_DUONG:
            if bat_dau is None:
                bat_dau = i
            diem += [_diem(ma_tran, x, y) for x, y in _toa_do_duong(lenh, toan_hang)]
        elif lenh in _BO_NET or lenh in ("f", "F", "f*", "n"):
            if lenh in _BO_NET and net_dut and diem:
                xs, ys = [p[0] for p in diem], [p[1] for p in diem]
                hop = (min(xs), min(ys), max(xs), max(ys))
                dien_tich = (hop[2] - hop[0]) * (hop[3] - hop[1])
                if dien_tich <= dien_tich_trang * TI_LE_DIEN_TICH_TOI_DA and any(_gao_nhau(hop, v) for v in vung_ky):
                    thao_tac[i] = (toan_hang, _BO_NET[lenh].encode())
                    so_duong += 1
            diem, bat_dau = [], None

    if so_duong:
        trang.replace_contents(cs)
    return so_duong


def _gio_vn(iso):
    if not iso:
        return ""
    dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return dt.astimezone(ZoneInfo(settings.TIME_ZONE)).strftime("%d/%m/%Y %H:%M:%S")


def _khoi_chu_ky(c, khung, nguoi_ky, anh, phong, phong_dam):
    """Dán ảnh chữ ký và họ tên người ký vào khung theo chuẩn thể thức văn bản hành chính (Nghị định 30/2020/NĐ-CP):
    - Ảnh chữ ký đặt ở phần trên.
    - Họ và tên người ký đặt ở dưới chữ ký: in đậm, full in hoa, màu đen chuẩn văn bản.
    - Tự động co cỡ chữ nếu tên dài để vừa khít chiều rộng khung, đảm bảo không bao giờ xuống dòng.
    - Không vẽ khung viền hộp chữ nhật bao quanh chữ ký (loại bỏ ô màu xanh / c.rect).
    """
    from reportlab.lib.colors import Color
    from reportlab.lib.utils import ImageReader

    x, y, rong, cao = khung

    # Tô nền trắng lót khung ký cộng độ đệm để che khung nét đứt placeholder có sẵn trong văn bản gốc.
    # Placeholder thường rộng hơn và lệch so với khung ký nên độ đệm tính theo tỉ lệ kích thước khung,
    # có sàn 1,5pt và trần để không che nhầm văn bản lân cận.
    dem_x = min(max(rong * DEM_NEN_TI_LE, DEM_NEN_TOI_THIEU), DEM_NEN_TOI_DA_X)
    dem_y = min(max(cao * DEM_NEN_TI_LE, DEM_NEN_TOI_THIEU), DEM_NEN_TOI_DA_Y)
    c.setFillColor(Color(1, 1, 1))
    c.rect(x - dem_x, y - dem_y, rong + 2 * dem_x, cao + 2 * dem_y, fill=1, stroke=0)

    c.setFillColor(Color(0, 0, 0))

    ten_in_hoa = str(nguoi_ky.get("ten_nguoi_ky") or "").strip().upper()

    # Tính cỡ chữ khởi điểm theo chiều cao khung, tự co nếu tên dài để luôn trên 1 dòng
    co_chu = max(5.5, min(10.5, cao * 0.22))
    chieu_rong_toi_da = max(rong * 0.95, 10.0)
    if ten_in_hoa:
        while co_chu > 4.0 and c.stringWidth(ten_in_hoa, phong_dam, co_chu) > chieu_rong_toi_da:
            co_chu -= 0.25

    cao_dong = co_chu * 1.3

    if anh:
        # Ảnh ở trên, tên người ký ở dưới chữ ký
        cao_anh = max(cao - cao_dong - co_chu * 0.25, 1)
        y_anh = y + cao_dong + co_chu * 0.25
        c.drawImage(
            ImageReader(io.BytesIO(anh)),
            x,
            y_anh,
            rong,
            cao_anh,
            preserveAspectRatio=True,
            anchor="c",
            mask="auto",
        )
        if ten_in_hoa:
            c.setFont(phong_dam, co_chu)
            c.drawCentredString(x + rong / 2, y + co_chu * 0.2, ten_in_hoa)
        return

    # Fallback khi chưa có ảnh chữ ký: không vẽ viền ô vuông (bỏ ô màu xanh), in chữ ký duyệt trang nhã
    dong_chu = [d for d in ("ĐÃ KÝ DUYỆT", ten_in_hoa, nguoi_ky.get("ten_chuc_vu") or "") if d]
    for i, dong in enumerate(dong_chu):
        font = phong_dam if i in (0, 1) else phong
        size = co_chu if i == 1 else max(co_chu * 0.85, 4.5)
        c.setFont(font, size)
        c.drawCentredString(x + rong / 2, y + cao - (i + 1) * cao_dong, dong[:60])


def _ghi_vung_khung(vung_theo_trang, vi_tri, tong_so_trang):
    """Ghi khung ký (mọi người ký, kể cả chưa ký) vào danh sách theo trang để gỡ nét đứt placeholder."""
    if not vi_tri or not vi_tri.get("trang_ky"):
        return
    trang = min(int(vi_tri["trang_ky"]), tong_so_trang)
    vung_theo_trang.setdefault(trang, []).append(vi_tri)


def _vung_trang(danh_sach_vi_tri, hop):
    """Khung ký (% gốc trên-trái) -> (x0, y0, x1, y1) theo điểm PDF (gốc dưới-trái, đã cộng lệch hộp trang)."""
    rong, cao = float(hop.width), float(hop.height)
    dx, dy = float(hop.left), float(hop.bottom)
    ket_qua = []
    for vt in danh_sach_vi_tri:
        x = float(vt["toa_do_x"]) / 100 * rong
        w = float(vt["chieu_rong_khung"]) / 100 * rong
        h = float(vt["chieu_cao_khung"]) / 100 * cao
        y = cao - float(vt["toa_do_y"]) / 100 * cao - h
        ket_qua.append((x + dx, y + dy, x + w + dx, y + h + dy))
    return ket_qua


def _lop_phu(rong, cao, dong_chan, khoi_ky, phong, phong_dam):
    """Lớp phủ một trang: dòng nhận diện ở chân trang và các khối chữ ký đặt trên trang đó."""
    from reportlab.lib.colors import Color
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(rong, cao))
    for vi_tri, nguoi_ky, anh in khoi_ky:
        # Tỷ lệ % theo trang, gốc trên-trái (UI) -> điểm PDF, gốc dưới-trái
        x = float(vi_tri["toa_do_x"]) / 100 * rong
        w = float(vi_tri["chieu_rong_khung"]) / 100 * rong
        h = float(vi_tri["chieu_cao_khung"]) / 100 * cao
        y = cao - float(vi_tri["toa_do_y"]) / 100 * cao - h
        _khoi_chu_ky(c, (x, y, w, h), nguoi_ky, anh, phong, phong_dam)
    c.setFont(phong, 7)
    c.setFillColor(Color(0.55, 0.1, 0.1))
    c.drawCentredString(rong / 2, 10, dong_chan)
    c.save()
    return buf.getvalue()


def _nhan_so(ho_so):
    """Số hồ sơ in trên tệp: `#59`, hoặc `#59 v2` cho phiên bản chuyển đơn vị."""
    so = f"#{ho_so.get('so_ho_so', ho_so['id'])}"
    return f"{so} v{ho_so['so_ban_chuyen']}" if ho_so.get("so_ban_chuyen", 1) > 1 else so


def _trang_phe_duyet(noi_dung, ma_bam_bang_chung, phong, phong_dam):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from xml.sax.saxutils import escape

    thuong = ParagraphStyle("thuong", fontName=phong, fontSize=9, leading=12)
    nho = ParagraphStyle("nho", parent=thuong, fontSize=7.5, leading=10, textColor=colors.HexColor("#444444"))
    dam = ParagraphStyle("dam", parent=thuong, fontName=phong_dam)
    tieu_de = ParagraphStyle("tieu_de", parent=dam, fontSize=14, leading=18, alignment=1)
    nhan = ParagraphStyle("nhan", parent=dam, fontSize=11, leading=15, alignment=1,
                          textColor=colors.HexColor("#8b1a1a"))

    def p(text, style=thuong):
        return Paragraph(escape(str(text or "")), style)

    ho_so, luot = noi_dung["ho_so"], noi_dung["luot_trinh"]
    van_ban = ho_so.get("van_ban") or {}
    mo_ta_vb = " — ".join(x for x in (van_ban.get("so_hieu"), van_ban.get("trich_yeu")) if x)
    quy_trinh = ho_so["quy_trinh"]
    thong_tin = [
        ("Hồ sơ trình ký", f"{_nhan_so(ho_so)} — lượt {luot['so_luot']}"),
        ("Văn bản trình ký", mo_ta_vb or (f"Văn bản #{ho_so['van_ban_id']}" if ho_so.get("van_ban_id") else "—")),
        ("Quy trình", f"{quy_trinh['ma']} — {quy_trinh['ten']} (phiên bản {quy_trinh['phien_ban']})"),
        ("Người trình", ho_so["nguoi_tao"]["ten"]),
        ("Gửi lúc", _gio_vn(luot["thoi_diem_gui"])),
        ("Hoàn tất duyệt lúc", _gio_vn(luot["thoi_diem_hoan_thanh"])),
        ("SHA-256 tệp gốc", luot["ma_bam_tai_lieu"]),
    ]
    bang_tt = Table([[p(k, dam), p(v)] for k, v in thong_tin], colWidths=[40 * mm, 130 * mm])
    bang_tt.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"),
                                 ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#cccccc"))]))

    dong = [[p(h, dam) for h in ("Cấp", "Người ký", "Vai trò", "Thời điểm ký", "Ghi chú")]]
    for cap in noi_dung["cap_ky"]:
        for n in cap["nguoi_ky"]:
            ck = n["chu_ky"] or {}
            ten = escape(n["ten_nguoi_ky"]) + (f"<br/>{escape(n['ten_chuc_vu'])}" if n.get("ten_chuc_vu") else "")
            ghi_chu = ("Trễ hạn. " if ck.get("ky_tre_han") else "") + (ck.get("ghi_chu_ky") or "")
            dong.append([p(f"{cap['cap_ky']}. {cap['ten_cap_ky']}"), Paragraph(ten, thuong),
                         p(VAI_TRO.get(n["vai_tro_ky"], n["vai_tro_ky"])), p(_gio_vn(ck.get("ngay_ky"))), p(ghi_chu)])
    bang_ky = Table(dong, colWidths=[34 * mm, 50 * mm, 20 * mm, 32 * mm, 34 * mm], repeatRows=1)
    bang_ky.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#eeeeee")),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#999999")),
    ]))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm,
                            bottomMargin=18 * mm, title=f"Trang phê duyệt nội bộ — hồ sơ {_nhan_so(ho_so)}")
    doc.build([
        p("TRANG PHÊ DUYỆT NỘI BỘ", tieu_de), Spacer(1, 3 * mm),
        p(noi_dung["nhan_dien"], nhan),
        p("Tệp này chưa cấp số, chưa ký số pháp lý và không thay cho văn bản ban hành.", nho), Spacer(1, 5 * mm),
        bang_tt, Spacer(1, 6 * mm), p("Các cấp ký duyệt", dam), Spacer(1, 2 * mm), bang_ky, Spacer(1, 6 * mm),
        p(f"Mã băm bằng chứng (SHA-256): {ma_bam_bang_chung}", nho),
        p("Các trang trước là nguyên văn tệp gốc, chỉ thêm dòng nhận diện ở chân trang. Việc duyệt được xác nhận "
          "bằng PIN của người ký; bản ghi xác nhận và ảnh chữ ký đính kèm trong tệp "
          f"bang-chung-{luot['id']}.json và xem được qua API /api/v1/signing/trinh-ky/{ho_so['id']}/bang-chung/.",
          nho),
    ])
    return buf.getvalue()


def dung_tep_hoan_tat(tep_goc: bytes, noi_dung: dict, ma_bam_bang_chung: str, anh_chu_ky=None) -> bytes:
    """`anh_chu_ky`: {id chữ ký: bytes PNG snapshot} đã kiểm mã băm theo bằng chứng."""
    from pypdf import PdfReader, PdfWriter, Transformation
    from pypdf.errors import PdfReadError

    anh_chu_ky = anh_chu_ky or {}
    phong, phong_dam = _phong_chu()
    try:
        reader = PdfReader(io.BytesIO(tep_goc))
        if reader.is_encrypted and not reader.decrypt(""):
            raise LoiTaoTep("tep_goc_bi_ma_hoa", "Tệp gốc có mật khẩu.")
        trang_goc = list(reader.pages)
    except (PdfReadError, ValueError, KeyError, TypeError) as exc:
        raise LoiTaoTep("tep_goc_khong_doc_duoc", str(exc)) from exc

    ho_so, luot = noi_dung["ho_so"], noi_dung["luot_trinh"]
    dong_chan = (f"{noi_dung['nhan_dien']} · Hồ sơ trình ký {_nhan_so(ho_so)}, lượt {luot['so_luot']} · "
                 f"Mã bằng chứng {ma_bam_bang_chung[:16]}")
    khoi_theo_trang = {}
    vung_theo_trang = {}
    tong_so_trang = len(trang_goc)
    fallback_dem = 0
    for cap in noi_dung["cap_ky"]:
        for n in cap["nguoi_ky"]:
            _ghi_vung_khung(vung_theo_trang, n.get("vi_tri"), tong_so_trang)
            if n.get("chu_ky"):
                vt = n.get("vi_tri")
                if not vt or not vt.get("trang_ky"):
                    y_pos = max(10, 75 - fallback_dem * 12)
                    fallback_dem += 1
                    vt = {
                        "trang_ky": tong_so_trang,
                        "toa_do_x": "60",
                        "toa_do_y": str(y_pos),
                        "chieu_rong_khung": "30",
                        "chieu_cao_khung": "10",
                    }
                trang_target = min(int(vt.get("trang_ky", tong_so_trang)), tong_so_trang)
                khoi_theo_trang.setdefault(trang_target, []).append(
                    (vt, n, anh_chu_ky.get(n["chu_ky"]["id"])))
    writer = PdfWriter()
    for so, trang in enumerate(trang_goc, start=1):
        trang = writer.add_page(trang)
        trang.transfer_rotation_to_content()
        hop = trang.mediabox
        go_net_dut_trong_vung(trang, _vung_trang(vung_theo_trang.get(so, []), hop))
        lop = _lop_phu(float(hop.width), float(hop.height), dong_chan, khoi_theo_trang.get(so, []), phong, phong_dam)
        trang.merge_transformed_page(PdfReader(io.BytesIO(lop)).pages[0],
                                     Transformation().translate(float(hop.left), float(hop.bottom)))
    for trang in PdfReader(io.BytesIO(_trang_phe_duyet(noi_dung, ma_bam_bang_chung, phong, phong_dam))).pages:
        writer.add_page(trang)
    writer.add_attachment(f"bang-chung-{luot['id']}.json", ma_hoa_chuan(noi_dung))
    writer.add_metadata({"/Title": f"Bản duyệt nội bộ — hồ sơ trình ký {_nhan_so(ho_so)}",
                         "/Subject": noi_dung["nhan_dien"], "/Producer": "QLVB TLBM — Trình ký"})
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def dung_tep_da_ky_tien_trinh(tep_goc: bytes, noi_dung: dict, anh_chu_ky=None) -> bytes:
    """Dựng tệp PDF chứa các chữ ký đã hoàn tất tính đến giai đoạn hiện tại (không kèm trang phê duyệt và file đính kèm json).
    - Giữ nguyên các trang gốc;
    - Dán chữ ký của các người ký đã có chữ ký (`n.get("chu_ky")`);
    - Vị trí của người ký chưa ký để trống theo nguyên bản của tệp gốc.
    """
    from pypdf import PdfReader, PdfWriter, Transformation
    from pypdf.errors import PdfReadError

    anh_chu_ky = anh_chu_ky or {}
    phong, phong_dam = _phong_chu()
    try:
        reader = PdfReader(io.BytesIO(tep_goc))
        if reader.is_encrypted and not reader.decrypt(""):
            raise LoiTaoTep("tep_goc_bi_ma_hoa", "Tệp gốc có mật khẩu.")
        trang_goc = list(reader.pages)
    except (PdfReadError, ValueError, KeyError, TypeError) as exc:
        raise LoiTaoTep("tep_goc_khong_doc_duoc", str(exc)) from exc

    ho_so, luot = noi_dung["ho_so"], noi_dung["luot_trinh"]
    dong_chan = f"{noi_dung['nhan_dien']} · Hồ sơ trình ký {_nhan_so(ho_so)}, lượt {luot['so_luot']}"
    khoi_theo_trang = {}
    vung_theo_trang = {}
    tong_so_trang = len(trang_goc)
    fallback_dem = 0
    for cap in noi_dung["cap_ky"]:
        for n in cap["nguoi_ky"]:
            _ghi_vung_khung(vung_theo_trang, n.get("vi_tri"), tong_so_trang)
            if n.get("chu_ky"):
                vt = n.get("vi_tri")
                if not vt or not vt.get("trang_ky"):
                    y_pos = max(10, 75 - fallback_dem * 12)
                    fallback_dem += 1
                    vt = {
                        "trang_ky": tong_so_trang,
                        "toa_do_x": "60",
                        "toa_do_y": str(y_pos),
                        "chieu_rong_khung": "30",
                        "chieu_cao_khung": "10",
                    }
                trang_target = min(int(vt.get("trang_ky", tong_so_trang)), tong_so_trang)
                khoi_theo_trang.setdefault(trang_target, []).append(
                    (vt, n, anh_chu_ky.get(n["chu_ky"]["id"])))
    writer = PdfWriter()
    for so, trang in enumerate(trang_goc, start=1):
        trang = writer.add_page(trang)
        trang.transfer_rotation_to_content()
        hop = trang.mediabox
        go_net_dut_trong_vung(trang, _vung_trang(vung_theo_trang.get(so, []), hop))
        lop = _lop_phu(float(hop.width), float(hop.height), dong_chan, khoi_theo_trang.get(so, []), phong, phong_dam)
        trang.merge_transformed_page(PdfReader(io.BytesIO(lop)).pages[0],
                                     Transformation().translate(float(hop.left), float(hop.bottom)))
    writer.add_metadata({"/Title": f"Bản ký tiến trình — hồ sơ trình ký {_nhan_so(ho_so)}",
                         "/Subject": noi_dung["nhan_dien"], "/Producer": "QLVB TLBM — Trình ký"})
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()

