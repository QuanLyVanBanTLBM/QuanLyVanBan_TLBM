/**
 * Cấu hình quy trình ký (#80 mục A, E): quy trình CONG_TY do quản trị, PHONG_BAN do lãnh đạo đơn vị áp dụng.
 * Người ký cấu hình theo tài khoản (danh bạ cán bộ của phân hệ CBNV) hoặc theo chức vụ (Danh mục chức vụ của CBNV,
 * #275 mục 2, 7). Đơn vị áp dụng chọn từ Đơn vị của Nhóm 7 (quản trị: mọi đơn vị, lãnh đạo đơn vị: đơn vị mình).
 * Sửa quy trình nháp (đã kích hoạt thì nhân bản thành phiên bản mới). Xóa được phiên bản chưa có hồ sơ trình ký nào
 * dùng (#275 mục 1); còn hồ sơ thì nút Xóa bị vô hiệu kèm lý do. Người ký theo chức vụ hiện tên cán bộ đang giữ chức vụ
 * trong phạm vi đã chọn, không có ai thì cảnh báo (#275 mục 8).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card } from '@components/common';
import { BoLocKhung, TruongLoc } from '@components/signing/BoLocTrinhKy';
import { DangTai, HopThoai, LoiTai, Rong, ThongBao, TrangThaiBadge, TruongNhap } from '@components/signing/ChungUI';
import OChonTim from '@components/signing/OChonTim';
import { docLoi, signingApi } from '@lib/signing/api';
import { boDau, GIOI_HAN, LOP_O_NHAP, MA_QUY_TRINH_HOP_LE, tenNguoiKyCauHinh } from '@lib/signing/dinhDang';
import { PhanTrang } from '@components/signing/PhanTrang';
import { coQuyen, usePhanTrangTaiCho, useTai, useToi } from '@lib/signing/hooks';
import { type HamDich, useSigningT } from '@lib/signing/i18n';
import type { CanBo, NhomQuyen, PhamViQuyTrinh, QuyTrinh, VaiTroKy } from '@lib/signing/types';

/** Người ký trong form: theo tài khoản (`nguoi_ky`), theo chức vụ hoặc theo nhóm quyền (giữ nguyên khi sửa quy trình nháp). */
interface NguoiKyNhap {
  khoa: string; ten: string; chuc_danh?: string; nguoi_ky: number | null; chuc_vu_id: number | null;
  nhom_quyen_id?: number | null; pham_vi_chuc_vu: string | null; vai_tro_ky: VaiTroKy;
}
type LoaiDoiTuongCap = 'chuc_vu' | 'nhom_quyen';
interface CapNhap {
  loai_doi_tuong: LoaiDoiTuongCap;
  ten_cap_ky: string;
  chuc_vu_cap_id: number | null;
  nhom_quyen_cap_id: number | null;
  pham_vi_cap: string;
  so_gio_xu_ly: string;
  don_vi_id: number | null;
  nguoi_ky: NguoiKyNhap[];
  /** Đã bấm "Chọn tất cả": lưu theo chức vụ/nhóm quyền (một người ký là đủ), không lưu từng người. */
  chon_tat_ca?: boolean;
}

const CAP_TRONG: CapNhap = {
  loai_doi_tuong: 'chuc_vu',
  ten_cap_ky: '',
  chuc_vu_cap_id: null,
  nhom_quyen_cap_id: null,
  pham_vi_cap: 'TOAN_CO_QUAN',
  so_gio_xu_ly: '',
  don_vi_id: null,
  nguoi_ky: [],
};
/** Danh sách chọn người ký cụ thể: hiển thị đầy đủ toàn bộ cán bộ nhân viên trong hệ thống (lên tới 500). */
const TOI_DA_GOI_Y = 500;
/** Khối cán bộ đang giữ chức danh: số người hiện sẵn trước khi bấm "Xem thêm". */
const TOI_DA_UNG_VIEN_GON = 3;

function capTuQuyTrinh(q: QuyTrinh, t: HamDich): CapNhap[] {
  return q.cap_ky.map((c) => {
    const chiMotNhom = c.nguoi_ky.length === 1 && c.nguoi_ky[0].nhom_quyen_id != null && c.nguoi_ky[0].nguoi_ky == null;
    const chiMotChucVu = c.nguoi_ky.length === 1 && c.nguoi_ky[0].chuc_vu_id != null && c.nguoi_ky[0].nguoi_ky == null;
    if (chiMotNhom) {
      const n0 = c.nguoi_ky[0];
      return {
        loai_doi_tuong: 'nhom_quyen',
        ten_cap_ky: c.ten_cap_ky,
        chuc_vu_cap_id: null,
        nhom_quyen_cap_id: n0.nhom_quyen_id ?? null,
        pham_vi_cap: n0.pham_vi_chuc_vu || 'TOAN_CO_QUAN',
        so_gio_xu_ly: c.so_gio_xu_ly ? String(c.so_gio_xu_ly) : '',
        don_vi_id: c.don_vi_id,
        nguoi_ky: [],
      };
    }
    if (chiMotChucVu) {
      const n0 = c.nguoi_ky[0];
      return {
        loai_doi_tuong: 'chuc_vu',
        ten_cap_ky: c.ten_cap_ky,
        chuc_vu_cap_id: n0.chuc_vu_id,
        nhom_quyen_cap_id: null,
        pham_vi_cap: n0.pham_vi_chuc_vu || 'TOAN_CO_QUAN',
        so_gio_xu_ly: c.so_gio_xu_ly ? String(c.so_gio_xu_ly) : '',
        don_vi_id: c.don_vi_id,
        nguoi_ky: [],
      };
    }
    return {
      loai_doi_tuong: 'chuc_vu',
      ten_cap_ky: c.ten_cap_ky,
      chuc_vu_cap_id: null,
      nhom_quyen_cap_id: null,
      pham_vi_cap: c.don_vi_id == null ? 'TOAN_CO_QUAN' : 'DON_VI_CO_DINH',
      so_gio_xu_ly: c.so_gio_xu_ly ? String(c.so_gio_xu_ly) : '',
      don_vi_id: c.don_vi_id,
      nguoi_ky: c.nguoi_ky.map((n) => ({
        khoa: `c${n.id}`, ten: tenNguoiKyCauHinh(n, t), nguoi_ky: n.nguoi_ky, chuc_vu_id: n.chuc_vu_id,
        nhom_quyen_id: n.nhom_quyen_id ?? null,
        chuc_danh: n.pham_vi_chuc_vu ? t(`phamViChucVu.${n.pham_vi_chuc_vu}`) : undefined,
        pham_vi_chuc_vu: n.pham_vi_chuc_vu, vai_tro_ky: n.vai_tro_ky,
      })),
    };
  });
}

/** Danh sách Ban để giới hạn cấp ký và hiện tên Ban trên quy trình. */
/** Ngày `so` ngày lịch sau ngày tạo (hoặc hôm nay khi đang tạo mới), tính theo giờ máy. */
function ngaySau(taoLuc: string | undefined, so: number): Date {
  const d = taoLuc ? new Date(taoLuc) : new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + so);
}

