/**
 * Client API Trình ký (Nhóm 5) trên nền `apiClient` dùng chung (JWT, tự làm mới token).
 * Thao tác chuyển trạng thái gửi header `Idempotency-Key`: cùng một lần bấm (kể cả khi thử lại do mạng)
 * dùng cùng khóa, nên server không xử lý trùng.
 */
import apiClient, { ApiError } from '@lib/apiClient';
import { resolveDocumentApiUrl } from '@lib/routes';
import type {
  BangChung, BinhLuanHoSo, BoLocHoSo, BoLocTaiLieu, CanBo, CanBoChucVu, ChucVu, ChuyenVanBanDiDuThaoInput, DonViApDungHoSo, DonViLuaChon, KenhOtpPin, NhomQuyen, TaiLieuThamKhao, TepTaiLieu, ThongKeBanKetQua, ThongKeHoSo, UngVienThayNguoiKy, HoSo, HoSoChiTiet, LoiNghiepVu, NguoiDungHienTai, PinOtpYeuCau, QuanTriNguoiDung, QuyTrinh, ThoiHanKhoaQuyenKy, ThongTinAnhChuKyCaNhan,
  TinNhan, TrangKetQua, TrangThaiPin, TraoDoi, VanBanDi, VanBanDiTepDinhKem, ViTriKy,
} from './types';

export const SIGNING_BASE = '/api/v1/signing';

type TrangThaiOtpKy = { bat: boolean; can_xac_nhan_sdt: boolean };

/** Số hồ sơ (hoặc thông báo) mỗi trang danh sách (server mặc định 10, tối đa 100). */
export const SO_HO_SO_MOI_TRANG = 10;

