/**
 * Kiểu dữ liệu API Trình ký (Nhóm 5) — khớp backend `apps/signing` (/api/v1/signing/).
 */

export type TrangThaiHoSo = 'NHAP' | 'CHO_KY' | 'HOAN_THANH' | 'TU_CHOI' | 'HUY';
export type TrangThaiLuot = 'CHO_KY' | 'YEU_CAU_SUA' | 'HOAN_THANH' | 'TU_CHOI' | 'HUY';
export type TrangThaiCap = 'CHUA_MO' | 'DANG_KY' | 'TAM_DUNG' | 'HOAN_THANH';
export type TrangThaiNguoiKy = 'CHO_KY' | 'DA_KY' | 'TU_CHOI' | 'YEU_CAU_SUA';
export type TrangThaiTepHoanTat = 'DANG_XU_LY' | 'LOI' | 'THANH_CONG' | null;
export type VaiTroKy = 'KY_CHINH';
export type PhamViQuyTrinh = 'CONG_TY' | 'PHONG_BAN';
export type KenhOtpPin = 'SMS' | 'EMAIL';

export interface TrangThaiPin {
  da_dat_pin: boolean;
  so_lan_sai_ngay: number;
  so_lan_con_lai: number;
  khoa_den: string | null;
}

export interface PinOtpYeuCau {
  challenge_id: number;
  kenh: KenhOtpPin;
  het_han: string;
  gian_cach_giay: number;
}

export interface NguoiDungHienTai {
  id: number;
  ten: string;
  don_vi_id: number | null;
  quyen: Record<string, boolean>;
  la_quan_tri: boolean;
  la_lanh_dao_don_vi: boolean;
  co_anh_chu_ky?: boolean;
  /** Quyền ký đang bị quản trị viên khóa (null: không bị khóa); không kèm lý do nội bộ. */
  khoa_quyen_ky?: { khoa_den: string | null } | null;
  da_dat_pin?: boolean;
  ky_bang_otp?: boolean;
}

export type ThoiHanKhoaQuyenKy = '1_gio' | '8_gio' | '24_gio' | 'den_khi_bat_lai';

/** Một dòng của tab quản lý khóa ký (quản trị viên). */
export interface QuanTriNguoiDung {
  id: number;
  ten: string;
  ten_dang_nhap: string;
  chuc_vu: string | null;
  don_vi: string | null;
  co_quyen_ky: boolean;
  pin: {
    da_dat: boolean;
    so_lan_sai_ngay: number;
    so_lan_sai_chu_ky: number;
    khoa_den: string | null;
  };
  khoa_quyen_ky: { id: number; khoa_tu: string; khoa_den: string | null; ly_do: string; nguoi_khoa_id: number } | null;
}

export interface ThongTinAnhChuKyCaNhan {
  co_anh: boolean;
  ma_bam?: string;
  dung_luong_bytes?: number;
  url?: string;
  updated_at?: string;
}

/** Khung ký: tỷ lệ % theo trang, gốc góc trên-trái. Số thập phân dạng chuỗi. */
export interface ViTriKy {
  trang_ky: number;
  toa_do_x: string;
  toa_do_y: string;
  chieu_rong_khung: string;
  chieu_cao_khung: string;
}

export interface NguoiKyCauHinh {
  id: number;
  nguoi_ky: number | null;
  ten_nguoi_ky: string | null;
  chuc_vu_id: number | null;
  /** Tên chức vụ theo Danh mục chức vụ (CBNV) khi cấu hình theo chức vụ */
  ten_chuc_vu: string | null;
  nhom_quyen_id?: number | null;
  /** Tên nhóm quyền hệ thống khi cấu hình theo nhóm quyền */
  ten_nhom_quyen?: string | null;
  /** Chức vụ đang giữ của người ký cụ thể */
  chuc_vu_nguoi_ky?: string | null;
  pham_vi_chuc_vu: string | null;
  vai_tro_ky: VaiTroKy;
  thu_tu: number;
}

