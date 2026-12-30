/**
 * Chuyển hồ sơ đã ký xong giữa các đơn vị phòng ban (#901): bên chuyển chọn đơn vị nhận hoặc thu hồi, bên nhận tiếp nhận
 * theo quy trình của mình (sinh phiên bản kế tiếp), và các phiên bản trong chuỗi mà người dùng xem được.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card } from '@components/common';
import { signingApi } from '@lib/signing/api';
import { dinhDangNgay, GIOI_HAN, LOP_O_NHAP } from '@lib/signing/dinhDang';
import { coQuyen, useTai, useToi } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import type { HoSo, HoSoChiTiet } from '@lib/signing/types';
import { HopThoai, LoiTai, ThongBao, TrangThaiBadge, TruongNhap } from './ChungUI';
import OChonTim from '@components/signing/OChonTim';

/** Nhãn phiên bản (v2, v3…) của hồ sơ nhận từ đơn vị khác, và v1 khi hồ sơ gốc đã được chuyển đi. */
export function NhanPhienBan({ hoSo }: { hoSo: Pick<HoSo, 'so_ban_chuyen' | 'chuyen_don_vi'> }) {
  const { t } = useSigningT();
  const so = hoSo.so_ban_chuyen ?? 1;
  if (so < 2 && !hoSo.chuyen_don_vi) return null;
  return (
    <span className="shrink-0 rounded-full bg-primary-subtle px-2 py-0.5 text-xs font-semibold text-primary"
      title={t('chuyenDonVi.phienBanGoiY', { so })}>{t('chuyenDonVi.phienBan', { so })}</span>
  );
}

type Mo = 'chuyen' | 'thu_hoi' | 'tiep_nhan' | 'tra_lai' | null;

function HopChuyen({ hoSo, onDong, onXong }: { hoSo: HoSoChiTiet; onDong: () => void; onXong: (moi: HoSoChiTiet) => void }) {
  const { t, loi } = useSigningT();
  const dsDonVi = useTai(() => signingApi.danhSachBan(), []);
  const [donVi, setDonVi] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [dangLam, setDangLam] = useState(false);
  const [thongBao, setThongBao] = useState('');
  const gui = async () => {
    setDangLam(true);
    setThongBao('');
    try {
      onXong(await signingApi.chuyenDonVi(hoSo.id, { don_vi_nhan: Number(donVi), ghi_chu: ghiChu.trim() }));
    } catch (err) {
      setThongBao(loi(err));
      setDangLam(false);
    }
  };
  return (
    <HopThoai moTieuDe={t('chuyenDonVi.nut')} mo onDong={onDong} dangXuLy={dangLam}
      chanDuoi={<>
        <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
        <Button icon="fa-right-left" isLoading={dangLam} disabled={!donVi} onClick={gui}>{t('chuyenDonVi.xacNhanChuyen')}</Button>
      </>}>
      <ThongBao loai="thong_tin">{t('chuyenDonVi.moTaChuyen')}</ThongBao>
      {dsDonVi.loi ? <LoiTai thongBao={loi(dsDonVi.loi)} onThuLai={dsDonVi.tai} /> : (
        <TruongNhap nhan={t('chuyenDonVi.donViNhan')} batBuoc>
          <OChonTim
            aria-label={t('chuyenDonVi.donViNhan')}
            value={donVi}
            nhanRong={t('chuyenDonVi.chonDonViNhan')}
            muc={(dsDonVi.duLieu ?? []).filter((d) => d.id !== hoSo.don_vi)
              .map((d) => ({ value: String(d.id), nhan: `${d.ten}${d.ten_khoi ? ` (${d.ten_khoi})` : ''}` }))}
            onDoi={setDonVi}
          />
        </TruongNhap>
      )}
      <TruongNhap nhan={t('chuyenDonVi.ghiChu')}>
        <textarea className={LOP_O_NHAP} rows={3} maxLength={GIOI_HAN.ghiChu} value={ghiChu} aria-label={t('chuyenDonVi.ghiChu')}
          onChange={(e) => setGhiChu(e.target.value)} />
      </TruongNhap>
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </HopThoai>
  );
}

