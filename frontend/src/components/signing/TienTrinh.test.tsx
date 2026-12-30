import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { LuotTrinh, NguoiKyLuot } from '@lib/signing/types';
import TienTrinh from './TienTrinh';

const nguoi = (id: number, them: Partial<NguoiKyLuot> = {}) => ({
  id, nguoi_ky: id, ten_nguoi_ky: `Người ${id}`, ten_chuc_vu: null, vai_tro_ky: 'KY_CHINH',
  trang_thai: 'CHO_KY', cau_hinh_nguoi_ky_id: 9, la_nhom_dai_dien: true, thoi_diem_mo: null,
  ngay_ky: null, ly_do_tu_choi: '', chu_ky: null, ...them,
}) as NguoiKyLuot;

const luot = (ds: NguoiKyLuot[]) => ({
  trang_thai: 'CHO_KY',
  cap_ky: [{ id: 1, cap_ky: 1, ten_cap_ky: 'Trưởng phòng', trang_thai: 'DANG_KY', han_xu_ly: null, nguoi_ky: ds }],
}) as unknown as LuotTrinh;

describe('TienTrinh: cấp đông người ký', () => {
  it('thu gọn còn 3 người, vẫn hiện người đang xem, bấm thì xem hết rồi thu lại', () => {
    render(<TienTrinh luot={luot([1, 2, 3, 4, 5, 6].map((i) => nguoi(i)))} toiId={6} />);
    expect(screen.getAllByText(/^Người \d$/).map((e) => e.textContent)).toEqual(['Người 1', 'Người 2', 'Người 6']);
    expect(screen.getByText('Một người trong 6 người dưới đây ký là đủ.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm (+3)' }));
    expect(screen.getAllByText(/^Người \d$/)).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
    expect(screen.getAllByText(/^Người \d$/)).toHaveLength(3);
  });

  it('người đã ký luôn hiện; cấp ít người không có nút', () => {
    const { unmount } = render(<TienTrinh luot={luot([nguoi(1), nguoi(2), nguoi(3), nguoi(4),
      nguoi(5, { trang_thai: 'DA_KY' })])} />);
    expect(screen.getByText('Người 5')).toBeTruthy();
    unmount();
    render(<TienTrinh luot={luot([nguoi(1), nguoi(2)])} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