export interface CapKyQuyTrinh {
  id: number;
  cap_ky: number;
  ten_cap_ky: string;
  thu_tu: number;
  don_vi_id: number | null;
  so_gio_xu_ly: number | null;
  dang_ap_dung?: boolean;
  nguoi_ky: NguoiKyCauHinh[];
}

export interface QuyTrinh {
  id: number;
  ma_quy_trinh: string;
  ten_quy_trinh: string;
  mo_ta: string;
  phien_ban: number;
  trang_thai: 'NHAP' | 'HOAT_DONG' | 'NGUNG';
  pham_vi: PhamViQuyTrinh;
  don_vi_ap_dung_id: number | null;
  ten_don_vi_ap_dung: string | null;
  so_ngay_xu_ly?: number | null;
  /** Số ngày hiệu lực kể từ ngày tạo; null là không thời hạn */
  so_ngay_hieu_luc?: number | null;
  created_at?: string;
  /** Ngày cuối còn hiệu lực (YYYY-MM-DD), máy chủ tính từ số ngày */
  hieu_luc_den?: string | null;
  het_han?: boolean;
  cap_ky: CapKyQuyTrinh[];
  /** Số hồ sơ trình ký (mọi trạng thái) dùng phiên bản này; khác 0 thì không xóa được */
  so_ho_so: number;
}

export interface ChuKyTomTat {
  id: number;
  ngay_ky: string;
  ghi_chu_ky: string;
  ky_tre_han: boolean;
  so_giay_tre: number | null;
  phuong_thuc: 'PIN' | 'OTP';
  co_anh_chu_ky: boolean;
}

export interface NguoiKyLuot {
  id: number;
  nguoi_ky: number;
  ten_nguoi_ky: string;
  ten_chuc_vu: string | null;
  vai_tro_ky: VaiTroKy;
  trang_thai: TrangThaiNguoiKy;
  cau_hinh_nguoi_ky_id?: number | null;
  la_nhom_dai_dien?: boolean;
  /** Backend policy projection for the current user; missing means not eligible. */
  thoi_diem_mo: string | null;
  ngay_ky: string | null;
  ngay_tu_choi: string | null;
  ly_do_tu_choi: string;
  trang_ky: number | null;
  toa_do_x: string | null;
  toa_do_y: string | null;
  chieu_rong_khung: string | null;
  chieu_cao_khung: string | null;
  chu_ky: ChuKyTomTat | null;
  /** Máy chủ chỉ trả true cho người tạo hoặc quản trị viên khi người ký đang chờ ở cấp đang ký. */
  co_the_thay?: boolean;
}

/** Tài khoản có thể thay một người ký (GET /trinh-ky/<id>/thay-nguoi-ky/). */
export interface UngVienThayNguoiKy {
  id: number;
  ten: string;
  chuc_vu: string | null;
  don_vi: string | null;
}

export interface CapLuot {
  id: number;
  cap_ky: number;
  ten_cap_ky: string;
  thu_tu: number;
  trang_thai: TrangThaiCap;
  han_xu_ly: string | null;
  thoi_diem_mo: string | null;
  thoi_diem_hoan_thanh: string | null;
  nguoi_ky: NguoiKyLuot[];
}

export interface YeuCauSuaThread {
  id: number;
  nguoi_yeu_cau: number;
  tieu_de: string;
  ly_do: string;
  trang_thai: 'DANG_MO' | 'DA_GIAI_QUYET';
  created_at: string;
  thoi_diem_giai_quyet: string | null;
}

export interface LuotTrinh {
  id: number;
  so_luot: number;
  luot_truoc: number | null;
  phien_ban_van_ban: string;
  ma_bam_tai_lieu: string;
  trang_thai: TrangThaiLuot;
  ly_do: string;
  thoi_diem_gui: string | null;
  thoi_diem_hoan_thanh: string | null;
  trang_thai_tep_hoan_tat: TrangThaiTepHoanTat;
  loi_tep_hoan_tat: string;
  ma_bam_tep_hoan_tat: string;
  ma_bam_bang_chung: string | null;
  cap_ky: CapLuot[];
  yeu_cau_sua: YeuCauSuaThread[];
  /** Nội dung đã sửa so với lần trình trước; rỗng với lần trình đầu hoặc khi không xem được trao đổi */
  noi_dung_sua?: string;
}

