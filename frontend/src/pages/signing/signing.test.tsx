/**
 * Giao diện Trình ký (#80 mục E): tab theo quyền, danh sách (rỗng/lỗi/thử lại), hành động theo quyền và trạng thái,
 * hộp thoại ký hiển thị mã băm và chặn ký khi tệp đang xem khác mã băm đã khóa; quy trình chọn đơn vị từ danh sách;
 * bộ lọc danh sách, thông báo, xem chi tiết/xóa quy trình nháp, danh sách tệp của hồ sơ.
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  class MockResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}
if (typeof globalThis.DOMMatrix === 'undefined') {
  class MockDOMMatrix {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
    is2D = true; isIdentity = true;
  }
  globalThis.DOMMatrix = MockDOMMatrix as unknown as typeof DOMMatrix;
}

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import HanhDong from '@components/signing/HanhDong';
import TaiLieuPanel from '@components/signing/TaiLieuPanel';
import { signingApi } from '@lib/signing/api';
import { SigningContext } from '@lib/signing/hooks';
import type { HoSoChiTiet, NguoiDungHienTai, QuyTrinh } from '@lib/signing/types';
import DanhSachPage from './DanhSachPage';
import QuyTrinhPage from './QuyTrinhPage';
import SigningModule from './SigningModule';
import TaiLieuPage from './TaiLieuPage';

vi.mock('@lib/signing/api', async () => {
  const actual = await vi.importActual<typeof import('@lib/signing/api')>('@lib/signing/api');
  return { ...actual, signingApi: {
    toi: vi.fn(), danhSach: vi.fn(), thongKe: vi.fn(), thongKeBan: vi.fn(), danhSachBan: vi.fn(), taiLieu: vi.fn(), quyTrinh: vi.fn(), donVi: vi.fn(), donViApDungTheoHop: vi.fn(), chiTietQuyTrinh: vi.fn(),
    xoaQuyTrinh: vi.fn(), taoQuyTrinh: vi.fn(), suaQuyTrinh: vi.fn(), chucVu: vi.fn(), danhBaCanBo: vi.fn(), nguoiKyCoQuyen: vi.fn(), canBoTheoChucVu: vi.fn(), tepCuaLuot: vi.fn(), tepGoc: vi.fn(), tepDaKy: vi.fn(), tepHoanTat: vi.fn(), bangChung: vi.fn(),
    thaoTacQuyTrinh: vi.fn(), ky: vi.fn(),
  } };
});
// pdfjs-dist cần DOMMatrix/canvas của trình duyệt; jsdom không có, nên chỉ thay lớp vẽ PDF.
vi.mock('@lib/signing/pdf', () => ({
  moPdf: vi.fn().mockResolvedValue({ numPages: 1, getPage: vi.fn().mockResolvedValue({ getViewport: () => ({ width: 600, height: 800 }), render: () => ({ promise: Promise.resolve() }) }) }),
  veTrang: vi.fn(() => ({ xong: Promise.resolve(undefined), huy: vi.fn() })),
  laLoiHuyVe: vi.fn(() => false),
}));
const api = vi.mocked(signingApi);

const TOI: NguoiDungHienTai = {
  id: 7, ten: 'Trưởng phòng', don_vi_id: 1, la_quan_tri: false, la_lanh_dao_don_vi: false, co_anh_chu_ky: true, da_dat_pin: true,
  quyen: { view_trinhky: true, add_trinhky: false, sign_trinhky: true, send_trinhky: false },
};

function hoSo(sua: Partial<HoSoChiTiet> = {}): HoSoChiTiet {
  return {
    id: 12, document_type: 'vanbandi', van_ban_id: 3, so_hieu_van_ban: '', trich_yeu_van_ban: '',
    van_ban: { so_hieu: '15/TTr', trich_yeu: 'Mua sắm' },
    quy_trinh: 1, ma_quy_trinh: 'QT', ten_quy_trinh: 'Duyệt mua sắm', phien_ban_quy_trinh: 1,
    trang_thai: 'CHO_KY', han_chot: null, ngay_gui: null, ngay_hoan_thanh: null, ly_do_tu_choi: '', ly_do_huy: '',
    ghi_chu: '', ho_so_goc: null, phien_ban_van_ban: '1', ma_bam_tai_lieu: 'a'.repeat(64), create_by: 3,
    ten_nguoi_tao: 'Văn thư', created_at: '2026-10-07T01:00:00Z', dang_cho: [{ id: 1, nguoi_ky: 7, ten_nguoi_ky: 'Trưởng phòng', vai_tro_ky: 'KY_CHINH' }],
    luot_trinh: [{
      id: 5, so_luot: 1, luot_truoc: null, phien_ban_van_ban: '1', ma_bam_tai_lieu: 'a'.repeat(64), trang_thai: 'CHO_KY',
      ly_do: '', thoi_diem_gui: null, thoi_diem_hoan_thanh: null, trang_thai_tep_hoan_tat: null, loi_tep_hoan_tat: '',
      ma_bam_tep_hoan_tat: '', ma_bam_bang_chung: null, cap_ky: [], yeu_cau_sua: [],
    }],
    lich_su: [], trang_thai_luot: 'CHO_KY', qua_han: false,
    ...sua,
  };
}

/** Một trang danh sách hồ sơ (phân trang DRF). */
function trang<T>(results: T[], count = results.length) {
  return { count, next: null, previous: null, results };
}

// Gắn dưới route cha như ứng dụng thật (/approvals/*) để route con `:id` không khớp nhầm "/approvals".
const moModule = (duong_dan = '/approvals') => render(
  <MemoryRouter initialEntries={[duong_dan]}>
    <Routes><Route path="/approvals/*" element={<SigningModule />} /></Routes>
  </MemoryRouter>,
);

const boc = (ui: React.ReactNode, toi: NguoiDungHienTai = TOI) => render(
  <MemoryRouter><SigningContext.Provider value={{ toi, taiLaiToi: () => undefined }}>{ui}</SigningContext.Provider></MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  api.quyTrinh.mockResolvedValue([]);
  api.donViApDungTheoHop.mockResolvedValue([]);
  api.chucVu.mockResolvedValue([]);
  api.danhBaCanBo.mockResolvedValue([]);
  api.nguoiKyCoQuyen.mockResolvedValue(Array.from({ length: 100 }, (_, i) => i + 1));
  api.canBoTheoChucVu.mockResolvedValue({ count: 0, results: [] });
  api.thongKeBan.mockRejectedValue(new Error('không dùng trong ca này'));
  api.danhSachBan.mockResolvedValue([]);
  api.thongKe.mockResolvedValue({ tat_ca: 3, cho_ky: 1, qua_han: 1, hoan_thanh: 0, tra_lai: 1 });
  localStorage.setItem('tlbm_lang', 'vi');
});

