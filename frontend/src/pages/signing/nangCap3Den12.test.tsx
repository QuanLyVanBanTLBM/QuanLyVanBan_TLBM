/**
 * Kiểm thử giao diện cho các hạng mục nâng cấp Mục 3 → Mục 12 của phân hệ Trình ký.
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChuyenVanBanDiDialog from '@components/signing/ChuyenVanBanDiDialog';
import HoSoChatPanel from '@components/signing/HoSoChatPanel';
import SuaNhapDialog from '@components/signing/SuaNhapDialog';
import TaiLieuPanel from '@components/signing/TaiLieuPanel';
import { signingApi } from '@lib/signing/api';
import { SigningContext } from '@lib/signing/hooks';
import type { HoSoChiTiet, NguoiDungHienTai, QuyTrinh } from '@lib/signing/types';
import ChiTietPage from './ChiTietPage';
import DanhSachPage from './DanhSachPage';
import QuyTrinhPage from './QuyTrinhPage';
import ThongKeBanPage from './ThongKeBanPage';
import { chonMuc } from '../../test/chonMuc';

vi.mock('@components/signing/XemPdf', () => ({
  default: () => <div data-testid="xem-pdf-mock" />,
}));

vi.mock('@lib/signing/api', async () => {
  const actual = await vi.importActual<typeof import('@lib/signing/api')>('@lib/signing/api');
  return {
    ...actual,
    signingApi: {
      toi: vi.fn(),
      chiTiet: vi.fn(),
      suaNhap: vi.fn(),
      timVanBanDi: vi.fn(),
      danhSach: vi.fn(),
      thongKe: vi.fn(),
      donViApDungTheoHop: vi.fn(),
      quyTrinh: vi.fn(),
      taoQuyTrinh: vi.fn(),
      suaQuyTrinh: vi.fn(),
      thaoTacQuyTrinh: vi.fn(),
      chiTietQuyTrinh: vi.fn(),
      xoaQuyTrinh: vi.fn(),
      donVi: vi.fn(),
      danhSachBan: vi.fn(),
      chucVu: vi.fn(),
      nhomQuyen: vi.fn(),
      danhBaCanBo: vi.fn(),
      nguoiKyCoQuyen: vi.fn(),
      canBoTheoChucVu: vi.fn(),
      canBoTheoNhomQuyen: vi.fn(),
      binhLuan: vi.fn(),
      tepBinhLuan: vi.fn(),
      guiBinhLuan: vi.fn(),
      taiThamKhao: vi.fn(),
      themThamKhao: vi.fn(),
      xoaThamKhao: vi.fn(),
      chuyenVanBanDiDuThao: vi.fn(),
      thongKeBan: vi.fn(),
      tepGoc: vi.fn(),
      tepCuaLuot: vi.fn(),
      tepDaKy: vi.fn(),
      tepHoanTat: vi.fn(),
      anhChuKy: vi.fn(),
      bangChung: vi.fn(),
    },
  };
});

const api = vi.mocked(signingApi);

const QUAN_TRI: NguoiDungHienTai = {
  id: 1,
  ten: 'Quản trị viên',
  don_vi_id: 1,
  la_quan_tri: true,
  la_lanh_dao_don_vi: false,
  co_anh_chu_ky: true,
  da_dat_pin: true,
  quyen: {
    view_trinhky: true,
    add_trinhky: true,
    send_trinhky: true,
    sign_trinhky: true,
    manage_signing_process: true,
    add_vanbandi: true,
  },
};

const boc = (ui: React.ReactNode, toi: NguoiDungHienTai = QUAN_TRI) =>
  render(
    <MemoryRouter>
      <SigningContext.Provider value={{ toi, taiLaiToi: () => undefined }}>{ui}</SigningContext.Provider>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('tlbm_lang', 'vi');
  api.quyTrinh.mockResolvedValue([]);
  api.donVi.mockResolvedValue([]);
  api.donViApDungTheoHop.mockResolvedValue([]);
  api.danhSachBan.mockResolvedValue([
    { id: 1, ten: 'Ban CNTT', ten_khoi: 'Khối Kỹ thuật' },
    { id: 2, ten: 'Ban Nhân sự', ten_khoi: 'Khối Văn phòng' },
  ]);
  api.chucVu.mockResolvedValue([
    { id: 5, name: 'Trưởng phòng', display_order: 1 },
    { id: 9, name: 'Chuyên viên', display_order: 2 },
  ]);
  api.nhomQuyen.mockResolvedValue([{ id: 11, ten: 'Ban Giám đốc', name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' }]);
  api.danhBaCanBo.mockResolvedValue([
    { id: 31, username: 'tp1', ho_ten: 'Lê Văn Minh', don_vi_id: 1, don_vi_ten: 'Ban CNTT', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
    { id: 32, username: 'tp2', ho_ten: 'Hoàng Đức Nam', don_vi_id: 2, don_vi_ten: 'Ban Nhân sự', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
    { id: 33, username: 'cv1', ho_ten: 'Phạm Thu Hà', don_vi_id: 1, don_vi_ten: 'Ban CNTT', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên' },
  ]);
  api.nguoiKyCoQuyen.mockResolvedValue([31, 32, 33]);
  api.canBoTheoChucVu.mockResolvedValue({ count: 0, results: [] });
  api.canBoTheoNhomQuyen.mockResolvedValue({
    count: 2,
    results: [
      { id: 31, ten: 'Lê Văn Minh', username: 'tp1', chuc_vu_id: 5, chuc_vu: 'Trưởng phòng', don_vi_id: 1, don_vi: 'Ban CNTT' },
      { id: 32, ten: 'Hoàng Đức Nam', username: 'tp2', chuc_vu_id: 5, chuc_vu: 'Trưởng phòng', don_vi_id: 2, don_vi: 'Ban Nhân sự' },
    ],
  });
  api.thongKe.mockResolvedValue({ tat_ca: 1, cho_ky: 1, qua_han: 0, hoan_thanh: 0, tra_lai: 0 });
});

describe('Mục 3 & Mục 5 & Mục 7 trên QuyTrinhPage', () => {
  it('lọc người theo chức vụ đã chọn, có nút Chọn tất cả, hoặc lưu không chọn người cụ thể kèm số ngày xử lý', async () => {
    api.taoQuyTrinh.mockResolvedValue({} as QuyTrinh);
    boc(<QuyTrinhPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));

    fireEvent.change(screen.getByLabelText(/Mã tra cứu/), { target: { value: 'QT-M3' } });
    fireEvent.change(screen.getByLabelText(/Tên quy trình/), { target: { value: 'Quy trình nhóm quyền' } });
    fireEvent.change(screen.getByLabelText(/Hạn xử lý \(ngày làm việc\)/), { target: { value: '5' } });

    const chonChucVu = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    await chonMuc(chonChucVu, 'Trưởng phòng');

    // Không chọn người cụ thể vẫn cho phép lưu (mọi người thuộc chức vụ đều được ký)
    expect(screen.getByText(/mọi người thuộc chức vụ “Trưởng phòng” đều được ký/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu' })).toBeEnabled();

    // Danh sách người ký cụ thể chỉ hiện đúng 2 người giữ chức vụ Trưởng phòng (ẩn Chuyên viên Phạm Thu Hà)
    const oTim = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(oTim);
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hoàng Đức Nam/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Phạm Thu Hà/ })).not.toBeInTheDocument();

    // Nút Chọn tất cả (2)
    fireEvent.click(screen.getByRole('button', { name: 'Chọn tất cả (2)' }));
    expect(screen.getByText(/Đã chọn tất cả người thuộc “Trưởng phòng”.*một người ký là đủ/)).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Người ký đã chọn' })).not.toBeInTheDocument();

    // Chuyển sang Theo nhóm quyền và lưu không chọn người cụ thể
    fireEvent.click(screen.getByRole('button', { name: 'Theo nhóm quyền' }));
    const chonNhom = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    await chonMuc(chonNhom, '11');
    expect(await screen.findByText(/mọi người thuộc nhóm quyền “Ban Giám đốc” đều được ký/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(api.taoQuyTrinh).toHaveBeenCalledTimes(1));
    expect(api.taoQuyTrinh.mock.calls[0][0]).toMatchObject({
      ma_quy_trinh: 'QT-M3',
      so_ngay_xu_ly: 5,
      cap_ky: [
        expect.objectContaining({
          ten_cap_ky: 'Ban Giám đốc',
          nguoi_ky: [expect.objectContaining({ nhom_quyen_id: 11 })],
        }),
      ],
    });
  });

  it('Chọn tất cả theo chức vụ trong một Ban lưu theo chức vụ và Ban, không lưu từng người', async () => {
    api.taoQuyTrinh.mockResolvedValue({} as QuyTrinh);
    api.danhSachBan.mockResolvedValue([{ id: 1, ten: 'Ban CNTT' }, { id: 2, ten: 'Ban Nhân sự' }]);
    api.canBoTheoChucVu.mockImplementation(async (_cv: number, dv?: number | null) => {
      const ds = [
        { id: 31, ten: 'Lê Văn Minh', username: 'tp1', chuc_vu_id: 5, chuc_vu: 'Trưởng phòng', don_vi_id: 1, don_vi: 'Ban CNTT' },
        { id: 32, ten: 'Hoàng Đức Nam', username: 'tp2', chuc_vu_id: 5, chuc_vu: 'Trưởng phòng', don_vi_id: 2, don_vi: 'Ban Nhân sự' },
      ].filter((u) => !dv || u.don_vi_id === dv);
      return { count: ds.length, results: ds };
    });
    boc(<QuyTrinhPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    fireEvent.change(screen.getByLabelText(/Mã tra cứu/), { target: { value: 'QT-BAN' } });
    fireEvent.change(screen.getByLabelText(/Tên quy trình/), { target: { value: 'Quy trình theo Ban' } });
    const chonChucVu = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    // Chưa chọn chức vụ thì không có nút Chọn tất cả (tránh chọn cả danh bạ)
    expect(screen.queryByRole('button', { name: /^Chọn tất cả/ })).not.toBeInTheDocument();
    await chonMuc(chonChucVu, 'Trưởng phòng');

    // Chọn hai người cụ thể: nhắc rằng từng người đều phải ký
    const oTim = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(oTim);
    fireEvent.click(await screen.findByRole('button', { name: /Lê Văn Minh/ }));
    fireEvent.focus(oTim);
    fireEvent.click(await screen.findByRole('button', { name: /Hoàng Đức Nam/ }));
    expect(screen.getByText(/Từng người được chọn đều phải ký/)).toBeInTheDocument();

    await chonMuc(await screen.findByRole('combobox', { name: 'Đơn vị phòng ban của cấp ký 1' }), '2');
    fireEvent.click(await screen.findByRole('button', { name: 'Chọn tất cả (1)' }));
    expect(screen.getByText(/Đã chọn tất cả người thuộc “Trưởng phòng · Ban Nhân sự”/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(api.taoQuyTrinh).toHaveBeenCalledTimes(1));
    expect(api.taoQuyTrinh.mock.calls[0][0]).toMatchObject({
      cap_ky: [expect.objectContaining({
        don_vi_id: 2,
        nguoi_ky: [{ chuc_vu_id: 5, pham_vi_chuc_vu: 'DON_VI_CO_DINH', thu_tu: 1, vai_tro_ky: 'KY_CHINH' }],
      })],
    });
  });

  it('quy trình đã Ngừng vẫn hiển thị trên danh sách và có nút Tiếp tục để kích hoạt lại', async () => {
    const qtNgung: QuyTrinh = {
      id: 15,
      ma_quy_trinh: 'QT-NGUNG',
      ten_quy_trinh: 'Quy trình tạm ngừng',
      mo_ta: '',
      phien_ban: 1,
      trang_thai: 'NGUNG',
      pham_vi: 'CONG_TY',
      don_vi_ap_dung_id: null,
      ten_don_vi_ap_dung: null,
      so_ngay_xu_ly: 3,
      cap_ky: [],
      so_ho_so: 1,
    };
    api.quyTrinh.mockResolvedValue([qtNgung]);
    api.thaoTacQuyTrinh.mockResolvedValue({ ...qtNgung, trang_thai: 'HOAT_DONG' });

    boc(<QuyTrinhPage />);
    expect(await screen.findByText('Quy trình tạm ngừng')).toBeInTheDocument();
    const nutTiepTuc = screen.getByRole('button', { name: 'Tiếp tục' });
    fireEvent.click(nutTiepTuc);
    await waitFor(() => expect(api.thaoTacQuyTrinh).toHaveBeenCalledWith(15, 'tiep-tuc'));
  });
});

describe('Mục 9, Mục 10, Mục 11, Mục 12', () => {
  const hoSoMau: HoSoChiTiet = {
    id: 50,
    document_type: null,
    van_ban_id: null,
    so_hieu_van_ban: 'HS-2026-000050',
    trich_yeu_van_ban: 'Tờ trình nâng cấp hệ thống',
    van_ban: { so_hieu: 'HS-2026-000050', trich_yeu: 'Tờ trình nâng cấp hệ thống' },
    quy_trinh: 1,
    ma_quy_trinh: 'QT1',
    ten_quy_trinh: 'Duyệt nội bộ',
    phien_ban_quy_trinh: 1,
    don_vi: 1,
    ten_don_vi: 'Ban CNTT',
    trang_thai: 'HOAN_THANH',
    han_chot: null,
    ngay_gui: '2026-12-01T08:00:00Z',
    ngay_hoan_thanh: '2026-12-02T09:00:00Z',
    ly_do_tu_choi: '',
    ly_do_huy: '',
    ghi_chu: 'Trình gấp',
    ho_so_goc: null,
    phien_ban_van_ban: '1',
    ma_bam_tai_lieu: 'a'.repeat(64),
    create_by: 1,
    ten_nguoi_tao: 'Quản trị viên',
    created_at: '2026-12-01T07:00:00Z',
    dang_cho: [],
    trang_thai_luot: 'HOAN_THANH',
    qua_han: false,
    so_binh_luan: 1,
    luot_trinh: [
      {
        id: 100,
        so_luot: 1,
        luot_truoc: null,
        phien_ban_van_ban: '1',
        ma_bam_tai_lieu: 'a'.repeat(64),
        trang_thai: 'HOAN_THANH',
        ly_do: '',
        thoi_diem_gui: '2026-12-01T08:00:00Z',
        thoi_diem_hoan_thanh: '2026-12-02T09:00:00Z',
        trang_thai_tep_hoan_tat: 'THANH_CONG',
        loi_tep_hoan_tat: '',
        ma_bam_tep_hoan_tat: 'b'.repeat(64),
        ma_bam_bang_chung: 'c'.repeat(64),
        yeu_cau_sua: [],
        cap_ky: [
          {
            id: 200,
            cap_ky: 1,
            ten_cap_ky: 'Giám đốc',
            thu_tu: 1,
            trang_thai: 'HOAN_THANH',
            han_xu_ly: null,
            thoi_diem_mo: '2026-12-01T08:00:00Z',
            thoi_diem_hoan_thanh: '2026-12-02T09:00:00Z',
            nguoi_ky: [
              {
                id: 300,
                nguoi_ky: 9,
                ten_nguoi_ky: 'Nguyễn Văn Giám Đốc',
                ten_chuc_vu: 'Tổng Giám đốc',
                vai_tro_ky: 'KY_CHINH',
                trang_thai: 'DA_KY',
                thoi_diem_mo: '2026-12-01T08:00:00Z',
                ngay_ky: '2026-12-02T09:00:00Z',
                ngay_tu_choi: null,
                ly_do_tu_choi: '',
                trang_ky: 1,
                toa_do_x: '60',
                toa_do_y: '75',
                chieu_rong_khung: '25',
                chieu_cao_khung: '12',
                chu_ky: {
                  id: 400,
                  ngay_ky: '2026-12-02T09:00:00Z',
                  ghi_chu_ky: '',
                  ky_tre_han: false,
                  so_giay_tre: null,
                  phuong_thuc: 'PIN',
                  co_anh_chu_ky: true,
                },
              },
            ],
          },
        ],
      },
    ],
    lich_su: [],
    tai_lieu_tham_khao: [
      {
        id: 77,
        ten_tep: 'phu-luc-bao-gia.xlsx',
        loai_noi_dung: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        kich_thuoc: 24576,
        ma_bam: 'd'.repeat(64),
        nguoi_tai_len: 1,
        ten_nguoi_tai_len: 'Quản trị viên',
        created_at: '2026-12-01T07:05:00Z',
      },
    ],
  };

  it('người chỉ xem nội dung văn bản không thấy trao đổi ở chi tiết và danh sách', async () => {
    const chiXem: HoSoChiTiet = { ...hoSoMau, xem_trao_doi: false };
    api.chiTiet.mockResolvedValue(chiXem);
    for (const taiTep of [api.tepGoc, api.tepCuaLuot, api.tepDaKy, api.tepHoanTat, api.anhChuKy]) {
      taiTep.mockResolvedValue(new Blob(['x']));
    }
    api.timVanBanDi.mockResolvedValue([]);
    api.danhSach.mockResolvedValue({ count: 1, next: null, previous: null, results: [chiXem] });
    api.thongKe.mockResolvedValue({ tat_ca: 1, cho_ky: 0, qua_han: 0, hoan_thanh: 1, tra_lai: 0 });
    const { unmount } = render(
      <MemoryRouter initialEntries={['/approvals/50']}>
        <SigningContext.Provider value={{ toi: QUAN_TRI, taiLaiToi: () => undefined }}>
          <Routes><Route path="/approvals/:id" element={<ChiTietPage />} /></Routes>
        </SigningContext.Provider>
      </MemoryRouter>,
    );
    expect(await screen.findByText('Trình gấp')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nội dung ý kiến')).not.toBeInTheDocument();
    expect(api.binhLuan).not.toHaveBeenCalled();
    unmount();

    boc(<DanhSachPage hop="tat_ca" />);
    expect((await screen.findAllByText(/Hồ sơ #50/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Trao đổi/ })).not.toBeInTheDocument();
  });

  it('chat hồ sơ mở được từ cả trang chi tiết và danh sách với cùng một nội dung API', async () => {
    const tinBanDau = [
      {
        id: 1,
        trinh_ky: 50,
        nguoi_gui: 9,
        ten_nguoi_gui: 'Nguyễn Văn Giám Đốc',
        chuc_vu_nguoi_gui: 'Tổng Giám đốc',
        noi_dung: 'Đề nghị rà soát phụ lục 2',
        created_at: '2026-12-01T08:30:00Z',
      },
    ];
    api.binhLuan.mockResolvedValue(tinBanDau);
    api.guiBinhLuan.mockResolvedValue({
      id: 2,
      trinh_ky: 50,
      nguoi_gui: 1,
      ten_nguoi_gui: 'Quản trị viên',
      chuc_vu_nguoi_gui: null,
      noi_dung: 'Đã cập nhật đầy đủ',
      created_at: '2026-12-01T08:35:00Z',
    });

    // 1. Tại Chi tiết hồ sơ (HoSoChatPanel)
    const { unmount } = boc(<HoSoChatPanel hoSoId={50} />);
    expect(await screen.findByText('Đề nghị rà soát phụ lục 2')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Nhập ý kiến trao đổi/), {
      target: { value: 'Đã cập nhật đầy đủ' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Gửi ý kiến/ }));
    await waitFor(() => expect(api.guiBinhLuan).toHaveBeenCalledWith(50, 'Đã cập nhật đầy đủ', []));
    expect(await screen.findByText('Đã cập nhật đầy đủ')).toBeInTheDocument();
    unmount();

    // 2. Mở từ Danh sách hồ sơ — gọi cùng endpoint binhLuan(50)
    api.danhSach.mockResolvedValue({ count: 1, next: null, previous: null, results: [hoSoMau] });
    boc(<DanhSachPage hop="tat_ca" />);
    const nutChat = (await screen.findAllByRole('button', { name: /Trao đổi \(1\)/ }))[0];
    fireEvent.click(nutChat);
    const hopChat = await screen.findByRole('dialog', { name: /Trao đổi hồ sơ #50/ });
    expect(within(hopChat).getByText('Đề nghị rà soát phụ lục 2')).toBeInTheDocument();
    expect(api.binhLuan).toHaveBeenLastCalledWith(50);
  });

  it('trao đổi gửi được chỉ kèm tệp, bỏ tệp đã chọn, chặn quá số tệp và tải tệp của tin nhắn', async () => {
    api.binhLuan.mockResolvedValue([{
      id: 1, trinh_ky: 50, nguoi_gui: 9, ten_nguoi_gui: 'Người gửi', noi_dung: '', created_at: '2026-12-01T08:30:00Z',
      tep_dinh_kem: [{ id: 7, ten_tep: 'du-toan.xlsx', loai_noi_dung: '', kich_thuoc: 2048 }],
    }]);
    api.guiBinhLuan.mockResolvedValue({
      id: 2, trinh_ky: 50, nguoi_gui: 1, ten_nguoi_gui: 'Người gửi', noi_dung: '', created_at: '2026-12-01T08:35:00Z',
      tep_dinh_kem: [{ id: 8, ten_tep: 'a.pdf', loai_noi_dung: '', kich_thuoc: 1 }],
    });
    api.tepBinhLuan.mockResolvedValue(new Blob(['x']));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    boc(<HoSoChatPanel hoSoId={50} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tải tệp du-toan.xlsx' }));
    await waitFor(() => expect(api.tepBinhLuan).toHaveBeenCalledWith(50, 7));

    const nutGui = screen.getByRole('button', { name: /Gửi ý kiến/ });
    const oTep = screen.getByLabelText('Đính kèm tệp');
    const tep = (ten: string) => new File(['x'], ten);
    expect(nutGui).toBeDisabled();
    fireEvent.change(oTep, { target: { files: ['1', '2', '3', '4', '5', '6'].map(tep) } });
    expect(screen.getByText(/đính kèm tối đa 5 tệp/)).toBeInTheDocument();
    expect(nutGui).toBeDisabled();

    const a = tep('a.pdf');
    fireEvent.change(oTep, { target: { files: [a, tep('b.pdf')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ tệp b.pdf' }));
    fireEvent.click(nutGui);
    await waitFor(() => expect(api.guiBinhLuan).toHaveBeenCalledWith(50, '', [a]));
    expect(await screen.findByRole('button', { name: 'Tải tệp a.pdf' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bỏ tệp a.pdf' })).not.toBeInTheDocument();
    click.mockRestore();
  });

  it('hiển thị và tải xuống tài liệu tham khảo đính kèm trên hồ sơ', async () => {
    api.taiThamKhao.mockResolvedValue(new Blob(['xlsx']));
    URL.createObjectURL = vi.fn(() => 'blob:tk');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    boc(<TaiLieuPanel hoSo={hoSoMau} />);
    expect(screen.getByText('phu-luc-bao-gia.xlsx')).toBeInTheDocument();
    const dsNutTai = screen.getAllByRole('button', { name: 'Tải xuống' });
    fireEvent.click(dsNutTai[dsNutTai.length - 1]);
    await waitFor(() => expect(api.taiThamKhao).toHaveBeenCalledWith(50, 77));
    click.mockRestore();
  });

  it('hộp chuyển sang văn bản đi dự thảo tự điền sẵn thông tin người ký, Ban, trích yếu và gửi API', async () => {
    const onXong = vi.fn();
    api.chuyenVanBanDiDuThao.mockResolvedValue({ ...hoSoMau, document_type: 'vanbandi', van_ban_id: 88 });

    boc(<ChuyenVanBanDiDialog hoSo={hoSoMau} onDong={() => undefined} onXong={onXong} />);
    expect(screen.getByLabelText('Trích yếu nội dung')).toHaveValue('Tờ trình nâng cấp hệ thống');
    expect(screen.getByLabelText('Người ký')).toHaveValue('Nguyễn Văn Giám Đốc');
    expect(screen.getByLabelText('Chức vụ người ký')).toHaveValue('Tổng Giám đốc');

    fireEvent.change(screen.getByLabelText('Số, ký hiệu dự thảo'), { target: { value: '12/DT-CNTT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo văn bản đi dự thảo' }));

    await waitFor(() => expect(api.chuyenVanBanDiDuThao).toHaveBeenCalledTimes(1));
    expect(api.chuyenVanBanDiDuThao.mock.calls[0]).toEqual([
      50,
      expect.objectContaining({
        so_hieu: '12/DT-CNTT',
        trich_yeu: 'Tờ trình nâng cấp hệ thống',
        noi_ban_hanh: 'Ban CNTT',
        nguoi_ky: 'Nguyễn Văn Giám Đốc',
        chuc_vu: 'Tổng Giám đốc',
      }),
    ]);
    expect(onXong).toHaveBeenCalled();
  });

  it('trang thống kê theo Ban, tháng, năm hiển thị chỉ số tổng hợp, biểu đồ 12 tháng và lọc theo tháng/Ban', async () => {
    api.thongKeBan.mockResolvedValue({
      nam_chon: 2026,
      thang_chon: null,
      don_vi_chon: null,
      cac_nam: [2026, 2025],
      tong_quan: {
        tong: 12,
        nhap: 1,
        cho_ky: 1,
        qua_han: 1,
        tra_lai: 2,
        hoan_thanh: 6,
        tu_choi: 1,
        huy: 0,
        ty_le_hoan_thanh: 50,
      },
      theo_thang: Array.from({ length: 12 }, (_, i) => ({
        thang: i + 1,
        tong: i === 11 ? 5 : 0,
        hoan_thanh: i === 11 ? 3 : 0,
        cho_ky: i === 11 ? 2 : 0,
        qua_han: 0,
        tra_lai: 0,
        tu_choi_huy: 0,
      })),
      theo_ban: [
        {
          don_vi_id: 1,
          ten_don_vi: 'Ban CNTT',
          ten_khoi: 'Khối Hỗ trợ',
          tong: 8,
          nhap: 1,
          cho_ky: 2,
          qua_han: 0,
          tra_lai: 0,
          hoan_thanh: 5,
          tu_choi: 0,
          huy: 0,
          ty_le_hoan_thanh: 62.5,
        },
        {
          don_vi_id: 2,
          ten_don_vi: 'Ban Pháp chế',
          ten_khoi: null,
          tong: 0,
          nhap: 0,
          cho_ky: 0,
          qua_han: 0,
          tra_lai: 0,
          hoan_thanh: 0,
          tu_choi: 0,
          huy: 0,
          ty_le_hoan_thanh: 0,
        },
      ],
      thoi_gian_ky: { da_ky: 4, dang_cho: 1, tre_han: 1, gio_trung_binh: 6.5, ty_le_tre: 25, theo_cap: [
        { ma_quy_trinh: 'QT', ten_quy_trinh: 'Duyệt tờ trình', thu_tu: 2, ten_cap_ky: 'Giám đốc', da_ky: 4, dang_cho: 0,
          tre_han: 1, gio_trung_binh: 6.5, ty_le_tre: 25 },
        { ma_quy_trinh: 'QT', ten_quy_trinh: 'Duyệt tờ trình', thu_tu: 1, ten_cap_ky: 'Trưởng phòng', da_ky: 0, dang_cho: 1,
          tre_han: 0, gio_trung_binh: null, ty_le_tre: 0 }] },
    });

    boc(<ThongKeBanPage />);
    expect(await screen.findByText('Trung bình 6,5 giờ làm việc mỗi cấp, trễ hạn 25%.')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Cấp 2: Giám đốc.*6,5 giờ 4 0 1 25%/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Cấp 1: Trưởng phòng.*Chưa ký xong lần nào/ })).toBeInTheDocument();
    expect(await screen.findByText('62.5%')).toBeInTheDocument();
    expect(screen.getAllByText('Ban CNTT').length).toBeGreaterThan(0);

    expect(screen.getByText('(Khối Hỗ trợ)')).toBeInTheDocument();
    expect(screen.getByText('Gồm 1 nháp')).toBeInTheDocument();
    expect(screen.getByText('+ 2 trả lại để sửa')).toBeInTheDocument();

    // Cột tháng có hồ sơ dùng lớp màu có thật: màu khai báo bằng biến CSS không nhận độ mờ dạng `/75`
    const cot = screen.getByTitle('Tháng 12: 5').querySelector('[style]');
    expect(cot).toHaveClass('bg-primary');
    expect(cot).toHaveStyle({ height: '100%' });

    // Ban chưa có hồ sơ ẩn mặc định, bấm nút mới hiện
    expect(screen.queryByRole('cell', { name: 'Ban Pháp chế' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hiện thêm 1 đơn vị phòng ban chưa có hồ sơ/ }));
    expect(screen.getByRole('cell', { name: 'Ban Pháp chế' })).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Tháng 12: 5'));
    await waitFor(() =>
      expect(api.thongKeBan).toHaveBeenLastCalledWith(expect.objectContaining({ thang: '12' })),
    );

    // Tải lỗi sau khi đổi bộ lọc: không giữ số liệu của bộ lọc trước
    api.thongKeBan.mockRejectedValue(new Error('mất kết nối'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Năm' }), { target: { value: '2025' } });
    await waitFor(() => expect(screen.queryByText('62.5%')).not.toBeInTheDocument());
  });

  it('Bug 3 (FE): ChiTietPage hiện nút chuyển VB đi dự thảo cả khi tệp hoàn tất đang xử lý và liên kết mở đúng ?detail=<id>', async () => {
    const hoSoDangSinhTep: HoSoChiTiet = {
      ...hoSoMau,
      luot_trinh: [
        {
          ...hoSoMau.luot_trinh[0],
          trang_thai_tep_hoan_tat: 'DANG_XU_LY',
        },
      ],
    };
    api.chiTiet.mockResolvedValue(hoSoDangSinhTep);
    api.tepGoc.mockResolvedValue(new Blob([new Uint8Array(8)]));
    api.tepCuaLuot.mockResolvedValue(new Blob([new Uint8Array(8)]));
    api.anhChuKy.mockResolvedValue(new Blob(['img']));
    api.binhLuan.mockResolvedValue([]);
    api.timVanBanDi.mockResolvedValue([]);
    api.chuyenVanBanDiDuThao.mockResolvedValue({
      ...hoSoMau,
      document_type: 'vanbandi',
      van_ban_id: 88,
    });

    render(
      <MemoryRouter initialEntries={['/signing/50']}>
        <SigningContext.Provider value={{ toi: QUAN_TRI, taiLaiToi: () => undefined }}>
          <Routes>
            <Route path="/signing/:id" element={<ChiTietPage />} />
          </Routes>
        </SigningContext.Provider>
      </MemoryRouter>,
    );

    const nutChuyen = await screen.findByRole('button', { name: 'Chuyển sang văn bản đi' });
    expect(nutChuyen).toBeInTheDocument();

    fireEvent.click(nutChuyen);
    fireEvent.change(await screen.findByLabelText('Số, ký hiệu dự thảo'), { target: { value: '88/DT-CNTT' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo văn bản đi dự thảo' }));

    const lienKet = await screen.findByRole('link', { name: /Mở Văn bản đi để ban hành/ });
    expect(lienKet).toHaveAttribute('href', '/documents/outgoing?detail=88');
  });

  it('sang từ hộp xem nhanh thì mở sẵn hộp chuyển sang văn bản đi; đóng rồi không tự mở lại', async () => {
    api.chiTiet.mockResolvedValue(hoSoMau);
    api.tepGoc.mockResolvedValue(new Blob([new Uint8Array(8)]));
    api.anhChuKy.mockResolvedValue(new Blob(['img']));
    api.binhLuan.mockResolvedValue([]);
    api.timVanBanDi.mockResolvedValue([]);
    const boTrang = createMemoryRouter([{ path: '/approvals/:id', element: <ChiTietPage /> }], {
      initialEntries: [{ pathname: '/approvals/50', state: { hop: 'toi_gui', moChuyenVanBanDi: true } }],
    });
    render(
      <SigningContext.Provider value={{ toi: QUAN_TRI, taiLaiToi: () => undefined }}>
        <RouterProvider router={boTrang} />
      </SigningContext.Provider>,
    );

    const hop = await screen.findByRole('dialog', { name: 'Chuyển sang văn bản đi' });
    fireEvent.click(within(hop).getByRole('button', { name: 'Hủy bỏ' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(boTrang.state.location.state).toEqual({ hop: 'toi_gui' });
    expect(screen.getByRole('button', { name: 'Chuyển sang văn bản đi' })).toBeInTheDocument();
  });

  it.each([
    ['người có quyền thêm, hồ sơ ký xong chưa gắn văn bản', QUAN_TRI, {}, true],
    ['người không có quyền thêm văn bản đi', { ...QUAN_TRI, la_quan_tri: false, quyen: {} }, {}, false],
    ['hồ sơ đã gắn văn bản đi', QUAN_TRI, { van_ban_id: 88 }, false],
    ['hồ sơ chưa ký xong', QUAN_TRI, { trang_thai: 'CHO_KY' }, false],
  ])('nút thêm văn bản đi dẫn sang form thêm mới: %s', async (_ten, toi, doi, hien) => {
    api.chiTiet.mockResolvedValue({ ...hoSoMau, ...doi } as HoSoChiTiet);
    api.tepGoc.mockResolvedValue(new Blob([new Uint8Array(8)]));
    api.anhChuKy.mockResolvedValue(new Blob(['img']));
    api.binhLuan.mockResolvedValue([]);
    api.timVanBanDi.mockResolvedValue([]);
    const boTrang = createMemoryRouter([
      { path: '/approvals/:id', element: <ChiTietPage /> },
      { path: '/documents/outgoing', element: <div /> },
    ], { initialEntries: ['/approvals/50'] });
    render(
      <SigningContext.Provider value={{ toi, taiLaiToi: () => undefined }}>
        <RouterProvider router={boTrang} />
      </SigningContext.Provider>,
    );

    await screen.findByRole('heading', { name: /#50/ });
    const nut = screen.queryByRole('button', { name: 'Thêm văn bản đi' });
    if (!hien) {
      expect(nut).not.toBeInTheDocument();
      return;
    }
    fireEvent.click(nut!);
    await waitFor(() => expect(boTrang.state.location.pathname).toBe('/documents/outgoing'));
    expect(boTrang.state.location.search).toBe('?action=create');
  });

  it('Bug 6 (FE): mở sửa quy trình nháp theo chức vụ tự khôi phục chuc_vu_cap_id và lọc đúng cán bộ cùng chức vụ', async () => {
    const qtNhap: QuyTrinh = {
      id: 21,
      ma_quy_trinh: 'QT-SUA-CV',
      ten_quy_trinh: 'Quy trình sửa chức vụ',
      mo_ta: '',
      phien_ban: 1,
      trang_thai: 'NHAP',
      pham_vi: 'CONG_TY',
      don_vi_ap_dung_id: null,
      ten_don_vi_ap_dung: null,
      so_ngay_xu_ly: 4,
      so_ho_so: 0,
      cap_ky: [
        {
          id: 501,
          cap_ky: 1,
          ten_cap_ky: 'Trưởng phòng',
          thu_tu: 1,
          don_vi_id: null,
          so_gio_xu_ly: null,
          nguoi_ky: [
            {
              id: 601,
              vai_tro_ky: 'KY_CHINH',
              nguoi_ky: 31,
              ten_nguoi_ky: 'Lê Văn Minh',
              chuc_vu_id: null,
              ten_chuc_vu: null,
              nhom_quyen_id: null,
              ten_nhom_quyen: null,
              pham_vi_chuc_vu: 'TOAN_CO_QUAN',
              thu_tu: 1,
            },
          ],
        },
      ],
    };
    api.quyTrinh.mockResolvedValue([qtNhap]);

    boc(<QuyTrinhPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa quy trình' }));

    const oTim = await screen.findByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(oTim);
    // Chỉ hiển thị Trưởng phòng còn lại (Hoàng Đức Nam), không hiện Chuyên viên (Phạm Thu Hà)
    expect(await screen.findByRole('button', { name: /Hoàng Đức Nam/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Phạm Thu Hà/ })).not.toBeInTheDocument();
  });

  it('Sửa cấp đang chọn đích danh trong một Ban rồi bấm Chọn tất cả vẫn giới hạn trong Ban đó', async () => {
    api.suaQuyTrinh.mockResolvedValue({} as QuyTrinh);
    const qtNhap: QuyTrinh = {
      id: 51, ma_quy_trinh: 'QT-SUA-BAN', ten_quy_trinh: 'Quy trình sửa theo Ban', mo_ta: '', phien_ban: 1,
      trang_thai: 'NHAP', pham_vi: 'CONG_TY', don_vi_ap_dung_id: null, ten_don_vi_ap_dung: null,
      so_ngay_xu_ly: null, so_ho_so: 0,
      cap_ky: [{
        id: 511, cap_ky: 1, ten_cap_ky: 'Trưởng phòng', thu_tu: 1, don_vi_id: 1, so_gio_xu_ly: null,
        nguoi_ky: [{
          id: 611, vai_tro_ky: 'KY_CHINH', nguoi_ky: 31, ten_nguoi_ky: 'Lê Văn Minh', chuc_vu_id: null,
          ten_chuc_vu: null, nhom_quyen_id: null, ten_nhom_quyen: null, pham_vi_chuc_vu: null, thu_tu: 1,
        }],
      }],
    };
    api.quyTrinh.mockResolvedValue([qtNhap]);

    boc(<QuyTrinhPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa quy trình' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Chọn tất cả/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(api.suaQuyTrinh).toHaveBeenCalledTimes(1));
    expect(api.suaQuyTrinh.mock.calls[0][1]).toMatchObject({
      cap_ky: [expect.objectContaining({
        don_vi_id: 1,
        nguoi_ky: [{ chuc_vu_id: 5, pham_vi_chuc_vu: 'DON_VI_CO_DINH', thu_tu: 1, vai_tro_ky: 'KY_CHINH' }],
      })],
    });
  });

  it('Bug 7 (FE): SuaNhapDialog khóa nút Lưu và báo lỗi khi người dùng xóa trống Ban', async () => {
    const hoSoNhap: HoSoChiTiet = {
      ...hoSoMau,
      trang_thai: 'NHAP',
      luot_trinh: [],
    };
    boc(<SuaNhapDialog hoSo={hoSoNhap} onDong={() => undefined} onXong={() => undefined} />);

    const oBan = await screen.findByLabelText(/^Đơn vị phòng ban/);
    await waitFor(() => expect((oBan as HTMLInputElement).value).not.toBe(''));

    await chonMuc(oBan, '');
    expect(screen.getByRole('button', { name: 'Lưu' })).toBeDisabled();
    expect(screen.getByText(/Vui lòng chọn đơn vị phòng ban/)).toBeInTheDocument();
  });

  it('Bug 8 (FE): HoSoChatPanel có nút Làm mới tải thêm bình luận mới từ API', async () => {
    const banDau = [
      {
        id: 1,
        trinh_ky: 50,
        nguoi_gui: 9,
        ten_nguoi_gui: 'Nguyễn Văn Giám Đốc',
        chuc_vu_nguoi_gui: 'Tổng Giám đốc',
        noi_dung: 'Tin nhắn đầu tiên',
        created_at: '2026-12-01T08:30:00Z',
      },
    ];
    const sauLamMoi = [
      ...banDau,
      {
        id: 2,
        trinh_ky: 50,
        nguoi_gui: 31,
        ten_nguoi_gui: 'Lê Văn Minh',
        chuc_vu_nguoi_gui: 'Trưởng phòng',
        noi_dung: 'Phản hồi mới từ người ký khác',
        created_at: '2026-12-01T08:40:00Z',
      },
    ];
    api.binhLuan.mockResolvedValueOnce(banDau).mockResolvedValueOnce(sauLamMoi);

    boc(<HoSoChatPanel hoSoId={50} />);
    expect(await screen.findByText('Tin nhắn đầu tiên')).toBeInTheDocument();
    expect(screen.queryByText('Phản hồi mới từ người ký khác')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(await screen.findByText('Phản hồi mới từ người ký khác')).toBeInTheDocument();
  });
});
