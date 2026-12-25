/** Khung ký của một lượt trình để vẽ lên bản xem trước: đã ký (ảnh chữ ký hoặc tên), đang chờ, gộp khung nhóm đại diện. */
import { dinhDangNgay } from '@lib/signing/dinhDang';
import type { LuotTrinh } from '@lib/signing/types';
import { soKhung, viTriCuaNguoiKy, xepKhungKhongChong } from '@lib/signing/viTri';
import type { KhungHienThi } from './XemPdf';

export function khungCuaLuot(luot: LuotTrinh | null, t: (khoa: string, bien?: Record<string, string | number>) => string, lang: 'vi' | 'en',
  anh: Record<number, string> = {}): KhungHienThi[] {
  const daGopPool = new Set<string>();
  return xepKhungKhongChong((luot?.cap_ky || []).flatMap((c) => c.nguoi_ky.flatMap((n) => {
    const v = viTriCuaNguoiKy(n);
    if (!v) return [];
    const da_ky = n.trang_thai === 'DA_KY' && n.chu_ky;
    if (!da_ky && n.la_nhom_dai_dien && n.cau_hinh_nguoi_ky_id != null) {
      const khoaPool = `${c.id}:${n.cau_hinh_nguoi_ky_id}`;
      if (daGopPool.has(khoaPool)) return [];
      daGopPool.add(khoaPool);
      return [{
        id: String(n.id), ...soKhung(v), nhan: c.ten_cap_ky,
        phu: t(`vaiTro.${n.vai_tro_ky}`), kieu: 'cho',
      } as KhungHienThi];
    }
    return [{
      id: String(n.id), ...soKhung(v), nhan: n.ten_nguoi_ky,
      phu: da_ky ? dinhDangNgay(n.chu_ky.ngay_ky, lang) : t(`vaiTro.${n.vai_tro_ky}`),
      anhUrl: da_ky ? anh[n.chu_ky.id] : undefined, kieu: da_ky ? 'da_ky' : 'cho',
    } as KhungHienThi];
  })));
}
