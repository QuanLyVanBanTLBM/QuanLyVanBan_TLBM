/**
 * Hộp thoại điền thông tin chuyển hồ sơ đã ký xong sang Văn bản Đi dự thảo (`hien_thi = False`),
 * tự động đính kèm tệp PDF hoàn tất đã ký để kiểm tra và ban hành bằng tay trong phân hệ Văn bản đi.
 */
import { useState } from 'react';
import { Button } from '@components/common';
import { HopThoai, ThongBao, TruongNhap } from '@components/signing/ChungUI';
import { signingApi } from '@lib/signing/api';
import { GIOI_HAN, LOP_O_NHAP } from '@lib/signing/dinhDang';
import { useTai } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSoChiTiet } from '@lib/signing/types';

function nguoiKyCapCuoi(hoSo: HoSoChiTiet): { ten: string; chucVu: string } {
  const luot = hoSo.luot_trinh[0];
  if (!luot) return { ten: '', chucVu: '' };
  const cacCap = [...luot.cap_ky].sort((a, b) => b.thu_tu - a.thu_tu);
  for (const cap of cacCap) {
    const daKy = cap.nguoi_ky.find((n) => n.trang_thai === 'DA_KY');
    if (daKy) {
      return { ten: daKy.ten_nguoi_ky || '', chucVu: daKy.ten_chuc_vu || cap.ten_cap_ky || '' };
    }
  }
  return { ten: '', chucVu: '' };
}