function HopTiepNhan({ hoSo, onDong }: { hoSo: HoSoChiTiet; onDong: () => void }) {
  const { t, loi } = useSigningT();
  const { toi } = useToi();
  const navigate = useNavigate();
  const quyTrinh = useTai(() => signingApi.quyTrinh('HOAT_DONG'), []);
  const [chon, setChon] = useState('');
  const [dangLam, setDangLam] = useState(false);
  const [thongBao, setThongBao] = useState('');
  // Cùng điều kiện với bước tạo hồ sơ; máy chủ kiểm lại
  const dungDuoc = (quyTrinh.duLieu ?? []).filter(
    (p) => p.pham_vi === 'CONG_TY' || (p.don_vi_ap_dung_id != null && p.don_vi_ap_dung_id === toi?.don_vi_id));
  const gui = async () => {
    setDangLam(true);
    setThongBao('');
    try {
      const moi = await signingApi.tiepNhanChuyenDonVi(hoSo.id, Number(chon));
      navigate(`/approvals/tao-moi?ho_so=${moi.id}`);
    } catch (err) {
      setThongBao(loi(err));
      setDangLam(false);
    }
  };
  const soMoi = (hoSo.so_ban_chuyen ?? 1) + 1;
  return (
    <HopThoai moTieuDe={t('chuyenDonVi.tiepNhan')} mo onDong={onDong} dangXuLy={dangLam}
      chanDuoi={<>
        <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
        <Button icon="fa-inbox" isLoading={dangLam} disabled={!chon} onClick={gui}>{t('chuyenDonVi.xacNhanTiepNhan', { so: soMoi })}</Button>
      </>}>
      <ThongBao loai="thong_tin">{t('chuyenDonVi.moTaTiepNhan', { so: soMoi })}</ThongBao>
      {quyTrinh.loi ? <LoiTai thongBao={loi(quyTrinh.loi)} onThuLai={quyTrinh.tai} /> : (
        <TruongNhap nhan={t('tao.quyTrinh')} batBuoc>
          <OChonTim
            aria-label={t('tao.quyTrinh')}
            value={chon}
            nhanRong={t('tao.chonQuyTrinh')}
            muc={dungDuoc.map((p) => ({ value: String(p.id), nhan: `${p.ten_quy_trinh} · ${t(`phamVi.${p.pham_vi}`)}` }))}
            onDoi={setChon}
          />
        </TruongNhap>
      )}
      {quyTrinh.duLieu && dungDuoc.length === 0 && <ThongBao loai="canh_bao">{t('tao.khongCoQuyTrinh')}</ThongBao>}
      {coQuyen(toi, 'manage_signing_process') ? (
        <Link to={`/approvals/quy-trinh?ho_so=${hoSo.id}`} className="inline-block text-sm font-medium text-primary underline underline-offset-2">
          {t('taoTu.taoQuyTrinh')}
        </Link>
      ) : <p className="text-xs text-muted">{t('taoTu.khongCoQuyenQuyTrinh')}</p>}
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </HopThoai>
  );
}

function HopTraLai({ hoSo, onDong }: { hoSo: HoSoChiTiet; onDong: () => void }) {
  const { t, loi } = useSigningT();
  const navigate = useNavigate();
  const [lyDo, setLyDo] = useState('');
  const [dangLam, setDangLam] = useState(false);
  const [thongBao, setThongBao] = useState('');
  const gui = async () => {
    setDangLam(true);
    setThongBao('');
    try {
      await signingApi.traLaiChuyenDonVi(hoSo.id, lyDo.trim());
      // Trả xong thì đơn vị nhận hết quyền xem hồ sơ này
      navigate('/approvals');
    } catch (err) {
      setThongBao(loi(err));
      setDangLam(false);
    }
  };
  return (
    <HopThoai moTieuDe={t('chuyenDonVi.traLai')} mo onDong={onDong} dangXuLy={dangLam}
      chanDuoi={<>
        <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
        <Button icon="fa-reply" isLoading={dangLam} disabled={!lyDo.trim()} onClick={gui}>{t('chuyenDonVi.xacNhanTraLai')}</Button>
      </>}>
      <ThongBao loai="thong_tin">{t('chuyenDonVi.moTaTraLai')}</ThongBao>
      <TruongNhap nhan={t('chuyenDonVi.lyDoTraLai')} batBuoc>
        <textarea className={LOP_O_NHAP} rows={3} maxLength={GIOI_HAN.ghiChu} value={lyDo} aria-label={t('chuyenDonVi.lyDoTraLai')}
          onChange={(e) => setLyDo(e.target.value)} />
      </TruongNhap>
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
    </HopThoai>
  );
}

