/** Đơn vị phòng ban phối hợp và chuyển hồ sơ giữa các đơn vị phòng ban (#901). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ChonDonViPhoiHop from '@components/signing/ChonDonViPhoiHop';
import ChuyenDonViPanel, { NhanPhienBan } from '@components/signing/ChuyenDonViPanel';
import { signingApi } from '@lib/signing/api';
import type { HoSoChiTiet } from '@lib/signing/types';
import { chonMuc } from '../../test/chonMuc';

const DON_VI = [{ id: 1, ten: 'Phòng A' }, { id: 2, ten: 'Phòng Bảo tồn' }, { id: 3, ten: 'Phòng C' }];
const HO_SO = { id: 7, don_vi: 1, so_ban_chuyen: 1, chuyen_don_vi: null, chuoi_phien_ban: [], thao_tac: {} } as unknown as HoSoChiTiet;
const CHUYEN = { ten_don_vi_nhan: 'Phòng C', ghi_chu: '', created_at: '2026-12-22T03:00:00Z', da_tiep_nhan: false };

function ViTri() {
  const l = useLocation();
  return <div data-testid="vi-tri">{l.pathname + l.search}</div>;
}

const dung = (hoSo: Partial<HoSoChiTiet>, onXong = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={['/approvals/7']}>
      <ViTri />
      <Routes><Route path="*" element={<ChuyenDonViPanel hoSo={{ ...HO_SO, ...hoSo }} onXong={onXong} />} /></Routes>
    </MemoryRouter>,
  );
  return onXong;
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(signingApi, 'danhSachBan').mockResolvedValue(DON_VI as never);
});

describe('ChonDonViPhoiHop', () => {
  function Khung() {
    const [chon, setChon] = useState<number[]>([]);
    return <><ChonDonViPhoiHop dsDonVi={DON_VI as never} donViChinh="1" chon={chon} onDoi={setChon} /><output>{chon.join(',')}</output></>;
  }

  it('chọn nhiều đơn vị, lọc không dấu, bỏ chọn và không liệt kê đơn vị chính', () => {
    render(<Khung />);
    fireEvent.click(screen.getByRole('button', { name: 'Chọn đơn vị phối hợp' }));
    expect(screen.queryByLabelText('Phòng A')).toBeNull();
    fireEvent.click(screen.getByLabelText('Phòng C'));
    fireEvent.change(screen.getByLabelText('Tìm đơn vị phòng ban…'), { target: { value: 'bao ton' } });
    expect(screen.queryByLabelText('Phòng C')).toBeNull();
    fireEvent.click(screen.getByLabelText('Phòng Bảo tồn'));
    expect(screen.getByRole('status').textContent).toBe('3,2');
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ Phòng C' }));
    expect(screen.getByRole('status').textContent).toBe('2');
  });
});

describe('ChuyenDonViPanel', () => {
  it('không hiện khi hồ sơ không liên quan chuyển đơn vị', () => {
    dung({});
    expect(screen.queryByText('Chuyển đơn vị phòng ban')).toBeNull();
  });

  it('chuyển sang đơn vị khác, không cho chọn đơn vị hiện tại', async () => {
    const moi = { ...HO_SO, chuyen_don_vi: CHUYEN };
    const goi = vi.spyOn(signingApi, 'chuyenDonVi').mockResolvedValue(moi);
    const onXong = dung({ thao_tac: { chuyen_don_vi: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang đơn vị phòng ban khác' }));
    fireEvent.click(await screen.findByLabelText('Đơn vị phòng ban nhận'));
    await screen.findByRole('option', { name: 'Phòng C' });
    expect(screen.queryByRole('option', { name: 'Phòng A' })).toBeNull();
    await chonMuc(screen.getByLabelText('Đơn vị phòng ban nhận'), '3');
    fireEvent.change(screen.getByLabelText('Ghi chú chuyển'), { target: { value: ' xử lý tiếp ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển hồ sơ' }));
    await waitFor(() => expect(onXong).toHaveBeenCalledWith(moi));
    expect(goi).toHaveBeenCalledWith(7, { don_vi_nhan: 3, ghi_chu: 'xử lý tiếp' });
  });

  it('tiếp nhận tạo v2 rồi mở bước hoàn thiện hồ sơ nháp', async () => {
    vi.spyOn(signingApi, 'quyTrinh').mockResolvedValue([{ id: 5, ten_quy_trinh: 'QT chung', pham_vi: 'CONG_TY' }] as never);
    const goi = vi.spyOn(signingApi, 'tiepNhanChuyenDonVi').mockResolvedValue({ ...HO_SO, id: 9 });
    dung({ chuyen_don_vi: CHUYEN, thao_tac: { tiep_nhan: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp nhận hồ sơ' }));
    await chonMuc(await screen.findByRole('combobox'), '5');
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp nhận và tạo v2' }));
    await waitFor(() => expect(screen.getByTestId('vi-tri').textContent).toBe('/approvals/tao-moi?ho_so=9'));
    expect(goi).toHaveBeenCalledWith(7, 5);
  });

  it('thu hồi cần xác nhận; liệt kê phiên bản người dùng xem được', async () => {
    const goi = vi.spyOn(signingApi, 'thuHoiChuyenDonVi').mockResolvedValue(HO_SO);
    const onXong = dung({
      chuyen_don_vi: CHUYEN, thao_tac: { thu_hoi_chuyen: true },
      chuoi_phien_ban: [
        { id: 6, so_ban_chuyen: 1, ten_don_vi: 'Phòng Bảo tồn', trang_thai: 'HOAN_THANH' },
        { id: 7, so_ban_chuyen: 2, ten_don_vi: 'Phòng A', trang_thai: 'HOAN_THANH' }],
    });
    expect(screen.getByRole('link', { name: /Phòng Bảo tồn/ }).getAttribute('href')).toBe('/approvals/6');
    fireEvent.click(screen.getByRole('button', { name: 'Thu hồi lượt chuyển' }));
    expect(goi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(onXong).toHaveBeenCalledWith(HO_SO));
  });

  it('đơn vị nhận trả lại phải ghi lý do, xong thì về danh sách', async () => {
    const goi = vi.spyOn(signingApi, 'traLaiChuyenDonVi').mockResolvedValue(undefined);
    dung({ chuyen_don_vi: CHUYEN, thao_tac: { tra_lai_chuyen: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại hồ sơ' }));
    const nut = screen.getByRole('button', { name: 'Trả lại đơn vị chuyển' });
    expect((nut as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Lý do trả lại'), { target: { value: ' nhầm phòng ' } });
    fireEvent.click(nut);
    await waitFor(() => expect(screen.getByTestId('vi-tri').textContent).toBe('/approvals'));
    expect(goi).toHaveBeenCalledWith(7, 'nhầm phòng');
  });
});

describe('NhanPhienBan', () => {
  it('chỉ hiện khi hồ sơ nằm trong chuỗi chuyển đơn vị', () => {
    const { rerender, container } = render(<NhanPhienBan hoSo={{ so_ban_chuyen: 1, chuyen_don_vi: null }} />);
    expect(container.textContent).toBe('');
    rerender(<NhanPhienBan hoSo={{ so_ban_chuyen: 2, chuyen_don_vi: null }} />);
    expect(container.textContent).toBe('v2');
  });
});
