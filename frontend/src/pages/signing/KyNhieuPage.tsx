/**
 * Ký nhiều hồ sơ bằng một lần nhập PIN. Chỉ chọn được hồ sơ đã mở hết các trang; mỗi hồ sơ vẫn là một thao tác ký riêng
 * ở máy chủ (mã băm, nhật ký, Idempotency-Key riêng). Sai PIN hoặc mất kết nối thì dừng, không thử các hồ sơ còn lại để
 * không bị tính sai PIN nhiều lần; lỗi riêng của một hồ sơ thì ghi lại và ký tiếp hồ sơ sau.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card } from '@components/common';
import { DangTai, HopThoai, LoiTai, Rong, ThongBao, TruongNhap } from '@components/signing/ChungUI';
import { khungCuaLuot } from '@components/signing/khungLuot';
import XemPdf from '@components/signing/XemPdf';
import { docLoi, SO_HO_SO_MOI_TRANG, signingApi, taoKhoaChongTrung } from '@lib/signing/api';
import { dinhDangNgay, LOP_O_NHAP, moTaVanBan } from '@lib/signing/dinhDang';
import { sha256Hex } from '@lib/signing/hash';
import { coTheKyNhieu, useTai, useToi } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSoChiTiet } from '@lib/signing/types';

/** Lỗi chỉ thuộc về một hồ sơ: ghi lại rồi ký tiếp hồ sơ sau. Mọi lỗi khác dừng cả lượt. */
const LOI_RIENG_HO_SO = ['ma_bam_khong_khop', 'luot_trinh_khong_cho_ky', 'chua_den_luot_ky', 'khong_phai_nguoi_ky_dang_mo',
  'khong_tim_thay', 'ho_so_chua_gui'];

interface NoiDung {
  hoSo: HoSoChiTiet;
  tep: ArrayBuffer;
  trangDaXem: number[];
  tong: number;
}

