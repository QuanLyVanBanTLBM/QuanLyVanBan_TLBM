/**
 * Thanh tiến trình ký: mỗi cấp một chấm, nối bằng đường.
 * Kiểu gọn (danh sách hồ sơ): chỉ hiện chấm; rê chuột, focus bàn phím hoặc chạm thì mở khung thông tin của cấp.
 * Kiểu đầy đủ (xem trước khi tạo hồ sơ): các chấm xếp ngang. Dưới 5 cấp thì tên cấp, tên người và chức vụ nằm ngay dưới
 * từng chấm; từ 5 cấp trở lên thì chấm vẫn ngang, còn tên cấp, người ký và chức vụ liệt kê dọc bên dưới.
 * Trạng thái phân biệt bằng cả biểu tượng, không chỉ bằng màu.
 */
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSigningT } from '@lib/signing/i18n';
import type { CapThanh, TrangThaiChang } from '@lib/signing/tienTrinh';

const KIEU: Record<TrangThaiChang, { lop: string; bieuTuong: string }> = {
  xong: { lop: 'border-success bg-success text-white', bieuTuong: 'fa-check' },
  dang: { lop: 'border-primary bg-primary text-white', bieuTuong: '' },
  cho: { lop: 'border-muted bg-surface text-secondary', bieuTuong: '' },
  tu_choi: { lop: 'border-danger bg-surface text-danger', bieuTuong: 'fa-xmark' },
  tra_sua: { lop: 'border-purple-border bg-purple-subtle text-purple', bieuTuong: 'fa-pen' },
  huy: { lop: 'border-border-subtle bg-surface-elevated text-muted', bieuTuong: 'fa-ban' },
};

const RONG_KHUNG = 256;
/** Từ số cấp này trở lên, thông tin người ký xếp dọc dưới hàng chấm thay vì nằm dưới từng chấm. */
export const NGUONG_XEP_DOC = 5;

