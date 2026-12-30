/** Đổi dữ liệu hồ sơ hoặc quy trình thành đầu vào của thanh tiến trình ký. */
import { trangThaiNguoiKy } from './dinhDang';
import type { CapTienTrinh, QuyTrinh, TrangThaiLuot } from './types';

export type TrangThaiChang = 'xong' | 'dang' | 'cho' | 'tu_choi' | 'tra_sua' | 'huy';

export interface CapThanh {
  khoa: string;
  cap_ky: number;
  ten_cap_ky: string;
  /** Không có ở bản xem trước quy trình (chưa phát sinh lượt trình) */
  trang_thai?: TrangThaiChang;
  nguoi: Array<{ khoa: string; ten: string; phu?: string | null; trang_thai?: string }>;
}

type HamDich = (khoa: string, tham?: Record<string, string | number>) => string;

export function trangThaiChang(cap: CapTienTrinh, luot: TrangThaiLuot | null): TrangThaiChang {
  if (cap.trang_thai === 'HOAN_THANH') return 'xong';
  if (cap.nguoi_ky.some((n) => n.trang_thai === 'TU_CHOI')) return 'tu_choi';
  if (cap.nguoi_ky.some((n) => n.trang_thai === 'YEU_CAU_SUA')) return 'tra_sua';
  if (luot === 'TU_CHOI' || luot === 'HUY') return 'huy';
  if (cap.trang_thai === 'TAM_DUNG') return 'tra_sua';
  return cap.trang_thai === 'DANG_KY' ? 'dang' : 'cho';
}

/** Cột "Đang chờ": tên người đầu tiên, các người còn lại gộp thành "+N". */
export function tomTatNguoiCho(ten: string[]): string {
  if (ten.length <= 1) return ten[0] ?? '';
  return `${ten[0]} +${ten.length - 1}`;
}

export function capTuHoSo(tienTrinh: CapTienTrinh[], luot: TrangThaiLuot | null, t: HamDich): CapThanh[] {
  // Số cấp có thể trùng giữa các cấp (chỉ thứ tự là duy nhất), nên khóa theo vị trí đã sắp xếp
  return tienTrinh.map((c, i) => ({
    khoa: `${i}-${c.cap_ky}`,
    cap_ky: c.cap_ky,
    ten_cap_ky: c.ten_cap_ky,
    trang_thai: trangThaiChang(c, luot),
    nguoi: c.nguoi_ky.map((n) => ({
      khoa: String(n.id),
      ten: n.ten_nguoi_ky,
      phu: n.ten_chuc_vu,
      trang_thai: t(`trangThai.${trangThaiNguoiKy(luot ?? 'CHO_KY', n.trang_thai, Boolean(n.thoi_diem_mo))}`),
    })),
  }));
}

/** Quy trình chưa gửi: người ký cụ thể hiện tên và chức vụ; người ký theo chức vụ hiện chức vụ và phạm vi. */
export function capTuQuyTrinh(quyTrinh: QuyTrinh, t: HamDich): CapThanh[] {
  return quyTrinh.cap_ky
    .filter((c) => c.dang_ap_dung !== false)
    .sort((a, b) => a.thu_tu - b.thu_tu)
    .map((c) => ({
      khoa: String(c.id),
      cap_ky: c.cap_ky,
      ten_cap_ky: c.ten_cap_ky,
      nguoi: c.nguoi_ky.map((n) => (n.nguoi_ky
        ? { khoa: String(n.id), ten: n.ten_nguoi_ky ?? '', phu: n.chuc_vu_nguoi_ky }
        : n.ten_nhom_quyen
          ? {
            khoa: String(n.id),
            ten: t('quyTrinh.theoNhomQuyen', { ten: n.ten_nhom_quyen }),
            phu: n.pham_vi_chuc_vu ? t(`phamViChucVu.${n.pham_vi_chuc_vu}`) : null,
          }
          : {
            khoa: String(n.id),
            ten: n.ten_chuc_vu ? t('quyTrinh.theoChucVu', { ten: n.ten_chuc_vu }) : t('tao.theoChucVu'),
            phu: n.pham_vi_chuc_vu ? t(`phamViChucVu.${n.pham_vi_chuc_vu}`) : null,
          })),
    }));
}
