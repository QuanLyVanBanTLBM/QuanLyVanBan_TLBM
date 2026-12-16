/**
 * Trang tài liệu của hồ sơ: mọi phiên bản tệp đã trình (mỗi lượt một bản, kèm mã băm), tệp hoàn tất, bằng chứng
 * JSON khi đã hoàn tất, và danh sách tài liệu tham khảo / liên quan đính kèm vào hồ sơ.
 */
import { useState } from 'react';
import { Button, Card } from '@components/common';
import { ThongBao } from '@components/signing/ChungUI';
import { signingApi } from '@lib/signing/api';
import { dinhDangNgay, tenBangChungTaiVe, tenTepTaiVe, TEP_TOI_DA_BYTE } from '@lib/signing/dinhDang';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSoChiTiet } from '@lib/signing/types';

function luuTep(blob: Blob, ten: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = ten;
  a.click();
  URL.revokeObjectURL(url);
}

function dinhDangDungLuong(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function TaiLieuPanel({
  hoSo,
  choPhepCapNhatThamKhao = false,
  onCapNhat,
}: {
  hoSo: HoSoChiTiet;
  choPhepCapNhatThamKhao?: boolean;
  onCapNhat?: () => void;
}) {
  const { t, loi, lang } = useSigningT();
  const [thongBao, setThongBao] = useState('');
  const [dangTaiLen, setDangTaiLen] = useState(false);

  const tai = async (lay: () => Promise<Blob>, ten: string) => {
    setThongBao('');
    try {
      luuTep(await lay(), ten);
    } catch (err) {
      setThongBao(loi(err));
    }
  };
  const taiBangChung = () => tai(async () => new Blob(
    [JSON.stringify(await signingApi.bangChung(hoSo.id), null, 2)], { type: 'application/json' },
  ), tenBangChungTaiVe(hoSo.id));

  // Lượt hiện hành là lượt đầu danh sách; endpoint bản đã ký chỉ xét lượt này
  const coChuKy = (hoSo.luot_trinh.slice(0, 1)).some((l) =>
    (l.cap_ky || []).some((c) => c.nguoi_ky.some((n) => n.trang_thai === 'DA_KY' && n.chu_ky))
  );

  const dsThamKhao = hoSo.tai_lieu_tham_khao ?? [];

  const onThemThamKhao = async (files: FileList | null) => {
    const chon = Array.from(files ?? []);
    if (!chon.length || !signingApi.themThamKhao) return;
    setThongBao('');
    for (const f of chon) {
      if (f.size === 0) {
        setThongBao(t('thamKhao.loiTepRong', { ten: f.name }));
        return;
      }
      if (f.size > TEP_TOI_DA_BYTE) {
        setThongBao(t('thamKhao.loiTepQuaLon', { ten: f.name }));
        return;
      }
    }
    if (dsThamKhao.length + chon.length > 10) {
      setThongBao(t('thamKhao.loiQuaSoLuong', { so: 10 }));
      return;
    }
    setDangTaiLen(true);
    try {
      await signingApi.themThamKhao(hoSo.id, chon);
      onCapNhat?.();
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangTaiLen(false);
    }
  };

  const onXoaThamKhao = async (tepId: number) => {
    if (!signingApi.xoaThamKhao) return;
    setThongBao('');
    setDangTaiLen(true);
    try {
      await signingApi.xoaThamKhao(hoSo.id, tepId);
      onCapNhat?.();
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangTaiLen(false);
    }
  };

  const dong = (khoa: string, nhan: string, phu: string, onTai: () => void) => (
    <li key={khoa} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-main"><i className="fa-regular fa-file-pdf mr-1.5 text-danger" aria-hidden="true" />{nhan}</div>
        <div className="truncate text-xs text-secondary" title={phu}>{phu}</div>
      </div>
      <Button size="sm" variant="ghost" icon="fa-download" onClick={onTai}>{t('chung.taiVe')}</Button>
    </li>
  );

  return (
    <Card className="p-4 space-y-3">
      <div className="space-y-2">
        <h3 className="text-lg font-bold text-main">{t('chiTiet.danhSachTep')}</h3>
        <ul className="divide-y divide-border-subtle">
          {hoSo.luot_trinh.length === 0 && dong('nhap', t('chiTiet.banDuThao'),
            '',
            () => tai(() => signingApi.tepGoc(hoSo.id), tenTepTaiVe(hoSo.id, 'DU_THAO')))}
          {hoSo.luot_trinh.map((l) => dong(`luot-${l.id}`,
            hoSo.luot_trinh.length > 1 ? `${t('chiTiet.banLuot')} (${t('chiTiet.luot', { so: l.so_luot })})` : t('chiTiet.banLuot'),
            dinhDangNgay(l.thoi_diem_gui, lang),
            () => tai(() => signingApi.tepCuaLuot(hoSo.id, l.id), tenTepTaiVe(hoSo.id, 'LUOT', l.so_luot))))}
          {hoSo.trang_thai !== 'HOAN_THANH' && coChuKy && dong('da-ky-tien-trinh',
            t('chiTiet.banDaKy'), '',
            () => tai(() => signingApi.tepDaKy(hoSo.id), tenTepTaiVe(hoSo.id, 'DA_KY')))}
          {hoSo.trang_thai === 'HOAN_THANH' && dong('hoan-tat',
            t('chiTiet.tepHoanTat'), '',
            () => tai(() => signingApi.tepHoanTat(hoSo.id), tenTepTaiVe(hoSo.id, 'HOAN_TAT')))}
        </ul>
        {hoSo.trang_thai === 'HOAN_THANH' && (
          <Button size="sm" variant="secondary" icon="fa-file-code" onClick={taiBangChung}>{t('chiTiet.bangChungJson')}</Button>
        )}
      </div>

      {(dsThamKhao.length > 0 || choPhepCapNhatThamKhao) && (
        <div className="space-y-2 border-t border-border-subtle pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-main flex items-center gap-1.5">
              <i className="fa-solid fa-paperclip text-primary" aria-hidden="true" />
              <span>{t('thamKhao.tieuDe')} ({dsThamKhao.length})</span>
            </h4>
            {choPhepCapNhatThamKhao && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-1 text-xs font-semibold text-primary hover:bg-surface-hover transition-colors">
                <i className={`fa-solid ${dangTaiLen ? 'fa-spinner fa-spin' : 'fa-plus'}`} aria-hidden="true" />
                <span>{t('thamKhao.themTep')}</span>
                <input
                  type="file"
                  multiple
                  disabled={dangTaiLen}
                  className="sr-only"
                  aria-label={t('thamKhao.themTep')}
                  onChange={(e) => {
                    onThemThamKhao(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
          {dsThamKhao.length === 0 ? (
            <p className="text-xs text-muted">{t('thamKhao.rong')}</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {dsThamKhao.map((tk) => (
                <li key={tk.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-main" title={tk.ten_tep}>
                      <i className="fa-regular fa-file mr-1.5 text-secondary" aria-hidden="true" />
                      {tk.ten_tep}
                    </div>
                    <div className="truncate text-xs text-muted">
                      {dinhDangDungLuong(tk.kich_thuoc)} · {tk.ten_nguoi_tai_len} · {dinhDangNgay(tk.created_at, lang)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="fa-download"
                      onClick={() => signingApi.taiThamKhao && tai(() => signingApi.taiThamKhao(hoSo.id, tk.id), tk.ten_tep)}
                    >
                      {t('chung.taiVe')}
                    </Button>
                    {choPhepCapNhatThamKhao && (
                      <button
                        type="button"
                        disabled={dangTaiLen}
                        aria-label={`${t('thamKhao.xoaTep')}: ${tk.ten_tep}`}
                        title={t('thamKhao.xoaTep')}
                        className="rounded-lg p-1.5 text-muted hover:bg-surface-hover hover:text-danger transition-colors cursor-pointer"
                        onClick={() => onXoaThamKhao(tk.id)}
                      >
                        <i className="fa-solid fa-trash text-xs" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </Card>
  );
}