function ngayThang(d: Date, lang: 'vi' | 'en'): string {
  return d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Thời hạn của quy trình kèm nhãn còn hạn/hết hạn; máy chủ quyết định `het_han`. */
function HieuLuc({ q }: { q: QuyTrinh }) {
  const { t, lang } = useSigningT();
  if (!q.hieu_luc_den) return <span>{t('quyTrinh.khongThoiHan')}</span>;
  const [nam, thang, ngay] = q.hieu_luc_den.split('-').map(Number);
  return (
    <>
      <span>{t('quyTrinh.hienThoiHan', { so: q.so_ngay_hieu_luc ?? 0, ngay: ngayThang(new Date(nam, thang - 1, ngay), lang) })}</span>
      <Badge variant={q.het_han ? 'danger' : 'success'} size="sm">
        {t(q.het_han ? 'quyTrinh.hetHan' : 'quyTrinh.conHan')}
      </Badge>
    </>
  );
}

function useDanhSachBan() {
  return useTai(() => (signingApi.danhSachBan ? signingApi.danhSachBan() : Promise.resolve([])), []);
}

/** Tên cấp ký kèm Ban khi cấp chỉ giới hạn trong một Ban. */
function tenCapKemBan(c: { ten_cap_ky: string; don_vi_id: number | null }, dsBan?: { id: number; ten: string }[] | null): string {
  const ban = c.don_vi_id == null ? null : dsBan?.find((b) => b.id === c.don_vi_id);
  return ban ? `${c.ten_cap_ky} · ${ban.ten}` : c.ten_cap_ky;
}

/** Chức danh đầy đủ của cán bộ: chức vụ · đơn vị (danh bạ CBNV). */
function chucDanh(u: CanBo, khongCo: string): string {
  return [u.chuc_vu_ten, u.don_vi_ten].filter(Boolean).join(' · ') || khongCo;
}

interface ChonNguoiDungProps {
  onChon: (u: CanBo) => void;
  /** Chọn cả chức vụ/nhóm quyền đang lọc: ai trong số đó cũng được ký. Bỏ trống thì không hiện nút. */
  onChonTatCa?: () => void;
  onBoChonTatCa?: () => void;
  /** Lọc chỉ hiện người giữ đúng chức vụ đã chọn. */
  chucVuLocId?: number | null;
  /** Lọc chỉ hiện người thuộc đúng nhóm quyền đã chọn. */
  nhomQuyenLocId?: number | null;
  /** Lọc chỉ hiện người thuộc Ban đã chọn. */
  donViLocId?: number | null;
  /** Người đã chọn của cấp (hiện dạng thẻ nhỏ, không lặp lại trong danh sách thả xuống). */
  daChon?: Array<{ khoa: string; ten: string; nguoi_ky: number | null }>;
  onBoChon?: (khoa: string) => void;
}

/** Dòng gọn một hàng cho mỗi cán bộ: "Họ tên · chức danh · đơn vị"; thêm tài khoản chỉ khi trùng họ tên. */
function nhanCanBo(u: CanBo, trungTen: boolean): string {
  const dong = [u.ho_ten, u.chuc_vu_ten, u.don_vi_ten].filter(Boolean).join(' · ');
  return trungTen ? `${dong} (@${u.username})` : dong;
}

/**
 * Chọn cán bộ từ danh bạ CBNV: hiển thị danh sách theo chức vụ / nhóm quyền (nếu đang chọn) hoặc toàn bộ danh bạ,
 * hỗ trợ nút "Chọn tất cả" (cả chức vụ / nhóm quyền đang lọc, một người ký là đủ) và tìm kiếm không dấu theo họ tên, tài khoản, chức danh, đơn vị.
 */
function ChonNguoiDung({
  onChon,
  onChonTatCa,
  onBoChonTatCa,
  chucVuLocId = null,
  nhomQuyenLocId = null,
  donViLocId = null,
  daChon = [],
  onBoChon,
}: ChonNguoiDungProps) {
  const { t, loi } = useSigningT();
  const [q, setQ] = useState('');
  const [mo, setMo] = useState(false);
  const hopRef = useRef<HTMLDivElement>(null);
  const ds = useTai(() => signingApi.danhBaCanBo(), []);
  const coQuyenKy = useTai(() => signingApi.nguoiKyCoQuyen(), []);
  const theoChucVu = useTai(
    () => (chucVuLocId && signingApi.canBoTheoChucVu
      ? signingApi.canBoTheoChucVu(chucVuLocId, donViLocId).catch(() => null)
      : Promise.resolve(null)),
    [chucVuLocId, donViLocId],
  );
  const theoNhomQuyen = useTai(
    () => (nhomQuyenLocId && signingApi.canBoTheoNhomQuyen
      ? signingApi.canBoTheoNhomQuyen(nhomQuyenLocId, donViLocId).catch(() => null)
      : Promise.resolve(null)),
    [nhomQuyenLocId, donViLocId],
  );
  useEffect(() => {
    const onBamNgoai = (e: MouseEvent) => {
      if (hopRef.current && !hopRef.current.contains(e.target as Node)) {
        setMo(false);
      }
    };
    document.addEventListener('mousedown', onBamNgoai);
    return () => document.removeEventListener('mousedown', onBamNgoai);
  }, []);

  const danhSach = useMemo(() => {
    if (nhomQuyenLocId) {
      const kqNhom = theoNhomQuyen.duLieu?.results;
      if (kqNhom) {
        return kqNhom.map((u) => ({
          id: u.id,
          username: u.username || String(u.id),
          ho_ten: u.ten,
          don_vi_id: u.don_vi_id,
          don_vi_ten: u.don_vi || '',
          chuc_vu_id: u.chuc_vu_id ?? null,
          chuc_vu_ten: u.chuc_vu || '',
        }));
      }
      return [];
    }
    const goc: CanBo[] = !ds.duLieu
      ? []
      : Array.isArray(ds.duLieu)
        ? ds.duLieu
        : Array.isArray((ds.duLieu as { results?: CanBo[] }).results)
          ? (ds.duLieu as { results: CanBo[] }).results
          : [];
    if (chucVuLocId) {
      const tuApi = theoChucVu.duLieu?.results;
      if (tuApi && goc.length === 0) {
        return tuApi.map((u) => ({
          id: u.id,
          username: u.username || String(u.id),
          ho_ten: u.ten,
          don_vi_id: u.don_vi_id,
          don_vi_ten: u.don_vi || '',
          chuc_vu_id: u.chuc_vu_id ?? chucVuLocId,
          chuc_vu_ten: u.chuc_vu || '',
        }));
      }
      const idsKiemNhiem = new Set((tuApi || []).map((u) => u.id));
      return goc.filter((u) => idsKiemNhiem.has(u.id)
        || (u.chuc_vu_id === chucVuLocId && (donViLocId == null || u.don_vi_id === donViLocId)));
    }
    return donViLocId == null ? goc : goc.filter((u) => u.don_vi_id === donViLocId);
  }, [ds.duLieu, chucVuLocId, nhomQuyenLocId, donViLocId, theoChucVu.duLieu, theoNhomQuyen.duLieu]);

  const tuKhoa = boDau(q.trim());
  const idDaChon = daChon.map((n) => n.nguoi_ky);

  const tenTrung = useMemo(() => {
    const dem = new Map<string, number>();
    danhSach.forEach((u) => dem.set(u.ho_ten, (dem.get(u.ho_ten) ?? 0) + 1));
    return new Set([...dem].filter(([, so]) => so > 1).map(([ten]) => ten));
  }, [danhSach]);

  const kyDuoc = useMemo(() => {
    const idsCoQuyen = coQuyenKy.duLieu;
    return danhSach.filter((u) => !idsCoQuyen || idsCoQuyen.includes(u.id));
  }, [danhSach, coQuyenKy.duLieu]);

  const ungVien = useMemo(() => kyDuoc.filter((u) => (
    !idDaChon.includes(u.id)
    && (!tuKhoa || boDau([u.ho_ten, u.username, u.chuc_vu_ten, u.don_vi_ten].join(' ')).includes(tuKhoa))
  )), [kyDuoc, tuKhoa, idDaChon]);

  const goiYCanBo = ungVien.slice(0, TOI_DA_GOI_Y);
  const conThua = ungVien.length > TOI_DA_GOI_Y;

  const placeholder = t('quyTrinh.timNguoiDung');
  const dangTaiDuLieu = ds.dangTai || (Boolean(chucVuLocId) && theoChucVu.dangTai) || (Boolean(nhomQuyenLocId) && theoNhomQuyen.dangTai);
  const daTaiXong = !dangTaiDuLieu && (Boolean(ds.duLieu) || Boolean(theoNhomQuyen.duLieu) || Boolean(theoChucVu.duLieu));

  return (
    <div ref={hopRef} className="relative space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-secondary">
          {t('quyTrinh.chonCanBoDichDanh')}
        </span>
        <div className="flex items-center gap-2">
          {onChonTatCa && kyDuoc.length > 0 && (
            <button
              type="button"
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              onClick={() => {
                onChonTatCa();
                setQ('');
                setMo(false);
              }}
            >
              {t('quyTrinh.chonTatCa', { so: kyDuoc.length })}
            </button>
          )}
          {onBoChonTatCa && daChon.length > 1 && (
            <button
              type="button"
              className="text-xs font-semibold text-danger hover:underline cursor-pointer"
              onClick={onBoChonTatCa}
            >
              {t('quyTrinh.boChonTatCa')}
            </button>
          )}
        </div>
      </div>
      {daChon.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('quyTrinh.nguoiKyDaChon')}>
          {daChon.map((n) => (
            <li key={n.khoa}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-border-subtle bg-surface-hover px-2 py-0.5 text-xs text-main">
              <i className="fa-solid fa-user text-2xs text-secondary shrink-0" aria-hidden="true" />
              <span className="truncate font-semibold">{n.ten}</span>
              <button type="button" className="shrink-0 text-muted hover:text-danger"
                aria-label={`${t('quyTrinh.boNguoiKy')}: ${n.ten}`} onClick={() => onBoChon?.(n.khoa)}>
                <i className="fa-solid fa-xmark text-2xs" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative flex items-center">
        <input
          className={`${LOP_O_NHAP} pr-8`}
          placeholder={placeholder}
          aria-label={t('quyTrinh.themNguoiKy')}
          value={q}
          onFocus={() => setMo(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setMo(true);
          }}
        />
        <button
          type="button"
          className="absolute right-2.5 text-muted hover:text-main"
          aria-label={mo ? t('chung.dong') : t('quyTrinh.themNguoiKy')}
          tabIndex={-1}
          onClick={() => setMo((m) => !m)}
        >
          <i className={`fa-solid ${mo ? 'fa-chevron-up' : 'fa-chevron-down'} text-xs`} aria-hidden="true" />
        </button>
      </div>
      {ds.loi && <p className="text-xs text-danger">{loi(ds.loi)}</p>}
      {mo && ds.dangTai && !ds.duLieu && (
        <div className="rounded-lg border border-border-subtle bg-surface p-2.5 text-xs text-muted shadow-sm flex items-center gap-2">
          <i className="fa-solid fa-spinner fa-spin text-primary" aria-hidden="true" />
          <span>{t('chung.dangTai')}</span>
        </div>
      )}
      {mo && goiYCanBo.length > 0 && (
        <div className="max-h-72 overflow-y-auto rounded-lg border border-border-subtle bg-surface shadow-md z-50 relative">
          <ul className="divide-y divide-border-subtle" role="listbox">
            {goiYCanBo.map((u) => (
              <li key={`cb-${u.id}`}>
                <button
                  type="button"
                  title={nhanCanBo(u, tenTrung.has(u.ho_ten))}
                  className="w-full px-3 py-2 text-left hover:bg-surface-hover flex items-center justify-between gap-2 group transition-colors"
                  onClick={() => {
                    onChon(u);
                    setQ('');
                    setMo(false);
                  }}
                >
                  <span className="min-w-0 truncate text-sm text-main group-hover:text-primary">
                    {nhanCanBo(u, tenTrung.has(u.ho_ten))}
                  </span>
                  <i className="fa-solid fa-plus text-2xs text-primary shrink-0 opacity-80 group-hover:opacity-100" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {conThua && (
            <p className="border-t border-border-subtle px-3 py-1.5 text-xs text-muted">{t('quyTrinh.nhapThemThuHep')}</p>
          )}
        </div>
      )}
      {mo && daTaiXong && goiYCanBo.length === 0 && (
        <p className="rounded-lg border border-border-subtle bg-surface p-2.5 text-xs text-muted shadow-sm">
          {t('quyTrinh.khongThayNguoiDung')}
        </p>
      )}
    </div>
  );
}

/**
 * Đơn vị dùng để tìm cán bộ khớp người ký theo chức vụ: đơn vị cố định của cấp; "đơn vị người trình" của quy trình
 * phòng ban là đơn vị áp dụng; còn lại (toàn cơ quan, hoặc quy trình công ty theo đơn vị người trình) là mọi đơn vị.
 */
function donViTimCanBo(pham_vi_chuc_vu: string | null, don_vi_cap: number | null, pham_vi: PhamViQuyTrinh,
  don_vi_ap_dung: number | null): number | null {
  if (pham_vi_chuc_vu === 'DON_VI_CO_DINH') return don_vi_cap;
  if (pham_vi_chuc_vu === 'DON_VI_NGUOI_TAO' && pham_vi === 'PHONG_BAN') return don_vi_ap_dung;
  return null;
}

/**
 * Cán bộ đang giữ chức vụ (dữ liệu phân hệ CBNV): hiện số lượng và tối đa 3 người đầu, phần còn lại thu gọn sau nút
 * "Xem thêm"; không có ai thì cảnh báo cấp ký sẽ không có người ký.
 */
function CanBoChucVu({ chucVuId, donViId, theoNguoiTrinh }: {
  chucVuId: number; donViId: number | null; theoNguoiTrinh: boolean;
}) {
  const { t, loi } = useSigningT();
  const ds = useTai(() => signingApi.canBoTheoChucVu(chucVuId, donViId), [chucVuId, donViId]);
  const [moRong, setMoRong] = useState(false);
  if (ds.dangTai && !ds.duLieu) return <p className="text-xs text-muted">{t('chung.dangTai')}</p>;
  if (ds.loi) return <p className="text-xs text-danger">{loi(ds.loi)}</p>;
  if (!ds.duLieu) return null;
  if (ds.duLieu.count === 0) {
    return <p className="text-xs font-semibold text-warning-text" role="alert">{t('quyTrinh.khongCoUngVien')}</p>;
  }
  const hienHet = moRong || ds.duLieu.count <= TOI_DA_UNG_VIEN_GON;
  const dsHien = hienHet ? ds.duLieu.results : ds.duLieu.results.slice(0, TOI_DA_UNG_VIEN_GON);
  const con = ds.duLieu.count - dsHien.length;
  return (
    <div className="space-y-0.5 text-xs" aria-label={t('quyTrinh.ungVien')}>
      <span className="font-semibold text-secondary">{t('quyTrinh.ungVien')} ({ds.duLieu.count}):</span>
      <ul className="space-y-0.5 text-main">
        {dsHien.map((u) => (
          <li key={u.id} className="truncate">{u.ten}{u.don_vi && <span className="text-muted"> · {u.don_vi}</span>}</li>
        ))}
        {moRong && con > 0 && <li className="text-muted">{t('quyTrinh.conNguoiKhac', { so: con })}</li>}
      </ul>
      {ds.duLieu.count > TOI_DA_UNG_VIEN_GON && (
        <button type="button" className="text-primary hover:underline" aria-expanded={moRong}
          onClick={() => setMoRong((m) => !m)}>
          {moRong ? t('quyTrinh.thuGon') : t('quyTrinh.xemThem', { so: ds.duLieu.count - TOI_DA_UNG_VIEN_GON })}
        </button>
      )}
      {theoNguoiTrinh && <p className="text-muted">{t('quyTrinh.theoDonViNguoiTrinh')}</p>}
    </div>
  );
}

/** Thành viên thuộc nhóm quyền (hiện trong chi tiết quy trình, giống CanBoChucVu). */
function CanBoNhomQuyen({ nhomQuyenId, donViId }: { nhomQuyenId: number; donViId: number | null }) {
  const { t, loi } = useSigningT();
  const ds = useTai(
    () => (signingApi.canBoTheoNhomQuyen ? signingApi.canBoTheoNhomQuyen(nhomQuyenId, donViId) : Promise.resolve({ count: 0, results: [] })),
    [nhomQuyenId, donViId],
  );
  const [moRong, setMoRong] = useState(false);
  if (ds.dangTai && !ds.duLieu) return <p className="text-xs text-muted">{t('chung.dangTai')}</p>;
  if (ds.loi) return <p className="text-xs text-danger">{loi(ds.loi)}</p>;
  if (!ds.duLieu) return null;
  if (ds.duLieu.count === 0) {
    return <p className="text-xs font-semibold text-warning-text" role="alert">{t('quyTrinh.khongCoUngVienNhomQuyen')}</p>;
  }
  const hienHet = moRong || ds.duLieu.count <= TOI_DA_UNG_VIEN_GON;
  const dsHien = hienHet ? ds.duLieu.results : ds.duLieu.results.slice(0, TOI_DA_UNG_VIEN_GON);
  const con = ds.duLieu.count - dsHien.length;
  return (
    <div className="space-y-0.5 text-xs" aria-label={t('quyTrinh.ungVienNhomQuyen')}>
      <span className="font-semibold text-secondary">{t('quyTrinh.ungVienNhomQuyen')} ({ds.duLieu.count}):</span>
      <ul className="space-y-0.5 text-main">
        {dsHien.map((u) => (
          <li key={u.id} className="truncate">{u.ten}{u.don_vi && <span className="text-muted"> · {u.don_vi}</span>}</li>
        ))}
        {moRong && con > 0 && <li className="text-muted">{t('quyTrinh.conNguoiKhac', { so: con })}</li>}
      </ul>
      {ds.duLieu.count > TOI_DA_UNG_VIEN_GON && (
        <button type="button" className="text-primary hover:underline" aria-expanded={moRong}
          onClick={() => setMoRong((m) => !m)}>
          {moRong ? t('quyTrinh.thuGon') : t('quyTrinh.xemThem', { so: ds.duLieu.count - TOI_DA_UNG_VIEN_GON })}
        </button>
      )}
    </div>
  );
}

/** Khối thêm người ký cho từng cấp: chọn người ký cụ thể từ danh bạ CBNV (lọc theo chức vụ / nhóm quyền đã chọn và hỗ trợ Chọn tất cả). */
function ThemNguoiKyCap({
  onChonCanBo,
  onChonTatCa,
  onBoChonTatCa,
  nguoiDaChon,
  onBoNguoiKy,
  chucVuLocId,
  nhomQuyenLocId,
  donViLocId,
}: {
  nguoiDaChon: NguoiKyNhap[];
  onBoNguoiKy: (khoa: string) => void;
  onChonCanBo: (u: CanBo) => void;
  onChonTatCa?: () => void;
  onBoChonTatCa: () => void;
  chucVuLocId: number | null;
  nhomQuyenLocId: number | null;
  donViLocId: number | null;
}) {
  return (
    <div className="space-y-1 pt-2 border-t border-border-subtle">
      <ChonNguoiDung
        onChon={onChonCanBo}
        onChonTatCa={onChonTatCa}
        onBoChonTatCa={onBoChonTatCa}
        chucVuLocId={chucVuLocId}
        nhomQuyenLocId={nhomQuyenLocId}
        donViLocId={donViLocId}
        daChon={nguoiDaChon}
        onBoChon={onBoNguoiKy}
      />
    </div>
  );
}

function FormTao({ mo, onDong, onXong, banDau }: { mo: boolean; onDong: () => void; onXong: () => void; banDau?: QuyTrinh }) {
  const { t, lang, loi } = useSigningT();
  const { toi } = useToi();
  const [ma, setMa] = useState(banDau?.ma_quy_trinh ?? '');
  const [ten, setTen] = useState(banDau?.ten_quy_trinh ?? '');
  const [phamVi, setPhamVi] = useState<PhamViQuyTrinh>(banDau?.pham_vi ?? (toi?.la_quan_tri ? 'CONG_TY' : 'PHONG_BAN'));
  const donViBanDau = banDau ? banDau.don_vi_ap_dung_id : toi?.don_vi_id;
  const [donVi, setDonVi] = useState(donViBanDau ? String(donViBanDau) : '');
  const [soNgay, setSoNgay] = useState(banDau?.so_ngay_xu_ly != null ? String(banDau.so_ngay_xu_ly) : '');
  const [soHieuLuc, setSoHieuLuc] = useState(banDau?.so_ngay_hieu_luc != null ? String(banDau.so_ngay_hieu_luc) : '');
  const dsDonVi = useTai(() => signingApi.donVi(), []);
  const dsBan = useDanhSachBan();
  const dsChucVu = useTai(() => signingApi.chucVu(), []);
  const dsNhomQuyen = useTai(
    () => (signingApi.nhomQuyen ? signingApi.nhomQuyen().catch(() => [] as NhomQuyen[]) : Promise.resolve([] as NhomQuyen[])),
    [],
  );
  const [cap, setCap] = useState<CapNhap[]>(banDau ? capTuQuyTrinh(banDau, t) : [CAP_TRONG]);
  const [dangLuu, setDangLuu] = useState(false);
  const [thongBao, setThongBao] = useState('');

  // Khi mở sửa quy trình nháp có người ký cụ thể, suy ra chuc_vu_cap_id từ ten_cap_ky để bộ lọc theo chức vụ luôn khớp.
  const chucVuIdHieuLuc = (c: CapNhap): number | null => {
    if (c.loai_doi_tuong !== 'chuc_vu') return null;
    if (c.chuc_vu_cap_id != null) return c.chuc_vu_cap_id;
    if (!c.ten_cap_ky || !dsChucVu.duLieu) return null;
    return dsChucVu.duLieu.find((cv) => cv.name === c.ten_cap_ky)?.id ?? null;
  };

  /** Tên chức vụ/nhóm quyền của cấp, kèm Ban khi cấp giới hạn theo Ban. */
  const tenDoiTuongCap = (c: CapNhap): string => tenCapKemBan(c, dsBan.duLieu);

  const sua = (i: number, gia_tri: Partial<CapNhap>) => setCap((c) => c.map((x, j) => (j === i ? { ...x, ...gia_tri } : x)));
  const loiMa = !banDau && ma.trim() && !MA_QUY_TRINH_HOP_LE.test(ma.trim()) ? t('quyTrinh.loiMa') : '';
  const soNgaySo = soNgay ? Number(soNgay) : null;
  const soNgayKhongHopLe = soNgay !== '' && (!Number.isInteger(soNgaySo) || (soNgaySo ?? 0) < 1 || (soNgaySo ?? 0) > GIOI_HAN.soNgay);
  const loiSoNgay = soNgayKhongHopLe ? t('quyTrinh.loiSoNgay', { so: GIOI_HAN.soNgay }) : '';
  const soHieuLucSo = soHieuLuc ? Number(soHieuLuc) : null;
  const denNgay = soHieuLucSo ? ngaySau(banDau?.created_at, soHieuLucSo) : null;
  let loiHieuLuc = '';
  if (soHieuLucSo !== null && (soHieuLucSo < 1 || soHieuLucSo > GIOI_HAN.soNgayHieuLuc)) {
    loiHieuLuc = t('quyTrinh.loiSoHieuLuc', { so: GIOI_HAN.soNgayHieuLuc });
  } else if (denNgay && denNgay < ngaySau(undefined, 0)) loiHieuLuc = t('quyTrinh.loiHieuLuc');
  const capCoDoiTuongKy = (c: CapNhap) => (
    c.nguoi_ky.length > 0
    || chucVuIdHieuLuc(c) != null
    || (c.loai_doi_tuong === 'nhom_quyen' && c.nhom_quyen_cap_id != null)
  );
  const lyDoChuaLuu = [
    !banDau && !ma.trim() ? t('quyTrinh.thieuMa') : '',
    loiMa ? t('quyTrinh.maKhongHopLe') : '',
    !ten.trim() ? t('quyTrinh.thieuTen') : '',
    phamVi === 'PHONG_BAN' && !donVi ? t('quyTrinh.thieuDonVi') : '',
    soNgayKhongHopLe ? t('quyTrinh.soNgayKhongHopLe') : '',
    loiHieuLuc,
    cap.some((c) => !c.ten_cap_ky.trim()) ? t('quyTrinh.thieuTenCap') : '',
    cap.some((c) => !capCoDoiTuongKy(c)) ? t('quyTrinh.thieuNguoiKy') : '',
  ].filter(Boolean);
  const hopLe = lyDoChuaLuu.length === 0;

  const luu = async () => {
    setDangLuu(true);
    setThongBao('');
    try {
      const body = {
        ma_quy_trinh: ma.trim(), ten_quy_trinh: ten.trim(), pham_vi: phamVi, mo_ta: banDau?.mo_ta ?? '',
        don_vi_ap_dung_id: phamVi === 'PHONG_BAN' ? Number(donVi) : null,
        so_ngay_xu_ly: soNgay ? Number(soNgay) : null,
        so_ngay_hieu_luc: soHieuLucSo,
        cap_ky: cap.map((c, i) => {
          const dsNguoiKy = c.nguoi_ky.length > 0
            ? c.nguoi_ky.map((n, j) => ({
              ...(n.nguoi_ky
                ? { nguoi_ky: n.nguoi_ky }
                : n.nhom_quyen_id != null
                  ? { nhom_quyen_id: n.nhom_quyen_id, pham_vi_chuc_vu: n.pham_vi_chuc_vu || 'TOAN_CO_QUAN' }
                  : { chuc_vu_id: n.chuc_vu_id, pham_vi_chuc_vu: n.pham_vi_chuc_vu || 'TOAN_CO_QUAN' }),
              thu_tu: j + 1, vai_tro_ky: n.vai_tro_ky,
            }))
            : c.loai_doi_tuong === 'nhom_quyen' && c.nhom_quyen_cap_id != null
              ? [{ nhom_quyen_id: c.nhom_quyen_cap_id, pham_vi_chuc_vu: c.pham_vi_cap || 'TOAN_CO_QUAN', thu_tu: 1, vai_tro_ky: 'KY_CHINH' as const }]
              : chucVuIdHieuLuc(c) != null
                ? [{ chuc_vu_id: chucVuIdHieuLuc(c), pham_vi_chuc_vu: c.pham_vi_cap || 'TOAN_CO_QUAN', thu_tu: 1, vai_tro_ky: 'KY_CHINH' as const }]
                : [];
          return {
            cap_ky: i + 1, thu_tu: i + 1, ten_cap_ky: c.ten_cap_ky.trim(), don_vi_id: c.don_vi_id,
            so_gio_xu_ly: null,
            nguoi_ky: dsNguoiKy,
          };
        }),
      };
      await (banDau ? signingApi.suaQuyTrinh(banDau.id, body) : signingApi.taoQuyTrinh(body));
      onXong();
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangLuu(false);
    }
  };

  return (
    <HopThoai moTieuDe={banDau ? t('quyTrinh.sua') : t('quyTrinh.tao')} mo={mo} onDong={onDong} dangXuLy={dangLuu}
      chanDuoi={<>
        <Button variant="secondary" onClick={onDong}>{t('chung.huyBo')}</Button>
        <Button icon="fa-floppy-disk" isLoading={dangLuu} disabled={!hopLe} onClick={luu}>{t('chung.luu')}</Button>
      </>}>
      <p className="m-0 text-xs text-secondary">{t('quyTrinh.dauSaoBatBuoc')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {!banDau && (
          <TruongNhap nhan={t('quyTrinh.ma')} batBuoc loi={loiMa} ghiChu={t('quyTrinh.maGhiChu')}>
            <input className={LOP_O_NHAP} maxLength={GIOI_HAN.maQuyTrinh} value={ma}
              aria-invalid={loiMa ? true : undefined} onChange={(e) => setMa(e.target.value)} />
          </TruongNhap>
        )}
        <TruongNhap nhan={t('quyTrinh.ten')} batBuoc>
          <input className={LOP_O_NHAP} maxLength={GIOI_HAN.tenQuyTrinh} value={ten} onChange={(e) => setTen(e.target.value)} />
        </TruongNhap>
        <TruongNhap nhan={t('quyTrinh.phamVi')} batBuoc>
          <select className={LOP_O_NHAP} value={phamVi} onChange={(e) => setPhamVi(e.target.value as PhamViQuyTrinh)}>
            <option value="CONG_TY">{t('phamVi.CONG_TY')}</option>
            <option value="PHONG_BAN">{t('phamVi.PHONG_BAN')}</option>
          </select>
        </TruongNhap>
        {phamVi === 'PHONG_BAN' && (
          <TruongNhap nhan={t('quyTrinh.donVi')} batBuoc>
            <OChonTim
              value={donVi}
              nhanRong={t('quyTrinh.chonDonVi')}
              muc={(dsDonVi.duLieu ?? []).map((d) => ({ value: String(d.id), nhan: d.ten }))}
              onDoi={setDonVi}
            />
          </TruongNhap>
        )}
        <TruongNhap nhan={t('quyTrinh.soNgay')} ghiChu={t('quyTrinh.soNgayGhiChu')} loi={loiSoNgay}>
          <input
            className={LOP_O_NHAP}
            inputMode="numeric"
            maxLength={4}
            value={soNgay}
            aria-invalid={loiSoNgay ? true : undefined}
            onChange={(e) => setSoNgay(e.target.value.replace(/\D/g, ''))}
          />
        </TruongNhap>
        <TruongNhap nhan={t('quyTrinh.soNgayHieuLuc')} loi={loiHieuLuc}
          ghiChu={denNgay && !loiHieuLuc
            ? t('quyTrinh.hieuLucDenNgay', { ngay: ngayThang(denNgay, lang) })
            : t('quyTrinh.hieuLucGhiChu')}>
          <input className={LOP_O_NHAP} inputMode="numeric" maxLength={4} value={soHieuLuc}
            aria-invalid={loiHieuLuc ? true : undefined}
            onChange={(e) => setSoHieuLuc(e.target.value.replace(/\D/g, ''))} />
        </TruongNhap>
      </div>
      <div className="space-y-3 max-h-[52vh] overflow-y-auto pr-1">
        <div className="flex items-center gap-2 text-sm font-bold text-main">
          {t('quyTrinh.capKy')} <span className="text-danger" aria-label={t('chung.batBuoc')}>*</span>
        </div>
        {dsChucVu.loi && <p className="text-xs text-danger">{loi(dsChucVu.loi)}</p>}
        {dsChucVu.duLieu && dsChucVu.duLieu.length === 0 && (
          <p className="text-xs text-muted">{t('quyTrinh.khongCoChucVu')}</p>
        )}
        {cap.map((c, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-border-subtle p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-border-subtle bg-surface-subtle p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                    c.loai_doi_tuong === 'chuc_vu' ? 'bg-primary text-white' : 'text-secondary hover:text-main'
                  }`}
                  onClick={() => sua(i, { loai_doi_tuong: 'chuc_vu', nhom_quyen_cap_id: null, ten_cap_ky: '', nguoi_ky: [], chon_tat_ca: false })}
                >
                  {t('quyTrinh.kieuChucVu')}
                </button>
                <button
                  type="button"
                  className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                    c.loai_doi_tuong === 'nhom_quyen' ? 'bg-primary text-white' : 'text-secondary hover:text-main'
                  }`}
                  onClick={() => sua(i, { loai_doi_tuong: 'nhom_quyen', chuc_vu_cap_id: null, ten_cap_ky: '', nguoi_ky: [], chon_tat_ca: false })}
                >
                  {t('quyTrinh.kieuNhomQuyen')}
                </button>
              </div>
              {cap.length > 1 && (
                <button type="button" className="px-1 text-danger cursor-pointer" aria-label={`${t('quyTrinh.xoaCap')} ${i + 1}`}
                  title={t('quyTrinh.xoaCap')} onClick={() => setCap((x) => x.filter((_, j) => j !== i))}>
                  <i className="fa-solid fa-trash" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <span className="pt-2 text-sm font-bold text-main shrink-0">{i + 1}.</span>
              {c.loai_doi_tuong === 'chuc_vu' ? (
                <OChonTim
                  aria-label={`${t('quyTrinh.tenCap')} ${i + 1} (${t('chung.batBuoc')})`}
                  value={c.ten_cap_ky}
                  disabled={dsChucVu.dangTai && !dsChucVu.duLieu}
                  nhanRong={dsChucVu.dangTai && !dsChucVu.duLieu ? t('chung.dangTai') : t('quyTrinh.chonChucVuCapKy')}
                  muc={[
                    ...(c.ten_cap_ky && !dsChucVu.duLieu?.some((cv) => cv.name === c.ten_cap_ky)
                      ? [{ value: c.ten_cap_ky, nhan: `${c.ten_cap_ky} (${t('quyTrinh.tenNgoaiDanhMuc')})` }] : []),
                    ...(dsChucVu.duLieu ?? []).map((cv) => ({ value: cv.name, nhan: cv.name })),
                  ]}
                  onDoi={(tenChon) => {
                    const idMoi = dsChucVu.duLieu?.find((cv) => cv.name === tenChon)?.id ?? null;
                    const idCu = chucVuIdHieuLuc(c);
                    sua(i, {
                      ten_cap_ky: tenChon,
                      chuc_vu_cap_id: idMoi,
                      chon_tat_ca: false,
                      ...(idCu != null && idCu !== idMoi ? { nguoi_ky: [] } : {}),
                    });
                  }}
                />
              ) : (
                <OChonTim
                  aria-label={`${t('quyTrinh.tenCap')} ${i + 1} (${t('chung.batBuoc')})`}
                  value={c.nhom_quyen_cap_id ? String(c.nhom_quyen_cap_id) : ''}
                  disabled={dsNhomQuyen.dangTai && !dsNhomQuyen.duLieu}
                  nhanRong={dsNhomQuyen.dangTai && !dsNhomQuyen.duLieu ? t('chung.dangTai') : t('quyTrinh.chonNhomQuyenCapKy')}
                  muc={[
                    ...(c.nhom_quyen_cap_id != null && !dsNhomQuyen.duLieu?.some((nq) => nq.id === c.nhom_quyen_cap_id)
                      ? [{ value: String(c.nhom_quyen_cap_id), nhan: c.ten_cap_ky || `#${c.nhom_quyen_cap_id}` }] : []),
                    ...(dsNhomQuyen.duLieu ?? []).map((nq) => ({
                      value: String(nq.id),
                      nhan: `${nq.name || nq.ten}${nq.ma_nhom_quyen ? ` (${nq.ma_nhom_quyen})` : ''}`,
                    })),
                  ]}
                  onDoi={(v) => {
                    const idChon = v ? Number(v) : null;
                    const nqObj = dsNhomQuyen.duLieu?.find((nq) => nq.id === idChon) ?? null;
                    sua(i, {
                      nhom_quyen_cap_id: idChon,
                      chon_tat_ca: false,
                      ten_cap_ky: nqObj ? (nqObj.name || nqObj.ten || '') : '',
                      ...(c.nhom_quyen_cap_id != null && c.nhom_quyen_cap_id !== idChon ? { nguoi_ky: [] } : {}),
                    });
                  }}
                />
              )}
            </div>
            {(dsBan.duLieu?.length ?? 0) > 0 && (
              <OChonTim
                aria-label={`${t('quyTrinh.locBan')} ${i + 1}`}
                value={c.don_vi_id ? String(c.don_vi_id) : ''}
                nhanRong={t('quyTrinh.moiBan')}
                muc={[
                  ...(c.don_vi_id != null && !dsBan.duLieu?.some((b) => b.id === c.don_vi_id)
                    ? [{ value: String(c.don_vi_id), nhan: `#${c.don_vi_id}` }] : []),
                  ...(dsBan.duLieu ?? []).map((b) => ({ value: String(b.id), nhan: b.ten })),
                ]}
                onDoi={(v) => {
                  const idBan = v ? Number(v) : null;
                  sua(i, {
                    don_vi_id: idBan,
                    pham_vi_cap: idBan ? 'DON_VI_CO_DINH' : 'TOAN_CO_QUAN',
                    nguoi_ky: [],
                    chon_tat_ca: false,
                  });
                }}
              />
            )}
            {c.loai_doi_tuong === 'nhom_quyen' && dsNhomQuyen.duLieu && dsNhomQuyen.duLieu.length === 0 && (
              <p className="text-xs text-muted">{t('quyTrinh.khongCoNhomQuyen')}</p>
            )}
            {c.nguoi_ky.length === 0 && chucVuIdHieuLuc(c) != null && c.ten_cap_ky && (
              <p className="rounded-md bg-primary-subtle px-2.5 py-1.5 text-xs font-medium text-primary">
                <i className="fa-solid fa-users mr-1.5" aria-hidden="true" />
                {t(c.chon_tat_ca ? 'quyTrinh.daChonTatCa' : 'quyTrinh.tatCaChucVuDuocKy', { ten: tenDoiTuongCap(c) })}
              </p>
            )}
            {c.nguoi_ky.length === 0 && c.loai_doi_tuong === 'nhom_quyen' && c.nhom_quyen_cap_id != null && c.ten_cap_ky && (
              <p className="rounded-md bg-primary-subtle px-2.5 py-1.5 text-xs font-medium text-primary">
                <i className="fa-solid fa-user-shield mr-1.5" aria-hidden="true" />
                {t(c.chon_tat_ca ? 'quyTrinh.daChonTatCa' : 'quyTrinh.tatCaNhomQuyenDuocKy', { ten: tenDoiTuongCap(c) })}
              </p>
            )}
            {c.nguoi_ky.filter((n) => n.nguoi_ky == null).map((n) => (
              <div key={n.khoa} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-main">
                  <span className="font-semibold">{n.ten}</span>
                  {n.chuc_danh && <span className="ml-1 text-xs text-secondary">({n.chuc_danh})</span>}
                </span>
                <button type="button" className="text-danger" aria-label={t('quyTrinh.boNguoiKy')}
                  onClick={() => sua(i, { nguoi_ky: c.nguoi_ky.filter((x) => x.khoa !== n.khoa) })}>
                  <i className="fa-solid fa-trash" aria-hidden="true" />
                </button>
              </div>
            ))}
            {c.nguoi_ky.length > 1 && (
              <p className="text-xs text-secondary">{t('quyTrinh.tungNguoiPhaiKy')}</p>
            )}
            <ThemNguoiKyCap
              nguoiDaChon={c.nguoi_ky.filter((n) => n.nguoi_ky != null)}
              chucVuLocId={chucVuIdHieuLuc(c)}
              nhomQuyenLocId={c.loai_doi_tuong === 'nhom_quyen' ? c.nhom_quyen_cap_id : null}
              donViLocId={c.don_vi_id}
              onBoNguoiKy={(khoa) => sua(i, { nguoi_ky: c.nguoi_ky.filter((x) => x.khoa !== khoa) })}
              onBoChonTatCa={() => sua(i, { nguoi_ky: c.nguoi_ky.filter((x) => x.nguoi_ky == null) })}
              onChonCanBo={(u: CanBo) => !c.nguoi_ky.some((n) => n.nguoi_ky === u.id)
                && sua(i, { chon_tat_ca: false, nguoi_ky: [...c.nguoi_ky, {
                  khoa: `u${u.id}`, ten: u.ho_ten, chuc_danh: chucDanh(u, ''), nguoi_ky: u.id, chuc_vu_id: null,
                  nhom_quyen_id: null, pham_vi_chuc_vu: null, vai_tro_ky: 'KY_CHINH',
                }] })}
              onChonTatCa={!c.chon_tat_ca && (chucVuIdHieuLuc(c) != null
                || (c.loai_doi_tuong === 'nhom_quyen' && c.nhom_quyen_cap_id != null))
                ? () => sua(i, { chuc_vu_cap_id: chucVuIdHieuLuc(c), nguoi_ky: [], chon_tat_ca: true })
                : undefined}
            />
          </div>
        ))}
        <Button size="sm" variant="ghost" icon="fa-plus"
          onClick={() => setCap((c) => [...c, CAP_TRONG])}>{t('quyTrinh.themCap')}</Button>
      </div>
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
      {!hopLe && <ThongBao loai="canh_bao">
        <span>{t('quyTrinh.luuBiKhoa')}</span>
        <ul className="mt-1 list-disc pl-5">{lyDoChuaLuu.map((lyDo) => <li key={lyDo}>{lyDo}</li>)}</ul>
      </ThongBao>}
    </HopThoai>
  );
}

function ChiTietQuyTrinh({
  id,
  quanLy = false,
  onDong,
  onSua,
  onNhanBan,
  onTiepTuc,
}: {
  id: number;
  quanLy?: boolean;
  onDong: () => void;
  onSua?: (q: QuyTrinh) => void;
  onNhanBan?: (q: QuyTrinh) => void;
  onTiepTuc?: (q: QuyTrinh) => void;
}) {
  const { t, loi } = useSigningT();
  const ct = useTai(() => signingApi.chiTietQuyTrinh(id), [id]);
  const dsBan = useDanhSachBan();
  const q = ct.duLieu;
  return (
    <HopThoai moTieuDe={t('quyTrinh.chiTiet')} mo onDong={onDong}
      chanDuoi={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {quanLy && q?.trang_thai === 'NHAP' && onSua && (
              <Button size="sm" icon="fa-pen" onClick={() => onSua(q)}>{t('quyTrinh.sua')}</Button>
            )}
            {quanLy && q?.trang_thai === 'NGUNG' && onTiepTuc && (
              <Button size="sm" icon="fa-play" onClick={() => onTiepTuc(q)}>{t('quyTrinh.tiepTuc')}</Button>
            )}
            {quanLy && q && (q.trang_thai === 'HOAT_DONG' || q.trang_thai === 'NGUNG') && onNhanBan && (
              <Button size="sm" variant="secondary" icon="fa-copy" onClick={() => onNhanBan(q)}>{t('quyTrinh.nhanBan')}</Button>
            )}
          </div>
          <Button variant="secondary" onClick={onDong}>{t('chung.dong')}</Button>
        </div>
      }>
      {ct.dangTai && <DangTai />}
      {ct.loi && <LoiTai thongBao={loi(ct.loi)} onThuLai={ct.tai} />}
      {q && (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-secondary">{t('quyTrinh.ten')}</dt><dd className="text-main">{q.ten_quy_trinh}</dd>
            <dt className="text-secondary">{t('quyTrinh.phienBanNhan')}</dt><dd className="text-main">{q.phien_ban}</dd>
            <dt className="text-secondary">{t('danhSach.trangThai')}</dt><dd><TrangThaiBadge trangThai={q.trang_thai} /></dd>
            <dt className="text-secondary">{t('quyTrinh.phamVi')}</dt>
            <dd className="text-main">{t(`phamVi.${q.pham_vi}`)}{q.pham_vi === 'PHONG_BAN' ? ` · ${q.ten_don_vi_ap_dung || t('quyTrinh.donViChuaXacDinh')}` : ''}</dd>
            <dt className="text-secondary">{t('quyTrinh.soNgayNhan')}</dt>
            <dd className="text-main">{q.so_ngay_xu_ly ? t('quyTrinh.hienSoNgay', { so: q.so_ngay_xu_ly }) : t('tao.khongGioiHanNgay')}</dd>
            <dt className="text-secondary">{t('quyTrinh.thoiHan')}</dt>
            <dd className="flex flex-wrap items-center gap-2 text-main"><HieuLuc q={q} /></dd>
            {q.mo_ta && <><dt className="text-secondary">{t('quyTrinh.moTa')}</dt><dd className="text-main">{q.mo_ta}</dd></>}
          </dl>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-subtle text-xs font-bold uppercase tracking-wider text-muted">
                <th className="px-3 py-2 text-center">{t('quyTrinh.thuTu')}</th>
                <th className="px-3 py-2 text-center">{t('quyTrinh.capKy')}</th>
                <th className="px-3 py-2 text-center">{t('quyTrinh.nguoiKy')}</th>
              </tr>
            </thead>
            <tbody>
              {q.cap_ky.map((c) => (
                <tr key={c.id} className="border-b border-border-subtle hover:bg-surface-hover align-top">
                  <td className="px-3 py-2.5 font-bold text-main text-center">{c.thu_tu}</td>
                  <td className="px-3 py-2.5 text-main font-medium">{tenCapKemBan(c, dsBan.duLieu)}</td>
                  <td className="px-3 py-2.5">
                    <ul className="space-y-0.5">
                      {c.nguoi_ky.map((n) => (
                        <li key={n.id} className="text-main">
                          {tenNguoiKyCauHinh(n, t)}
                          <span className="ml-1 text-secondary">({t(`vaiTro.${n.vai_tro_ky}`)})</span>
                          {n.chuc_vu_id != null && (
                            <CanBoChucVu chucVuId={n.chuc_vu_id}
                              donViId={donViTimCanBo(n.pham_vi_chuc_vu, c.don_vi_id, q.pham_vi, q.don_vi_ap_dung_id)}
                              theoNguoiTrinh={n.pham_vi_chuc_vu === 'DON_VI_NGUOI_TAO' && q.pham_vi !== 'PHONG_BAN'} />
                          )}
                          {n.nhom_quyen_id != null && (
                            <CanBoNhomQuyen nhomQuyenId={n.nhom_quyen_id}
                              donViId={donViTimCanBo(n.pham_vi_chuc_vu, c.don_vi_id, q.pham_vi, q.don_vi_ap_dung_id)} />
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </HopThoai>
  );
}

export default function QuyTrinhPage() {
  const { t, loi } = useSigningT();
  const { toi } = useToi();
  const ds = useTai(() => signingApi.quyTrinh());
  const dsBan = useDanhSachBan();
  const [tim, setTim] = useState('');
  // Mặc định hiển thị tất cả để khi bấm "Ngừng", quy trình không bị biến mất khỏi danh sách
  const [locTrangThai, setLocTrangThai] = useState('');
  const [locPhamVi, setLocPhamVi] = useState('');
  const tuKhoa = boDau(tim.trim());
  const hienThi = (ds.duLieu ?? []).filter((q) => (!locTrangThai || q.trang_thai === locTrangThai
      || (locTrangThai === 'CON_DUNG' && q.trang_thai !== 'NGUNG'))
    && (!locPhamVi || q.pham_vi === locPhamVi)
    && (!tuKhoa || [q.ma_quy_trinh, q.ten_quy_trinh, q.ten_don_vi_ap_dung ?? ''].some((x) => boDau(x).includes(tuKhoa))));
  const phanTrang = usePhanTrangTaiCho(hienThi, `${tuKhoa}|${locTrangThai}|${locPhamVi}`);
  const [taoMo, setTaoMo] = useState(false);
  const [dangSua, setDangSua] = useState<QuyTrinh | null>(null);
  const [xemId, setXemId] = useState<number | null>(null);
  const [canXoa, setCanXoa] = useState<QuyTrinh | null>(null);
  const [canNgung, setCanNgung] = useState<QuyTrinh | null>(null);
  const [dangThaoTac, setDangThaoTac] = useState(false);
  const [thongBao, setThongBao] = useState('');
  const quanLy = coQuyen(toi, 'manage_signing_process');
  // Mở từ một hồ sơ ("Tạo quy trình mới cho hồ sơ này"): giữ đường quay lại hồ sơ đó
  const [params] = useSearchParams();
  const hoSoId = Number(params.get('ho_so')) || null;

  // Mỗi lần bấm là một thao tác: nhấn đúp "Tạo phiên bản mới" không được sinh hai phiên bản
  const thaoTac = async (q: QuyTrinh, loai: 'kich-hoat' | 'ngung' | 'tiep-tuc' | 'nhan-ban') => {
    if (dangThaoTac) return;
    setDangThaoTac(true);
    setThongBao('');
    try {
      const banMoi = await signingApi.thaoTacQuyTrinh(q.id, loai);
      if (loai === 'nhan-ban' && banMoi) {
        setDangSua(banMoi);
      }
      ds.tai();
    } catch (err) {
      setThongBao(loi(err));
    } finally {
      setDangThaoTac(false);
    }
  };

  const xoa = async (q: QuyTrinh) => {
    setCanXoa(null);
    if (dangThaoTac) return;
    setDangThaoTac(true);
    setThongBao('');
    try {
      await signingApi.xoaQuyTrinh(q.id);
      ds.tai();
    } catch (err) {
      const l = docLoi(err);
      const so = (l.fields?.so_ho_so as number[] | undefined)?.[0];
      setThongBao(l.code === 'quy_trinh_da_duoc_dung' && so ? t('quyTrinh.xoaKhongDuoc', { so }) : loi(err));
      ds.tai();
    } finally {
      setDangThaoTac(false);
    }
  };

  return (
    <div className="space-y-3">
      <BoLocKhung hanhDong={quanLy ? <Button icon="fa-plus" onClick={() => setTaoMo(true)}>{t('quyTrinh.tao')}</Button> : undefined}>
        <div className="flex flex-wrap items-end gap-3">
          <TruongLoc nhan={t('danhSach.timKiem')} icon="fa-magnifying-glass" className="min-w-48 flex-1">
            <input className={LOP_O_NHAP} type="search" value={tim} placeholder={t('quyTrinh.goiYTim')} onChange={(e) => setTim(e.target.value)} />
          </TruongLoc>
          <TruongLoc nhan={t('danhSach.trangThai')} icon="fa-filter" className="w-full sm:w-auto">
            <select className={`${LOP_O_NHAP} w-auto`} value={locTrangThai} onChange={(e) => setLocTrangThai(e.target.value)}>
              <option value="">{t('danhSach.tatCa')}</option>
              <option value="CON_DUNG">{t('quyTrinh.conDung')}</option>
              {['NHAP', 'HOAT_DONG', 'NGUNG'].map((s) => <option key={s} value={s}>{t(`trangThai.${s}`)}</option>)}
            </select>
          </TruongLoc>
          <TruongLoc nhan={t('quyTrinh.phamVi')} icon="fa-diagram-project" className="w-full sm:w-auto">
            <select className={`${LOP_O_NHAP} w-auto`} value={locPhamVi} onChange={(e) => setLocPhamVi(e.target.value)}>
              <option value="">{t('danhSach.tatCa')}</option>
              <option value="CONG_TY">{t('phamVi.CONG_TY')}</option>
              <option value="PHONG_BAN">{t('phamVi.PHONG_BAN')}</option>
            </select>
          </TruongLoc>
        </div>
      </BoLocKhung>
      {hoSoId && (
        <ThongBao loai="thong_tin">
          {t('taoTu.huongDanQuyTrinh', { so: `#${hoSoId}` })}{' '}
          <Link to={`/approvals/${hoSoId}`} className="font-semibold text-primary underline underline-offset-2">{t('taoTu.moHoSoCu')}</Link>
          {' · '}
          <Link to={`/approvals/tao-moi?tu_ho_so=${hoSoId}`} className="font-semibold text-primary underline underline-offset-2">{t('taoTu.taoHoSo')}</Link>
        </ThongBao>
      )}
      {!quanLy && <ThongBao loai="thong_tin">{t('quyTrinh.chiQuanLy')}</ThongBao>}
      {thongBao && <ThongBao>{thongBao}</ThongBao>}
      {ds.dangTai && <DangTai />}
      {ds.loi && <LoiTai thongBao={loi(ds.loi)} onThuLai={ds.tai} />}
      {ds.duLieu && hienThi.length === 0 && (
        <Rong icon="fa-diagram-project">{t(ds.duLieu.length ? 'quyTrinh.khongKhopLoc' : 'quyTrinh.rong')}</Rong>
      )}
      <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
        {phanTrang.hien.map((q) => (
          <Card key={q.id} className="flex flex-col gap-3 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-words text-lg font-bold text-main">{q.ten_quy_trinh}</span>
              <div className="flex items-center gap-1.5">
                <TrangThaiBadge trangThai={q.trang_thai} />
                <Badge variant="info" size="sm">{t(`phamVi.${q.pham_vi}`)}{q.pham_vi === 'PHONG_BAN' ? ` · ${q.ten_don_vi_ap_dung || t('quyTrinh.donViChuaXacDinh')}` : ''}</Badge>
              </div>
            </div>
            <div className="text-xs text-muted">
              {t('quyTrinh.phienBan', { so: q.phien_ban })}
              {q.so_ngay_xu_ly ? ` · ${t('quyTrinh.soNgayNhan')}: ${t('quyTrinh.hienSoNgay', { so: q.so_ngay_xu_ly })}` : ''}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>{t('quyTrinh.thoiHan')}:</span>
              <HieuLuc q={q} />
            </div>
            <ol className="space-y-1 text-sm">
              {q.cap_ky.map((c) => (
                <li key={c.id} className="break-words text-main">
                  {c.cap_ky}. {tenCapKemBan(c, dsBan.duLieu)}:{' '}
                  <span className="text-secondary">
                    {c.nguoi_ky.map((n) => `${tenNguoiKyCauHinh(n, t)} (${t(`vaiTro.${n.vai_tro_ky}`)})`).join(', ')}
                  </span>
                </li>
              ))}
            </ol>
            {/* mt-auto: hàng nút nằm cùng đáy giữa các thẻ cao khác nhau */}
            <div className="mt-auto flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="ghost" icon="fa-eye" onClick={() => setXemId(q.id)}>{t('quyTrinh.xemChiTiet')}</Button>
              {quanLy && q.trang_thai === 'NHAP' && (
                <>
                  <Button size="sm" icon="fa-play" disabled={dangThaoTac} onClick={() => thaoTac(q, 'kich-hoat')}>{t('quyTrinh.kichHoat')}</Button>
                  <Button size="sm" variant="secondary" icon="fa-pen" onClick={() => setDangSua(q)}>{t('quyTrinh.sua')}</Button>
                </>
              )}
              {quanLy && (
                <>
                {q.trang_thai === 'HOAT_DONG' && <Button size="sm" variant="secondary" icon="fa-stop" disabled={dangThaoTac} onClick={() => setCanNgung(q)}>{t('quyTrinh.ngung')}</Button>}
                {q.trang_thai === 'NGUNG' && <Button size="sm" icon="fa-play" disabled={dangThaoTac} onClick={() => thaoTac(q, 'tiep-tuc')}>{t('quyTrinh.tiepTuc')}</Button>}
                <Button size="sm" variant="ghost" icon="fa-copy" disabled={dangThaoTac} onClick={() => thaoTac(q, 'nhan-ban')}>{t('quyTrinh.nhanBan')}</Button>
                <Button size="sm" variant="ghost" icon="fa-trash" disabled={q.so_ho_so > 0}
                  title={q.so_ho_so > 0 ? t('quyTrinh.xoaKhongDuoc', { so: q.so_ho_so }) : undefined}
                  onClick={() => setCanXoa(q)}>{t('quyTrinh.xoa')}</Button>
                </>
              )}
            </div>
            {quanLy && q.so_ho_so > 0 && (
              <p className="text-xs text-muted"><i className="fa-solid fa-lock mr-1" aria-hidden="true" />{t('quyTrinh.xoaKhongDuoc', { so: q.so_ho_so })}</p>
            )}
          </Card>
        ))}
      </div>
      <PhanTrang trang={phanTrang.trang} soMoiTrang={phanTrang.soMoiTrang} tong={phanTrang.tong} onDoi={phanTrang.setTrang}
        khoaTomTat="phanTrang.tomTatQuyTrinh" />
      {taoMo && <FormTao mo={taoMo} onDong={() => setTaoMo(false)} onXong={() => { setTaoMo(false); ds.tai(); }} />}
      {dangSua && (
        <FormTao key={dangSua.id} mo banDau={dangSua} onDong={() => setDangSua(null)} onXong={() => { setDangSua(null); ds.tai(); }} />
      )}
      {xemId !== null && (
        <ChiTietQuyTrinh
          id={xemId}
          quanLy={quanLy}
          onDong={() => setXemId(null)}
          onSua={(q) => {
            setXemId(null);
            setDangSua(q);
          }}
          onNhanBan={(q) => {
            setXemId(null);
            thaoTac(q, 'nhan-ban');
          }}
          onTiepTuc={(q) => {
            setXemId(null);
            thaoTac(q, 'tiep-tuc');
          }}
        />
      )}
      {canNgung && (
        <HopThoai moTieuDe={t('quyTrinh.ngung')} mo onDong={() => setCanNgung(null)}
          chanDuoi={<>
            <Button variant="secondary" onClick={() => setCanNgung(null)}>{t('chung.huyBo')}</Button>
            <Button icon="fa-stop" onClick={() => { const q = canNgung; setCanNgung(null); thaoTac(q, 'ngung'); }}>{t('chung.xacNhan')}</Button>
          </>}>
          <p className="text-sm text-main">{t('quyTrinh.xacNhanNgung', { ten: canNgung.ten_quy_trinh, phienBan: canNgung.phien_ban })}</p>
        </HopThoai>
      )}
      {canXoa && (
        <HopThoai moTieuDe={t('quyTrinh.xoa')} mo onDong={() => setCanXoa(null)}
          chanDuoi={<>
            <Button variant="secondary" onClick={() => setCanXoa(null)}>{t('chung.huyBo')}</Button>
            <Button icon="fa-trash" onClick={() => xoa(canXoa)}>{t('chung.xacNhan')}</Button>
          </>}>
          <p className="text-sm text-main">{t('quyTrinh.xacNhanXoa', { ten: canXoa.ten_quy_trinh, phienBan: canXoa.phien_ban })}</p>
        </HopThoai>
      )}
    </div>
  );
}
