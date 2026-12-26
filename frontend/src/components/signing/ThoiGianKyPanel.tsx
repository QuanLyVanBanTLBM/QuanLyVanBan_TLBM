/** Thời gian ký trung bình và tỷ lệ trễ hạn của từng cấp; cấp lâu nhất đứng đầu để thấy hồ sơ thường dừng ở đâu. */
import { Card } from '@components/common';
import { usePhanTrangTaiCho } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { ThongKeBanKetQua } from '@lib/signing/types';
import { Rong } from './ChungUI';
import { PhanTrang } from './PhanTrang';

export default function ThoiGianKyPanel({ duLieu, khoaLoc, soMoiTrang }: {
  duLieu: NonNullable<ThongKeBanKetQua['thoi_gian_ky']>; khoaLoc: string; soMoiTrang: number;
}) {
  const { t, lang } = useSigningT();
  const so = (n: number) => n.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN');
  const phanTrang = usePhanTrangTaiCho(duLieu.theo_cap, khoaLoc, soMoiTrang);
  const lauNhat = Math.max(0.1, ...duLieu.theo_cap.map((c) => c.gio_trung_binh ?? 0));

  return (
    <Card className="overflow-hidden p-0 border border-border-subtle">
      <div className="space-y-1 px-4 py-3 border-b border-border-subtle">
        <h3 className="text-base font-bold text-main">{t('thoiGianKy.tieuDe')}</h3>
        {duLieu.gio_trung_binh !== null && (
          <p className="text-sm text-main">
            {t('thoiGianKy.tomTat', { gio: so(duLieu.gio_trung_binh), tyLe: so(duLieu.ty_le_tre) })}
          </p>
        )}
        <p className="text-xs text-secondary">{t('thoiGianKy.moTa')}</p>
      </div>
      {duLieu.theo_cap.length === 0 ? (
        <div className="p-4"><Rong icon="fa-hourglass-half">{t('thoiGianKy.rong')}</Rong></div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[48rem]">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-elevated text-xs font-bold uppercase tracking-wider text-secondary">
                <th className="px-4 py-2.5">{t('thoiGianKy.cap')}</th>
                <th className="px-3 py-2.5">{t('thoiGianKy.trungBinh')}</th>
                <th className="px-3 py-2.5 text-right">{t('thoiGianKy.daKy')}</th>
                <th className="px-3 py-2.5 text-right">{t('thoiGianKy.dangCho')}</th>
                <th className="px-3 py-2.5 text-right">{t('thoiGianKy.treHan')}</th>
                <th className="px-4 py-2.5 text-right">{t('thoiGianKy.tyLeTre')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {phanTrang.hien.map((c) => (
                <tr key={`${c.ma_quy_trinh}-${c.thu_tu}-${c.ten_cap_ky}`} className="hover:bg-surface-hover transition-colors">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-main">{t('thanh.cap', { so: c.thu_tu, ten: c.ten_cap_ky })}</div>
                    <div className="text-xs text-secondary">{c.ten_quy_trinh}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    {c.gio_trung_binh === null ? (
                      <span className="text-secondary">{t('thoiGianKy.chuaCo')}</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-40 overflow-hidden rounded-full bg-border-subtle" aria-hidden="true">
                          <div className="h-full rounded-full bg-primary"
                            style={{ width: `${(c.gio_trung_binh / lauNhat) * 100}%` }} />
                        </div>
                        <span className="font-bold text-main">{t('thoiGianKy.gio', { so: so(c.gio_trung_binh) })}</span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right text-main">{so(c.da_ky)}</td>
                  <td className="px-3 py-2.5 text-right text-main">{so(c.dang_cho)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {c.tre_han > 0 ? (
                      <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-xs font-bold text-danger">{so(c.tre_han)}</span>
                    ) : <span className="text-secondary">0</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-main">{so(c.ty_le_tre)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 pb-3">
            <PhanTrang trang={phanTrang.trang} soMoiTrang={phanTrang.soMoiTrang} tong={phanTrang.tong} onDoi={phanTrang.setTrang}
              khoaTomTat="phanTrang.tomTatCap" />
          </div>
        </div>
      )}
    </Card>
  );
}
