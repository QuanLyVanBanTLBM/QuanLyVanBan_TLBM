/**
 * Tạo hồ sơ trình ký (#80 mục E): (1) chọn văn bản đi có sẵn hoặc tải PDF dự thảo chưa vào sổ (số hiệu tham chiếu,
 * trích yếu; #275 mục 3), quy trình → lưu nháp;
 * (2) xem trước người ký và tài liệu, đặt vị trí ký, chọn người ký khi chức vụ nhiều ứng viên → gửi.
 * Mở lại nháp: /approvals/tao-moi?ho_so=<id>.
 */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card } from '@components/common';
import ChonDonViPhoiHop from '@components/signing/ChonDonViPhoiHop';
import { DangTai, HopThoai, LoiTai, OChonTep, ThongBao, TruongNhap } from '@components/signing/ChungUI';
import OChonTim from '@components/signing/OChonTim';
import ThanhTienTrinh from '@components/signing/ThanhTienTrinh';
import XemPdf, { type KhungHienThi } from '@components/signing/XemPdf';
import { docLoi, signingApi } from '@lib/signing/api';
import { GIOI_HAN, kiemTraTepPdf, LOP_O_NHAP, moTaVanBan, soHoSo, tenNguoiKyCauHinh, TEP_TOI_DA_BYTE } from '@lib/signing/dinhDang';
import { kiemTraPdfCoMatKhau } from '@lib/signing/pdf';
import { coQuyen, useKhoaChongTrung, useTai, useToi } from '@lib/signing/hooks';
import { useSigningT } from '@lib/signing/i18n';
import { capTuQuyTrinh } from '@lib/signing/tienTrinh';
import type { HoSoChiTiet, QuyTrinh, VanBanDi, ViTriKy } from '@lib/signing/types';
import { KHUNG_MAC_DINH, khungTuDiemBam, soKhung } from '@lib/signing/viTri';

interface UngVien { cau_hinh: number; ung_vien: Array<{ id: number; ten: string; co_quyen_ky?: boolean }> }
type NguonVanBan = 'van_ban_di' | 'khac';

/** Liên kết mở hồ sơ cũ ở thẻ mới, để không mất dữ liệu đang nhập trên biểu mẫu. */
function LienKetHoSoCu({ hoSo }: { hoSo: { id: number; so_ho_so?: number; so_ban_chuyen?: number } }) {
  const { t } = useSigningT();
  return (
    <Link to={`/approvals/${hoSo.id}`} target="_blank" rel="noopener"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
      <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" />
      {t('taoTu.hoSoCu', { so: soHoSo(hoSo) })}
    </Link>
  );
}