export interface NhatKy {
  id: number;
  hanh_dong: string;
  nguoi_thuc_hien: number;
  ten_nguoi_thuc_hien: string;
  trang_thai_truoc: string;
  trang_thai_sau: string;
  chi_tiet: string;
  luot_trinh: number | null;
  created_at: string;
}

export interface DangCho {
  id: number;
  nguoi_ky: number;
  ten_nguoi_ky: string;
  vai_tro_ky: VaiTroKy;
}

/** Một cấp ký của lượt trình hiện hành (thanh tiến trình trên danh sách). */
export interface CapTienTrinh {
  cap_ky: number;
  ten_cap_ky: string;
  trang_thai: TrangThaiCap;
  nguoi_ky: Array<{
    id: number;
    ten_nguoi_ky: string;
    ten_chuc_vu: string | null;
    trang_thai: TrangThaiNguoiKy;
    thoi_diem_mo: string | null;
    ngay_ky: string | null;
  }>;
}

export interface HoSo {
  id: number;
  /** Văn bản trình ký: văn bản đi đã đăng ký hoặc PDF dự thảo chưa vào sổ; sau duyệt có thể được liên kết. */
  document_type: string | null;
  van_ban_id: number | null;
  so_hieu_van_ban: string;
  trich_yeu_van_ban: string;
  van_ban: { so_hieu?: string; trich_yeu?: string };
  quy_trinh: number;
  ma_quy_trinh: string;
  ten_quy_trinh: string;
  phien_ban_quy_trinh: number;
  so_ngay_xu_ly?: number | null;
  don_vi?: number | null;
  ten_don_vi?: string | null;
  /** Đơn vị phòng ban phối hợp, cùng xem được hồ sơ sau khi gửi (#901) */
  don_vi_phoi_hop?: Array<{ id: number; ten: string }>;
  /** Phiên bản trong chuỗi chuyển đơn vị: 1 là bản gốc, 2 trở đi là bản của đơn vị nhận */
  so_ban_chuyen?: number;
  /** Số hồ sơ hiển thị: số của hồ sơ gốc trong chuỗi chuyển đơn vị */
  so_ho_so?: number;
  /** Lượt chuyển đang hiệu lực; không kèm mã hồ sơ của đơn vị nhận */
  chuyen_don_vi?: { ten_don_vi_nhan: string; ghi_chu: string; created_at: string; da_tiep_nhan: boolean } | null;
  trang_thai: TrangThaiHoSo;
  han_chot: string | null;
  ngay_gui: string | null;
  ngay_hoan_thanh: string | null;
  ly_do_tu_choi: string;
  ly_do_huy: string;
  ghi_chu: string;
  ho_so_goc: number | null;
  phien_ban_van_ban: string;
  ma_bam_tai_lieu: string;
  create_by: number;
  ten_nguoi_tao: string;
  created_at: string;
  dang_cho: DangCho[];
  tien_trinh?: CapTienTrinh[];
  /** Trạng thái lượt trình hiện hành (YEU_CAU_SUA: đang trả lại để sửa) */
  trang_thai_luot: TrangThaiLuot | null;
  qua_han: boolean;
  qua_han_cap?: boolean;
  han_xu_ly_cap?: string | null;
  so_binh_luan?: number;
  /** false: chỉ xem được nội dung văn bản (hồ sơ của đơn vị chuyển đến), không xem được trao đổi nội bộ */
  xem_trao_doi?: boolean;
}

export interface TepBinhLuan {
  id: number;
  ten_tep: string;
  loai_noi_dung: string;
  kich_thuoc: number;
}

export interface BinhLuanHoSo {
  id: number;
  trinh_ky: number;
  nguoi_gui: number;
  ten_nguoi_gui: string;
  chuc_vu_nguoi_gui?: string | null;
  noi_dung: string;
  tep_dinh_kem?: TepBinhLuan[];
  created_at: string;
}

