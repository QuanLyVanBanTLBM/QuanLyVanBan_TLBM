/**
 * Trang thống kê hồ sơ trình ký theo Ban, tháng, năm.
 * Dữ liệu tổng hợp từ API `/api/v1/signing/thong-ke-ban/` theo đúng phạm vi hồ sơ người dùng được phép xem.
 */
import { useState } from 'react';
import { Button, Card } from '@components/common';
import { BoLocKhung, TruongLoc } from '@components/signing/BoLocTrinhKy';
import { DangTai, LoiTai, Rong } from '@components/signing/ChungUI';
import ThoiGianKyPanel from '@components/signing/ThoiGianKyPanel';
import OChonTim from '@components/signing/OChonTim';
import { signingApi } from '@lib/signing/api';
import { LOP_O_NHAP } from '@lib/signing/dinhDang';
import { PhanTrang } from '@components/signing/PhanTrang';
import { usePhanTrangTaiCho, useTai } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';

/** Trang có hai bảng xếp dọc nên mỗi bảng ít dòng hơn danh sách hồ sơ để trang không kéo dài. */
const SO_DONG_MOI_BANG = 5;

export default function ThongKeBanPage() {
  const { t, loi } = useSigningT();
  const namHienTai = String(new Date().getFullYear());
  const [nam, setNam] = useState(namHienTai);
  const [thang, setThang] = useState('');
  const [donVi, setDonVi] = useState('');
  const [hienBanTrong, setHienBanTrong] = useState(false);

  const dsBan = useTai(() => (signingApi.danhSachBan ? signingApi.danhSachBan() : Promise.resolve([])), []);
  const tk = useTai(
    () => signingApi.thongKeBan({ nam: nam || undefined, thang: thang || undefined, don_vi: donVi || undefined }),
    [nam, thang, donVi],
  );

  const duLieu = tk.duLieu;
  const cacNam = duLieu?.cac_nam?.length ? duLieu.cac_nam : [Number(namHienTai)];
  const tq = duLieu?.tong_quan;
  const theoThang = duLieu?.theo_thang ?? [];
  const theoBan = duLieu?.theo_ban ?? [];
  const banCoHoSo = theoBan.filter((b) => b.tong > 0);
  const soBanTrong = theoBan.length - banCoHoSo.length;
  const cacDongBan = hienBanTrong ? theoBan : banCoHoSo;
  const phanTrang = usePhanTrangTaiCho(cacDongBan, `${nam}|${thang}|${donVi}|${hienBanTrong}`, SO_DONG_MOI_BANG);
  const dinhCaoThang = Math.max(1, ...theoThang.map((m) => m.tong));
  const dangLoc = Boolean(thang || donVi || nam !== namHienTai);

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 space-y-1">
        <h2 className="text-lg font-bold text-main flex items-center gap-2">
          <i className="fa-solid fa-chart-column text-primary" aria-hidden="true" />
          <span>{t('thongKeBan.tieuDe')}</span>
        </h2>
        <p className="text-xs sm:text-sm text-secondary">{t('thongKeBan.moTa')}</p>
      </Card>

      <BoLocKhung
        hanhDong={
          dangLoc ? (
            <Button
              size="sm"
              variant="ghost"
              icon="fa-rotate-left"
              onClick={() => {
                setNam(namHienTai);
                setThang('');
                setDonVi('');
              }}
            >
              {t('thongKeBan.xoaLoc')}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <TruongLoc nhan={t('thongKeBan.ban')} icon="fa-building" className="min-w-52 flex-1 sm:flex-none">
            <OChonTim
              aria-label={t('thongKeBan.ban')}
              value={donVi}
              nhanRong={t('thongKeBan.tatCaBan')}
              muc={(dsBan.duLieu ?? []).map((b) => ({ value: String(b.id), nhan: `${b.ten}${b.ten_khoi ? ` (${b.ten_khoi})` : ''}` }))}
              onDoi={setDonVi}
            />
          </TruongLoc>

          <TruongLoc nhan={t('thongKeBan.nam')} icon="fa-calendar" className="w-36">
            <select
              aria-label={t('thongKeBan.nam')}
              className={LOP_O_NHAP}
              value={nam}
              onChange={(e) => setNam(e.target.value)}
            >
              {cacNam.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
          </TruongLoc>

          <TruongLoc nhan={t('thongKeBan.thang')} icon="fa-calendar-days" className="w-40">
            <select
              aria-label={t('thongKeBan.thang')}
              className={LOP_O_NHAP}
              value={thang}
              onChange={(e) => setThang(e.target.value)}
            >
              <option value="">{t('thongKeBan.caNam')}</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={String(m)}>{t('thongKeBan.thangSo', { so: m })}</option>
              ))}
            </select>
          </TruongLoc>
        </div>
      </BoLocKhung>

      {tk.dangTai && !duLieu && <DangTai />}
      {tk.loi && <LoiTai thongBao={loi(tk.loi)} onThuLai={tk.tai} />}

      {/* Đổi bộ lọc: làm mờ số liệu cũ khi đang tải; tải lỗi thì ẩn để không hiện số của bộ lọc trước */}
      {duLieu && tq && !tk.loi && (
        <div aria-busy={tk.dangTai} className={`space-y-4 transition-opacity ${tk.dangTai ? 'opacity-60' : ''}`}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="p-4 flex items-center gap-3.5">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-subtle text-primary text-lg">
                <i className="fa-solid fa-folder-open" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-secondary">{t('thongKeBan.tongHoSo')}</div>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-2xl font-bold text-main">{tq.tong}</span>
                  {tq.nhap > 0 && (
                    <span className="text-xs font-semibold text-secondary">{t('thongKeBan.gomNhap', { so: tq.nhap })}</span>
                  )}
                </div>
              </div>
            </Card>

            <Card className="p-4 flex items-center gap-3.5">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-success-subtle text-success text-lg">
                <i className="fa-solid fa-circle-check" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-secondary">{t('thongKeBan.daHoanThanh')}</div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-main">{tq.hoan_thanh}</span>
                  <span className="text-xs font-semibold text-success">({tq.ty_le_hoan_thanh}%)</span>
                </div>
              </div>
            </Card>

            <Card className="p-4 flex items-center gap-3.5">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-warning-subtle text-warning text-lg">
                <i className="fa-solid fa-clock" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-secondary">
                  {t('thongKeBan.dangChoKy')} · {t('thongKeBan.quaHan')}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="text-2xl font-bold text-main">{tq.cho_ky + tq.qua_han}</span>
                  {tq.qua_han > 0 && (
                    <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-xs font-semibold text-danger">
                      {tq.qua_han} {t('thongKeBan.quaHan').toLowerCase()}
                    </span>
                  )}
                  {tq.tra_lai > 0 && (
                    <span className="rounded-full bg-warning-subtle px-2 py-0.5 text-xs font-semibold text-warning-text">
                      + {tq.tra_lai} {t('thongKeBan.traLai').toLowerCase()}
                    </span>
                  )}
                </div>
              </div>
            </Card>

            <Card className="p-4 flex items-center gap-3.5">
              <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-danger-subtle text-danger text-lg">
                <i className="fa-solid fa-ban" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-secondary">{t('thongKeBan.tuChoiHuy')}</div>
                <div className="text-2xl font-bold text-main">{tq.tu_choi + tq.huy}</div>
              </div>
            </Card>
          </div>

          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-bold text-main">
                {t('thongKeBan.bieuDoNam', { nam: duLieu.nam_chon })}
              </h3>
              <span className="text-xs text-muted">{t('thongKeBan.goiYChonThang')}</span>
            </div>
            <div className="overflow-x-auto pb-1">
            <div className="grid min-w-[36rem] grid-cols-12 gap-1.5 sm:gap-2.5 items-end pt-3">
              {theoThang.map((m) => {
                const tyLeCao = m.tong === 0 ? 2 : Math.max(5, Math.round((m.tong / dinhCaoThang) * 100));
                const dangChonThang = thang === String(m.thang);
                return (
                  <button
                    type="button"
                    key={m.thang}
                    aria-pressed={dangChonThang}
                    title={`${t('thongKeBan.thangSo', { so: m.thang })}: ${m.tong}`}
                    onClick={() => setThang((cu) => (cu === String(m.thang) ? '' : String(m.thang)))}
                    className={`flex flex-col items-center gap-1.5 rounded-lg p-1.5 transition-colors cursor-pointer ${
                      dangChonThang ? 'bg-primary-subtle ring-1 ring-primary' : 'hover:ring-1 hover:ring-border-subtle'
                    }`}
                  >
                    <span className="text-xs font-bold text-main">{m.tong}</span>
                    <div className="flex h-28 w-full items-end justify-center rounded-md bg-surface-hover p-1">
                      <div
                        className={`w-full rounded-sm transition-all ${
                          m.tong === 0 ? 'bg-border-subtle' : 'bg-primary'
                        } ${thang && !dangChonThang ? 'opacity-40' : ''}`}
                        style={{ height: `${tyLeCao}%` }}
                      />
                    </div>
                    <span className={`text-xs font-semibold ${dangChonThang ? 'text-primary' : 'text-secondary'}`}>
                      {t('thongKeBan.thangTat', { so: m.thang })}
                    </span>
                  </button>
                );
              })}
            </div>
            </div>
          </Card>

          {duLieu.thoi_gian_ky && <ThoiGianKyPanel duLieu={duLieu.thoi_gian_ky} khoaLoc={`${nam}|${thang}|${donVi}`}
            soMoiTrang={SO_DONG_MOI_BANG} />}

          <Card className="overflow-hidden p-0 border border-border-subtle">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-border-subtle">
              <h3 className="text-base font-bold text-main">{t('thongKeBan.bangTheoBan')}</h3>
              {banCoHoSo.length > 0 && soBanTrong > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={hienBanTrong ? 'fa-eye-slash' : 'fa-eye'}
                  aria-expanded={hienBanTrong}
                  onClick={() => setHienBanTrong((cu) => !cu)}
                >
                  {hienBanTrong ? t('thongKeBan.anBanTrong') : t('thongKeBan.hienBanTrong', { so: soBanTrong })}
                </Button>
              )}
            </div>
            {banCoHoSo.length === 0 ? (
              <div className="p-4">
                <Rong icon="fa-chart-pie">{t('thongKeBan.rong')}</Rong>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left min-w-[56rem]">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface-elevated text-xs font-bold uppercase tracking-wider text-secondary">
                      <th className="px-4 py-2.5">{t('thongKeBan.ban')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.tongHoSo')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.nhap')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.dangChoKy')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.quaHan')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.traLai')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.daHoanThanh')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.tuChoi')}</th>
                      <th className="px-3 py-2.5 text-center">{t('thongKeBan.daHuy')}</th>
                      <th className="px-4 py-2.5 text-right">{t('thongKeBan.tyLeHoanThanh')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {phanTrang.hien.map((b) => (
                      <tr key={b.don_vi_id ?? 'khac'} className="hover:bg-surface-hover transition-colors">
                        <td className="px-4 py-2.5 font-semibold text-main">
                          {b.ten_don_vi || t('thongKeBan.chuaPhanBan')}
                          {b.ten_khoi && <span className="font-normal text-secondary"> ({b.ten_khoi})</span>}
                        </td>
                        <td className="px-3 py-2.5 text-center font-bold text-main">{b.tong}</td>
                        <td className="px-3 py-2.5 text-center text-secondary">{b.nhap}</td>
                        <td className="px-3 py-2.5 text-center text-main font-medium">{b.cho_ky}</td>
                        <td className="px-3 py-2.5 text-center">
                          {b.qua_han > 0 ? (
                            <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-xs font-bold text-danger">
                              {b.qua_han}
                            </span>
                          ) : (
                            <span className="text-secondary">0</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center text-secondary">{b.tra_lai}</td>
                        <td className="px-3 py-2.5 text-center font-semibold text-success">{b.hoan_thanh}</td>
                        <td className="px-3 py-2.5 text-center text-secondary">{b.tu_choi}</td>
                        <td className="px-3 py-2.5 text-center text-secondary">{b.huy}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-2 w-20 overflow-hidden rounded-full bg-border-subtle">
                              <div
                                className="h-full rounded-full bg-success transition-all"
                                style={{ width: `${Math.min(100, b.ty_le_hoan_thanh)}%` }}
                              />
                            </div>
                            <span className="w-12 text-right text-xs font-bold text-main">
                              {b.ty_le_hoan_thanh}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 pb-3">
                  <PhanTrang trang={phanTrang.trang} soMoiTrang={phanTrang.soMoiTrang} tong={phanTrang.tong} onDoi={phanTrang.setTrang}
                    khoaTomTat="phanTrang.tomTatBan" />
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