export default function ChuyenVanBanDiDialog({
  hoSo,
  onDong,
  onXong,
}: {
  hoSo: HoSoChiTiet;
  onDong: () => void;
  onXong: (moi: HoSoChiTiet) => void;
}) {
  const { t, loi } = useSigningT();
  const dsBan = useTai(() => (signingApi.danhSachBan ? signingApi.danhSachBan() : Promise.resolve([])), []);
  const kyCuoi = nguoiKyCapCuoi(hoSo);
  const homNay = new Date().toISOString().slice(0, 10);

  const [soHieu, setSoHieu] = useState(
    hoSo.so_hieu_van_ban ? `DT-${hoSo.so_hieu_van_ban}` : `DT-HS-${hoSo.id}`,
  );
  const [trichYeu, setTrichYeu] = useState(hoSo.van_ban.trich_yeu || hoSo.trich_yeu_van_ban || '');
  const [noiBanHanh, setNoiBanHanh] = useState(hoSo.ten_don_vi || '');
  const [nguoiKy, setNguoiKy] = useState(kyCuoi.ten);
  const [chucVu, setChucVu] = useState(kyCuoi.chucVu);
  const [ngayVanBan, setNgayVanBan] = useState(homNay);
  const [loaiVanBan, setLoaiVanBan] = useState('');
  const [donViNhan, setDonViNhan] = useState('');
  const [ghiChu, setGhiChu] = useState(hoSo.ghi_chu || '');

  const [loiSoHieu, setLoiSoHieu] = useState('');
  const [loiTrichYeu, setLoiTrichYeu] = useState('');
  const [dangLuu, setDangLuu] = useState(false);
  const [thongBao, setThongBao] = useState('');

  const luu = async () => {
    setLoiSoHieu('');
    setLoiTrichYeu('');
    setThongBao('');
    let coLoi = false;
    if (!soHieu.trim()) {
      setLoiSoHieu(t('chuyenDuThao.loiThieuSoHieu'));
      coLoi = true;
    }
    if (!trichYeu.trim()) {
      setLoiTrichYeu(t('chuyenDuThao.loiThieuTrichYeu'));
      coLoi = true;
    }
    if (coLoi || !signingApi.chuyenVanBanDiDuThao) return;

    setDangLuu(true);
    try {
      const moi = await signingApi.chuyenVanBanDiDuThao(hoSo.id, {
        so_hieu: soHieu.trim(),
        trich_yeu: trichYeu.trim(),
        noi_ban_hanh: noiBanHanh.trim(),
        nguoi_ky: nguoiKy.trim(),
        chuc_vu: chucVu.trim(),
        ngay_ban_hanh: ngayVanBan || null,
        ten_loai_van_ban: loaiVanBan.trim(),
        don_vi_nhan: donViNhan.trim(),
        ghi_chu: ghiChu.trim(),
      });
      onXong(moi);
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangLuu(false);
    }
  };

  return (
    <HopThoai
      moTieuDe={t('chuyenDuThao.tieuDe')}
      mo
      onDong={onDong}
      dangXuLy={dangLuu}
      chieuRong="42rem"
      chanDuoi={
        <>
          <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
          <Button icon="fa-file-export" isLoading={dangLuu} onClick={luu}>
            {t('chuyenDuThao.xacNhan')}
          </Button>
        </>
      }
    >
      <ThongBao loai="thong_tin">{t('chuyenDuThao.moTa')}</ThongBao>

      <div className="grid gap-3 sm:grid-cols-2">
        <TruongNhap nhan={t('chuyenDuThao.soHieu')} batBuoc ghiChu={t('chuyenDuThao.soHieuGhiChu')} loi={loiSoHieu}>
          <input
            aria-label={t('chuyenDuThao.soHieu')}
            className={LOP_O_NHAP}
            maxLength={255}
            value={soHieu}
            onChange={(e) => {
              setSoHieu(e.target.value);
              setLoiSoHieu('');
            }}
          />
        </TruongNhap>
        <TruongNhap nhan={t('chuyenDuThao.ngayVanBan')}>
          <input
            aria-label={t('chuyenDuThao.ngayVanBan')}
            type="date"
            className={LOP_O_NHAP}
            value={ngayVanBan}
            onChange={(e) => setNgayVanBan(e.target.value)}
          />
        </TruongNhap>
      </div>

      <TruongNhap
        nhan={t('chuyenDuThao.trichYeu')}
        batBuoc
        ghiChu={`${trichYeu.length}/${GIOI_HAN.trichYeu} ${t('chung.kyTu')}`}
        loi={loiTrichYeu}
      >
        <textarea
          aria-label={t('chuyenDuThao.trichYeu')}
          className={LOP_O_NHAP}
          rows={2}
          maxLength={GIOI_HAN.trichYeu}
          value={trichYeu}
          onChange={(e) => {
            setTrichYeu(e.target.value);
            setLoiTrichYeu('');
          }}
        />
      </TruongNhap>

      <div className="grid gap-3 sm:grid-cols-2">
        <TruongNhap nhan={t('chuyenDuThao.noiBanHanh')}>
          {dsBan.duLieu && dsBan.duLieu.length > 0 ? (
            <select
              aria-label={t('chuyenDuThao.noiBanHanh')}
              className={LOP_O_NHAP}
              value={noiBanHanh}
              onChange={(e) => setNoiBanHanh(e.target.value)}
            >
              <option value="">{t('tao.chonBan')}</option>
              {noiBanHanh && !dsBan.duLieu.some((b) => b.ten === noiBanHanh) && (
                <option value={noiBanHanh}>{noiBanHanh}</option>
              )}
              {dsBan.duLieu.map((b) => (
                <option key={b.id} value={b.ten}>{b.ten}</option>
              ))}
            </select>
          ) : (
            <input
              aria-label={t('chuyenDuThao.noiBanHanh')}
              className={LOP_O_NHAP}
              maxLength={500}
              value={noiBanHanh}
              onChange={(e) => setNoiBanHanh(e.target.value)}
            />
          )}
        </TruongNhap>
        <TruongNhap nhan={t('chuyenDuThao.loaiVanBan')}>
          <input
            aria-label={t('chuyenDuThao.loaiVanBan')}
            className={LOP_O_NHAP}
            maxLength={255}
            placeholder={t('chuyenDuThao.loaiVanBanGoiY')}
            value={loaiVanBan}
            onChange={(e) => setLoaiVanBan(e.target.value)}
          />
        </TruongNhap>
        <TruongNhap nhan={t('chuyenDuThao.nguoiKy')}>
          <input
            aria-label={t('chuyenDuThao.nguoiKy')}
            className={LOP_O_NHAP}
            maxLength={255}
            value={nguoiKy}
            onChange={(e) => setNguoiKy(e.target.value)}
          />
        </TruongNhap>
        <TruongNhap nhan={t('chuyenDuThao.chucVu')}>
          <input
            aria-label={t('chuyenDuThao.chucVu')}
            className={LOP_O_NHAP}
            maxLength={255}
            value={chucVu}
            onChange={(e) => setChucVu(e.target.value)}
          />
        </TruongNhap>
      </div>

      <TruongNhap nhan={t('chuyenDuThao.donViNhan')}>
        <input
          aria-label={t('chuyenDuThao.donViNhan')}
          className={LOP_O_NHAP}
          maxLength={2000}
          placeholder={t('chuyenDuThao.donViNhanGoiY')}
          value={donViNhan}
          onChange={(e) => setDonViNhan(e.target.value)}
        />
      </TruongNhap>

      <TruongNhap nhan={t('chuyenDuThao.ghiChu')}>
        <textarea
          aria-label={t('chuyenDuThao.ghiChu')}
          className={LOP_O_NHAP}
          rows={2}
          maxLength={GIOI_HAN.ghiChu}
          value={ghiChu}
          onChange={(e) => setGhiChu(e.target.value)}
        />
      </TruongNhap>

      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </HopThoai>
  );
}
