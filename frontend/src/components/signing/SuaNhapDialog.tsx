/** Sửa hồ sơ nháp (người tạo, trước khi gửi): ghi chú, trích yếu, thay PDF dự thảo chưa vào sổ. */
import { useState } from 'react';
import { Button } from '@components/common';
import ChonDonViPhoiHop from '@components/signing/ChonDonViPhoiHop';
import { HopThoai, OChonTep, ThongBao, TruongNhap } from '@components/signing/ChungUI';
import { signingApi } from '@lib/signing/api';
import { GIOI_HAN, kiemTraTepPdf, LOP_O_NHAP } from '@lib/signing/dinhDang';
import { useTai } from '@lib/signing/hooks';
import { kiemTraPdfCoMatKhau } from '@lib/signing/pdf';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSoChiTiet } from '@lib/signing/types';

export default function SuaNhapDialog({ hoSo, onDong, onXong }: {
  hoSo: HoSoChiTiet; onDong: () => void; onXong: (moi: HoSoChiTiet) => void;
}) {
  const { t, loi } = useSigningT();
  const dsBan = useTai(() => (signingApi.danhSachBan ? signingApi.danhSachBan() : Promise.resolve([])), []);
  const [banId, setBanId] = useState(hoSo.don_vi ? String(hoSo.don_vi) : '');
  const [loiBan, setLoiBan] = useState('');
  const [phoiHop, setPhoiHop] = useState<number[]>(() => (hoSo.don_vi_phoi_hop ?? []).map((d) => d.id));
  const [ghiChu, setGhiChu] = useState(hoSo.ghi_chu ?? '');
  const coDanhSachBan = Boolean(dsBan.duLieu && dsBan.duLieu.length > 0);
  // PDF dự thảo chưa vào sổ (không gắn bản ghi văn bản đi) thì sửa được trích yếu; mã hồ sơ do máy chủ cấp.
  const nhapTay = hoSo.van_ban_id == null;
  const [trichYeu, setTrichYeu] = useState(hoSo.trich_yeu_van_ban ?? '');
  const [canhBaoTrichYeu, setCanhBaoTrichYeu] = useState('');
  const [tep, setTep] = useState<File | null>(null);
  const [loiTep, setLoiTep] = useState('');
  const [dangLuu, setDangLuu] = useState(false);
  const [thongBao, setThongBao] = useState('');

  const onDoiTrichYeu = (e: React.ChangeEvent<HTMLInputElement>) => {
    setThongBao('');
    const val = e.target.value;
    if (val.length > GIOI_HAN.trichYeu) {
      setTrichYeu(val.slice(0, GIOI_HAN.trichYeu));
      setCanhBaoTrichYeu(t('tao.canhBaoTrichYeuCatNgan', { max: GIOI_HAN.trichYeu }));
    } else {
      setTrichYeu(val);
      setCanhBaoTrichYeu(val.length === GIOI_HAN.trichYeu ? t('tao.canhBaoDatGioiHan', { max: GIOI_HAN.trichYeu }) : '');
    }
  };

  const onChonTep = async (f: File | undefined) => {
    setThongBao('');
    if (!f) {
      setTep(null);
      setLoiTep('');
      return;
    }
    const khoaLoi = kiemTraTepPdf(f);
    if (khoaLoi) {
      setLoiTep(t(khoaLoi));
      setTep(null);
      return;
    }
    try {
      const buf = await f.arrayBuffer();
      const coMatKhau = await kiemTraPdfCoMatKhau(buf);
      if (coMatKhau) {
        setLoiTep(t('loi.tep_pdf_co_mat_khau'));
        setTep(null);
        return;
      }
      setLoiTep('');
      setTep(f);
    } catch {
      setLoiTep('');
      setTep(f);
    }
  };

  const luu = async () => {
    if (coDanhSachBan && !banId) {
      setLoiBan(t('tao.loiChuaChonBan'));
      return;
    }
    const form = new FormData();
    if (banId) form.append('don_vi', banId);
    if (coDanhSachBan) {
      // Không chọn đơn vị nào thì gửi một giá trị rỗng để máy chủ bỏ hết
      const ids = phoiHop.filter((d) => String(d) !== banId);
      (ids.length ? ids.map(String) : ['']).forEach((d) => form.append('don_vi_phoi_hop', d));
    }
    form.append('ghi_chu', ghiChu);
    if (nhapTay) {
      form.append('trich_yeu_van_ban', trichYeu.trim());
    }
    if (tep) form.append('tep', tep);
    setDangLuu(true);
    setThongBao('');
    setLoiBan('');
    try {
      onXong(await signingApi.suaNhap(hoSo.id, form));
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangLuu(false);
    }
  };

  return (
    <HopThoai moTieuDe={t('chiTiet.suaHoSo')} mo onDong={onDong} dangXuLy={dangLuu}
      chanDuoi={<>
        <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
        <Button icon="fa-floppy-disk" isLoading={dangLuu}
          disabled={(nhapTay && !trichYeu.trim()) || (coDanhSachBan && !banId) || Boolean(loiTep)} onClick={luu}>{t('chung.luu')}</Button>
      </>}>
      {nhapTay && (
        <>
          <TruongNhap nhan={t('tao.trichYeu')} batBuoc ghiChu={`${trichYeu.length}/${GIOI_HAN.trichYeu} ${t('chung.kyTu')}`}>
            <input className={LOP_O_NHAP} maxLength={GIOI_HAN.trichYeu} value={trichYeu} onChange={onDoiTrichYeu} />
            {canhBaoTrichYeu && (
              <p className="text-xs text-warning font-medium mt-1">{canhBaoTrichYeu}</p>
            )}
          </TruongNhap>
        </>
      )}
      {coDanhSachBan && (
        <TruongNhap nhan={t('tao.ban')} batBuoc loi={loiBan}>
          <select
            className={LOP_O_NHAP}
            value={banId}
            onChange={(e) => {
              setBanId(e.target.value);
              setLoiBan(e.target.value ? '' : t('tao.loiChuaChonBan'));
            }}
          >
            <option value="">{t('tao.chonBan')}</option>
            {dsBan.duLieu!.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.ten}{b.ten_khoi ? ` (${b.ten_khoi})` : ''}
              </option>
            ))}
          </select>
        </TruongNhap>
      )}
      {coDanhSachBan && <ChonDonViPhoiHop dsDonVi={dsBan.duLieu!} donViChinh={banId} chon={phoiHop} onDoi={setPhoiHop} />}
      <TruongNhap nhan={t('tao.hanXuLy')}>
        <div className="rounded-xl border border-border-subtle bg-surface-subtle px-3.5 py-2 text-sm text-main">
          {hoSo.so_ngay_xu_ly
            ? t('tao.hanTheoQuyTrinh', { so: hoSo.so_ngay_xu_ly })
            : t('tao.khongGioiHanNgay')}
        </div>
      </TruongNhap>
      <TruongNhap nhan={t('chiTiet.ghiChu')} ghiChu={t('tao.ghiChuHuongDan')}>
        <textarea className={LOP_O_NHAP} rows={3} maxLength={GIOI_HAN.ghiChu} value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
      </TruongNhap>
      <TruongNhap nhan={t('chiTiet.thayTep')} ghiChu={t('tao.tepGhiChu')} loi={loiTep}>
        <OChonTep accept="application/pdf,.pdf" onChon={onChonTep} />
      </TruongNhap>
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </HopThoai>
  );
}