function Cham({ cap }: { cap: CapThanh }) {
  const { lop, bieuTuong } = KIEU[cap.trang_thai!];
  return (
    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${lop}`}>
      {bieuTuong ? <i className={`fa-solid ${bieuTuong}`} aria-hidden="true" /> : cap.cap_ky}
    </span>
  );
}

/** Số người tối đa hiện trong khung thông tin của thanh gọn; phần còn lại gộp thành "+N người khác". */
export const SO_NGUOI_TOI_DA_TRONG_KHUNG = 3;

function DanhSachNguoi({ cap, toiDa }: { cap: CapThanh; toiDa?: number }) {
  const { t } = useSigningT();
  if (cap.nguoi.length === 0) return <div className="text-xs text-muted">{t('thanh.chuaCoNguoi')}</div>;
  const hien = toiDa ? cap.nguoi.slice(0, toiDa) : cap.nguoi;
  const conLai = cap.nguoi.length - hien.length;
  // Khung gọn: cả cấp cùng một trạng thái thì không lặp lại dòng trạng thái cho từng người
  const cungTrangThai = cap.nguoi.every((n) => n.trang_thai === cap.nguoi[0].trang_thai);
  const hienTrangThai = !(toiDa && cungTrangThai);
  return (
    <ul className="space-y-1">
      {hien.map((n) => (
        <li key={n.khoa} className="text-xs break-words">
          <span className="font-semibold text-main">{n.ten}</span>
          {n.phu && <span className="text-secondary"> · {n.phu}</span>}
          {hienTrangThai && n.trang_thai && <span className="block text-muted">{n.trang_thai}</span>}
        </li>
      ))}
      {conLai > 0 && <li className="text-xs font-semibold text-secondary">{t('thanh.nguoiKhac', { so: conLai })}</li>}
    </ul>
  );
}

/** Một chặng của thanh gọn. Khung thông tin vẽ ra `body` để không bị ô bảng cắt. */
function ChangGon({ cap }: { cap: CapThanh }) {
  const { t } = useSigningT();
  const nut = useRef<HTMLButtonElement>(null);
  const khungRef = useRef<HTMLDivElement>(null);
  // Lần tương tác gần nhất là chạm: bỏ qua mouseenter/mouseleave giả lập, để bấm vào chấm bật/tắt khung
  const bangCham = useRef(false);
  const id = useId();
  const [viTri, setViTri] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const tieuDe = t('thanh.cap', { so: cap.cap_ky, ten: cap.ten_cap_ky });
  const nhan = `${tieuDe} · ${t(`thanh.trangThai.${cap.trang_thai}`)}`;

  const mo = () => {
    const khung = nut.current?.getBoundingClientRect();
    if (!khung) return;
    const left = Math.max(8, Math.min(khung.left + khung.width / 2 - RONG_KHUNG / 2, window.innerWidth - RONG_KHUNG - 8));
    // Gần mép dưới màn hình thì mở lên trên
    setViTri(khung.bottom > window.innerHeight * 0.65
      ? { left, bottom: window.innerHeight - khung.top + 6 }
      : { left, top: khung.bottom + 6 });
  };
  const dong = () => setViTri(null);

  useEffect(() => {
    if (!viTri) return undefined;
    const dongKhi = () => setViTri(null);
    const phim = (e: KeyboardEvent) => { if (e.key === 'Escape') dongKhi(); };
    // Chạm hoặc bấm ra ngoài chấm và khung thông tin thì đóng (màn cảm ứng không có mouseleave)
    const ngoai = (e: PointerEvent) => {
      const dich = e.target as Node | null;
      if (dich && (nut.current?.contains(dich) || khungRef.current?.contains(dich))) return;
      dongKhi();
    };
    window.addEventListener('scroll', dongKhi, true);
    window.addEventListener('resize', dongKhi);
    window.addEventListener('keydown', phim);
    document.addEventListener('pointerdown', ngoai, true);
    return () => {
      window.removeEventListener('scroll', dongKhi, true);
      window.removeEventListener('resize', dongKhi);
      window.removeEventListener('keydown', phim);
      document.removeEventListener('pointerdown', ngoai, true);
    };
  }, [viTri]);

  // Bấm hoặc chạm vào chấm chỉ mở khung thông tin, không mở hộp xem nhanh của dòng
  const chan = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };

  return (
    <>
      <button ref={nut} type="button" aria-label={nhan} aria-describedby={viTri ? id : undefined}
        aria-current={cap.trang_thai === 'dang' ? 'step' : undefined}
        className="flex h-11 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full lg:h-7 lg:w-6"
        onPointerDown={(e) => { bangCham.current = e.pointerType === 'touch'; }}
        onKeyDown={() => { bangCham.current = false; }}
        onMouseEnter={() => { if (!bangCham.current) mo(); }}
        onMouseLeave={() => { if (!bangCham.current) dong(); }}
        onFocus={() => { if (!bangCham.current) mo(); }} onBlur={dong}
        onClick={(e) => { chan(e); if (bangCham.current && viTri) dong(); else mo(); }}>
        <Cham cap={cap} />
      </button>
      {viTri && createPortal(
        <div ref={khungRef} role="tooltip" id={id} onClick={chan} style={{ ...viTri, width: RONG_KHUNG }}
          className="fixed z-50 space-y-1.5 rounded-lg border border-border-subtle bg-surface p-3 text-left shadow-lg">
          <div className="text-xs font-bold text-main break-words">{tieuDe}</div>
          <div className="text-xs font-semibold text-secondary">{t(`thanh.trangThai.${cap.trang_thai}`)}</div>
          <DanhSachNguoi cap={cap} toiDa={SO_NGUOI_TOI_DA_TRONG_KHUNG} />
        </div>,
        document.body,
      )}
    </>
  );
}

/** Hàng chấm nằm ngang, nối bằng đường. `chuThich` vẽ nội dung ngay dưới từng chấm. */
function HangChamNgang({ cap, chuThich }: { cap: CapThanh[]; chuThich?: (c: CapThanh) => ReactNode }) {
  return cap.map((c, i) => (
    // Có chú thích: mỗi cột dùng chung 3 hàng của lưới (chấm, tên cấp, người ký) nên các cột luôn thẳng hàng
    <li key={c.khoa} className={chuThich ? 'row-span-3 grid min-w-0 grid-rows-subgrid text-center' : 'min-w-0 flex-1 text-center'}>
      <div className="flex items-center" aria-hidden={chuThich ? undefined : true}>
        <span className={`h-0.5 flex-1 ${i > 0 ? 'bg-muted opacity-50' : ''}`} aria-hidden="true" />
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary bg-primary-subtle text-sm font-bold text-primary">
          {c.cap_ky}
        </span>
        <span className={`h-0.5 flex-1 ${i < cap.length - 1 ? 'bg-muted opacity-50' : ''}`} aria-hidden="true" />
      </div>
      {chuThich?.(c)}
    </li>
  ));
}

/** Dưới từng chấm: tên cấp (hàng 2), rồi từng người (hàng 3; tên, chức vụ nằm dưới tên). */
function ChuThichDuoiCham({ cap }: { cap: CapThanh }) {
  const { t } = useSigningT();
  return (
    <>
      <div className="mt-2 px-1 text-xs font-medium text-muted break-words">{cap.ten_cap_ky}</div>
      <div className="space-y-1.5 px-1 pt-1.5">
        {cap.nguoi.length === 0
          ? <div className="text-xs text-muted">{t('thanh.chuaCoNguoi')}</div>
          : cap.nguoi.map((n) => (
            <div key={n.khoa} className="text-xs break-words">
              <div className="font-semibold text-main">{n.ten}</div>
              {n.phu && <div className="text-secondary">{n.phu}</div>}
            </div>
          ))}
      </div>
    </>
  );
}

export default function ThanhTienTrinh({ cap, dayDu = false }: { cap: CapThanh[]; dayDu?: boolean }) {
  const { t } = useSigningT();
  if (cap.length === 0) return null;
  if (!dayDu) {
    return (
      <ol className="flex max-w-full flex-wrap items-center justify-center" aria-label={t('thanh.nhan')}>
        {cap.map((c, i) => (
          <li key={c.khoa} className="flex min-w-0 items-center">
            {i > 0 && <span className={`h-0.5 w-2 ${cap[i - 1].trang_thai === 'xong' ? 'bg-success' : 'bg-muted opacity-50'}`} aria-hidden="true" />}
            <ChangGon cap={c} />
          </li>
        ))}
      </ol>
    );
  }
  if (cap.length < NGUONG_XEP_DOC) {
    return (
      <ol className="grid items-start" style={{ gridTemplateColumns: `repeat(${cap.length}, minmax(0, 1fr))` }}
        aria-label={t('thanh.nhan')} data-bo-cuc="duoi-cham">
        <HangChamNgang cap={cap} chuThich={(c) => <ChuThichDuoiCham cap={c} />} />
      </ol>
    );
  }
  return (
    <div className="space-y-3" data-bo-cuc="liet-ke-doc">
      <ol className="flex items-center" aria-hidden="true">
        <HangChamNgang cap={cap} />
      </ol>
      <ol aria-label={t('thanh.nhan')} className="space-y-2">
        {cap.map((c) => (
          <li key={c.khoa} className="min-w-0 space-y-1">
            <div className="text-sm font-semibold text-main break-words">{t('thanh.cap', { so: c.cap_ky, ten: c.ten_cap_ky })}</div>
            <DanhSachNguoi cap={c} />
          </li>
        ))}
      </ol>
    </div>
  );
}