describe('SigningModule', () => {
  it('chỉ hiện tab theo quyền (không có quyền tạo thì không có tab tạo hồ sơ)', async () => {
    api.toi.mockResolvedValue(TOI);
    api.danhSach.mockResolvedValue(trang([]));
    moModule();
    expect(await screen.findByRole('link', { name: /Cần tôi ký duyệt/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /PIN ký/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tạo hồ sơ trình ký/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Ký số & Phê duyệt điện tử/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Trình ký' })).toBeInTheDocument();
  });

  it('tab "Cần tôi ký duyệt" hiện số hồ sơ đang chờ (gồm cả quá hạn); tab phụ nằm trong nhóm riêng', async () => {
    api.toi.mockResolvedValue(TOI);
    api.danhSach.mockResolvedValue(trang([]));
    moModule();
    const tabKy = await screen.findByRole('link', { name: /Cần tôi ký duyệt/ });
    await waitFor(() => expect(tabKy).toHaveTextContent('2'));
    expect(api.thongKe).toHaveBeenCalledWith('can_toi_ky');
    const nav = within(screen.getByRole('navigation'));
    for (const ten of [/Hồ sơ tôi trình/, /Hồ sơ được xem/, /PIN ký/]) {
      expect(nav.getByRole('link', { name: ten })).toBeInTheDocument();
    }
    expect(nav.queryByRole('link', { name: /^Quy trình/ })).toBeInTheDocument();
    expect(nav.queryByRole('link', { name: /Thông báo/ })).not.toBeInTheDocument();
  });

  it('đường dẫn cũ /approvals/thong-bao chuyển về trang chính, không gọi API thông báo', async () => {
    api.toi.mockResolvedValue(TOI);
    api.danhSach.mockResolvedValue(trang([]));
    moModule('/approvals/thong-bao');
    expect(await screen.findByRole('heading', { level: 2, name: 'Cần tôi ký duyệt' })).toBeInTheDocument();
    expect(screen.queryByText(/Trang không tồn tại/)).not.toBeInTheDocument();
  });

  it('vào phân hệ mở Thống kê; không có quyền xem thống kê thì mở "Cần tôi ký duyệt"', async () => {
    api.toi.mockResolvedValue(TOI);
    api.danhSach.mockResolvedValue(trang([]));
    const { unmount } = moModule();
    expect(await screen.findByRole('heading', { level: 2, name: 'Thống kê' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thống kê' })).toHaveAttribute('aria-current', 'page');
    unmount();

    api.toi.mockResolvedValue({ ...TOI, quyen: { ...TOI.quyen, view_trinhky: false } });
    moModule();
    expect(await screen.findByRole('heading', { level: 2, name: 'Cần tôi ký duyệt' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Thống kê' })).not.toBeInTheDocument();
  });

  it('ô tìm tất cả mở "Hồ sơ được xem" với từ khóa; xóa lọc trong danh sách xóa cả từ khóa ở ô này', async () => {
    api.toi.mockResolvedValue(TOI);
    api.danhSach.mockResolvedValue(trang([]));
    moModule('/approvals/can-toi-ky');
    const o = await screen.findByRole('searchbox', { name: 'Tìm kiếm tất cả hồ sơ' });
    fireEvent.change(o, { target: { value: ' mua sắm ' } });
    fireEvent.submit(o.closest('form')!);
    expect(await screen.findByRole('heading', { level: 2, name: 'Hồ sơ được xem' })).toBeInTheDocument();
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('tat_ca', { q: 'mua sắm' }, 1));
    expect(o).toHaveValue('mua sắm');
    fireEvent.change(o, { target: { value: 'hợp đồng' } });
    fireEvent.submit(o.closest('form')!);
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('tat_ca', { q: 'hợp đồng' }, 1));
    expect(screen.getByRole('searchbox', { name: 'Tìm kiếm' })).toHaveValue('hợp đồng');
    fireEvent.click(screen.getByRole('button', { name: /Xóa lọc/ }));
    await waitFor(() => expect(o).toHaveValue(''));
    expect(screen.getByRole('searchbox', { name: 'Tìm kiếm' })).toHaveValue('');
  });

  it('có quyền tạo thì có nút riêng "Tạo hồ sơ trình ký" ở đầu trang, không nằm trong tab', async () => {
    api.toi.mockResolvedValue({ ...TOI, quyen: { ...TOI.quyen, add_trinhky: true } });
    api.danhSach.mockResolvedValue(trang([]));
    moModule();
    expect(await screen.findByRole('button', { name: /Tạo hồ sơ trình ký/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Tạo hồ sơ trình ký/ })).not.toBeInTheDocument();
  });

  it('xếp nút tạo hồ sơ thành hàng riêng trên màn hình nhỏ để không che thanh tab', async () => {
    api.toi.mockResolvedValue({ ...TOI, quyen: { ...TOI.quyen, add_trinhky: true } });
    api.danhSach.mockResolvedValue(trang([]));
    moModule();

    const nutTao = await screen.findByRole('button', { name: /Tạo hồ sơ trình ký/ });
    const khungDieuHuong = nutTao.parentElement;

    expect(khungDieuHuong).toHaveClass('flex-col', 'items-stretch', 'sm:flex-row', 'sm:items-end');
    expect(nutTao).toHaveClass('order-first', 'self-end', 'sm:order-none');
  });
});

describe('DanhSachPage', () => {
  it('hiện trạng thái rỗng', async () => {
    api.danhSach.mockResolvedValue(trang([]));
    boc(<DanhSachPage hop="can_toi_ky" />);
    expect(await screen.findByText('Không có hồ sơ nào đang chờ bạn ký duyệt.')).toBeInTheDocument();
    expect(api.danhSach).toHaveBeenCalledWith('can_toi_ky', {}, 1);
  });

  it('hiện dòng hồ sơ với văn bản, mức độ, trạng thái, người đang chờ', async () => {
    api.danhSach.mockResolvedValue(trang([hoSo()]));
    boc(<DanhSachPage hop="toi_gui" />);
    const bang = within(await screen.findByRole('table'));
    expect(bang.getByRole('link', { name: /15\/TTr — Mua sắm/ })).toHaveAttribute('href', '/approvals/12');
    expect(bang.getByText(/#12 · Duyệt mua sắm/)).toBeInTheDocument();
    expect(bang.queryByRole('columnheader', { name: /Tác vụ/ })).not.toBeInTheDocument();
    expect(bang.getByText('Đang chờ ký')).toBeInTheDocument();
    expect(bang.getByText('Trưởng phòng')).toBeInTheDocument();
  });

  it('bộ lọc: từ khóa tự áp dụng, Lọc thêm thu gọn mặc định, mức độ áp dụng ngay, xóa lọc trả về rỗng', async () => {
    api.danhSach.mockResolvedValue(trang([]));
    boc(<DanhSachPage hop="toi_gui" />);
    await screen.findByText('Bạn chưa gửi trình hồ sơ nào.');
    expect(screen.queryByRole('button', { name: /^Lọc$/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Từ ngày')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xóa lọc/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '15/TTr' } });
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { q: '15/TTr' }, 1));
    fireEvent.click(screen.getByRole('button', { name: /Lọc thêm/ }));
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { q: '15/TTr', tu_ngay: '2026-10-01' }, 1));
    expect(screen.getByRole('button', { name: /Lọc thêm \(1\)/ })).toBeInTheDocument();
    expect(await screen.findByText('Không có hồ sơ nào khớp bộ lọc.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Xóa lọc/ }));
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', {}, 1));
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('lọc theo đơn vị áp dụng của quy trình và đồng bộ bộ lọc sang thống kê', async () => {
    api.danhSach.mockResolvedValue(trang([]));
    api.donViApDungTheoHop.mockResolvedValue([{ id: 4, ten: 'Phòng Kế hoạch', ten_khoi: 'Khối Kỹ thuật' }]);
    boc(<DanhSachPage hop="toi_gui" />);
    await screen.findByText('Bạn chưa gửi trình hồ sơ nào.');
    fireEvent.click(screen.getByRole('button', { name: /Lọc thêm/ }));
    const donVi = await screen.findByLabelText('Đơn vị áp dụng');
    expect(within(donVi).getByRole('option', { name: 'Phòng Kế hoạch (Khối Kỹ thuật)' })).toBeInTheDocument();
    fireEvent.change(donVi, { target: { value: '4' } });
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { don_vi_ap_dung: '4' }, 1));
    expect(api.thongKe).toHaveBeenLastCalledWith('toi_gui', {
      q: undefined, quy_trinh: undefined, don_vi_ap_dung: '4', tu_ngay: undefined, den_ngay: undefined,
    });
    expect(screen.getByRole('button', { name: /Lọc thêm \(1\)/ })).toBeInTheDocument();
  });

  it('hộp rỗng và chưa lọc: không hiện khối lọc, chỉ hiện trạng thái rỗng; thống kê gọi một lần', async () => {
    api.thongKe.mockResolvedValue({ tat_ca: 0, cho_ky: 0, qua_han: 0, hoan_thanh: 0, tra_lai: 0 });
    api.danhSach.mockResolvedValue(trang([]));
    boc(<DanhSachPage hop="tat_ca" />);
    expect(await screen.findByText(/(Chưa có hồ sơ nào bạn được xem\.|Chưa có văn bản nào bạn được xem\.)/)).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Lọc nhanh' })).not.toBeInTheDocument();
    expect(api.thongKe).toHaveBeenCalledTimes(1);
  });

  it('bộ lọc trạng thái chỉ có Tất cả + 4 trạng thái, hiện số lượng (kể cả 0), bấm thẻ là lọc', async () => {
    api.danhSach.mockResolvedValue(trang([]));
    boc(<DanhSachPage hop="toi_gui" />);
    const quaHan = await screen.findByRole('button', { name: /Quá hạn/ });
    expect(quaHan).toHaveTextContent('1');
    const nhom = within(screen.getByRole('group', { name: 'Lọc nhanh' }));
    expect(nhom.getAllByRole('button').map((b) => b.textContent?.replace(/\d+$/, ''))).toEqual(
      ['Tất cả', 'Đang chờ ký', 'Quá hạn', 'Đã ký xong', 'Trả lại để sửa']);
    expect(nhom.getByRole('button', { name: /Đã ký xong/ })).toHaveTextContent('0');
    for (const bo of [/Nháp/, /Không đồng ý/, /Đã hủy/]) expect(nhom.queryByRole('button', { name: bo })).not.toBeInTheDocument();
    fireEvent.click(quaHan);
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { nhanh: 'qua_han' }, 1));
    expect(screen.getByRole('button', { name: /Quá hạn/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('phân trang: hiện tổng số, sang trang sau gọi trang 2; đổi bộ lọc về trang 1', async () => {
    api.danhSach.mockResolvedValue(trang([hoSo()], 23));
    boc(<DanhSachPage hop="toi_gui" />);
    const thanh = await screen.findByRole('navigation', { name: 'Phân trang' });
    expect(within(thanh).getByText('Hiển thị 1–10 trên 23 hồ sơ')).toBeInTheDocument();
    expect(within(thanh).getByText('Trang 1/3')).toBeInTheDocument();
    expect(within(thanh).getByRole('button', { name: /Trước/ })).toBeDisabled();
    fireEvent.click(within(thanh).getByRole('button', { name: /Sau/ }));
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', {}, 2));
    expect(await screen.findByText('Trang 2/3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Quá hạn/ }));
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { nhanh: 'qua_han' }, 1));
  });

  it('một trang thì không hiện thanh phân trang', async () => {
    api.danhSach.mockResolvedValue(trang([hoSo()]));
    boc(<DanhSachPage hop="toi_gui" />);
    await screen.findByRole('table');
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).not.toBeInTheDocument();
  });

  it('lỗi tải có nút thử lại', async () => {
    api.danhSach.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(trang([]));
    boc(<DanhSachPage hop="tat_ca" />);
    fireEvent.click(await screen.findByRole('button', { name: /Thử lại/ }));
    expect(await screen.findByText(/(Chưa có hồ sơ nào bạn được xem\.|Chưa có văn bản nào bạn được xem\.)/)).toBeInTheDocument();
  });
});

describe('HanhDong', () => {
  it('người ký đang được mở thấy Ký duyệt / Trả lại để sửa / Không đồng ý; không thấy Hủy', () => {
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'a'.repeat(64)} onXong={() => undefined} />);
    expect(screen.getByRole('button', { name: /Ký duyệt/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Trả lại để sửa/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Từ chối hồ sơ/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hủy hồ sơ/ })).not.toBeInTheDocument();
  });

  it('người ký bị khóa quyền ký: Ký duyệt bị vô hiệu kèm giải thích, các hành động khác giữ nguyên', () => {
    const biKhoa = { ...TOI, khoa_quyen_ky: { khoa_den: null } };
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'a'.repeat(64)} onXong={() => undefined} />, biKhoa);
    expect(screen.getByRole('button', { name: /Ký duyệt/ })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/đang bị quản trị viên khóa/);
    expect(screen.getByRole('button', { name: /Trả lại để sửa/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Từ chối hồ sơ/ })).toBeEnabled();
  });

  it('người ngoài luồng không thấy hành động ký; người tạo thấy Hủy', () => {
    const nguoiTao = { ...TOI, id: 3 };
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={null} onXong={() => undefined} />, nguoiTao);
    expect(screen.queryByRole('button', { name: /Ký duyệt/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hủy hồ sơ/ })).toBeInTheDocument();
  });

  it('hộp thoại ký chặn ký khi tệp đang xem khác mã băm đã khóa', async () => {
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'b'.repeat(64)} onXong={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Ký duyệt/ }));
    const hop = await screen.findByRole('dialog');
    expect(hop).toHaveTextContent('Tệp đã thay đổi so với lượt trình');
    await waitFor(() => expect(screen.getByLabelText(/Nhập PIN ký/)).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/Nhập PIN ký/), { target: { value: '482739' } });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Ký duyệt/ }).at(-1)).toBeDisabled());
  });

  it('hộp thoại không đồng ý hiển thị cảnh báo từ chối vĩnh viễn và cho phép chuyển sang trả lại để sửa', async () => {
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'a'.repeat(64)} onXong={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Từ chối hồ sơ/ }));
    const hop = await screen.findByRole('dialog');
    expect(hop).toHaveTextContent(/Từ chối sẽ kết thúc hồ sơ/);
    const nutChuyen = screen.getByRole('button', { name: /Chuyển sang/ });
    expect(nutChuyen).toBeInTheDocument();
    fireEvent.click(nutChuyen);
    expect(screen.getByRole('dialog')).toHaveTextContent(/Trả lại để sửa/);
  });
});

