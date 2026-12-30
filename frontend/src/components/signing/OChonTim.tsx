/** Ô chọn một mục, gõ chữ để lọc (không phân biệt hoa thường và dấu). Dùng thay `<select>` khi danh sách dài. */
import { useEffect, useId, useRef, useState } from 'react';
import { boDau, LOP_O_NHAP } from '@lib/signing/dinhDang';
import { useSigningT } from '@lib/signing/i18n';

export interface MucChon {
  value: string;
  nhan: string;
  khongChonDuoc?: boolean;
}

export default function OChonTim({ value, onDoi, muc, nhanRong, disabled = false, 'aria-label': ariaLabel, goiY, onTim, dangTim = false, nhanDaChon }: {
  value: string;
  onDoi: (value: string) => void;
  muc: MucChon[];
  /** Nhãn của lựa chọn rỗng (ví dụ "Tất cả"); luôn đứng đầu danh sách. Bỏ trống thì không có lựa chọn rỗng. */
  nhanRong?: string;
  disabled?: boolean;
  'aria-label'?: string;
  /** Gợi ý trong ô khi chưa chọn và không có lựa chọn rỗng. */
  goiY?: string;
  /** Danh sách do máy chủ lọc: nhận từ khóa đang gõ (rỗng khi mở hoặc đóng), `muc` không lọc lại ở ô chọn. */
  onTim?: (tuKhoa: string) => void;
  /** Đang chờ kết quả tìm: chưa hiện mục nào để Enter không chọn nhầm kết quả cũ. */
  dangTim?: boolean;
  /** Nhãn của `value` khi mục đó không còn trong kết quả tìm. */
  nhanDaChon?: string;
}) {
  const { t } = useSigningT();
  const id = useId();
  const oNhap = useRef<HTMLInputElement>(null);
  const dsRef = useRef<HTMLUListElement>(null);
  const [mo, setMo] = useState(false);
  const [q, setQ] = useState('');
  const [viTri, setViTri] = useState(-1);

  const tuKhoa = boDau(q.trim());
  const hien = dangTim ? [] : [
    ...(nhanRong !== undefined && !tuKhoa ? [{ value: '', nhan: nhanRong }] : []),
    ...muc.filter((m) => onTim || !tuKhoa || boDau(m.nhan).includes(tuKhoa)),
  ] as MucChon[];
  const nhanChon = value ? muc.find((m) => m.value === value)?.nhan ?? nhanDaChon ?? '' : '';

  const moDanhSach = () => {
    if (disabled || mo) return;
    setQ('');
    onTim?.('');
    setViTri(-1);
    setMo(true);
  };
  const dong = () => {
    setMo(false);
    setQ('');
    onTim?.('');
  };
  const chon = (m: MucChon | undefined) => {
    if (!m || m.khongChonDuoc) return;
    dong();
    if (m.value !== value) onDoi(m.value);
  };

  // Danh sách mở trong hộp thoại hoặc khung cuộn: đưa danh sách và mục đang trỏ vào vùng nhìn thấy
  useEffect(() => {
    if (mo) dsRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [mo]);
  useEffect(() => {
    if (mo && viTri >= 0) dsRef.current?.children[viTri]?.scrollIntoView?.({ block: 'nearest' });
  }, [mo, viTri]);

  const onPhim = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!mo) moDanhSach();
      else if (hien.length) setViTri((v) => (e.key === 'ArrowDown' ? (v + 1) % hien.length : (v <= 0 ? hien.length : v) - 1));
    } else if (e.key === 'Enter' && mo) {
      e.preventDefault(); // không gửi form đang chứa ô chọn
      chon(viTri >= 0 ? hien[viTri] : tuKhoa ? hien[0] : undefined);
    } else if (e.key === 'Escape' && mo) {
      e.preventDefault();
      e.stopPropagation(); // chỉ đóng danh sách, không đóng hộp thoại
      dong();
    }
  };

  return (
    <span className="relative block w-full">
      <input
        ref={oNhap}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={mo}
        aria-controls={`${id}-ds`}
        aria-activedescendant={mo && viTri >= 0 ? `${id}-${viTri}` : undefined}
        className={`${LOP_O_NHAP} pr-8 ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
        disabled={disabled}
        value={mo ? q : nhanChon}
        title={nhanChon || undefined}
        placeholder={(mo ? nhanChon : nhanRong) || goiY || t('chung.goDeTim')}
        onClick={moDanhSach}
        onChange={(e) => {
          setQ(e.target.value);
          onTim?.(e.target.value);
          setViTri(-1);
          setMo(true);
        }}
        onKeyDown={onPhim}
        onBlur={dong}
      />
      <i className="fa-solid fa-chevron-down pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted" aria-hidden="true" />
      {mo && (
        <ul
          ref={dsRef}
          id={`${id}-ds`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border-subtle bg-surface p-1 shadow-lg"
          // Giữ con trỏ ở ô nhập để danh sách không đóng trước khi nhận cú bấm hoặc khi kéo thanh cuộn
          onMouseDown={(e) => e.preventDefault()}
        >
          {hien.length === 0 && <li className="px-3 py-2 text-sm text-muted">{t(dangTim ? 'chung.dangTai' : 'chung.khongCoMuc')}</li>}
          {hien.map((m, i) => (
            <li
              key={m.value}
              id={`${id}-${i}`}
              role="option"
              data-value={m.value}
              aria-selected={m.value === value}
              aria-disabled={m.khongChonDuoc || undefined}
              className={`rounded-lg px-3 py-2 text-sm break-words ${
                m.khongChonDuoc ? 'cursor-not-allowed text-muted'
                  : `cursor-pointer hover:bg-surface-hover ${m.value === value ? 'font-semibold text-primary' : 'text-main'}`
              } ${i === viTri ? 'bg-surface-hover' : ''}`}
              onClick={(e) => {
                e.preventDefault(); // ô chọn thường nằm trong <label>: không để cú bấm chuyển tiếp vào ô nhập và mở lại
                chon(m);
              }}
            >
              {m.nhan}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