export default function ChuyenDonViPanel({ hoSo, onXong }: { hoSo: HoSoChiTiet; onXong: (moi: HoSoChiTiet) => void }) {
  const { t, loi, lang } = useSigningT();
  const { toi } = useToi();
  const navigate = useNavigate();
  const [mo, setMo] = useState<Mo>(null);
  const [dangLam, setDangLam] = useState(false);
  const [thongBao, setThongBao] = useState('');
  const quyen = hoSo.thao_tac ?? {};
  const chuyen = hoSo.chuyen_don_vi;
  const chuoi = hoSo.chuoi_phien_ban ?? [];
  if (!quyen.chuyen_don_vi && !chuyen && chuoi.length === 0) return null;

  const xong = (moi: HoSoChiTiet) => {
    setMo(null);
    onXong(moi);
  };
  const thuHoi = async () => {
    setDangLam(true);
    setThongBao('');
    try {
      xong(await signingApi.thuHoiChuyenDonVi(hoSo.id));
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangLam(false);
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <h3 className="text-base font-bold text-main pb-2 border-b border-border-subtle">{t('chuyenDonVi.tieuDe')}</h3>
      {chuyen ? (
        <div className="space-y-1 text-sm text-main">
          <p>{t('chuyenDonVi.daChuyen', { donVi: chuyen.ten_don_vi_nhan, luc: dinhDangNgay(chuyen.created_at, lang) })}</p>
          <p className="text-secondary">{t(chuyen.da_tiep_nhan ? 'chuyenDonVi.daTiepNhan' : 'chuyenDonVi.choTiepNhan')}</p>
          {chuyen.ghi_chu && <p className="whitespace-pre-wrap break-words text-secondary">{t('chuyenDonVi.ghiChu')}: {chuyen.ghi_chu}</p>}
        </div>
      ) : quyen.chuyen_don_vi && <p className="text-sm text-secondary">{t('chuyenDonVi.goiY')}</p>}
      {chuoi.length > 0 && (
        <ol className="space-y-1.5" aria-label={t('chuyenDonVi.cacPhienBan')}>
          {chuoi.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-bold text-primary">{t('chuyenDonVi.phienBan', { so: h.so_ban_chuyen })}</span>
              {h.id === hoSo.id
                ? <span className="font-semibold text-main">{h.ten_don_vi || `#${h.so_ho_so ?? h.id}`} · {t('chuyenDonVi.dangXem')}</span>
                : <Link className="font-medium text-primary hover:underline" to={`/approvals/${h.id}`}>{h.ten_don_vi || t('danhSach.maHoSo')} · #{h.so_ho_so ?? h.id}</Link>}
              <TrangThaiBadge trangThai={h.trang_thai} />
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {quyen.chuyen_don_vi && <Button size="sm" icon="fa-right-left" onClick={() => setMo('chuyen')}>{t('chuyenDonVi.nut')}</Button>}
        {quyen.tiep_nhan && <Button size="sm" icon="fa-inbox" onClick={() => setMo('tiep_nhan')}>{t('chuyenDonVi.tiepNhan')}</Button>}
        {quyen.tra_lai_chuyen && <Button size="sm" variant="secondary" icon="fa-reply" onClick={() => setMo('tra_lai')}>{t('chuyenDonVi.traLai')}</Button>}
        {quyen.tiep_nhan && coQuyen(toi, 'manage_signing_process') && (
          <Button size="sm" variant="secondary" icon="fa-diagram-project"
            onClick={() => navigate(`/approvals/quy-trinh?ho_so=${hoSo.id}`)}>{t('taoTu.taoQuyTrinh')}</Button>
        )}
        {quyen.thu_hoi_chuyen && <Button size="sm" variant="secondary" icon="fa-rotate-left" onClick={() => setMo('thu_hoi')}>{t('chuyenDonVi.thuHoi')}</Button>}
      </div>
      {mo === 'chuyen' && <HopChuyen hoSo={hoSo} onDong={() => setMo(null)} onXong={xong} />}
      {mo === 'tiep_nhan' && <HopTiepNhan hoSo={hoSo} onDong={() => setMo(null)} />}
      {mo === 'tra_lai' && <HopTraLai hoSo={hoSo} onDong={() => setMo(null)} />}
      <HopThoai moTieuDe={t('chuyenDonVi.thuHoi')} mo={mo === 'thu_hoi'} onDong={() => setMo(null)} dangXuLy={dangLam}
        chanDuoi={<>
          <Button variant="secondary" onClick={() => setMo(null)}>{t('chung.quayLai')}</Button>
          <Button isLoading={dangLam} onClick={thuHoi}>{t('chung.xacNhan')}</Button>
        </>}>
        <p className="text-sm text-main">{t('chuyenDonVi.xacNhanThuHoi', { donVi: chuyen?.ten_don_vi_nhan ?? '' })}</p>
        {thongBao && <ThongBao>{thongBao}</ThongBao>}
      </HopThoai>
    </Card>
  );
}