describe('Danh sách: trạng thái trả lại, quá hạn', () => {
  it('hồ sơ chỉ hiển thị duy nhất một trạng thái: trả sửa hiện "Đang trả lại để sửa", quá hạn hiện "Quá hạn"', async () => {
    api.danhSach.mockResolvedValue(trang([
      hoSo({ id: 1, trang_thai_luot: 'YEU_CAU_SUA', qua_han: false }),
      hoSo({ id: 2, trang_thai_luot: 'CHO_KY', qua_han: true }),
    ]));
    boc(<DanhSachPage hop="tat_ca" />);
    expect((await screen.findAllByText('Chờ người trình sửa')).length).toBe(2);
    expect(screen.getAllByText('Quá hạn').length).toBe(3);
  });
});

describe('Ký bằng PIN', () => {
  it('không cần tải file khóa lên trình duyệt và gửi đúng PIN 6 chữ số để ký', async () => {
    boc(<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'a'.repeat(64)} onXong={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: /Ký duyệt/ }));
    const oPin = await screen.findByLabelText(/Nhập PIN ký/);
    await waitFor(() => expect(oPin).toBeEnabled());
    expect(screen.queryByLabelText(/file khóa ký/i)).not.toBeInTheDocument();
    fireEvent.change(oPin, { target: { value: '48271593' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Ký duyệt/ }));
    expect(await screen.findByText('PIN phải gồm đúng 6 chữ số.')).toBeInTheDocument();
    expect(api.ky).not.toHaveBeenCalled();
    fireEvent.change(oPin, { target: { value: '482739' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Ký duyệt/ }));
    await waitFor(() => expect(api.ky).toHaveBeenCalledTimes(1));
    expect(api.ky.mock.calls[0][2]).toEqual({
      hash_tai_lieu: 'a'.repeat(64), pin: '482739', ghi_chu_ky: '',
    });
  });
});

describe('Hộp thoại ký: điều kiện', () => {
  const moHopKy = (nguoi: NguoiDungHienTai = TOI) => {
    render(
      <MemoryRouter>
        <SigningContext.Provider value={{ toi: nguoi, taiLaiToi: () => undefined }}>
          <Routes>
            <Route path="/" element={<HanhDong hoSo={hoSo()} luot={hoSo().luot_trinh[0]} maBamTepDangXem={'a'.repeat(64)} onXong={() => undefined} />} />
            <Route path="/approvals/pin" element={<div>TRANG_PIN</div>} />
          </Routes>
        </SigningContext.Provider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Ký duyệt/ }));
  };
  const nutKy = () => within(screen.getByRole('dialog')).getByRole('button', { name: /Ký duyệt/ });

  it('thiếu PIN thì khóa thao tác và đưa tới trang tạo PIN', async () => {
    moHopKy({ ...TOI, da_dat_pin: false });
    expect(await screen.findByText('Chưa tạo PIN ký')).toBeInTheDocument();
    expect(screen.getByLabelText(/Nhập PIN ký/)).toBeDisabled();
    expect(nutKy()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Đi tới/ }));
    expect(await screen.findByText('TRANG_PIN')).toBeInTheDocument();
  });

  it('thiếu ảnh cá nhân thì chặn ký', async () => {
    moHopKy({ ...TOI, co_anh_chu_ky: false });
    expect(await screen.findByText('Chưa có ảnh chữ ký cá nhân')).toBeInTheDocument();
    expect(nutKy()).toBeDisabled();
  });

  it('đủ PIN và ảnh thì cho nhập PIN', async () => {
    moHopKy();
    await waitFor(() => expect(screen.getByLabelText(/Nhập PIN ký/)).toBeEnabled());
    expect(nutKy()).toBeEnabled();
  });
});