/** Một trang danh sách (phân trang DRF: `page`, `page_size`). */
export interface TrangKetQua<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface TaiLieuThamKhao {
  id: number;
  ten_tep: string;
  loai_noi_dung: string;
  kich_thuoc: number;
  ma_bam: string;
  nguoi_tai_len: number;
  ten_nguoi_tai_len: string;
  created_at: string;
}

export interface HoSoChiTiet extends HoSo {
  /** Các phiên bản trong chuỗi chuyển đơn vị mà người dùng xem được; rỗng khi chỉ có một */
  /** Hồ sơ cũ mà hồ sơ này được tạo từ đó; null khi không có hoặc người dùng không xem được. */
  ho_so_cu?: { id: number; so_ho_so: number; so_ban_chuyen: number } | null;
  chuoi_phien_ban?: Array<{ id: number; so_ho_so?: number; so_ban_chuyen: number; ten_don_vi: string | null; trang_thai: TrangThaiHoSo }>;
  /** Thao tác theo đơn vị phòng ban mà người dùng làm được */
  thao_tac?: { huy?: boolean; chuyen_don_vi?: boolean; thu_hoi_chuyen?: boolean; tiep_nhan?: boolean; tra_lai_chuyen?: boolean };
  luot_trinh: LuotTrinh[];
  lich_su: NhatKy[];
  tai_lieu_tham_khao?: TaiLieuThamKhao[];
}

export interface TinNhan {
  id: number;
  nguoi_viet: number;
  ten_nguoi_viet?: string;
  noi_dung: string;
  created_at: string;
}

export interface TraoDoi {
  thread: YeuCauSuaThread | null;
  tin_nhan: TinNhan[];
}

export interface BangChung {
  luot_trinh: number;
  ma_bam_bang_chung: string;
  thoi_diem_chot: string;
  xac_minh: {
    hop_le: boolean;
    ma_bam_bang_chung_khop: boolean;
    tep_goc_khop: boolean | null;
    tep_hoan_tat_khop: boolean | null;
    chu_ky: Array<{ ten_nguoi_ky: string; hop_le: boolean; anh_chu_ky_khop: boolean | null }>;
  };
}

export interface ChuyenVanBanDiDuThaoInput {
  so_hieu: string;
  trich_yeu: string;
  noi_ban_hanh?: string;
  nguoi_ky?: string;
  chuc_vu?: string;
  ngay_ban_hanh?: string | null;
  ten_loai_van_ban?: string;
  danh_muc_ho_so?: string;
  don_vi_nhan?: string;
  ghi_chu?: string;
}

export interface ThongKeBanTongQuan {
  tong: number;
  nhap: number;
  cho_ky: number;
  qua_han: number;
  /** Lượt hiện hành đang trả lại để sửa: không tính vào chờ ký hay quá hạn. */
  tra_lai: number;
  hoan_thanh: number;
  tu_choi: number;
  huy: number;
  ty_le_hoan_thanh: number;
}

export interface ThongKeTheoThangMuc {
  thang: number;
  tong: number;
  hoan_thanh: number;
  cho_ky: number;
  qua_han: number;
  tra_lai: number;
  tu_choi_huy: number;
}

export interface ThongKeTheoBanMuc extends ThongKeBanTongQuan {
  don_vi_id: number | null;
  ten_don_vi: string;
  ten_khoi: string | null;
}

export interface ThoiGianKyMuc {
  da_ky: number;
  dang_cho: number;
  tre_han: number;
  /** Giờ làm việc trung bình từ lúc mở cấp tới lúc ký xong; null khi chưa có cấp nào ký xong */
  gio_trung_binh: number | null;
  ty_le_tre: number;
}

export interface ThoiGianKyCap extends ThoiGianKyMuc {
  ma_quy_trinh: string;
  ten_quy_trinh: string;
  thu_tu: number;
  ten_cap_ky: string;
}

export interface ThongKeBanKetQua {
  nam_chon: number;
  thang_chon: number | null;
  don_vi_chon: number | null;
  cac_nam: number[];
  tong_quan: ThongKeBanTongQuan;
  theo_thang: ThongKeTheoThangMuc[];
  theo_ban: ThongKeTheoBanMuc[];
  thoi_gian_ky?: ThoiGianKyMuc & { theo_cap: ThoiGianKyCap[] };
}

