/**
 * Thanh tiến trình ký: mỗi cấp một chấm, nối bằng đường.
 * Kiểu gọn (danh sách hồ sơ): chỉ hiện chấm; rê chuột, focus bàn phím hoặc chạm thì mở khung thông tin của cấp.
 * Kiểu đầy đủ (xem trước khi tạo hồ sơ): hiện luôn tên cấp, người ký và chức vụ.
 * Trạng thái phân biệt bằng cả biểu tượng, không chỉ bằng màu.
 */
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useSigningT } from '@lib/signing/i18n';
import type { CapThanh, TrangThaiChang } from '@lib/signing/tienTrinh';

const KIEU: Record<TrangThaiChang, { lop: string; bieuTuong: string }> = {
  xong: { lop: 'border-success bg-success text-white', bieuTuong: 'fa-check' },
  dang: { lop: 'border-danger bg-danger text-white', bieuTuong: '' },
  cho: { lop: 'border-muted bg-surface text-secondary', bieuTuong: '' },
  tu_choi: { lop: 'border-danger bg-surface text-danger', bieuTuong: 'fa-xmark' },
  tra_sua: { lop: 'border-purple-border bg-purple-subtle text-purple', bieuTuong: 'fa-pen' },
  huy: { lop: 'border-border-subtle bg-surface-elevated text-muted', bieuTuong: 'fa-ban' },
};

const RONG_KHUNG = 256;

function Cham({ cap }: { cap: CapThanh }) {
  const { lop, bieuTuong } = KIEU[cap.trang_thai!];
  return (
    <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${lop}`}>
      {bieuTuong ? <i className={`fa-solid ${bieuTuong}`} aria-hidden="true" /> : cap.cap_ky}
    </span>
  );
}

function DanhSachNguoi({ cap }: { cap: CapThanh }) {
  const { t } = useSigningT();
  if (cap.nguoi.length === 0) return <div className="text-xs text-muted">{t('thanh.chuaCoNguoi')}</div>;
  return (
    <ul className="space-y-1">
      {cap.nguoi.map((n) => (
        <li key={n.khoa} className="text-xs break-words">
          <span className="font-semibold text-main">{n.ten}</span>
          {n.phu && <span className="text-secondary"> · {n.phu}</span>}
          {n.trang_thai && <span className="block text-muted">{n.trang_thai}</span>}
        </li>
      ))}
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
          <DanhSachNguoi cap={cap} />
        </div>,
        document.body,
      )}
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
  return (
    <ol aria-label={t('thanh.nhan')}>
      {cap.map((c, i) => (
        <li key={c.khoa} className="flex gap-3">
          <div className="flex flex-col items-center">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary bg-primary-subtle text-xs font-bold text-primary" aria-hidden="true">
              {c.cap_ky}
            </span>
            {i < cap.length - 1 && <span className="w-0.5 flex-1 bg-muted opacity-50" aria-hidden="true" />}
          </div>
          <div className="min-w-0 flex-1 space-y-1 pb-3">
            <div className="text-sm font-semibold text-main break-words">{t('thanh.cap', { so: c.cap_ky, ten: c.ten_cap_ky })}</div>
            <DanhSachNguoi cap={c} />
          </div>
        </li>
      ))}
    </ol>
  );
}
