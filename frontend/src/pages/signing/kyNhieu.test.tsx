/** Ký nhiều hồ sơ: chỉ chọn được hồ sơ đã xem hết trang, sai PIN thì dừng, lỗi riêng của một hồ sơ thì ký tiếp hồ sơ sau. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@lib/apiClient';
import { signingApi } from '@lib/signing/api';
import { SigningContext } from '@lib/signing/hooks';
import type { HoSo, HoSoChiTiet, NguoiDungHienTai } from '@lib/signing/types';
import KyNhieuPage from './KyNhieuPage';

vi.mock('@lib/signing/api', async () => {
  const actual = await vi.importActual<typeof import('@lib/signing/api')>('@lib/signing/api');
  return { ...actual, signingApi: { danhSach: vi.fn(), chiTiet: vi.fn(), tepGoc: vi.fn(), ky: vi.fn() } };
});
vi.mock('@lib/signing/hash', () => ({ sha256Hex: vi.fn().mockResolvedValue('bam') }));
vi.mock('@lib/signing/pdf', () => ({
  moPdf: vi.fn().mockResolvedValue({ numPages: 2 }),
  veTrang: vi.fn(() => ({ xong: Promise.resolve(), huy: vi.fn() })),
  laLoiHuyVe: () => false,
}));
const api = vi.mocked(signingApi);

class RoGiaLap {
  constructor(private cb: ResizeObserverCallback) {}
  observe() {
    this.cb([{ contentRect: { width: 600 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = RoGiaLap as unknown as typeof ResizeObserver;

const TOI = { id: 5, ten: 'Trưởng phòng', quyen: { sign_trinhky: true }, ky_bang_otp: false } as unknown as NguoiDungHienTai;
const hoSo = (id: number) => ({ id, van_ban: { trich_yeu: `Tờ trình ${id}` }, ten_nguoi_tao: 'Văn thư' }) as unknown as HoSo;
const loiMay = (status: number, code: string) => new ApiError(status, { code, detail: code });

function boc(toi = TOI) {
  return render(
    <MemoryRouter>
      <SigningContext.Provider value={{ toi, taiLaiToi: () => undefined }}><KyNhieuPage /></SigningContext.Provider>
    </MemoryRouter>,
  );
}

const oChon = (id: number) => screen.getByLabelText(`Chọn ký: Tờ trình ${id}`);

async function xemVaChon(id: number) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Tờ trình ${id}`) }));
  await screen.findByText('Đã xem 1/2 trang');
  expect(oChon(id)).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
  await waitFor(() => expect(oChon(id)).toBeEnabled());
  fireEvent.click(oChon(id));
}

function nhapPin() {
  fireEvent.click(screen.getByRole('button', { name: /^Ký \d hồ sơ đã chọn$/ }));
  const hop = screen.getByRole('dialog');
  fireEvent.change(within(hop).getByLabelText(/PIN/), { target: { value: '123456' } });
  fireEvent.click(within(hop).getByRole('button', { name: 'Ký duyệt' }));
}

describe('KyNhieuPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.danhSach.mockResolvedValue({ count: 2, next: null, previous: null, results: [hoSo(1), hoSo(2)] });
    api.chiTiet.mockImplementation((id) => Promise.resolve({
      ...hoSo(id), luot_trinh: [{ id, ma_bam_tai_lieu: 'bam', cap_ky: [], yeu_cau_sua: [] }],
    } as unknown as HoSoChiTiet));
    api.tepGoc.mockResolvedValue({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) } as unknown as Blob);
  });

  it('chỉ chọn được hồ sơ đã xem hết trang và ký từng hồ sơ bằng một lần nhập PIN', async () => {
    api.ky.mockResolvedValue({} as HoSoChiTiet);
    boc();
    await screen.findByText('Tờ trình 1');
    expect(oChon(1)).toBeDisabled();
    await xemVaChon(1);
    await xemVaChon(2);
    nhapPin();
    expect(await screen.findByText('Đã ký 2 hồ sơ.')).toBeInTheDocument();
    expect(api.ky.mock.calls.map((c) => [c[0], c[2]])).toEqual([1, 2].map((id) => [id,
      { hash_tai_lieu: 'bam', pin: '123456', ghi_chu_ky: '' }]));
    expect(api.ky.mock.calls[0][1]).not.toBe(api.ky.mock.calls[1][1]);
  });

  it('sai PIN thì dừng, không thử hồ sơ còn lại; thử lại dùng khóa cũ', async () => {
    api.ky.mockRejectedValueOnce(loiMay(400, 'pin_khong_dung')).mockResolvedValue({} as HoSoChiTiet);
    boc();
    await screen.findByText('Tờ trình 1');
    await xemVaChon(1);
    await xemVaChon(2);
    nhapPin();
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeInTheDocument());
    expect(api.ky).toHaveBeenCalledTimes(1);
    const hop = screen.getByRole('dialog');
    fireEvent.change(within(hop).getByLabelText(/PIN/), { target: { value: '654321' } });
    fireEvent.click(within(hop).getByRole('button', { name: 'Ký duyệt' }));
    expect(await screen.findByText('Đã ký 2 hồ sơ.')).toBeInTheDocument();
    expect(api.ky.mock.calls[1][1]).toBe(api.ky.mock.calls[0][1]);
  });

  it('hồ sơ vừa được người khác xử lý thì báo riêng và vẫn ký hồ sơ sau', async () => {
    api.ky.mockRejectedValueOnce(loiMay(409, 'luot_trinh_khong_cho_ky')).mockResolvedValue({} as HoSoChiTiet);
    boc();
    await screen.findByText('Tờ trình 1');
    await xemVaChon(1);
    await xemVaChon(2);
    nhapPin();
    expect(await screen.findByText('Đã ký 1 hồ sơ.')).toBeInTheDocument();
    expect(screen.getByText(/1 hồ sơ chưa ký được/)).toBeInTheDocument();
  });

  it('tài khoản ký bằng OTP không dùng được', () => {
    boc({ ...TOI, ky_bang_otp: true });
    expect(screen.getByText(/Tài khoản ký bằng OTP ký từng hồ sơ/)).toBeInTheDocument();
    expect(api.danhSach).not.toHaveBeenCalled();
  });
});