describe('QuyTrinhPage', () => {
  const TP: NguoiDungHienTai = { ...TOI, don_vi_id: 4, la_lanh_dao_don_vi: true, quyen: { ...TOI.quyen, manage_signing_process: true } };
  const QT: QuyTrinh = {
    id: 1, ma_quy_trinh: 'QT-KH', ten_quy_trinh: 'Duyệt kế hoạch', mo_ta: '', phien_ban: 1, trang_thai: 'HOAT_DONG',
    pham_vi: 'PHONG_BAN', don_vi_ap_dung_id: 4, ten_don_vi_ap_dung: 'Phòng Kế hoạch', cap_ky: [], so_ho_so: 3,
  };

  it('hiện tên đơn vị áp dụng và chọn đơn vị từ danh sách khi tạo quy trình phòng ban', async () => {
    api.quyTrinh.mockResolvedValue([QT]);
    api.donVi.mockResolvedValue([{ id: 4, ten: 'Phòng Kế hoạch' }]);
    boc(<QuyTrinhPage />, TP);
    expect(await screen.findByText(/Phòng ban · Phòng Kế hoạch/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tạo quy trình/ }));
    const chon = await screen.findByRole('combobox', { name: /Đơn vị áp dụng/ });
    await waitFor(() => expect(within(chon).getByRole('option', { name: 'Phòng Kế hoạch' })).toBeInTheDocument());
    expect((chon as HTMLSelectElement).value).toBe('4');
    expect(api.donVi).toHaveBeenCalledTimes(1);
  });

  it('form tạo quy trình: ô tên cấp ký có nhãn "Tên cấp ký 1", chọn từ danh mục chức danh', async () => {
    api.quyTrinh.mockResolvedValue([QT]);
    api.donVi.mockResolvedValue([{ id: 4, ten: 'Phòng Kế hoạch' }]);
    api.chucVu.mockResolvedValue([{ id: 5, name: 'Trưởng phòng', display_order: 1 }]);
    boc(<QuyTrinhPage />, TP);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    const o = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    expect(o).toBeInTheDocument();
    await waitFor(() => expect(within(o).getByRole('option', { name: 'Trưởng phòng' })).toBeInTheDocument());
  });

  it('xem chi tiết quy trình; chỉ nháp có Sửa; chưa có hồ sơ thì Xóa được (phải xác nhận), có hồ sơ thì Xóa bị khóa', async () => {
    const nhap: QuyTrinh = {
      ...QT, id: 2, trang_thai: 'NHAP', ten_quy_trinh: 'Quy trình nháp', cap_ky: [{
        id: 9, cap_ky: 1, ten_cap_ky: 'Trưởng phòng', thu_tu: 1, don_vi_id: null, so_gio_xu_ly: 24, nguoi_ky: [{
          id: 3, nguoi_ky: 7, ten_nguoi_ky: 'Trần Trưởng', chuc_vu_id: null, ten_chuc_vu: null, pham_vi_chuc_vu: null,
          vai_tro_ky: 'KY_CHINH', thu_tu: 1,
        }],
      }],
      so_ho_so: 0,
    };
    api.quyTrinh.mockResolvedValue([QT, nhap]);
    api.chiTietQuyTrinh.mockResolvedValue(nhap);
    api.xoaQuyTrinh.mockResolvedValue({});
    boc(<QuyTrinhPage />, TP);
    await screen.findByText('Quy trình nháp');
    expect(screen.getAllByRole('button', { name: /Sửa quy trình/ })).toHaveLength(1);  // chỉ quy trình nháp
    fireEvent.click(screen.getAllByRole('button', { name: /Xem chi tiết/ })[1]);
    expect(await screen.findByText('Chi tiết quy trình')).toBeInTheDocument();
    expect(await screen.findByText('Trần Trưởng')).toBeInTheDocument();
    expect(api.chiTietQuyTrinh).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getAllByRole('button', { name: /Đóng/ })[0]);
    const [xoaDangDung, xoaNhap] = screen.getAllByRole('button', { name: /Xóa quy trình/ });
    expect(xoaDangDung).toBeDisabled();  // quy trình đang có 3 hồ sơ dùng
    expect(xoaDangDung).toHaveAttribute('title', expect.stringContaining('3 hồ sơ'));
    expect(screen.getByText(/Đang có 3 hồ sơ trình ký dùng phiên bản này/)).toBeInTheDocument();
    fireEvent.click(xoaNhap);
    expect(screen.getByText(/Xóa quy trình “Quy trình nháp” \(phiên bản 1\)/)).toBeInTheDocument();
    expect(api.xoaQuyTrinh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận/ }));
    await waitFor(() => expect(api.xoaQuyTrinh).toHaveBeenCalledWith(2));
  });

  it('nhân bản quy trình hoạt động tự động mở ngay form chỉnh sửa phiên bản mới', async () => {
    const qtHoatDong: QuyTrinh = { ...QT, id: 1, phien_ban: 1, trang_thai: 'HOAT_DONG' };
    const qtMoi: QuyTrinh = { ...QT, id: 99, phien_ban: 2, trang_thai: 'NHAP' };
    api.quyTrinh.mockResolvedValue([qtHoatDong]);
    api.thaoTacQuyTrinh.mockResolvedValue(qtMoi);
    boc(<QuyTrinhPage />, TP);
    await screen.findByText('Duyệt kế hoạch');
    const nutNhanBan = screen.getByRole('button', { name: /Tạo phiên bản mới/ });
    fireEvent.click(nutNhanBan);
    await waitFor(() => expect(api.thaoTacQuyTrinh).toHaveBeenCalledWith(1, 'nhan-ban'));
    expect(await screen.findByRole('dialog', { name: /Sửa quy trình/ })).toBeInTheDocument();
  });

  it('modal chi tiết có nút hành động: nháp có nút Sửa, hoạt động có nút Tạo phiên bản mới', async () => {
    const qtHoatDong: QuyTrinh = { ...QT, id: 1, phien_ban: 1, trang_thai: 'HOAT_DONG' };
    api.quyTrinh.mockResolvedValue([qtHoatDong]);
    api.chiTietQuyTrinh.mockResolvedValue(qtHoatDong);
    api.thaoTacQuyTrinh.mockResolvedValue({ ...qtHoatDong, id: 2, phien_ban: 2, trang_thai: 'NHAP' });
    boc(<QuyTrinhPage />, TP);
    await screen.findByText('Duyệt kế hoạch');
    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết/ }));
    const hop = await screen.findByRole('dialog', { name: /Chi tiết quy trình/ });
    const nutNhanBan = within(hop).getByRole('button', { name: /Tạo phiên bản mới/ });
    expect(nutNhanBan).toBeInTheDocument();
    fireEvent.click(nutNhanBan);
    await waitFor(() => expect(api.thaoTacQuyTrinh).toHaveBeenCalledWith(1, 'nhan-ban'));
  });
});

describe('QuyTrinhPage bộ lọc', () => {
  it('lọc quy trình theo từ khóa, trạng thái và phạm vi', async () => {
    const mau = (id: number, ten: string, trang_thai: 'NHAP' | 'HOAT_DONG', pham_vi: 'CONG_TY' | 'PHONG_BAN'): QuyTrinh => ({
      id, ma_quy_trinh: `QT-${id}`, ten_quy_trinh: ten, mo_ta: '', phien_ban: 1, trang_thai, pham_vi,
      don_vi_ap_dung_id: null, ten_don_vi_ap_dung: null, cap_ky: [], so_ho_so: 0,
    });
    api.quyTrinh.mockResolvedValue([mau(1, 'Duyệt tờ trình', 'HOAT_DONG', 'CONG_TY'), mau(2, 'Duyệt hợp đồng', 'NHAP', 'PHONG_BAN')]);
    boc(<QuyTrinhPage />);
    await screen.findByText('Duyệt tờ trình');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'hợp đồng' } });
    expect(screen.queryByText('Duyệt tờ trình')).not.toBeInTheDocument();
    expect(screen.getByText('Duyệt hợp đồng')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), { target: { value: 'HOAT_DONG' } });
    expect(screen.getByText('Không có quy trình nào khớp bộ lọc.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'DUYET TO TRINH' } });  // không dấu
    expect(screen.getByText('Duyệt tờ trình')).toBeInTheDocument();
    expect(screen.queryByText('Duyệt hợp đồng')).not.toBeInTheDocument();
  });
});