/** `crypto.randomUUID` chỉ có ở ngữ cảnh an toàn; `getRandomValues` có ở mọi ngữ cảnh (khóa này không phải bí mật). */
export function taoKhoaChongTrung(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function tieuDe(khoa?: string): RequestInit {
  return khoa ? { headers: { 'Idempotency-Key': khoa } } : {};
}

function postForm<T>(duong_dan: string, form: FormData, khoa?: string): Promise<T> {
  return apiClient<T>(`${SIGNING_BASE}${duong_dan}`, { method: 'POST', body: form, ...tieuDe(khoa) });
}

/** Lỗi nghiệp vụ (code, detail, fields) từ ApiError; lỗi khác trả code rỗng. */
export function docLoi(err: unknown): LoiNghiepVu & { status: number } {
  if (err instanceof ApiError) {
    const data = err.data as LoiNghiepVu;
    return { status: err.status, code: data.code, detail: data.detail || err.message, fields: data.fields };
  }
  return { status: 0, detail: err instanceof Error ? err.message : String(err) };
}

/**
 * HTTP 429: thời điểm được thử lại (`fields.thu_lai_sau` ISO) do máy chủ trả; null khi không phải 429
 * hoặc máy chủ không nêu thời điểm.
 */
export function thoiDiemThuLai(err: unknown): Date | null {
  const l = docLoi(err);
  if (l.status !== 429) return null;
  const gia_tri = (l.fields as Record<string, unknown[]> | undefined)?.thu_lai_sau?.[0];
  const thoi_diem = typeof gia_tri === 'string' ? new Date(gia_tri) : null;
  return thoi_diem && !Number.isNaN(thoi_diem.getTime()) ? thoi_diem : null;
}

/** Số giây còn phải chờ theo phản hồi 429 (làm tròn lên, tối thiểu 0); 0 khi không có thông tin. */
export function giayChoThuLai(err: unknown, bay_gio: number = Date.now()): number {
  const thoi_diem = thoiDiemThuLai(err);
  return thoi_diem ? Math.max(0, Math.ceil((thoi_diem.getTime() - bay_gio) / 1000)) : 0;
}

async function layBlobMotLan(duong_dan: string): Promise<Response> {
  const token = localStorage.getItem('tlbm_access_token') || localStorage.getItem('tlbm_token');
  return fetch(`${import.meta.env.VITE_API_URL || ''}${SIGNING_BASE}${duong_dan}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

/** Tải tệp có xác thực (PDF, ảnh chữ ký). Hết hạn token thì làm mới qua apiClient rồi thử lại một lần. */
export async function layBlob(duong_dan: string): Promise<Blob> {
  let res = await layBlobMotLan(duong_dan);
  if (res.status === 401) {
    await apiClient.get(`${SIGNING_BASE}/toi/`);
    res = await layBlobMotLan(duong_dan);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data);
  }
  return res.blob();
}

export const signingApi = {
  toi: () => apiClient.get<NguoiDungHienTai>(`${SIGNING_BASE}/toi/`),

  // ── Hồ sơ ────────────────────────────────────────────────────────────────
  danhSach: (hop: 'can_toi_ky' | 'toi_gui' | 'tat_ca', loc: BoLocHoSo = {}, trang = 1) => {
    const tham_so = new URLSearchParams({ hop, page: String(trang), page_size: String(SO_HO_SO_MOI_TRANG) });
    Object.entries(loc).forEach(([k, v]) => v && tham_so.set(k, v));
    return apiClient.get<TrangKetQua<HoSo>>(`${SIGNING_BASE}/trinh-ky/?${tham_so}`);
  },
  /** Số hồ sơ theo thẻ lọc nhanh; cùng từ khóa, quy trình, đơn vị áp dụng và khoảng ngày với danh sách. */
  thongKe: (hop: 'can_toi_ky' | 'toi_gui' | 'tat_ca', loc: BoLocHoSo = {}) => {
    const tham_so = new URLSearchParams({ hop });
    Object.entries(loc).forEach(([k, v]) => k !== 'nhanh' && v && tham_so.set(k, v));
    return apiClient.get<ThongKeHoSo>(`${SIGNING_BASE}/trinh-ky/thong-ke/?${tham_so}`);
  },
  donViApDungTheoHop: (hop: 'can_toi_ky' | 'toi_gui' | 'tat_ca') =>
    apiClient.get<DonViApDungHoSo[]>(`${SIGNING_BASE}/trinh-ky/don-vi-ap-dung/?${new URLSearchParams({ hop })}`),
  chiTiet: (id: number) => apiClient.get<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/`),
  taoNhap: (form: FormData) => postForm<HoSoChiTiet>('/trinh-ky/', form),
  /** Chi tiết văn bản đi và danh sách tệp để chọn PDF từ đúng bản ghi. */
  chiTietVanBanDi: (id: number) => apiClient.get<VanBanDi & { attachments: VanBanDiTepDinhKem[] }>(resolveDocumentApiUrl(id, 'DI')),
  /** Sau khi hoàn tất duyệt nội bộ, liên kết hồ sơ với văn bản đi đã đăng ký. */
  lienKetVanBanDi: (id: number, van_ban_id: number) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/lien-ket-van-ban-di/`, { van_ban_id }),
  /** Tạo bản ghi Văn bản đi dự thảo (`hien_thi=False`) từ hồ sơ đã ký xong kèm PDF hoàn tất. */
  chuyenVanBanDiDuThao: (id: number, body: ChuyenVanBanDiDuThaoInput) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/chuyen-van-ban-di-du-thao/`, body),
  /** Chuyển hồ sơ đã ký xong sang đơn vị phòng ban khác; đơn vị nhận tiếp nhận thì sinh phiên bản kế tiếp (#901). */
  chuyenDonVi: (id: number, body: { don_vi_nhan: number; ghi_chu: string }) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/chuyen-don-vi/`, body),
  thuHoiChuyenDonVi: (id: number) =>
    apiClient.delete<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/chuyen-don-vi/`),
  /** Đơn vị nhận trả hồ sơ về đơn vị chuyển; không trả dữ liệu vì hết quyền xem. */
  traLaiChuyenDonVi: (id: number, ly_do: string) =>
    apiClient.post<void>(`${SIGNING_BASE}/trinh-ky/${id}/tra-lai-chuyen/`, { ly_do }),
  /** Trả hồ sơ nháp mới của đơn vị nhận. */
  tiepNhanChuyenDonVi: (id: number, quy_trinh: number) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/tiep-nhan/`, { quy_trinh }),
  /** Sửa hồ sơ nháp: hạn chót, ghi chú, số hiệu/trích yếu nhập tay, thay tệp (multipart). */
  suaNhap: (id: number, form: FormData) =>
    apiClient<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/`, { method: 'PATCH', body: form }),
  gui: (id: number, khoa: string, chon_nguoi_ky: Record<string, number>, vi_tri_ky: Record<string, ViTriKy>, noi_dung_sua = '') =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/gui/`, { chon_nguoi_ky, vi_tri_ky, noi_dung_sua }, tieuDe(khoa)),
  huy: (id: number, khoa: string, ly_do: string) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/huy/`, { ly_do }, tieuDe(khoa)),
  /** Tài khoản có thể thay người ký `nguoiKyId`: đã lọc theo quyền ký, khóa quyền ký, cấp và thứ bậc chức vụ. */
  ungVienThayNguoiKy: (id: number, nguoiKyId: number, q: string) =>
    apiClient.get<UngVienThayNguoiKy[]>(
      `${SIGNING_BASE}/trinh-ky/${id}/thay-nguoi-ky/?nguoi_ky_id=${nguoiKyId}&q=${encodeURIComponent(q)}`),
  /** Người tạo hoặc quản trị viên thay người ký đang chờ có quyền ký bị khóa; bắt buộc lý do. */
  thayNguoiKy: (id: number, body: { nguoi_ky_id: number; nguoi_ky_moi_id: number; ly_do: string }) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/thay-nguoi-ky/`, body),
  trinhLai: (id: number, khoa: string) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/trinh-lai/`, {}, tieuDe(khoa)),

  // ── Hành động người ký ───────────────────────────────────────────────────
  yeuCauOtpKy: (id: number, hash_tai_lieu: string) =>
    apiClient.post<{ challenge_id: string }>(`${SIGNING_BASE}/trinh-ky/${id}/ky/otp/`, { hash_tai_lieu }),
  ky: (id: number, khoa: string, body: { hash_tai_lieu: string; ghi_chu_ky: string } &
    ({ pin: string } | { otp: { challenge_id: string; ma: string } })) => {
    return apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/ky/`, body, tieuDe(khoa));
  },
  tuChoi: (id: number, khoa: string, ly_do_tu_choi: string) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/tu-choi/`, { ly_do_tu_choi }, tieuDe(khoa)),
  thuHoi: (id: number, khoa: string) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/thu-hoi/`, {}, tieuDe(khoa)),
  yeuCauSua: (id: number, khoa: string, tieu_de: string, ly_do: string) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/yeu-cau-sua/`, { tieu_de, ly_do }, tieuDe(khoa)),

  // ── Trả lại để sửa & Chat hồ sơ ─────────────────────────────────────────
  traoDoi: (id: number) => apiClient.get<TraoDoi>(`${SIGNING_BASE}/trinh-ky/${id}/trao-doi/`),
  guiTinNhan: (id: number, noi_dung: string) =>
    apiClient.post<TinNhan>(`${SIGNING_BASE}/trinh-ky/${id}/trao-doi/`, { noi_dung }),
  binhLuan: (id: number) => apiClient.get<BinhLuanHoSo[]>(`${SIGNING_BASE}/trinh-ky/${id}/binh-luan/`),
  guiBinhLuan: (id: number, noi_dung: string, dsTep: File[] = []) => {
    const form = new FormData();
    form.append('noi_dung', noi_dung);
    dsTep.forEach((f) => form.append('tep', f));
    return postForm<BinhLuanHoSo>(`/trinh-ky/${id}/binh-luan/`, form);
  },
  tepBinhLuan: (id: number, tepId: number) => layBlob(`/trinh-ky/${id}/binh-luan/tep/${tepId}/`),
  giaiQuyet: (id: number, khoa: string, tep: File, noi_dung_sua: string, vi_tri_ky?: Record<string, ViTriKy>) => {
    const form = new FormData();
    form.append('tep', tep);
    form.append('noi_dung_sua', noi_dung_sua);
    if (vi_tri_ky && Object.keys(vi_tri_ky).length) form.append('vi_tri_ky', JSON.stringify(vi_tri_ky));
    return postForm<HoSoChiTiet>(`/trinh-ky/${id}/giai-quyet/`, form, khoa);
  },

  // ── Kết quả ──────────────────────────────────────────────────────────────
  bangChung: (id: number) => apiClient.get<BangChung>(`${SIGNING_BASE}/trinh-ky/${id}/bang-chung/`),
  taoLaiTepHoanTat: (id: number) =>
    apiClient.post<HoSoChiTiet>(`${SIGNING_BASE}/trinh-ky/${id}/tao-lai-tep-hoan-tat/`, {}),
  tepGoc: (id: number) => layBlob(`/trinh-ky/${id}/tep/`),
  tepCuaLuot: (id: number, luot: number) => layBlob(`/trinh-ky/${id}/tep/?luot=${luot}`),
  tepDaKy: (id: number) => layBlob(`/trinh-ky/${id}/tep-da-ky/`),
  tepHoanTat: (id: number) => layBlob(`/trinh-ky/${id}/tep-hoan-tat/`),
  anhChuKy: (id: number, chuKyId: number) => layBlob(`/trinh-ky/${id}/anh-chu-ky/${chuKyId}/`),
  taiThamKhao: (hoSoId: number, tepId: number) => layBlob(`/trinh-ky/${hoSoId}/tham-khao/${tepId}/`),
  themThamKhao: (hoSoId: number, dsTep: File[]) => {
    const form = new FormData();
    dsTep.forEach((f) => form.append('tai_lieu_tham_khao', f));
    return postForm<TaiLieuThamKhao[]>(`/trinh-ky/${hoSoId}/tham-khao/`, form);
  },
  xoaThamKhao: (hoSoId: number, tepId: number) =>
    apiClient.delete<unknown>(`${SIGNING_BASE}/trinh-ky/${hoSoId}/tham-khao/${tepId}/`),

  // ── Quy trình ────────────────────────────────────────────────────────────
  quyTrinh: (trang_thai?: string) =>
    apiClient.get<QuyTrinh[]>(`${SIGNING_BASE}/quy-trinh/${trang_thai ? `?trang_thai=${trang_thai}` : ''}`),
  taoQuyTrinh: (body: unknown) => apiClient.post<QuyTrinh>(`${SIGNING_BASE}/quy-trinh/`, body),
  chiTietQuyTrinh: (id: number) => apiClient.get<QuyTrinh>(`${SIGNING_BASE}/quy-trinh/${id}/`),
  suaQuyTrinh: (id: number, body: unknown) => apiClient.put<QuyTrinh>(`${SIGNING_BASE}/quy-trinh/${id}/`, body),
  xoaQuyTrinh: (id: number) => apiClient.delete<unknown>(`${SIGNING_BASE}/quy-trinh/${id}/`),
  thaoTacQuyTrinh: (id: number, thao_tac: 'kich-hoat' | 'ngung' | 'tiep-tuc' | 'nhan-ban') =>
    apiClient.post<QuyTrinh>(`${SIGNING_BASE}/quy-trinh/${id}/${thao_tac}/`, {}),
  // Dữ liệu cán bộ, chức vụ lấy từ API của phân hệ CBNV (Nhóm 7), không giữ danh sách riêng trong Trình ký
  /**
   * Danh bạ cán bộ đang hoạt động (họ tên, chức vụ, đơn vị) để chọn người ký khi cấu hình quy trình.
   * Lỗi quyền (403, thiếu `view_list_cbnv`) không được che bằng các nguồn dự phòng dưới đây: những nguồn đó có
   * phạm vi khác (không phải toàn bộ CBNV), tự chuyển sang khi thiếu quyền sẽ hiện một danh sách ngắn hơn mà
   * người dùng tưởng là toàn bộ cán bộ nhân viên. Lỗi 403 được báo thật để người dùng biết cần cấp quyền.
   */
  /** Id tài khoản đang hoạt động có quyền ký (`sign_trinhky`); cần quyền quản lý quy trình. */
  nguoiKyCoQuyen: () => apiClient.get<{ ids: number[] }>('/api/v1/signing/nguoi-ky-co-quyen/').then((r) => r.ids),

  danhBaCanBo: () =>
    apiClient
      .get<CanBo[] | { results?: CanBo[] }>('/api/accounts/employees/?all=true')
      .then((res) => {
        const list = Array.isArray(res) ? res : (res && Array.isArray((res as { results?: CanBo[] }).results) ? (res as { results: CanBo[] }).results : []);
        if (list.length > 0) return list;
        return apiClient.get<CanBo[] | { results?: CanBo[] }>('/api/accounts/staffs/').then((s) =>
          Array.isArray(s) ? s : (s && Array.isArray((s as { results?: CanBo[] }).results) ? (s as { results: CanBo[] }).results : [])
        );
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) throw err;
        return apiClient
          .get<CanBo[] | { results?: CanBo[] }>('/api/accounts/staffs/')
          .then((res) => {
            if (Array.isArray(res)) return res;
            if (res && Array.isArray((res as { results?: CanBo[] }).results)) {
              return (res as { results: CanBo[] }).results;
            }
            return [];
          });
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) throw err;
        return apiClient
          .get<
            Array<{
              id: number;
              ten?: string;
              ho_ten?: string;
              ten_dang_nhap?: string;
              username?: string;
              chuc_vu?: string;
              chuc_vu_ten?: string;
              chuc_vu_id?: number | null;
              don_vi?: string;
              don_vi_ten?: string;
              don_vi_id?: number | null;
            }>
          >(`${SIGNING_BASE}/nguoi-dung/`)
          .then((ds) =>
            (Array.isArray(ds) ? ds : []).map((u) => ({
              id: u.id,
              username: u.username || u.ten_dang_nhap || '',
              ho_ten: u.ho_ten || u.ten || '',
              don_vi_id: u.don_vi_id ?? null,
              don_vi_ten: u.don_vi_ten || u.don_vi || '',
              chuc_vu_id: u.chuc_vu_id ?? null,
              chuc_vu_ten: u.chuc_vu_ten || u.chuc_vu || '',
            }))
          );
      }),
  /** Danh mục chức vụ (thứ tự hiển thị của CBNV) để chọn người ký theo chức vụ. */
  chucVu: () =>
    apiClient.get<ChucVu[]>('/api/positions/?all=true').catch(() =>
      apiClient.get<Array<{ id: number; name?: string; ten?: string; display_order?: number; stt?: number }>>(
        `${SIGNING_BASE}/chuc-vu/`
      ).then((ds) =>
        ds.map((c) => ({ id: c.id, name: c.name || c.ten || '', display_order: c.display_order || c.stt || 0 }))
      )
    ),
  /** Danh sách nhóm quyền hệ thống để chọn người ký theo nhóm quyền. */
  nhomQuyen: () => apiClient.get<NhomQuyen[]>(`${SIGNING_BASE}/nhom-quyen/`),
  /** Cán bộ đang làm việc giữ chức vụ (trong đơn vị nếu có): tên người khớp người ký cấu hình theo chức vụ. */
  canBoTheoChucVu: (chuc_vu: number, don_vi?: number | null) => {
    const tham_so = new URLSearchParams({ chuc_vu: String(chuc_vu) });
    if (don_vi) tham_so.set('don_vi', String(don_vi));
    return apiClient.get<{ count: number; results: CanBoChucVu[] }>(`${SIGNING_BASE}/can-bo-theo-chuc-vu/?${tham_so}`);
  },
  /** Cán bộ đang làm việc thuộc nhóm quyền (trong đơn vị nếu có). */
  canBoTheoNhomQuyen: (nhom_quyen: number, don_vi?: number | null) => {
    const tham_so = new URLSearchParams({ nhom_quyen: String(nhom_quyen) });
    if (don_vi) tham_so.set('don_vi', String(don_vi));
    return apiClient.get<{ count: number; results: CanBoChucVu[] }>(`${SIGNING_BASE}/can-bo-theo-nhom-quyen/?${tham_so}`);
  },
  donVi: () => apiClient.get<DonViLuaChon[]>(`${SIGNING_BASE}/don-vi/`),
  danhSachBan: () => apiClient.get<DonViLuaChon[]>(`${SIGNING_BASE}/ban/`),
  thongKeBan: (loc: { nam?: string; thang?: string; don_vi?: string } = {}) => {
    const tham_so = new URLSearchParams();
    Object.entries(loc).forEach(([k, v]) => v && tham_so.set(k, v));
    const chuoi = tham_so.toString();
    return apiClient.get<ThongKeBanKetQua>(`${SIGNING_BASE}/thong-ke-ban/${chuoi ? `?${chuoi}` : ''}`);
  },
  taiLieu: (loc: BoLocTaiLieu = {}, trang = 1) => {
    const tham_so = new URLSearchParams({ page: String(trang), page_size: String(SO_HO_SO_MOI_TRANG) });
    Object.entries(loc).forEach(([k, v]) => v && tham_so.set(k, v));
    return apiClient.get<TrangKetQua<TepTaiLieu>>(`${SIGNING_BASE}/tai-lieu/?${tham_so}`);
  },
  timVanBanDi: (q: string) => apiClient.get<VanBanDi[]>(`${SIGNING_BASE}/van-ban-di/?q=${encodeURIComponent(q)}`),

  // ── PIN ký ────────────────────────────────────────────────────────────────
  pinTrangThai: () => apiClient.get<TrangThaiPin>(`${SIGNING_BASE}/pin/`),
  pinOtpYeuCau: (pin_moi: string, pin_xac_nhan: string, kenh: KenhOtpPin = 'SMS') => {
    return apiClient.post<PinOtpYeuCau>(`${SIGNING_BASE}/pin/yeu-cau/`, { pin_moi, pin_xac_nhan, kenh });
  },
  pinOtpXacNhan: (challenge_id: number, ma: string) => {
    return apiClient.post<{ da_dat_pin: boolean }>(`${SIGNING_BASE}/pin/xac-nhan/`, { challenge_id, ma });
  },
  pinOtpHuy: (challenge_id: number) =>
    apiClient.post<{ da_huy: boolean }>(`${SIGNING_BASE}/pin/huy/`, { challenge_id }),

  // ── Ảnh chữ ký cá nhân (Issue #424) ──────────────────────────────────────
  /** Tệp ảnh chữ ký cá nhân (có Bearer); 404 khi chưa có ảnh hoặc tệp không còn. */
  tepAnhChuKyCaNhan: () => layBlob('/anh-chu-ky-ca-nhan/tep/'),
  anhChuKyCaNhan: () => apiClient.get<ThongTinAnhChuKyCaNhan>(`${SIGNING_BASE}/anh-chu-ky-ca-nhan/`),
  taiLenAnhChuKy: (tep: Blob | File | string) => {
    if (typeof tep === 'string') {
      return apiClient.post<ThongTinAnhChuKyCaNhan>(`${SIGNING_BASE}/anh-chu-ky-ca-nhan/`, {
        du_lieu_base64: tep,
      });
    }
    const form = new FormData();
    form.append('tep', tep, 'signature.png');
    return postForm<ThongTinAnhChuKyCaNhan>('/anh-chu-ky-ca-nhan/', form);
  },
  xoaAnhChuKy: () => apiClient.delete<void>(`${SIGNING_BASE}/anh-chu-ky-ca-nhan/`),

  // ── Quản trị PIN và quyền ký của tài khoản khác (quản trị viên) ───────────
  cauHinhOtpKy: (id: number) =>
    apiClient.get<TrangThaiOtpKy>(`${SIGNING_BASE}/quan-tri/nguoi-dung/${id}/otp-ky/`),
  datCauHinhOtpKy: (id: number, bat: boolean) =>
    apiClient.patch<TrangThaiOtpKy>(`${SIGNING_BASE}/quan-tri/nguoi-dung/${id}/otp-ky/`, { bat }),
  quanTriNguoiDung: (q = '') =>
    apiClient.get<QuanTriNguoiDung[]>(`${SIGNING_BASE}/quan-tri/nguoi-dung/?${new URLSearchParams({ q })}`),
  quanTriKhoaQuyenKy: (id: number, thoi_han: ThoiHanKhoaQuyenKy, ly_do: string) =>
    apiClient.post<QuanTriNguoiDung>(`${SIGNING_BASE}/quan-tri/nguoi-dung/${id}/khoa-quyen-ky/`, { thoi_han, ly_do }),
  quanTriBatLaiQuyenKy: (id: number, ly_do: string) =>
    apiClient.post<QuanTriNguoiDung>(`${SIGNING_BASE}/quan-tri/nguoi-dung/${id}/bat-lai-quyen-ky/`, { ly_do }),
};