export interface VanBanDi {
  id: number;
  so_hieu: string;
  trich_yeu: string;
  attachments?: VanBanDiTepDinhKem[];
}

export interface VanBanDiTepDinhKem {
  id: number;
  name: string;
  file: string | null;
  file_size: number;
  is_deleted: boolean;
}

/** Bộ lọc trạng thái của danh sách hồ sơ (server: tham số `nhanh`): đang chờ ký, quá hạn, đã ký xong, trả lại để sửa. */
export type LocNhanh = 'cho_ky' | 'qua_han' | 'hoan_thanh' | 'tra_lai';

/** Số hồ sơ theo từng thẻ lọc nhanh của hộp (`GET /trinh-ky/thong-ke/`). */
export type ThongKeHoSo = Record<LocNhanh | 'tat_ca', number>;

/** Bộ lọc danh sách hồ sơ (server kiểm tham số; ngày dạng YYYY-MM-DD). */
export interface BoLocHoSo {
  nhanh?: LocNhanh | '';
  trang_thai?: string;
  quy_trinh?: string;
  don_vi_ap_dung?: string;
  q?: string;
  tu_ngay?: string;
  den_ngay?: string;
}

/** Đơn vị áp dụng trong các hồ sơ hiện có của hộp đang xem (`GET /trinh-ky/don-vi-ap-dung/`). */
export interface DonViApDungHoSo {
  id: number;
  ten: string;
  ten_khoi: string;
}

export type LoaiTepTaiLieu = 'DU_THAO' | 'LUOT' | 'HOAN_TAT';

/** Một tệp trên trang tài liệu (`GET /tai-lieu/`). */
export interface TepTaiLieu {
  trinh_ky: number;
  so_ho_so?: number;
  so_ban_chuyen?: number;
  trang_thai_ho_so: TrangThaiHoSo;
  ten_quy_trinh: string;
  van_ban: { so_hieu?: string; trich_yeu?: string };
  loai: LoaiTepTaiLieu;
  luot: number | null;
  so_luot: number | null;
  phien_ban: string | null;
  ma_bam: string;
  thoi_diem: string;
  ten_tep: string;
}

export interface BoLocTaiLieu {
  q?: string;
  loai?: LoaiTepTaiLieu | '';
  tu_ngay?: string;
  den_ngay?: string;
}

/** Đơn vị chọn được làm đơn vị áp dụng quy trình PHONG_BAN (Đơn vị của Nhóm 7). */
export interface DonViLuaChon {
  id: number;
  ten: string;
  ten_khoi?: string;
}

/** Chức vụ trong Danh mục chức vụ của phân hệ CBNV (`GET /api/positions/?all=true`). */
export interface ChucVu {
  id: number;
  name: string;
  display_order: number;
}

/** Nhóm quyền trong hệ thống (`GET /api/v1/signing/nhom-quyen/`). */
export interface NhomQuyen {
  id: number;
  name: string;
  ten?: string;
  ma_nhom_quyen?: string | null;
}

/** Cán bộ đang giữ một chức vụ (`GET /can-bo-theo-chuc-vu/`), để hiện tên người khớp người ký theo chức vụ. */
export interface CanBoChucVu {
  id: number;
  ten: string;
  username?: string;
  chuc_vu_id?: number | null;
  chuc_vu: string | null;
  don_vi_id: number | null;
  don_vi: string | null;
}

/** Cán bộ trong danh bạ của phân hệ CBNV (`GET /api/accounts/staffs/`). */
export interface CanBo {
  id: number;
  username: string;
  ho_ten: string;
  don_vi_id: number | null;
  don_vi_ten: string;
  chuc_vu_id: number | null;
  chuc_vu_ten: string;
}

/** Lỗi nghiệp vụ chuẩn của backend: {code, detail, fields}. */
export interface LoiNghiepVu {
  code?: string;
  detail?: string;
  fields?: Record<string, unknown>;
}