describe('DanhSachPage: bộ lọc ngày', () => {
  it('Từ ngày lớn hơn Đến ngày: báo lỗi tại form, không gửi request; sửa lại hợp lệ thì lọc', async () => {
    api.danhSach.mockResolvedValue(trang([]));
    boc(<DanhSachPage hop="toi_gui" />);
    await screen.findByText('Bạn chưa gửi trình hồ sơ nào.');
    fireEvent.click(screen.getByRole('button', { name: /Lọc thêm/ }));
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { den_ngay: '2026-10-01' }, 1));
    const soLan = api.danhSach.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-10' } });
    const loi = await screen.findByRole('alert');
    expect(loi).toHaveTextContent('Từ ngày không được lớn hơn Đến ngày');
    expect(screen.getByLabelText('Từ ngày')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Đến ngày')).toHaveAttribute('aria-describedby', loi.id);
    expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-10-10');
    expect(api.danhSach).toHaveBeenCalledTimes(soLan);
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-09-30' } });
    await waitFor(() => expect(api.danhSach).toHaveBeenLastCalledWith('toi_gui', { tu_ngay: '2026-09-30', den_ngay: '2026-10-01' }, 1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Từ ngày')).not.toHaveAttribute('aria-invalid');
  });
});

describe('TaiLieuPage', () => {
  it('liệt kê tệp mọi hồ sơ, lọc theo loại và tải đúng lượt', async () => {
    api.taiLieu.mockResolvedValue(trang([{
      trinh_ky: 12, trang_thai_ho_so: 'CHO_KY', ten_quy_trinh: 'Duyệt mua sắm', van_ban: { so_hieu: '15/TTr', trich_yeu: 'Mua sắm' },
      loai: 'LUOT', luot: 5, so_luot: 1, phien_ban: '1', ma_bam: 'a'.repeat(64), thoi_diem: '2026-10-07T01:00:00Z',
      ten_tep: 'trinh-ky-12-luot-1.pdf',
    }]));
    api.tepCuaLuot.mockResolvedValue(new Blob(['%PDF-']));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    boc(<TaiLieuPage />);
    // Trang render cả thẻ (màn hẹp) lẫn bảng (md trở lên) nên mỗi phần tử xuất hiện hai lần
    expect((await screen.findAllByText(/PDF trình ký · lượt 1|trinh-ky-12-luot-1\.pdf/)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /#12/ })[0]).toHaveAttribute('href', '/approvals/12');
    fireEvent.change(screen.getByRole('combobox', { name: /Loại tệp/ }), { target: { value: 'HOAN_TAT' } });
    await waitFor(() => expect(api.taiLieu).toHaveBeenLastCalledWith({ loai: 'HOAN_TAT' }, 1));
    fireEvent.click(screen.getAllByText(/PDF trình ký · lượt 1|trinh-ky-12-luot-1\.pdf/)[0]);
    await waitFor(() => expect(api.tepCuaLuot).toHaveBeenCalledWith(12, 5));
  });
});

describe('TaiLieuPage khoảng ngày và tải trong hộp xem', () => {
  const tep = { trinh_ky: 12, trang_thai_ho_so: 'CHO_KY' as const, ten_quy_trinh: 'Duyệt', van_ban: { so_hieu: '15/TTr' },
    loai: 'LUOT' as const, luot: 5, so_luot: 1, phien_ban: '1', ma_bam: 'a'.repeat(64), thoi_diem: '2026-10-07T01:00:00Z',
    ten_tep: 'trinh-ky-12-luot-1.pdf' };

  it('Từ ngày lớn hơn Đến ngày: báo lỗi, không gửi request', async () => {
    api.taiLieu.mockResolvedValue(trang([tep]));
    boc(<TaiLieuPage />);
    await screen.findAllByText(/PDF trình ký · lượt 1|trinh-ky-12-luot-1\.pdf/);
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-01' } });
    await waitFor(() => expect(api.taiLieu).toHaveBeenLastCalledWith({ den_ngay: '2026-10-01' }, 1));
    const soLan = api.taiLieu.mock.calls.length;
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-10' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Từ ngày không được lớn hơn Đến ngày');
    expect(api.taiLieu).toHaveBeenCalledTimes(soLan);
    fireEvent.click(screen.getByRole('button', { name: /Xóa lọc/ }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Từ ngày')).toHaveValue('');
  });

  it('hộp xem PDF có nút Tải xuống: tải đúng tệp, đúng tên; lỗi thì báo trong hộp', async () => {
    api.taiLieu.mockResolvedValue(trang([tep]));
    api.tepCuaLuot.mockResolvedValue(new Blob(['%PDF-']));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    boc(<TaiLieuPage />);
    fireEvent.click((await screen.findAllByText(/PDF trình ký · lượt 1|trinh-ky-12-luot-1\.pdf/))[0]);
    const hop = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(api.tepCuaLuot).toHaveBeenCalledTimes(1));
    fireEvent.click(hop.getByRole('button', { name: 'Tải xuống' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(api.tepCuaLuot).toHaveBeenLastCalledWith(12, 5);
    expect(URL.createObjectURL).toHaveBeenCalled();
    api.tepCuaLuot.mockRejectedValueOnce(new Error('Mất kết nối'));
    fireEvent.click(hop.getByRole('button', { name: 'Tải xuống' }));
    expect(await hop.findByRole('alert')).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it('hộp xem PDF có nút In dùng lại dữ liệu đã tải để xem (không gọi API thêm lần nữa)', async () => {
    api.taiLieu.mockResolvedValue(trang([tep]));
    api.tepCuaLuot.mockResolvedValue(new Blob(['%PDF-']));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    boc(<TaiLieuPage />);
    fireEvent.click((await screen.findAllByText(/PDF trình ký · lượt 1|trinh-ky-12-luot-1\.pdf/))[0]);
    const hop = within(await screen.findByRole('dialog'));
    const nutIn = await hop.findByRole('button', { name: 'In' });
    await waitFor(() => expect(nutIn).toBeEnabled());
    expect(api.tepCuaLuot).toHaveBeenCalledTimes(1);
    fireEvent.click(nutIn);
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(api.tepCuaLuot).toHaveBeenCalledTimes(1);  // In không gọi lại API tải tệp
  });
});

describe('TaiLieuPage phân trang', () => {
  it('nhiều tệp thì phân trang như danh sách hồ sơ; sang trang 2, đổi bộ lọc về trang 1', async () => {
    const tep = { trinh_ky: 12, trang_thai_ho_so: 'CHO_KY' as const, ten_quy_trinh: 'Duyệt', van_ban: { so_hieu: '15/TTr' },
      loai: 'LUOT' as const, luot: 5, so_luot: 1, phien_ban: '1', ma_bam: 'a'.repeat(64), thoi_diem: '2026-10-07T01:00:00Z',
      ten_tep: 'trinh-ky-12-luot-1.pdf' };
    api.taiLieu.mockResolvedValue(trang([tep], 25));
    boc(<TaiLieuPage />);
    const thanh = await screen.findByRole('navigation', { name: 'Phân trang' });
    expect(within(thanh).getByText('Hiển thị 1–10 trên 25 tệp')).toBeInTheDocument();
    expect(within(thanh).getByText('Trang 1/3')).toBeInTheDocument();
    fireEvent.click(within(thanh).getByRole('button', { name: /Sau/ }));
    await waitFor(() => expect(api.taiLieu).toHaveBeenLastCalledWith({}, 2));
    fireEvent.change(await screen.findByRole('combobox', { name: /Loại tệp/ }), { target: { value: 'LUOT' } });
    await waitFor(() => expect(api.taiLieu).toHaveBeenLastCalledWith({ loai: 'LUOT' }, 1));
  });
});

describe('QuyTrinhPage chọn người ký từ phân hệ CBNV', () => {
  const QUAN_TRI: NguoiDungHienTai = { ...TOI, la_quan_tri: true, quyen: { ...TOI.quyen, manage_signing_process: true } };


  const DANH_BA_2 = [
    { id: 31, username: 'tp_kh', ho_ten: 'Lê Văn Minh', don_vi_id: 4, don_vi_ten: 'Phòng Kế hoạch', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
    { id: 32, username: 'cv_kt', ho_ten: 'Phạm Thu Hà', don_vi_id: 2, don_vi_ten: 'Phòng Kế toán', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên' },
  ];

  async function moFormTimNguoi(tu?: string) {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    const o = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(o);
    if (tu !== undefined) fireEvent.change(o, { target: { value: tu } });
    return o;
  }

  it('ẩn cán bộ không có quyền ký khỏi danh sách chọn người ký cụ thể', async () => {
    api.danhBaCanBo.mockResolvedValue(DANH_BA_2);
    api.nguoiKyCoQuyen.mockResolvedValue([31]);
    await moFormTimNguoi('phong');
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Phạm Thu Hà/ })).not.toBeInTheDocument();
  });

  it('không tải được danh sách quyền ký thì không ẩn ai', async () => {
    api.danhBaCanBo.mockResolvedValue(DANH_BA_2);
    api.nguoiKyCoQuyen.mockRejectedValue(new Error('Lỗi máy chủ'));
    await moFormTimNguoi('phong');
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Phạm Thu Hà/ })).toBeEnabled();
  });

  it('mở ô chọn người ký: hiển thị trực tiếp danh sách cán bộ khi mở ô nhập', async () => {
    api.danhBaCanBo.mockResolvedValue(DANH_BA_2);
    await moFormTimNguoi();
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Phạm Thu Hà/ })).toBeInTheDocument();
  });

  it('danh sách gợi ý hiển thị đầy đủ danh sách cán bộ không bị giới hạn 8 kết quả', async () => {
    api.danhBaCanBo.mockResolvedValue(Array.from({ length: 20 }, (_, i) => ({
      id: 1 + i, username: `u${i}`, ho_ten: `Nhân viên ${i}`, don_vi_id: 1, don_vi_ten: 'Phòng A', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên',
    })));
    await moFormTimNguoi('nhan vien');
    await screen.findByRole('button', { name: /Nhân viên 0/ });
    expect(within(screen.getByRole('listbox')).getAllByRole('button')).toHaveLength(20);
  });

  it('mỗi lựa chọn một dòng họ tên · chức danh · đơn vị; chỉ hiện tài khoản khi trùng họ tên', async () => {
    api.danhBaCanBo.mockResolvedValue([
      ...DANH_BA_2,
      { id: 33, username: 'cv_kh', ho_ten: 'Lê Văn Minh', don_vi_id: 2, don_vi_ten: 'Phòng Kế toán', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên' },
    ]);
    await moFormTimNguoi('ha');
    expect(await screen.findByRole('button', { name: 'Phạm Thu Hà · Chuyên viên · Phòng Kế toán' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Thêm người ký' }), { target: { value: 'minh' } });
    expect(await screen.findByRole('button', { name: /Lê Văn Minh · Trưởng phòng · Phòng Kế hoạch \(@tp_kh\)/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\(@cv_kh\)/ })).toBeInTheDocument();
  });

  it('người đã chọn hiện dạng thẻ, không lặp lại trong danh sách và bỏ chọn được bằng nút xóa trên thẻ', async () => {
    api.danhBaCanBo.mockResolvedValue(DANH_BA_2);
    const o = await moFormTimNguoi('phong');
    fireEvent.click(await screen.findByRole('button', { name: /Lê Văn Minh/ }));
    const the = within(await screen.findByRole('list', { name: 'Người ký đã chọn' }));
    expect(the.getByText('Lê Văn Minh')).toBeInTheDocument();
    fireEvent.change(o, { target: { value: 'phong' } });
    expect(await screen.findByRole('button', { name: /Phạm Thu Hà/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Lê Văn Minh/ })).not.toBeInTheDocument();
    fireEvent.click(the.getByRole('button', { name: /Bỏ người ký: Lê Văn Minh/ }));
    expect(screen.queryByRole('list', { name: 'Người ký đã chọn' })).not.toBeInTheDocument();
    fireEvent.change(o, { target: { value: 'phong' } });
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeInTheDocument();
  });

  it('chọn cán bộ từ danh bạ CBNV và lưu đúng payload', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.danhBaCanBo.mockResolvedValue([
      { id: 31, username: 'tp_kh', ho_ten: 'Lê Văn Minh', don_vi_id: 4, don_vi_ten: 'Phòng Kế hoạch', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
      { id: 32, username: 'cv_kt', ho_ten: 'Phạm Thu Hà', don_vi_id: 2, don_vi_ten: 'Phòng Kế toán', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên' },
    ]);
    api.chucVu.mockResolvedValue([{ id: 5, name: 'Trưởng phòng', display_order: 6 }, { id: 2, name: 'Giám đốc', display_order: 3 }]);
    api.taoQuyTrinh.mockResolvedValue({} as QuyTrinh);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    fireEvent.change(screen.getByRole('textbox', { name: /Mã tra cứu|Mã quy trình/ }), { target: { value: 'QT-CV' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Tên quy trình/ }), { target: { value: 'Theo chức danh' } });
    const tim = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(tim);
    fireEvent.change(tim, { target: { value: 'ke toan' } });  // tìm không dấu theo đơn vị
    fireEvent.click(await screen.findByRole('button', { name: /Phạm Thu Hà/ }));
    expect(api.danhBaCanBo).toHaveBeenCalledTimes(1);
    const chonCapKy = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    await waitFor(() => expect(within(chonCapKy).getByRole('option', { name: 'Giám đốc' })).toBeInTheDocument());
    fireEvent.change(chonCapKy, { target: { value: 'Giám đốc' } });

    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() => expect(api.taoQuyTrinh).toHaveBeenCalledTimes(1));
    const body = api.taoQuyTrinh.mock.calls[0][0] as { cap_ky: Array<{ nguoi_ky: unknown[] }> };
    expect(body.cap_ky[0].nguoi_ky).toEqual([
      expect.objectContaining({ nguoi_ky: 32, thu_tu: 1, vai_tro_ky: 'KY_CHINH' }),
    ]);
  });

  it('danh sách chọn người ký cụ thể hiển thị đầy đủ cán bộ không bị giới hạn theo chức danh', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.danhBaCanBo.mockResolvedValue([
      { id: 31, username: 'tp_kh', ho_ten: 'Lê Văn Minh', don_vi_id: 4, don_vi_ten: 'Phòng Kế hoạch', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
      { id: 32, username: 'cv_kt', ho_ten: 'Phạm Thu Hà', don_vi_id: 2, don_vi_ten: 'Phòng Kế toán', chuc_vu_id: 9, chuc_vu_ten: 'Chuyên viên' },
      { id: 33, username: 'tp_cntt', ho_ten: 'Hoàng Đức Nam', don_vi_id: 3, don_vi_ten: 'Phòng CNTT', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
    ]);
    api.chucVu.mockResolvedValue([
      { id: 5, name: 'Trưởng phòng', display_order: 1 },
      { id: 9, name: 'Chuyên viên', display_order: 2 },
    ]);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));

    fireEvent.focus(screen.getByRole('textbox', { name: 'Thêm người ký' }));
    expect(await screen.findByRole('button', { name: /Lê Văn Minh/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hoàng Đức Nam/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Phạm Thu Hà/ })).toBeInTheDocument();
  });

  it('các cấp ký khác nhau cho phép chọn người ký đích danh độc lập', async () => {
    api.danhBaCanBo.mockResolvedValue([
      { id: 41, username: 'can_bo_cap_cao', ho_ten: 'Cán bộ cấp cao', don_vi_id: 1, don_vi_ten: 'Đơn vị A', chuc_vu_id: 10, chuc_vu_ten: 'Chức vụ cấp cao' },
      { id: 42, username: 'can_bo_cap_thap', ho_ten: 'Cán bộ cấp thấp', don_vi_id: 2, don_vi_ten: 'Đơn vị B', chuc_vu_id: 30, chuc_vu_ten: 'Chức vụ cấp thấp' },
    ]);
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.chucVu.mockResolvedValue([]);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    fireEvent.click(screen.getByRole('button', { name: /Thêm cấp/ }));

    const oTim1 = screen.getAllByRole('textbox', { name: 'Thêm người ký' })[0];
    fireEvent.focus(oTim1);
    fireEvent.change(oTim1, { target: { value: 'cap cao' } });
    fireEvent.click(await screen.findByRole('button', { name: /Cán bộ cấp cao/ }));

    const oTim2 = screen.getAllByRole('textbox', { name: 'Thêm người ký' })[1];
    fireEvent.focus(oTim2);
    fireEvent.change(oTim2, { target: { value: 'cap thap' } });
    fireEvent.click(await screen.findByRole('button', { name: /Cán bộ cấp thấp/ }));

    expect(screen.getByText('Cán bộ cấp cao')).toBeInTheDocument();
    expect(screen.getByText('Cán bộ cấp thấp')).toBeInTheDocument();
  });

  it('hiển thị cán bộ khớp từ khóa trong ô tìm kiếm người ký (#330)', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.danhBaCanBo.mockResolvedValue([
      { id: 1, username: 'admin', ho_ten: 'Quản trị hệ thống', don_vi_id: 1, don_vi_ten: 'Ban CNTT', chuc_vu_id: 1, chuc_vu_ten: 'Quản trị viên' },
      { id: 2, username: 'tan', ho_ten: 'tothanhtan', don_vi_id: 2, don_vi_ten: 'Hội đồng quản trị', chuc_vu_id: 1, chuc_vu_ten: 'Quản trị viên' },
    ]);
    api.chucVu.mockResolvedValue([
      { id: 1, name: 'Quản trị viên', display_order: 1 },
      { id: 5, name: 'Tổng Giám đốc', display_order: 5 },
      { id: 19, name: 'Trưởng phòng', display_order: 19 },
    ]);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));

    const oNhap = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(oNhap);
    fireEvent.change(oNhap, { target: { value: 'quan tri' } });

    // Hiển thị trực tiếp danh sách cán bộ khớp từ khóa, không lẫn nhóm chức danh
    expect(await screen.findByRole('button', { name: /tothanhtan/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Quản trị hệ thống/ })).toBeInTheDocument();
    expect(screen.queryByText(/Theo chức danh/)).not.toBeInTheDocument();

    // Bấm chọn cán bộ tothanhtan
    fireEvent.click(screen.getByRole('button', { name: /tothanhtan/ }));
    expect(await screen.findByText('tothanhtan')).toBeInTheDocument();
  });
});

describe('QuyTrinhPage tên cán bộ theo chức danh và đơn vị', () => {
  const TP: NguoiDungHienTai = { ...TOI, don_vi_id: 4, la_lanh_dao_don_vi: true, quyen: { ...TOI.quyen, manage_signing_process: true } };

  it('form cảnh báo khi cấp ký chưa có người ký cụ thể', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([{ id: 4, ten: 'Phòng Kế hoạch' }]);
    api.chucVu.mockResolvedValue([{ id: 5, name: 'Trưởng phòng', display_order: 6 }]);
    boc(<QuyTrinhPage />, TP);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    expect(screen.getByText(/Thêm ít nhất một người ký vào mỗi cấp/)).toBeInTheDocument();
  });

  it('chi tiết quy trình hiện tên người đang khớp người ký theo chức danh', async () => {
    const qt: QuyTrinh = {
      id: 8, ma_quy_trinh: 'QT-CV', ten_quy_trinh: 'Theo chức danh', mo_ta: '', phien_ban: 1, trang_thai: 'HOAT_DONG',
      pham_vi: 'CONG_TY', don_vi_ap_dung_id: null, ten_don_vi_ap_dung: null, so_ho_so: 0, cap_ky: [{
        id: 1, cap_ky: 1, ten_cap_ky: 'Duyệt', thu_tu: 1, don_vi_id: null, so_gio_xu_ly: null, nguoi_ky: [{
          id: 2, nguoi_ky: null, ten_nguoi_ky: null, chuc_vu_id: 2, ten_chuc_vu: 'Giám đốc', pham_vi_chuc_vu: 'TOAN_CO_QUAN',
          vai_tro_ky: 'KY_CHINH', thu_tu: 1,
        }],
      }],
    };
    api.quyTrinh.mockResolvedValue([qt]);
    api.chiTietQuyTrinh.mockResolvedValue(qt);
    api.canBoTheoChucVu.mockResolvedValue({ count: 2, results: [
      { id: 40, ten: 'Đỗ Quang Huy', chuc_vu: 'Giám đốc', don_vi_id: 1, don_vi: 'Ban Tổng Giám đốc' },
      { id: 41, ten: 'Lý Minh Tâm', chuc_vu: 'Giám đốc', don_vi_id: 2, don_vi: 'Chi nhánh Bắc' }] });
    boc(<QuyTrinhPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Xem chi tiết/ }));
    expect(await screen.findByText('Lý Minh Tâm')).toBeInTheDocument();
    expect(screen.getByText(/Cán bộ đang giữ chức danh \(2\)/)).toBeInTheDocument();
    expect(api.canBoTheoChucVu).toHaveBeenCalledWith(2, null);
  });
});

