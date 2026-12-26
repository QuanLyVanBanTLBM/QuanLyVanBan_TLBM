import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import OChonTim from './OChonTim';

const MUC = [
  { value: '1', nhan: 'Ban Đầu tư' },
  { value: '2', nhan: 'Ban Bồi thường' },
  { value: '3', nhan: 'Ban Kế toán', khongChonDuoc: true },
];

function dung(onDoi = vi.fn(), onSubmit = vi.fn()) {
  function Thu() {
    const [v, setV] = useState('');
    return (
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <label>Đơn vị<OChonTim value={v} nhanRong="Tất cả" muc={MUC} onDoi={(x) => { setV(x); onDoi(x); }} /></label>
      </form>
    );
  }
  render(<Thu />);
  return { o: screen.getByRole('combobox'), onDoi, onSubmit };
}
const ten = () => screen.queryAllByRole('option').map((x) => x.textContent);

describe('OChonTim', () => {
  it('gõ không dấu để lọc, bấm chọn thì đóng danh sách và hiện nhãn đã chọn', () => {
    const { o, onDoi } = dung();
    fireEvent.click(o);
    expect(ten()).toEqual(['Tất cả', 'Ban Đầu tư', 'Ban Bồi thường', 'Ban Kế toán']);
    fireEvent.change(o, { target: { value: 'dau tu' } });
    expect(ten()).toEqual(['Ban Đầu tư']);
    fireEvent.click(screen.getByRole('option'));
    expect(onDoi).toHaveBeenCalledWith('1');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(o).toHaveValue('Ban Đầu tư');
  });

  it('chọn bằng bàn phím không gửi form; Esc và rời ô giữ lựa chọn cũ', () => {
    const { o, onDoi } = dung();
    fireEvent.change(o, { target: { value: 'ban' } });
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    fireEvent.keyDown(o, { key: 'ArrowDown' });
    // fireEvent trả false khi phím Enter đã bị chặn hành vi mặc định (gửi form)
    expect(fireEvent.keyDown(o, { key: 'Enter' })).toBe(false);
    expect(onDoi).toHaveBeenCalledExactlyOnceWith('2');
    fireEvent.change(o, { target: { value: 'xyz' } });
    expect(screen.getByText('Không có mục phù hợp.')).toBeInTheDocument();
    fireEvent.keyDown(o, { key: 'Escape' });
    expect(o).toHaveValue('Ban Bồi thường');
    fireEvent.change(o, { target: { value: 'xyz' } });
    fireEvent.blur(o);
    expect(o).toHaveValue('Ban Bồi thường');
  });

  it('không chọn được mục bị khóa; chọn lại mục rỗng thì bỏ chọn', () => {
    const { o, onDoi } = dung();
    fireEvent.click(o);
    fireEvent.click(screen.getByRole('option', { name: 'Ban Kế toán' }));
    expect(onDoi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('option', { name: 'Ban Đầu tư' }));
    fireEvent.click(o);
    fireEvent.click(screen.getByRole('option', { name: 'Tất cả' }));
    expect(onDoi).toHaveBeenLastCalledWith('');
  });
});