function Buoc1({ tuHoSo, onXong }: {
  tuHoSo?: HoSoChiTiet; onXong: (ho_so: HoSoChiTiet, tep: ArrayBuffer | null) => void;
}) {
  const { t, loi } = useSigningT();
  const { toi } = useToi();
  const [nguon, setNguon] = useState<NguonVanBan>('khac');
  const [chon, setChon] = useState<VanBanDi | null>(null);
  const [q, setQ] = useState('');
  const [qTim, setQTim] = useState('');
  // Gõ xong mới tìm (không gửi một request cho mỗi phím)
  useEffect(() => {
    const hen = setTimeout(() => setQTim(q.trim()), 300);
    return () => clearTimeout(hen);
  }, [q]);
  const vanBan = useTai(() => (nguon === 'van_ban_di' ? signingApi.timVanBanDi(qTim) : Promise.resolve([])), [qTim, nguon]);
  const chiTietVanBan = useTai(
    () => chon ? signingApi.chiTietVanBanDi(chon.id) : Promise.resolve(null), [chon?.id],
  );
  const quyTrinh = useTai(() => signingApi.quyTrinh('HOAT_DONG'));
  const dsBan = useTai(() => (signingApi.danhSachBan ? signingApi.danhSachBan() : Promise.resolve([])), []);
  const [trichYeu, setTrichYeu] = useState(() => (tuHoSo?.van_ban.trich_yeu ?? '').slice(0, GIOI_HAN.trichYeu));
  const [canhBaoTrichYeu, setCanhBaoTrichYeu] = useState('');
  const [banId, setBanId] = useState('');
  const [phoiHop, setPhoiHop] = useState<number[]>([]);
  const [qtId, setQtId] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [tep, setTep] = useState<File | null>(null);
  const [tepThamKhao, setTepThamKhao] = useState<File[]>([]);
  const [loiThamKhao, setLoiThamKhao] = useState('');
  const [tepDinhKemId, setTepDinhKemId] = useState('');
  const [loiVanBan, setLoiVanBan] = useState('');
  const [loiTepDinhKem, setLoiTepDinhKem] = useState('');
  const [loiTrichYeu, setLoiTrichYeu] = useState('');
  const [loiBan, setLoiBan] = useState('');
  const [loiQuyTrinh, setLoiQuyTrinh] = useState('');
  const [loiTep, setLoiTep] = useState('');
  const [dangGui, setDangGui] = useState(false);
  const [thongBao, setThongBao] = useState('');

  // Người tạo chỉ chọn quy trình công ty hoặc quy trình phòng ban của đơn vị mình (server kiểm lại)
  const dungDuoc = (quyTrinh.duLieu || []).filter(
    (p) => !p.het_han
      && (p.pham_vi === 'CONG_TY' || (p.don_vi_ap_dung_id != null && p.don_vi_ap_dung_id === toi?.don_vi_id)));

  const quyTrinhChon = dungDuoc.find((p) => String(p.id) === qtId);

  const tepPdf = (chiTietVanBan.duLieu?.attachments || []).filter(
    (item) => !item.is_deleted && item.name.toLowerCase().endsWith('.pdf'),
  );

  const onDoiTrichYeu = (e: React.ChangeEvent<HTMLInputElement>) => {
    setThongBao('');
    setLoiTrichYeu('');
    const val = e.target.value;
    if (val.length > GIOI_HAN.trichYeu) {
      setTrichYeu(val.slice(0, GIOI_HAN.trichYeu));
      setCanhBaoTrichYeu(t('tao.canhBaoTrichYeuCatNgan', { max: GIOI_HAN.trichYeu }));
    } else {
      setTrichYeu(val);
      setCanhBaoTrichYeu(val.length === GIOI_HAN.trichYeu ? t('tao.canhBaoDatGioiHan', { max: GIOI_HAN.trichYeu }) : '');
    }
  };

  const onDanTrichYeu = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const textDan = e.clipboardData.getData('text');
    if (!textDan) return;
    const target = e.target as HTMLInputElement;
    const batDau = target.selectionStart ?? 0;
    const ketThuc = target.selectionEnd ?? 0;
    const chuoiMoi = trichYeu.slice(0, batDau) + textDan + trichYeu.slice(ketThuc);
    if (chuoiMoi.length > GIOI_HAN.trichYeu) {
      e.preventDefault();
      setTrichYeu(chuoiMoi.slice(0, GIOI_HAN.trichYeu));
      setCanhBaoTrichYeu(t('tao.canhBaoTrichYeuCatNgan', { max: GIOI_HAN.trichYeu }));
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
    let coLoi = false;
    setThongBao('');
    setLoiVanBan('');
    setLoiTepDinhKem('');
    setLoiTrichYeu('');
    setLoiBan('');
    setLoiQuyTrinh('');

    if (nguon === 'van_ban_di') {
      if (!chon) {
        setLoiVanBan(t('tao.loiChuaChonVanBanDi'));
        coLoi = true;
      }
      if (chon && !tepDinhKemId) {
        setLoiTepDinhKem(t('tao.loiChuaChonTepDinhKem'));
        coLoi = true;
      }
    } else {
      if (!trichYeu.trim()) {
        setLoiTrichYeu(t('tao.loiChuaNhapTrichYeu'));
        coLoi = true;
      }
      if (!tep && !tuHoSo) {
        setLoiTep(t('tao.loiChuaChonTep'));
        coLoi = true;
      } else if (loiTep) {
        coLoi = true;
      }
    }

    if (!banId) {
      setLoiBan(t('tao.loiChuaChonBan'));
      coLoi = true;
    }

    if (!qtId) {
      setLoiQuyTrinh(t('tao.loiChuaChonQuyTrinh'));
      coLoi = true;
    }

    if (coLoi) {
      setThongBao(t('tao.loiThieuThongTinBatBuoc'));
      return;
    }

    setDangGui(true);
    try {
      const form = new FormData();
      if (nguon === 'van_ban_di' && chon) {
        form.append('document_type', 'vanbandi');
        form.append('van_ban_id', String(chon.id));
        form.append('tep_dinh_kem_id', tepDinhKemId);
      } else {
        form.append('trich_yeu_van_ban', trichYeu.trim());
        if (tep) form.append('tep', tep);
      }
      if (tuHoSo) form.append('tao_tu', String(tuHoSo.id));
      form.append('don_vi', banId);
      phoiHop.filter((d) => String(d) !== banId).forEach((d) => form.append('don_vi_phoi_hop', String(d)));
      form.append('quy_trinh', qtId);
      if (ghiChu) form.append('ghi_chu', ghiChu);
      tepThamKhao.forEach((f) => form.append('tai_lieu_tham_khao', f));
      const ho_so = await signingApi.taoNhap(form);
      onXong(ho_so, nguon === 'khac' && tep ? await tep.arrayBuffer() : null);
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangGui(false);
    }
  };

  return (
    <Card className="p-5 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-main">1. {t('tao.buoc1')}</h2>
        <p className="text-xs text-secondary mt-1">{t('tao.huongDanRangBuoc')}</p>
      </div>

      {tuHoSo && (
        <section className="space-y-1.5 rounded-lg border border-border-subtle bg-primary-subtle p-3" aria-label={t('taoTu.dangTao')}>
          <LienKetHoSoCu hoSo={tuHoSo} />
          <div className="text-sm text-main break-words">{moTaVanBan(tuHoSo.van_ban, t)}</div>
          {tuHoSo.tai_lieu_tham_khao && tuHoSo.tai_lieu_tham_khao.length > 0 && (
            <div className="text-xs text-secondary break-words">
              {t('taoTu.thamKhaoCu')} {tuHoSo.tai_lieu_tham_khao.map((f) => f.ten_tep).join(', ')}
            </div>
          )}
          {coQuyen(toi, 'manage_signing_process') && (
            <Link to={`/approvals/quy-trinh?ho_so=${tuHoSo.id}`} className="block text-sm font-medium text-primary underline underline-offset-2">
              {t('taoTu.taoQuyTrinh')}
            </Link>
          )}
        </section>
      )}

      {/* Desktop: trái chọn văn bản trình ký, phải thông tin trình; tránh một cột ô nhập trải hết chiều rộng */}
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <div className="space-y-3 min-w-0">
        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-semibold text-main">{t('tao.vanBanDi')}</legend>
          {!tuHoSo && <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('tao.vanBanDi')}>
            {(['khac', 'van_ban_di'] as const).map((n) => (
              <label key={n} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold ${
                nguon === n ? 'border-primary bg-primary-subtle text-primary' : 'border-border-subtle text-secondary hover:bg-surface-hover'}`}>
                <input type="radio" name="nguon-van-ban" className="sr-only" checked={nguon === n} onChange={() => {
                  setNguon(n);
                  setThongBao('');
                  setLoiVanBan('');
                  setLoiTepDinhKem('');
                  setLoiTrichYeu('');
                  setLoiTep('');
                }} />
                <i className={`fa-solid ${n === 'van_ban_di' ? 'fa-file-export' : 'fa-file-pen'}`} aria-hidden="true" />
                {t(n === 'van_ban_di' ? 'tao.chonVanBanDi' : 'tao.nhapVanBanKhac')}
              </label>
            ))}
          </div>}
          {nguon === 'van_ban_di' ? (
            <>
              <p className="text-xs text-muted">{t('tao.goiYChonVanBanDi')}</p>
              {chon && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-primary-subtle px-3 py-2 text-sm">
                  <span className="font-semibold text-primary">{t('tao.daChonVanBan')}:</span>
                  <span className="min-w-0 flex-1 break-words text-main">{moTaVanBan(chon, t)}</span>
                  <Button size="sm" variant="ghost" icon="fa-xmark" onClick={() => { setChon(null); setTepDinhKemId(''); }}>{t('tao.boChon')}</Button>
                </div>
              )}
              {!chon && (
                <TruongNhap nhan={t('tao.chonVanBanDi')} batBuoc loi={loiVanBan}>
                  <input className={LOP_O_NHAP} placeholder={t('tao.timVanBan')} aria-label={t('tao.timVanBan')} value={q}
                    onChange={(e) => { setThongBao(''); setLoiVanBan(''); setQ(e.target.value); }} />
                </TruongNhap>
              )}
              {!chon && (
                vanBan.dangTai ? <DangTai /> : vanBan.loi ? <LoiTai thongBao={loi(vanBan.loi)} onThuLai={vanBan.tai} /> : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-border-subtle">
                    {vanBan.duLieu?.length === 0 && <div className="p-3 text-sm text-muted">{t('tao.khongCoVanBan')}</div>}
                    {vanBan.duLieu?.map((vb) => (
                      <button type="button" key={vb.id} onClick={() => { setChon(vb); setTepDinhKemId(''); setLoiVanBan(''); }}
                        className={`block w-full px-3 py-2 text-left text-sm border-b border-border-subtle last:border-0 ${
                          chon?.id === vb.id ? 'bg-primary-subtle text-primary font-semibold' : 'hover:bg-surface-hover text-main'}`}>
                        {moTaVanBan(vb, t)}
                      </button>
                    ))}
                  </div>
                )
              )}
              {chon && (
                <TruongNhap nhan={t('tao.tepDinhKem')} batBuoc loi={loiTepDinhKem}>
                  {chiTietVanBan.dangTai ? <DangTai /> : chiTietVanBan.loi ? (
                    <LoiTai thongBao={loi(chiTietVanBan.loi)} onThuLai={chiTietVanBan.tai} />
                  ) : tepPdf.length ? (
                    <OChonTim
                      aria-label={t('tao.tepDinhKem')}
                      value={tepDinhKemId}
                      nhanRong={t('tao.chonTepDinhKem')}
                      muc={tepPdf.map((item) => ({ value: String(item.id), nhan: item.name }))}
                      onDoi={(v) => {
                        setTepDinhKemId(v);
                        setLoiTepDinhKem('');
                        setThongBao('');
                      }}
                    />
                  ) : <p className="text-sm text-muted">{t('tao.khongCoTepPdf')}</p>}
                </TruongNhap>
              )}
              {chon && <p className="text-xs text-muted">{t('tao.goiYTepDinhKem')}</p>}
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted">{t(tuHoSo ? 'taoTu.tepCu' : 'tao.goiYNhapKhac')}</p>
              <TruongNhap nhan={t('tao.trichYeu')} batBuoc ghiChu={`${trichYeu.length}/${GIOI_HAN.trichYeu} ${t('chung.kyTu')}`} loi={loiTrichYeu}>
                <input
                  aria-label={t('tao.trichYeu')}
                  className={LOP_O_NHAP}
                  maxLength={GIOI_HAN.trichYeu}
                  value={trichYeu}
                  onChange={onDoiTrichYeu}
                  onPaste={onDanTrichYeu}
                />
                {canhBaoTrichYeu && (
                  <p className="text-xs text-warning font-medium mt-1">{canhBaoTrichYeu}</p>
                )}
              </TruongNhap>
            </div>
          )}
        </fieldset>
        </div>
        <div className="space-y-4 min-w-0">
          <TruongNhap nhan={t('tao.ban')} batBuoc ghiChu={t('tao.banGhiChu')} loi={loiBan}>
            <OChonTim
              value={banId}
              nhanRong={t('tao.chonBan')}
              muc={(dsBan.duLieu || []).map((b) => ({ value: String(b.id), nhan: `${b.ten}${b.ten_khoi ? ` (${b.ten_khoi})` : ''}` }))}
              onDoi={(v) => {
                setThongBao('');
                setLoiBan('');
                setBanId(v);
              }}
            />
          </TruongNhap>
          <ChonDonViPhoiHop dsDonVi={dsBan.duLieu || []} donViChinh={banId} chon={phoiHop} onDoi={setPhoiHop} />
          <TruongNhap nhan={t('tao.quyTrinh')} batBuoc ghiChu={t('tao.quyTrinhGhiChu')} loi={loiQuyTrinh}>
            <OChonTim
              value={qtId}
              nhanRong={t('tao.chonQuyTrinh')}
              muc={dungDuoc.map((p) => ({
                value: String(p.id),
                nhan: `${p.ten_quy_trinh} · ${t(`phamVi.${p.pham_vi}`)}${p.pham_vi === 'PHONG_BAN' ? ` · ${p.ten_don_vi_ap_dung || t('quyTrinh.donViChuaXacDinh')}` : ''}`,
              }))}
              onDoi={(v) => {
                setThongBao('');
                setLoiQuyTrinh('');
                setQtId(v);
              }}
            />
          </TruongNhap>
          {quyTrinhChon && (
            <section className="rounded-lg border border-border-subtle p-3" aria-label={t('thanh.xemTruoc')}>
              <h3 className="mb-2 text-sm font-semibold text-main">{t('thanh.xemTruoc')}</h3>
              <ThanhTienTrinh cap={capTuQuyTrinh(quyTrinhChon, t)} dayDu />
            </section>
          )}
          {quyTrinh.duLieu && dungDuoc.length === 0 && (
            <ThongBao loai="canh_bao">
              {t('tao.khongCoQuyTrinh')}{' '}
              <Link to="/approvals/quy-trinh" className="inline-flex items-center gap-1 font-normal text-primary underline underline-offset-2 hover:text-primary-hover">
                {t('tao.diDenQuyTrinh')}
              </Link>
            </ThongBao>
          )}
          {nguon === 'khac' && (
            <TruongNhap nhan={t('tao.tep')} batBuoc={!tuHoSo} ghiChu={t(tuHoSo ? 'taoTu.tepCu' : 'tao.tepGhiChu')} loi={loiTep}>
              <OChonTep accept="application/pdf" onChon={onChonTep} />
            </TruongNhap>
          )}
          <TruongNhap nhan={t('tao.ghiChu')} ghiChu={t('tao.ghiChuHuongDan')}>
            <textarea className={LOP_O_NHAP} rows={3} maxLength={GIOI_HAN.ghiChu} value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
          </TruongNhap>
          <TruongNhap nhan={t('thamKhao.tieuDe')} ghiChu={t('thamKhao.ghiChu')} loi={loiThamKhao}>
            <div className="space-y-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border-subtle bg-surface px-3.5 py-2 text-sm font-semibold text-main hover:bg-surface-hover transition-colors">
                <i className="fa-solid fa-paperclip text-primary" aria-hidden="true" />
                <span>{t('thamKhao.chonTep')}</span>
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  aria-label={t('thamKhao.tieuDe')}
                  onChange={(e) => {
                    const chonMoi = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (!chonMoi.length) return;
                    setLoiThamKhao('');
                    for (const f of chonMoi) {
                      if (f.size === 0) {
                        setLoiThamKhao(t('thamKhao.loiTepRong', { ten: f.name }));
                        return;
                      }
                      if (f.size > TEP_TOI_DA_BYTE) {
                        setLoiThamKhao(t('thamKhao.loiTepQuaLon', { ten: f.name }));
                        return;
                      }
                    }
                    if (tepThamKhao.length + chonMoi.length > 10) {
                      setLoiThamKhao(t('thamKhao.loiQuaSoLuong', { so: 10 }));
                      return;
                    }
                    setTepThamKhao((cu) => [...cu, ...chonMoi]);
                  }}
                />
              </label>
              {tepThamKhao.length > 0 && (
                <ul className="space-y-1.5">
                  {tepThamKhao.map((f, idx) => (
                    <li
                      key={`${f.name}-${f.size}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-subtle px-3 py-1.5 text-xs text-main"
                    >
                      <span className="min-w-0 truncate font-medium">
                        <i className="fa-solid fa-paperclip mr-1.5 text-secondary" aria-hidden="true" />
                        {f.name}
                        <span className="ml-1.5 text-muted">({Math.max(1, Math.round(f.size / 1024))} KB)</span>
                      </span>
                      <button
                        type="button"
                        aria-label={`${t('thamKhao.xoaTep')}: ${f.name}`}
                        className="shrink-0 text-muted hover:text-danger cursor-pointer"
                        onClick={() => setTepThamKhao((cu) => cu.filter((_, i) => i !== idx))}
                      >
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </TruongNhap>
        </div>
      </div>
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
      <div className="flex justify-end">
        <Button icon="fa-floppy-disk" isLoading={dangGui} disabled={dangGui || Boolean(loiTep)} onClick={luu}>
          {t('tao.taoNhap')}
        </Button>
      </div>
    </Card>
  );
}

export function Buoc2({ hoSo, tep, quyTrinh, onQuyTrinhNgung }: {
  hoSo: HoSoChiTiet; tep: ArrayBuffer; quyTrinh: QuyTrinh; onQuyTrinhNgung?: () => void;
}) {
  const { t, loi } = useSigningT();
  const navigate = useNavigate();
  const khoa = useKhoaChongTrung();
  const [viTri, setViTri] = useState<Record<string, ViTriKy>>({});
  const [dangDat, setDangDat] = useState<string | null>(null);
  const [tongSoTrang, setTongSoTrang] = useState(1);
  const [chonNguoiKy, setChonNguoiKy] = useState<Record<string, number>>({});
  const [ungVien, setUngVien] = useState<UngVien[]>([]);
  const [xacNhan, setXacNhan] = useState(false);
  const [dangGui, setDangGui] = useState(false);
  const [thongBao, setThongBao] = useState('');
  const [tepHienTai, setTepHienTai] = useState(tep);
  const [tepMoi, setTepMoi] = useState<File | null>(null);
  const [loiTepMoi, setLoiTepMoi] = useState('');
  const [dangThayTep, setDangThayTep] = useState(false);
  const [lanChonTep, setLanChonTep] = useState(0);
  const [noiDungSua, setNoiDungSua] = useState('');
  const laTrinhLai = hoSo.ho_so_goc != null;

  const nguoiKy = quyTrinh.cap_ky.flatMap((c) => c.nguoi_ky.map((n) => ({ ...n, cap: c })));
  const ten = (n: (typeof nguoiKy)[number]) => tenNguoiKyCauHinh(n, t);
  const khung: KhungHienThi[] = nguoiKy.filter((n) => viTri[n.id]).map((n) => ({
    id: String(n.id), ...soKhung(viTri[n.id]), nhan: ten(n), phu: t(`vaiTro.${n.vai_tro_ky}`), kieu: 'dat',
  }));

  const gui = async () => {
    if (dangThayTep) return;
    setDangGui(true);
    setThongBao('');
    try {
      const viTriGui: Record<string, ViTriKy> = { ...viTri };
      nguoiKy.forEach((n, idx) => {
        if (!viTriGui[n.id]) {
          viTriGui[n.id] = {
            trang_ky: tongSoTrang,
            toa_do_x: '60',
            toa_do_y: String(Math.min(85, Math.max(10, 75 - idx * 12))),
            chieu_rong_khung: String(KHUNG_MAC_DINH.w),
            chieu_cao_khung: String(KHUNG_MAC_DINH.h),
          };
        }
      });
      await signingApi.gui(hoSo.id, khoa.lay(), chonNguoiKy, viTriGui, noiDungSua.trim());
      khoa.lamMoi();
      navigate(`/approvals/${hoSo.id}`);
    } catch (err) {
      if (docLoi(err).code === 'quy_trinh_khong_hoat_dong' && onQuyTrinhNgung) {
        onQuyTrinhNgung();
        return;
      }
      const l = docLoi(err);
      const ds = (l.fields?.nguoi_ky as Array<{ loai: string } & UngVien>) || [];
      setUngVien(ds.filter((v) => v.loai === 'can_chon_nguoi_ky'));
      const thieuQuyen = (ds as Array<{ loai: string; ten?: string }>).filter((v) => v.loai === 'nguoi_ky_thieu_quyen_ky');
      setThongBao(thieuQuyen.length
        ? `${loi(err)} ${t('tao.nguoiKyThieuQuyen', { ten: thieuQuyen.map((v) => v.ten).filter(Boolean).join(', ') })}`
        : loi(err));
      setXacNhan(false);
    } finally {
      setDangGui(false);
    }
  };

  const apDungTepMoi = async () => {
    if (!tepMoi || loiTepMoi || dangThayTep) return;
    const form = new FormData();
    form.append('tep', tepMoi);
    setDangThayTep(true);
    setThongBao('');
    try {
      const noiDung = await tepMoi.arrayBuffer();
      await signingApi.suaNhap(hoSo.id, form);
      setTepHienTai(noiDung);
      setTepMoi(null);
      setLanChonTep((n) => n + 1);
      setViTri({});
      setDangDat(null);
      setTongSoTrang(1);
      setChonNguoiKy({});
      setUngVien([]);
      setXacNhan(false);
      setThongBao(t('tao.thayTepThanhCong'));
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangThayTep(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <Card className="p-4 space-y-3">
        <h2 className="text-lg font-bold text-main">2. {t('tao.buoc2')}</h2>
        {hoSo.ho_so_cu && <LienKetHoSoCu hoSo={hoSo.ho_so_cu} />}
        <p className="text-sm text-secondary">{t('tao.datViTri')}</p>
        {laTrinhLai && <div className="space-y-2 rounded-xl border border-border-subtle p-3">
          <TruongNhap nhan={t('tao.thayTepTrinhLai')} ghiChu={t('tao.goiYThayTepTrinhLai')} loi={loiTepMoi}>
            <OChonTep key={lanChonTep} accept="application/pdf,.pdf" nhan={t('tao.thayTepTrinhLai')} disabled={dangThayTep || dangGui}
              onChon={(f) => {
                setThongBao('');
                setTepMoi(f ?? null);
                const loiKiemTra = f ? kiemTraTepPdf(f) : null;
                setLoiTepMoi(loiKiemTra ? t(loiKiemTra) : '');
              }} />
          </TruongNhap>
          <Button size="sm" variant="secondary" icon="fa-file-arrow-up" isLoading={dangThayTep}
            disabled={!tepMoi || Boolean(loiTepMoi) || dangThayTep || dangGui} onClick={apDungTepMoi}>
            {t('tao.apDungTepMoi')}
          </Button>
        </div>}
        <XemPdf duLieu={tepHienTai} khung={khung} khungDangDat={dangDat}
          onSoTrang={(so) => {
            setTongSoTrang(so);
            setViTri((v) => {
              if (Object.keys(v).length > 0) return v;
              const macDinh: Record<string, ViTriKy> = {};
              nguoiKy.forEach((n, idx) => {
                macDinh[n.id] = {
                  trang_ky: so,
                  toa_do_x: '60',
                  toa_do_y: String(Math.min(85, Math.max(10, 75 - idx * 12))),
                  chieu_rong_khung: String(KHUNG_MAC_DINH.w),
                  chieu_cao_khung: String(KHUNG_MAC_DINH.h),
                };
              });
              return macDinh;
            });
          }}
          onDat={(id, trang, x, y) => {
            setViTri((v) => ({ ...v, [id]: khungTuDiemBam(trang, x, y) }));
            setDangDat(null);
          }}
          onKeo={(id, x, y) => setViTri((v) => ({ ...v, [id]: { ...v[id], toa_do_x: String(x), toa_do_y: String(y) } }))} />
      </Card>
      <Card className="p-4 space-y-3 self-start lg:sticky lg:top-4">
        <h3 className="text-lg font-bold text-main">{t('tao.nguoiKyDuKien')}</h3>
        <ul className="space-y-2">
          {nguoiKy.map((n) => (
            <li key={n.id} className="rounded-lg border border-border-subtle p-2 text-sm space-y-1">
              <div className="font-semibold text-main">{n.cap.cap_ky}. {n.cap.ten_cap_ky}</div>
              <div className="text-secondary">{ten(n)} · {t(`vaiTro.${n.vai_tro_ky}`)}</div>
              <div className="text-xs text-muted">
                {viTri[n.id] ? t('tao.trang', { so: viTri[n.id].trang_ky }) : t('tao.chuaDatViTri')}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={dangDat === String(n.id) ? 'primary' : 'secondary'} icon="fa-crosshairs"
                  onClick={() => setDangDat(dangDat === String(n.id) ? null : String(n.id))}>{t('tao.datKhung')}</Button>
                <Button size="sm" variant="secondary" icon="fa-file-lines"
                  onClick={() => {
                    setViTri((v) => ({
                      ...v,
                      [n.id]: {
                        trang_ky: tongSoTrang,
                        toa_do_x: '60',
                        toa_do_y: '75',
                        chieu_rong_khung: String(KHUNG_MAC_DINH.w),
                        chieu_cao_khung: String(KHUNG_MAC_DINH.h),
                      },
                    }));
                    setDangDat(null);
                  }}>{t('tao.datTrangCuoi')}</Button>
                {viTri[n.id] && (
                  <Button size="sm" variant="ghost" icon="fa-trash"
                    onClick={() => setViTri((v) => {
                      const con = { ...v };
                      delete con[n.id];
                      return con;
                    })}>{t('tao.boKhung')}</Button>
                )}
              </div>
              {ungVien.filter((u) => u.cau_hinh === n.id).map((u) => (
                <TruongNhap key={u.cau_hinh} nhan={t('tao.chonNguoiKy')}>
                  <OChonTim
                    value={chonNguoiKy[n.id] ? String(chonNguoiKy[n.id]) : ''}
                    nhanRong="—"
                    muc={u.ung_vien.map((v) => ({
                      value: String(v.id),
                      nhan: v.co_quyen_ky === false ? `${v.ten} (${t('tao.khongCoQuyenKy')})` : v.ten,
                      khongChonDuoc: v.co_quyen_ky === false,
                    }))}
                    onDoi={(v) => setChonNguoiKy((c) => ({ ...c, [n.id]: Number(v) }))}
                  />
                </TruongNhap>
              ))}
            </li>
          ))}
        </ul>
        {laTrinhLai && (
          <TruongNhap nhan={t('noiDungSua.nhan')} ghiChu={t('noiDungSua.goiY')} batBuoc>
            <textarea className={LOP_O_NHAP} rows={3} maxLength={GIOI_HAN.ghiChu} value={noiDungSua} disabled={dangGui}
              onChange={(e) => setNoiDungSua(e.target.value)} />
          </TruongNhap>
        )}
        {thongBao && <ThongBao>{thongBao}</ThongBao>}
        <Button className="w-full" icon="fa-paper-plane" disabled={laTrinhLai && !noiDungSua.trim()} onClick={() => setXacNhan(true)}>{t('tao.gui')}</Button>
      </Card>
      <HopThoai moTieuDe={t('tao.gui')} mo={xacNhan} onDong={() => setXacNhan(false)} dangXuLy={dangGui}
        chanDuoi={<>
          <Button variant="secondary" onClick={() => setXacNhan(false)}>{t('chung.huyBo')}</Button>
          <Button icon="fa-paper-plane" isLoading={dangGui} onClick={gui}>{t('chung.xacNhan')}</Button>
        </>}>
        <p className="text-sm text-main">{t('tao.xacNhanGui')}</p>
      </HopThoai>
    </div>
  );
}

export default function TaoHoSoPage() {
  const { t, loi } = useSigningT();
  const { toi } = useToi();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const nhapId = Number(params.get('ho_so')) || null;
  const tuHoSoId = Number(params.get('tu_ho_so')) || null;
  const tuHoSo = useTai(() => (tuHoSoId ? signingApi.chiTiet(tuHoSoId) : Promise.resolve(null)), [tuHoSoId]);
  const [hoSo, setHoSo] = useState<HoSoChiTiet | null>(null);
  const [tep, setTep] = useState<ArrayBuffer | null>(null);
  const [quyTrinh, setQuyTrinh] = useState<QuyTrinh | null>(null);
  const [quyTrinhMoi, setQuyTrinhMoi] = useState<QuyTrinh | null>(null);
  const [dangChuyenQuyTrinh, setDangChuyenQuyTrinh] = useState(false);
  const [loiChuyenQuyTrinh, setLoiChuyenQuyTrinh] = useState<unknown>(null);
  const [loiTai, setLoiTai] = useState<unknown>(null);

  const [lanThu, setLanThu] = useState(0);
  const [lanTaiQuyTrinh, setLanTaiQuyTrinh] = useState(0);

  useEffect(() => {
    if (!nhapId) return undefined;
    let huy = false;
    Promise.all([signingApi.chiTiet(nhapId), signingApi.tepGoc(nhapId)])
      .then(async ([ct, blob]) => {
        const buf = await blob.arrayBuffer();
        if (huy) return;
        setHoSo(ct);
        setTep(buf);
      })
      .catch((err) => !huy && setLoiTai(err));
    return () => {
      huy = true;
    };
  }, [nhapId, lanThu]);

  useEffect(() => {
    if (!hoSo || tep) return undefined;
    let huy = false;
    signingApi.tepGoc(hoSo.id).then((blob) => blob.arrayBuffer()).then((buf) => {
      if (!huy) setTep(buf);
    }).catch((err) => { if (!huy) setLoiTai(err); });
    return () => { huy = true; };
  }, [hoSo, tep, lanThu]);

  useEffect(() => {
    if (!hoSo) return;
    let huy = false;
    signingApi.quyTrinh('HOAT_DONG').then((ds) => {
      if (huy) return;
      const p = ds.find((q) => q.id === hoSo.quy_trinh);
      if (p) {
        setQuyTrinh(p);
        setQuyTrinhMoi(null);
        return;
      }
      const moi = ds.find((q) => q.ma_quy_trinh === hoSo.ma_quy_trinh
        && q.phien_ban > hoSo.phien_ban_quy_trinh);
      if (moi) {
        setQuyTrinh(null);
        setQuyTrinhMoi(moi);
      } else setLoiTai(new Error('quy_trinh_khong_hoat_dong'));
    }).catch((err) => { if (!huy) setLoiTai(err); });
    return () => { huy = true; };
  }, [hoSo, lanTaiQuyTrinh]);

  const taiLaiQuyTrinh = () => {
    setQuyTrinh(null);
    setQuyTrinhMoi(null);
    setLoiTai(null);
    setLanTaiQuyTrinh((n) => n + 1);
  };

  const chuyenSangQuyTrinhMoi = async () => {
    if (!hoSo || !quyTrinhMoi || dangChuyenQuyTrinh) return;
    const form = new FormData();
    form.append('quy_trinh', String(quyTrinhMoi.id));
    setDangChuyenQuyTrinh(true);
    setLoiChuyenQuyTrinh(null);
    try {
      const moi = await signingApi.suaNhap(hoSo.id, form);
      setHoSo(moi);
      setQuyTrinh(quyTrinhMoi);
      setQuyTrinhMoi(null);
    } catch (err) {
      setLoiChuyenQuyTrinh(err);
    } finally {
      setDangChuyenQuyTrinh(false);
    }
  };

  // Vào thẳng đường dẫn khi chưa có quyền tạo: báo ngay thay vì để điền form rồi mới bị từ chối
  if (!coQuyen(toi, 'add_trinhky')) return <ThongBao loai="canh_bao">{t('tao.khongCoQuyen')}</ThongBao>;
  if (loiTai) {
    return <LoiTai thongBao={loi(loiTai)} onThuLai={nhapId || hoSo
      ? () => { setLoiTai(null); setLanThu((n) => n + 1); }
      : undefined} />;
  }
  if (!hoSo) {
    if (nhapId) return <DangTai />;
    if (tuHoSoId) {
      if (tuHoSo.loi) return <LoiTai thongBao={loi(tuHoSo.loi)} onThuLai={tuHoSo.tai} />;
      if (tuHoSo.duLieu?.id !== tuHoSoId) return <DangTai />;
    }
    return <Buoc1 key={tuHoSoId ?? 0} tuHoSo={tuHoSo.duLieu ?? undefined} onXong={(h, b) => { setHoSo(h); setTep(b); }} />;
  }
  if (quyTrinhMoi) return (
    <Card className="p-5 space-y-4">
      <h2 className="text-lg font-bold text-main">{t('tao.quyTrinhCapNhat')}</h2>
      <ThongBao loai="canh_bao">{t('tao.goiYChuyenQuyTrinh', {
        tenCu: hoSo.ten_quy_trinh, cu: hoSo.phien_ban_quy_trinh,
        tenMoi: quyTrinhMoi.ten_quy_trinh, moi: quyTrinhMoi.phien_ban,
      })}</ThongBao>
      {loiChuyenQuyTrinh != null && <ThongBao>{loi(loiChuyenQuyTrinh)}</ThongBao>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={dangChuyenQuyTrinh} onClick={() => navigate(`/approvals/${hoSo.id}`)}>
          {t('tao.quayLaiHoSo')}
        </Button>
        <Button icon="fa-arrows-rotate" isLoading={dangChuyenQuyTrinh} disabled={dangChuyenQuyTrinh}
          onClick={chuyenSangQuyTrinhMoi}>
          {t('tao.xacNhanChuyenQuyTrinh', { moi: quyTrinhMoi.phien_ban })}
        </Button>
      </div>
    </Card>
  );
  if (!tep || !quyTrinh) return <DangTai />;
  return <Buoc2 hoSo={hoSo} tep={tep} quyTrinh={quyTrinh} onQuyTrinhNgung={taiLaiQuyTrinh} />;
}
