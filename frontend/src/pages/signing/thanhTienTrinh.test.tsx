/** Thanh tiến trình ký: trên danh sách hồ sơ (chấm, khung thông tin) và khi chọn quy trình lúc tạo hồ sơ. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChiTietNhanh from '@components/signing/ChiTietNhanh';
import { signingApi } from '@lib/signing/api';
import { SigningContext } from '@lib/signing/hooks';
import ThanhTienTrinh from '@components/signing/ThanhTienTrinh';
import { capTuHoSo, trangThaiChang, type CapThanh } from '@lib/signing/tienTrinh';
import type { CapTienTrinh, HoSo, NguoiDungHienTai, QuyTrinh } from '@lib/signing/types';
import DanhSachPage from './DanhSachPage';
import TaoHoSoPage from './TaoHoSoPage';
import { chonMuc } from '../../test/chonMuc';

vi.mock('@lib/signing/api', async () => {
  const actual = await vi.importActual<typeof import('@lib/signing/api')>('@lib/signing/api');
  return { ...actual, signingApi: {
    thongKe: vi.fn(), danhSach: vi.fn(), quyTrinh: vi.fn(), timVanBanDi: vi.fn(), chiTietVanBanDi: vi.fn(),
    donViApDungHoSo: vi.fn(), danhSachBan: vi.fn(),
  } };
});
vi.mock('@components/signing/BoLocHoSo', () => ({ default: () => null }));
vi.mock('@components/signing/ChiTietNhanh', () => ({ default: vi.fn(() => <div>xem-nhanh</div>) }));
const api = vi.mocked(signingApi);

const TOI: NguoiDungHienTai = {
  id: 3, ten: 'Văn thư', don_vi_id: 1, la_quan_tri: false, la_lanh_dao_don_vi: false,
  quyen: { view_trinhky: true, add_trinhky: true },
};

const nguoi = (id: number, ten: string, trang_thai: 'CHO_KY' | 'DA_KY' | 'TU_CHOI', mo: boolean) => ({
  id, ten_nguoi_ky: ten, ten_chuc_vu: 'Trưởng phòng', trang_thai,
  thoi_diem_mo: mo ? '2026-12-01T01:00:00Z' : null, ngay_ky: null,
});

const TIEN_TRINH: CapTienTrinh[] = [
  { cap_ky: 1, ten_cap_ky: 'Kiểm tra', trang_thai: 'HOAN_THANH', nguoi_ky: [nguoi(1, 'Nguyễn An', 'DA_KY', true)] },
  { cap_ky: 2, ten_cap_ky: 'Thẩm định', trang_thai: 'DANG_KY', nguoi_ky: [nguoi(2, 'Trần Bình', 'CHO_KY', true)] },
  { cap_ky: 3, ten_cap_ky: 'Phê duyệt', trang_thai: 'CHUA_MO', nguoi_ky: [nguoi(3, 'Lê Chi', 'CHO_KY', false)] },
];

const HO_SO = {
  id: 7, van_ban_id: 1, van_ban: { so_hieu: '1/TTr', trich_yeu: 'Mua sắm' }, ten_quy_trinh: 'Duyệt', trang_thai: 'CHO_KY',
  trang_thai_luot: 'CHO_KY', han_chot: null, ten_nguoi_tao: 'Văn thư', qua_han: false,
  dang_cho: [{ id: 2, nguoi_ky: 2, ten_nguoi_ky: 'Trần Bình', vai_tro_ky: 'KY_CHINH' }], tien_trinh: TIEN_TRINH,
} as unknown as HoSo;

const trongKhung = (nut: React.ReactNode) => render(
  <MemoryRouter><SigningContext.Provider value={{ toi: TOI, dangTai: false, loi: null, taiLai: () => {} } as never}>{nut}</SigningContext.Provider></MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  api.thongKe.mockResolvedValue({ tat_ca: 1, cho_ky: 1, qua_han: 0, hoan_thanh: 0, tra_lai: 0 });
  api.danhSach.mockResolvedValue({ count: 1, next: null, previous: null, results: [HO_SO] });
  api.timVanBanDi.mockResolvedValue([]);
  api.danhSachBan.mockResolvedValue([{ id: 1, ten: 'Ban CNTT' }]);
});

describe('trạng thái của một chặng', () => {
  const cap = (trang_thai: CapTienTrinh['trang_thai'], nk: 'CHO_KY' | 'TU_CHOI' = 'CHO_KY'): CapTienTrinh => (
    { cap_ky: 1, ten_cap_ky: 'A', trang_thai, nguoi_ky: [nguoi(1, 'X', nk, true)] });

  it('phân biệt đã xong, đang ký, chưa tới, từ chối, trả sửa và không cần ký', () => {
    expect(trangThaiChang(cap('HOAN_THANH'), 'TU_CHOI')).toBe('xong');
    expect(trangThaiChang(cap('DANG_KY'), 'CHO_KY')).toBe('dang');
    expect(trangThaiChang(cap('CHUA_MO'), 'CHO_KY')).toBe('cho');
    expect(trangThaiChang(cap('DANG_KY', 'TU_CHOI'), 'TU_CHOI')).toBe('tu_choi');
    expect(trangThaiChang(cap('TAM_DUNG'), 'YEU_CAU_SUA')).toBe('tra_sua');
    expect(trangThaiChang(cap('CHUA_MO'), 'HUY')).toBe('huy');
  });
});

describe('khóa của các chặng', () => {
  it('hai cấp cùng số cấp vẫn có khóa riêng', () => {
    const trung: CapTienTrinh[] = [
      { ...TIEN_TRINH[0], cap_ky: 1 }, { ...TIEN_TRINH[1], cap_ky: 1 },
    ];
    const khoa = capTuHoSo(trung, 'CHO_KY', (k) => k).map((c) => c.khoa);
    expect(new Set(khoa).size).toBe(2);
  });
});

describe('thanh tiến trình trên danh sách hồ sơ', () => {
  const chamCuaBang = async () => within(await screen.findByRole('table')).getAllByRole('button', { name: /Cấp \d/ });

  it('mỗi cấp một chấm, đánh dấu cấp đang ký; rê chuột hiện người ký và chức vụ', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = await chamCuaBang();
    expect(cham).toHaveLength(3);
    expect(cham[1]).toHaveAttribute('aria-current', 'step');
    expect(cham[0]).not.toHaveAttribute('aria-current');

    fireEvent.mouseEnter(cham[2]);
    const khung = screen.getByRole('tooltip');
    expect(khung).toHaveTextContent('Lê Chi');
    expect(khung).toHaveTextContent('Trưởng phòng');
    expect(khung).toHaveTextContent('Cấp 3: Phê duyệt');
    fireEvent.mouseLeave(cham[2]);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('bấm vào chấm chỉ mở khung thông tin, không mở hộp xem nhanh của dòng', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = await chamCuaBang();
    fireEvent.click(cham[0]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Nguyễn An');
    fireEvent.click(screen.getByRole('tooltip'));
    expect(vi.mocked(ChiTietNhanh)).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('chạm ra ngoài thì đóng khung, chạm vào khung thì giữ nguyên', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = await chamCuaBang();
    fireEvent.click(cham[0]);
    fireEvent.pointerDown(screen.getByRole('tooltip'));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('trên màn cảm ứng chạm lại vào chấm đang mở thì đóng, không bị mouseenter giả lập mở lại', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = await chamCuaBang();
    fireEvent.pointerDown(cham[1], { pointerType: 'touch' });
    fireEvent.mouseEnter(cham[1]);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(cham[1]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Trần Bình');
    fireEvent.pointerDown(cham[1], { pointerType: 'touch' });
    fireEvent.click(cham[1]);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('chữ số trong chấm dùng cỡ chữ chuẩn, không dùng cỡ pixel cứng', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = await chamCuaBang();
    const so = cham[2].querySelector('span') as HTMLElement;
    expect(so).toHaveClass('text-xs');
    expect(so.className).not.toMatch(/text-\[\d+px\]/);
  });
});

describe('xem quy trình khi tạo hồ sơ', () => {
  const QUY_TRINH = {
    id: 4, ten_quy_trinh: 'Duyệt mua sắm', pham_vi: 'CONG_TY', don_vi_ap_dung_id: null,
    cap_ky: [
      { id: 12, cap_ky: 2, ten_cap_ky: 'Phê duyệt', thu_tu: 2, nguoi_ky: [
        { id: 32, nguoi_ky: null, ten_nguoi_ky: null, ten_chuc_vu: 'Giám đốc đơn vị', pham_vi_chuc_vu: 'TOAN_CO_QUAN' }] },
      { id: 11, cap_ky: 1, ten_cap_ky: 'Kiểm tra', thu_tu: 1, nguoi_ky: [
        { id: 31, nguoi_ky: 9, ten_nguoi_ky: 'Phạm Dung', chuc_vu_nguoi_ky: 'Kế toán trưởng', ten_chuc_vu: null, pham_vi_chuc_vu: null }] },
    ],
  } as unknown as QuyTrinh;

  it('chọn quy trình thì hiện đủ các cấp theo thứ tự, người ký kèm chức vụ hoặc chức vụ kèm phạm vi', async () => {
    api.quyTrinh.mockResolvedValue([QUY_TRINH]);
    trongKhung(<TaoHoSoPage />);
    await screen.findByRole('combobox', { name: /Quy trình ký/ });
    expect(screen.queryByRole('list', { name: 'Tiến trình ký' })).toBeNull();

    const chonQuyTrinh = screen.getByRole('combobox', { name: /Quy trình ký/ });
    await chonMuc(chonQuyTrinh, '4');
    const thanh = screen.getByRole('list', { name: 'Tiến trình ký' });
    expect(thanh).toHaveTextContent(/Kiểm tra.*Phạm Dung.*Kế toán trưởng.*Phê duyệt.*Giám đốc đơn vị.*Toàn cơ quan/);

    await chonMuc(chonQuyTrinh, '');
    expect(screen.queryByRole('list', { name: 'Tiến trình ký' })).toBeNull();
  });
});

describe('bố cục thanh đầy đủ theo số cấp', () => {
  const capGia = (n: number): CapThanh[] => Array.from({ length: n }, (_, i) => ({
    khoa: `${i}-${i + 1}`, cap_ky: i + 1, ten_cap_ky: `Cấp-${i + 1}`,
    nguoi: [{ khoa: `n${i}`, ten: `Người ${i + 1}`, phu: `Chức vụ ${i + 1}` }],
  }));
  const ve = (n: number) => trongKhung(<ThanhTienTrinh cap={capGia(n)} dayDu />);

  it('dưới 5 cấp: chấm nằm ngang, tên người và chức vụ (dưới tên) nằm ngay dưới từng chấm', () => {
    const { container } = ve(4);
    expect(container.querySelector('[data-bo-cuc="duoi-cham"]')).not.toBeNull();
    const muc = within(screen.getByRole('list', { name: 'Tiến trình ký' })).getAllByRole('listitem');
    expect(muc).toHaveLength(4);
    const dau = muc[0];
    const ten = within(dau).getByText('Người 1');
    const chucVu = within(dau).getByText('Chức vụ 1');
    expect(ten.compareDocumentPosition(chucVu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ten.parentElement).toBe(chucVu.parentElement);
    expect(ten.tagName).toBe('DIV');
    expect(chucVu.tagName).toBe('DIV');
    expect(muc[3]).toHaveTextContent('Người 4');
  });

  it('từ 5 cấp: hàng chấm ngang, tên cấp, người ký và chức vụ liệt kê dọc bên dưới', () => {
    const { container } = ve(5);
    expect(container.querySelector('[data-bo-cuc="liet-ke-doc"]')).not.toBeNull();
    expect(container.querySelector('[data-bo-cuc="duoi-cham"]')).toBeNull();
    const hang = container.querySelector('ol[aria-hidden="true"]') as HTMLElement;
    expect(hang.querySelectorAll('li')).toHaveLength(5);
    expect(hang).not.toHaveTextContent('Người 1');
    const muc = Array.from(screen.getByRole('list', { name: 'Tiến trình ký' }).children);
    expect(muc).toHaveLength(5);
    expect(muc[0]).toHaveTextContent('Cấp 1: Cấp-1');
    expect(muc[4]).toHaveTextContent('Người 5 · Chức vụ 5');
  });

  it('ranh giới: 4 cấp xếp dưới chấm, 5 cấp xếp dọc; cấp chưa có người ký có thông báo', () => {
    const cap = capGia(4);
    cap[1] = { ...cap[1], nguoi: [] };
    const { container } = trongKhung(<ThanhTienTrinh cap={cap} dayDu />);
    expect(container.querySelector('[data-bo-cuc="duoi-cham"]')).not.toBeNull();
    expect(screen.getByText('Chưa có người ký')).toBeInTheDocument();
  });
});

describe('căn hàng khi tên cấp dài', () => {
  it('các cột dùng chung hàng của lưới để tên cấp và người ký luôn ngang nhau', () => {
    const cap: CapThanh[] = [
      { khoa: 'a', cap_ky: 1, ten_cap_ky: 'Giám đốc', nguoi: [{ khoa: 'n1', ten: 'A', phu: 'X' }] },
      { khoa: 'b', cap_ky: 2, ten_cap_ky: 'Phó Tổng Giám đốc điều hành rất dài', nguoi: [{ khoa: 'n2', ten: 'B', phu: 'Y' }] },
    ];
    const { container } = trongKhung(<ThanhTienTrinh cap={cap} dayDu />);
    const luoi = container.querySelector('[data-bo-cuc="duoi-cham"]') as HTMLElement;
    expect(luoi).toHaveClass('grid');
    expect(luoi.style.gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    luoi.querySelectorAll(':scope > li').forEach((li) => {
      expect(li).toHaveClass('grid-rows-subgrid', 'row-span-3');
      expect(li.children).toHaveLength(3);
    });
  });
});

describe('cỡ số cấp trong khối xem trước quy trình', () => {
  it('chấm số dùng cỡ lớn h-8 w-8 và chữ text-sm, ở cả hai bố cục', () => {
    for (const n of [4, 5]) {
      const cap: CapThanh[] = Array.from({ length: n }, (_, i) => ({
        khoa: `${i}`, cap_ky: i + 1, ten_cap_ky: `C${i + 1}`, nguoi: [],
      }));
      const { container, unmount } = trongKhung(<ThanhTienTrinh cap={cap} dayDu />);
      const so = Array.from(container.querySelectorAll('span')).filter((e) => e.textContent === '1' && e.className.includes('rounded-full'));
      expect(so).toHaveLength(1);
      expect(so[0]).toHaveClass('h-8', 'w-8', 'text-sm');
      unmount();
    }
  });
});

describe('gọn khi một cấp có nhiều người ký', () => {
  const NHIEU = Array.from({ length: 15 }, (_, i) => nguoi(100 + i, `Trưởng phòng số ${i + 1}`, 'CHO_KY', true));
  const HO_SO_NHIEU = {
    ...HO_SO,
    tien_trinh: [TIEN_TRINH[0], { cap_ky: 2, ten_cap_ky: 'Trưởng phòng', trang_thai: 'DANG_KY', nguoi_ky: NHIEU }, TIEN_TRINH[2]],
    dang_cho: NHIEU.map((n) => ({ id: n.id, nguoi_ky: n.id, ten_nguoi_ky: n.ten_nguoi_ky, vai_tro_ky: 'KY_CHINH' })),
  } as unknown as HoSo;

  beforeEach(() => {
    api.danhSach.mockResolvedValue({ count: 1, next: null, previous: null, results: [HO_SO_NHIEU] });
  });

  it('cột Đang chờ chỉ ghi người đầu tiên và +N cho những người còn lại', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const bang = within(await screen.findByRole('table'));
    expect(await bang.findByText('Trưởng phòng số 1 +14')).toBeInTheDocument();
    expect(bang.queryByText(/Trưởng phòng số 2\b/)).toBeNull();
  });

  it('khung rê chuột chỉ liệt kê 3 người, phần còn lại gộp thành "+12 người khác"', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = within(await screen.findByRole('table')).getAllByRole('button', { name: /Cấp \d/ });
    fireEvent.mouseEnter(cham[1]);
    const khung = screen.getByRole('tooltip');
    expect(within(khung).getAllByRole('listitem')).toHaveLength(4);
    expect(khung).toHaveTextContent('+12 người khác');
    expect(khung).not.toHaveTextContent('Trưởng phòng số 4');
    // Cả cấp cùng chờ ký thì không lặp dòng trạng thái cho từng người
    expect(khung.querySelectorAll('li .block')).toHaveLength(0);
  });

  it('chấm cấp đang ký dùng màu chính, không dùng màu đỏ của từ chối', async () => {
    trongKhung(<DanhSachPage hop="tat_ca" />);
    const cham = within(await screen.findByRole('table')).getAllByRole('button', { name: /Cấp \d/ });
    const so = cham[1].querySelector('span') as HTMLElement;
    expect(so.className).toMatch(/bg-primary/);
    expect(so.className).not.toMatch(/danger/);
  });
});