export default function KyNhieuPage() {
  const { t, loi, lang } = useSigningT();
  const { toi, lamMoiDem } = useToi();
  const duocDung = coTheKyNhieu(toi);
  const ds = useTai(() => (duocDung ? signingApi.danhSach('can_toi_ky', {}, 1) : Promise.resolve(null)), [duocDung]);
  const [noiDung, setNoiDung] = useState<Record<number, NoiDung>>({});
  const [dangXem, setDangXem] = useState<number | null>(null);
  const [loiXem, setLoiXem] = useState<Record<number, unknown>>({});
  const [chon, setChon] = useState<number[]>([]);
  const [daKy, setDaKy] = useState<number[]>([]);
  const [loiKy, setLoiKy] = useState<Record<number, string>>({});
  const [moPin, setMoPin] = useState(false);
  const [pin, setPin] = useState('');
  const [dangKy, setDangKy] = useState<{ xong: number; tong: number } | null>(null);
  const [thongBao, setThongBao] = useState('');
  // Giữ khóa của từng hồ sơ tới khi ký xong: thử lại sau khi mất kết nối không tạo hai lần ký
  const khoa = useRef<Record<number, string>>({});

  const hoSo = ds.duLieu?.results ?? [];
  const nd = dangXem === null ? undefined : noiDung[dangXem];
  const loiDangXem = dangXem === null ? null : loiXem[dangXem];
  const daXemHet = (id: number) => Boolean(noiDung[id]?.tong && noiDung[id].trangDaXem.length >= noiDung[id].tong);

  const canTai = dangXem !== null && !nd && !loiDangXem;
  useEffect(() => {
    if (dangXem === null || !canTai) return undefined;
    let huy = false;
    Promise.all([signingApi.chiTiet(dangXem), signingApi.tepGoc(dangXem).then((b) => b.arrayBuffer())])
      .then(async ([ct, tep]) => {
        if (await sha256Hex(tep) !== ct.luot_trinh[0]?.ma_bam_tai_lieu) throw new Error(t('loi.ma_bam_khong_khop'));
        if (!huy) setNoiDung((cu) => ({ ...cu, [dangXem]: { hoSo: ct, tep, trangDaXem: [], tong: 0 } }));
      })
      .catch((err) => !huy && setLoiXem((cu) => ({ ...cu, [dangXem]: err })));
    return () => {
      huy = true;
    };
  }, [dangXem, canTai, t]);

  const ghiDaVe = (id: number, trang: number, tong: number) => setNoiDung((cu) => {
    const muc = cu[id];
    if (!muc || (muc.tong === tong && muc.trangDaXem.includes(trang))) return cu;
    return { ...cu, [id]: { ...muc, tong, trangDaXem: [...new Set([...muc.trangDaXem, trang])] } };
  });

  const ky = async () => {
    if (!/^\d{6}$/.test(pin) || dangKy) return;
    const hangDoi = [...chon];
    setThongBao('');
    setLoiKy({});
    let dung = false;
    for (const [i, id] of hangDoi.entries()) {
      setDangKy({ xong: i, tong: hangDoi.length });
      khoa.current[id] ??= taoKhoaChongTrung();
      try {
        await signingApi.ky(id, khoa.current[id], {
          hash_tai_lieu: noiDung[id].hoSo.luot_trinh[0].ma_bam_tai_lieu, pin, ghi_chu_ky: '',
        });
        setDaKy((cu) => [...cu, id]);
        setChon((cu) => cu.filter((x) => x !== id));
      } catch (err) {
        if (!LOI_RIENG_HO_SO.includes(docLoi(err).code ?? '')) {
          setThongBao(loi(err));
          dung = true;
          break;
        }
        setLoiKy((cu) => ({ ...cu, [id]: loi(err) }));
        setChon((cu) => cu.filter((x) => x !== id));
      }
    }
    setDangKy(null);
    setPin('');
    if (!dung) setMoPin(false);
    lamMoiDem?.();
  };

  const dongPin = () => {
    if (dangKy) return;
    setMoPin(false);
    setPin('');
    setThongBao('');
  };

  const taiTiep = () => {
    setNoiDung({});
    setLoiXem({});
    setLoiKy({});
    setDaKy([]);
    setChon([]);
    setDangXem(null);
    ds.tai();
  };

  if (!duocDung) return <ThongBao loai="thong_tin">{t('kyNhieu.khongDung')}</ThongBao>;
  if (ds.dangTai) return <DangTai />;
  if (ds.loi) return <LoiTai thongBao={loi(ds.loi)} onThuLai={ds.tai} />;
  if (hoSo.length === 0) return <Rong>{t('kyNhieu.rong')}</Rong>;

  const luot = nd?.hoSo.luot_trinh[0] ?? null;
  const soLoi = Object.keys(loiKy).length;
  const tenHoSo = (id: number) => moTaVanBan(hoSo.find((h) => h.id === id)?.van_ban ?? {}, t);
  const conLai = hoSo.some((h) => !daKy.includes(h.id));

  return (
    <div className="grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <Card className="space-y-3 self-start p-4 lg:sticky lg:top-0">
        <h3 className="text-lg font-bold text-main">{t('kyNhieu.tieuDe')}</h3>
        <p className="text-sm text-secondary">{t('kyNhieu.moTa', { so: SO_HO_SO_MOI_TRANG })}</p>
        {daKy.length > 0 && !dangKy && <ThongBao loai="thanh_cong">{t('kyNhieu.ketQua', { so: daKy.length })}</ThongBao>}
        {soLoi > 0 && !dangKy && <ThongBao>{t('kyNhieu.ketQuaLoi', { so: soLoi })}</ThongBao>}
        <ul className="space-y-2">
          {hoSo.map((h) => {
            const xong = daKy.includes(h.id);
            const xem = noiDung[h.id];
            const ten = moTaVanBan(h.van_ban, t);
            return (
              <li key={h.id} className={`flex items-start gap-2.5 rounded-lg border p-2.5 ${
                dangXem === h.id ? 'border-primary bg-primary-subtle' : 'border-border-subtle'}`}>
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-primary" aria-label={t('kyNhieu.chon', { ten })}
                  disabled={xong || !daXemHet(h.id) || Boolean(dangKy)} checked={chon.includes(h.id)}
                  onChange={(e) => setChon((cu) => (e.target.checked ? [...cu, h.id] : cu.filter((x) => x !== h.id)))} />
                <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => setDangXem(h.id)}>
                  <span className="block break-words text-sm font-semibold text-main">{ten}</span>
                  <span className="block text-xs text-secondary">
                    {h.ten_nguoi_tao}{h.han_xu_ly_cap ? ` · ${t('danhSach.hanCap')}: ${dinhDangNgay(h.han_xu_ly_cap, lang)}` : ''}
                  </span>
                  <span className={`block text-xs font-semibold ${xong || daXemHet(h.id) ? 'text-success' : 'text-secondary'}`}>
                    {xong ? t('kyNhieu.daKy') : daXemHet(h.id) ? t('kyNhieu.daXem')
                      : xem?.tong ? t('kyNhieu.dangXem', { xem: xem.trangDaXem.length, tong: xem.tong }) : t('kyNhieu.chuaXem')}
                  </span>
                  {loiKy[h.id] && <span className="block text-xs font-semibold text-danger">{loiKy[h.id]}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {conLai ? (
          <Button className="w-full" icon="fa-signature" disabled={chon.length === 0} onClick={() => setMoPin(true)}>
            {t('kyNhieu.ky', { so: chon.length })}
          </Button>
        ) : (
          <Button className="w-full" variant="secondary" icon="fa-rotate-right" onClick={taiTiep}>{t('kyNhieu.tiep')}</Button>
        )}
      </Card>

      <Card className="min-w-0 space-y-3 p-4">
        {dangXem === null && <p className="text-sm text-secondary">{t('kyNhieu.chonDeXem')}</p>}
        {canTai && <DangTai />}
        {dangXem !== null && loiDangXem != null && (
          <LoiTai thongBao={loi(loiDangXem)} onThuLai={() => setLoiXem((cu) => ({ ...cu, [dangXem]: null }))} />
        )}
        {nd && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 break-words text-base font-bold text-main">{moTaVanBan(nd.hoSo.van_ban, t)}</h3>
              <Link to={`/approvals/${nd.hoSo.id}`} state={{ hop: 'can_toi_ky' }} className="text-sm font-medium text-primary hover:underline">
                {t('kyNhieu.moDayDu')}
              </Link>
            </div>
            {luot?.noi_dung_sua && (
              <div className="rounded-lg border border-purple-border bg-purple-subtle p-3 text-sm">
                <div className="font-bold text-purple">{t('noiDungSua.tieuDe')}</div>
                <div className="whitespace-pre-wrap break-words text-main">{luot.noi_dung_sua}</div>
              </div>
            )}
            <XemPdf key={nd.hoSo.id} duLieu={nd.tep} khung={khungCuaLuot(luot, t, lang)}
              onDaVe={(trang, tong) => ghiDaVe(nd.hoSo.id, trang, tong)} />
          </>
        )}
      </Card>

      <HopThoai moTieuDe={t('kyNhieu.tieuDe')} mo={moPin} onDong={dongPin} dangXuLy={Boolean(dangKy)}
        chanDuoi={<>
          <Button variant="secondary" size="sm" onClick={dongPin}>{t('chung.huyBo')}</Button>
          <Button size="sm" icon="fa-signature" isLoading={Boolean(dangKy)} disabled={pin.length !== 6} onClick={ky}>
            {t('hanhDong.kyDuyet')}
          </Button>
        </>}>
        <div className="space-y-3">
          <p className="text-sm text-main">{t('kyNhieu.xacNhan', { so: chon.length })}</p>
          <ul className="max-h-48 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-secondary">
            {chon.map((id) => <li key={id} className="break-words">{tenHoSo(id)}</li>)}
          </ul>
          <TruongNhap nhan={t('hanhDong.nhapPin')} batBuoc>
            <input className={LOP_O_NHAP} type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin}
              disabled={Boolean(dangKy)} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                void ky();
              }} />
          </TruongNhap>
          {dangKy && <ThongBao loai="thong_tin">{t('kyNhieu.dangKy', dangKy)}</ThongBao>}
          {thongBao && <ThongBao>{thongBao}</ThongBao>}
        </div>
      </HopThoai>
    </div>
  );
}