describe('Khối cán bộ đang giữ chức danh trong chi tiết quy trình', () => {
  const TP: NguoiDungHienTai = { ...TOI, don_vi_id: 4, la_lanh_dao_don_vi: true, quyen: { ...TOI.quyen, manage_signing_process: true } };

  it('mặc định hiện số lượng và tối đa 3 người trong chi tiết; Xem thêm mở rộng, Thu gọn đóng lại', async () => {
    const qt: QuyTrinh = {
      id: 9, ma_quy_trinh: 'QT-CV5', ten_quy_trinh: 'Quy trình có chức danh', mo_ta: '', phien_ban: 1, trang_thai: 'HOAT_DONG',
      pham_vi: 'CONG_TY', don_vi_ap_dung_id: null, ten_don_vi_ap_dung: null, so_ho_so: 0, cap_ky: [{
        id: 1, cap_ky: 1, ten_cap_ky: 'Duyệt', thu_tu: 1, don_vi_id: null, so_gio_xu_ly: null, nguoi_ky: [{
          id: 2, nguoi_ky: null, ten_nguoi_ky: null, chuc_vu_id: 5, ten_chuc_vu: 'Trưởng phòng', pham_vi_chuc_vu: 'TOAN_CO_QUAN',
          vai_tro_ky: 'KY_CHINH', thu_tu: 1,
        }],
      }],
    };
    api.quyTrinh.mockResolvedValue([qt]);
    api.chiTietQuyTrinh.mockResolvedValue(qt);
    api.canBoTheoChucVu.mockResolvedValue({ count: 5, results: Array.from({ length: 5 }, (_, i) => (
      { id: 60 + i, ten: `Cán bộ ${i + 1}`, chuc_vu: 'Trưởng phòng', don_vi_id: 1 + i, don_vi: `Đơn vị ${i + 1}` })) });
    boc(<QuyTrinhPage />, TP);
    fireEvent.click(await screen.findByRole('button', { name: /Xem chi tiết/ }));

    expect(await screen.findByText(/Cán bộ đang giữ chức danh \(5\)/)).toBeInTheDocument();
    expect(screen.getByText('Cán bộ 3')).toBeInTheDocument();
    expect(screen.queryByText('Cán bộ 4')).not.toBeInTheDocument();
    const xemThem = screen.getByRole('button', { name: 'Xem thêm (+2)' });
    expect(xemThem).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(xemThem);
    expect(screen.getByText('Cán bộ 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
    expect(screen.queryByText('Cán bộ 4')).not.toBeInTheDocument();
  });
});

describe('Chọn cấp ký từ danh mục chức danh CBNV (#297)', () => {
  const QUAN_TRI: NguoiDungHienTai = { ...TOI, la_quan_tri: true, quyen: { ...TOI.quyen, manage_signing_process: true } };
  const QT: QuyTrinh = {
    id: 1, ma_quy_trinh: 'QT-01', ten_quy_trinh: 'Quy trình mẫu', mo_ta: '', phien_ban: 1, trang_thai: 'HOAT_DONG',
    pham_vi: 'CONG_TY', don_vi_ap_dung_id: null, ten_don_vi_ap_dung: null, cap_ky: [], so_ho_so: 0,
  };

  it('hiển thị thông báo khi danh mục chức danh bị lỗi', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.chucVu.mockRejectedValue(new Error('Lỗi máy chủ kết nối CBNV'));
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    expect((await screen.findAllByText('Lỗi máy chủ kết nối CBNV')).length).toBeGreaterThan(0);
  });

  it('hiển thị thông báo khi danh mục chức danh rỗng', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.chucVu.mockResolvedValue([]);
    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));
    expect(await screen.findByText('Chưa có chức danh nào trong danh mục.')).toBeInTheDocument();
  });

  it('bảo toàn tên cấp ký ngoài danh mục khi sửa quy trình nháp', async () => {
    const nhap: QuyTrinh = {
      ...QT,
      id: 99,
      trang_thai: 'NHAP',
      ten_quy_trinh: 'Quy trình cũ',
      cap_ky: [{
        id: 1,
        cap_ky: 1,
        ten_cap_ky: 'Chuyên gia bảo hiểm',
        thu_tu: 1,
        don_vi_id: null,
        so_gio_xu_ly: 24,
        nguoi_ky: [{
          id: 10,
          nguoi_ky: 31,
          ten_nguoi_ky: 'Lê Văn Minh',
          chuc_vu_id: null,
          ten_chuc_vu: null,
          pham_vi_chuc_vu: null,
          vai_tro_ky: 'KY_CHINH',
          thu_tu: 1,
        }],
      }],
      so_ho_so: 0,
    };
    api.quyTrinh.mockResolvedValue([nhap]);
    api.chiTietQuyTrinh.mockResolvedValue(nhap);
    api.donVi.mockResolvedValue([]);
    api.chucVu.mockResolvedValue([{ id: 5, name: 'Trưởng phòng', display_order: 1 }]);
    api.suaQuyTrinh.mockResolvedValue(nhap);

    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Sửa quy trình/ }));

    const chonCapKy = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    expect(await within(chonCapKy).findByRole('option', { name: 'Chuyên gia bảo hiểm (Ngoài danh mục)' })).toBeInTheDocument();
    expect((chonCapKy as HTMLSelectElement).value).toBe('Chuyên gia bảo hiểm');

    // Lưu lại không làm mất tên cấp ký ngoài danh mục
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() => expect(api.suaQuyTrinh).toHaveBeenCalledTimes(1));
    const payload = api.suaQuyTrinh.mock.calls[0][1] as { cap_ky: Array<{ ten_cap_ky: string }> };
    expect(payload.cap_ky[0].ten_cap_ky).toBe('Chuyên gia bảo hiểm');
  });

  it('chọn chức danh cấp ký đồng bộ sang cấu hình người ký và không làm mất người ký hiện có', async () => {
    api.quyTrinh.mockResolvedValue([]);
    api.donVi.mockResolvedValue([]);
    api.danhBaCanBo.mockResolvedValue([
      { id: 31, username: 'tp_kh', ho_ten: 'Lê Văn Minh', don_vi_id: 4, don_vi_ten: 'Phòng Kế hoạch', chuc_vu_id: 5, chuc_vu_ten: 'Trưởng phòng' },
    ]);
    api.chucVu.mockResolvedValue([
      { id: 5, name: 'Trưởng phòng', display_order: 1 },
      { id: 2, name: 'Giám đốc', display_order: 2 },
    ]);
    api.taoQuyTrinh.mockResolvedValue({} as QuyTrinh);

    boc(<QuyTrinhPage />, QUAN_TRI);
    fireEvent.click(await screen.findByRole('button', { name: /Tạo quy trình/ }));

    // Nhập thông tin bắt buộc
    fireEvent.change(screen.getByRole('textbox', { name: /Mã tra cứu|Mã quy trình/ }), { target: { value: 'QT-SYNC' } });
    fireEvent.change(screen.getByRole('textbox', { name: /Tên quy trình/ }), { target: { value: 'Quy trình đồng bộ' } });

    // Thêm một người ký đích danh trước
    const oTim = screen.getByRole('textbox', { name: 'Thêm người ký' });
    fireEvent.focus(oTim);
    fireEvent.change(oTim, { target: { value: 'minh' } });
    fireEvent.click(await screen.findByRole('button', { name: /Lê Văn Minh/ }));
    expect(await screen.findByText('Lê Văn Minh')).toBeInTheDocument();

    // Chọn chức danh cho cấp ký
    const chonCapKy = await screen.findByRole('combobox', { name: /Tên cấp ký 1/ });
    await waitFor(() => expect(within(chonCapKy).getByRole('option', { name: 'Trưởng phòng' })).toBeInTheDocument());
    fireEvent.change(chonCapKy, { target: { value: 'Trưởng phòng' } });

    // Người ký hiện có không bị mất
    expect(screen.getByText('Lê Văn Minh')).toBeInTheDocument();

    // Lưu quy trình thành công
    fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
    await waitFor(() => expect(api.taoQuyTrinh).toHaveBeenCalledTimes(1));
    const payload = api.taoQuyTrinh.mock.calls[0][0] as { cap_ky: Array<{ ten_cap_ky: string; nguoi_ky: unknown[] }> };
    expect(payload.cap_ky[0].ten_cap_ky).toBe('Trưởng phòng');
    expect(payload.cap_ky[0].nguoi_ky).toHaveLength(1);
    expect(payload.cap_ky[0].nguoi_ky[0]).toEqual(expect.objectContaining({ nguoi_ky: 31 }));
  });
});

describe('TaiLieuPanel', () => {
  it('liệt kê tệp từng lượt và tải đúng lượt', async () => {
    api.tepCuaLuot.mockResolvedValue(new Blob(['%PDF-'], { type: 'application/pdf' }));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    // Tải tệp bằng thẻ <a download>: jsdom chưa hỗ trợ điều hướng, chặn click để không in cảnh báo "Not implemented"
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    boc(<TaiLieuPanel hoSo={hoSo()} />);
    expect(screen.getByText('Tệp gốc (chưa ký)')).toBeInTheDocument();
    expect(screen.queryByText('Bản đã ký (tiến trình)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Tải xuống/ }));
    await waitFor(() => expect(api.tepCuaLuot).toHaveBeenCalledWith(12, 5));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    click.mockRestore();
  });

  it('đã có chữ ký ở lượt hiện hành: có mục bản đã ký tiến trình, tải qua tep-da-ky với tên rõ nghĩa; tệp gốc vẫn tải được', async () => {
    api.tepDaKy.mockResolvedValue(new Blob(['%PDF-'], { type: 'application/pdf' }));
    URL.createObjectURL = vi.fn(() => 'blob:tep');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const co = hoSo();
    co.luot_trinh[0].cap_ky = [{ nguoi_ky: [{ trang_thai: 'DA_KY', chu_ky: { id: 1 } }] }] as never;
    boc(<TaiLieuPanel hoSo={co} />);
    expect(screen.getByText('Tệp gốc (chưa ký)')).toBeInTheDocument();
    const dongDaKy = screen.getByText('Bản đã ký (tiến trình)').closest('li') as HTMLElement;
    fireEvent.click(within(dongDaKy).getByRole('button', { name: /Tải xuống/ }));
    await waitFor(() => expect(api.tepDaKy).toHaveBeenCalledWith(12));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(click.mock.contexts[0]).toHaveProperty('download', 'ho-so-12-da-ky-tien-trinh.pdf');
    click.mockRestore();
  });

  it('chữ ký chỉ có ở lượt cũ: không hiện mục bản đã ký tiến trình (endpoint chỉ xét lượt hiện hành)', () => {
    const co = hoSo();
    const luotCu = { ...co.luot_trinh[0], id: 4, so_luot: 1,
      cap_ky: [{ nguoi_ky: [{ trang_thai: 'DA_KY', chu_ky: { id: 1 } }] }] } as never;
    co.luot_trinh = [{ ...co.luot_trinh[0], id: 5, so_luot: 2 }, luotCu];
    boc(<TaiLieuPanel hoSo={co} />);
    expect(screen.queryByText('Bản đã ký (tiến trình)')).not.toBeInTheDocument();
  });
});
