import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TaskFilterBar, { FilterDraft } from './TaskFilterBar';

const EMPTY: FilterDraft = {
  search: '',
  status: '',
  createdFrom: '',
  createdTo: '',
  dueFrom: '',
  dueTo: '',
  donViId: '',
};

// Thanh lọc tự tải danh mục phòng ban khi mở. Mặc định trả 2 phòng ban để kiểm tra ô chọn;
// từng test cần dữ liệu khác thì stub lại fetch của riêng nó.
const DON_VI = [
  { id: 7, ten: 'Ban công nghệ thông tin' },
  { id: 3, ten: 'Ban Tổng giám đốc' },
];

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(DON_VI)));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderBar(value: FilterDraft = EMPTY) {
  const onSearch = vi.fn();
  const onCreate = vi.fn();
  render(<TaskFilterBar value={value} onSearch={onSearch} onCreate={onCreate} />);
  return { onSearch, onCreate };
}

describe('TaskFilterBar — tìm kiếm tự động (debounce)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('không gọi tìm kiếm khi vừa mở trang', () => {
    const { onSearch } = renderBar();
    act(() => vi.advanceTimersByTime(1000));
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('tự tìm sau khi ngừng gõ, có cắt khoảng trắng', () => {
    const { onSearch } = renderBar();
    const box = screen.getByRole('searchbox');

    fireEvent.change(box, { target: { value: '  hợp đồng  ' } });
    expect(onSearch).not.toHaveBeenCalled(); // chưa tới hạn debounce

    act(() => vi.advanceTimersByTime(350));
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ search: 'hợp đồng' }));
  });

  it('gõ liên tục chỉ gọi một lần ở lần ngừng cuối', () => {
    const { onSearch } = renderBar();
    const box = screen.getByRole('searchbox');

    fireEvent.change(box, { target: { value: 'a' } });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(box, { target: { value: 'ab' } });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(box, { target: { value: 'abc' } });
    expect(onSearch).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(350));
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ search: 'abc' }));
  });

  it('xóa trắng ô cũng tự tìm lại để danh sách trở về đầy đủ', () => {
    const { onSearch } = renderBar({ ...EMPTY, search: 'hợp đồng' });
    const box = screen.getByRole('searchbox');

    fireEvent.change(box, { target: { value: '' } });
    act(() => vi.advanceTimersByTime(350));

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ search: '' }));
  });

  it('nhấn Enter thì tìm ngay, không chờ debounce', () => {
    const { onSearch } = renderBar();
    const box = screen.getByRole('searchbox');

    fireEvent.change(box, { target: { value: 'ngay' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ search: 'ngay' }));
  });

  it('chọn trạng thái thì tự lọc ngay lập tức', () => {
    const { onSearch } = renderBar();
    const statusSelect = screen.getByLabelText('Tình trạng');

    fireEvent.change(statusSelect, { target: { value: 'QUA_HAN' } });

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ status: 'QUA_HAN' }));
  });
});

describe('TaskFilterBar — lọc theo phòng ban', () => {
  it('đổ danh mục phòng ban vào ô chọn, kèm mục Tất cả', async () => {
    renderBar();
    const select = (await screen.findByLabelText('Phòng ban')) as HTMLSelectElement;
    const options = Array.from(select.options).map((option) => option.textContent);

    // listDonVi sắp theo bảng chữ cái tiếng Việt nên "Ban Tổng giám đốc" đứng sau.
    expect(options).toEqual(['Tất cả phòng ban', 'Ban công nghệ thông tin', 'Ban Tổng giám đốc']);
  });

  it('chọn phòng ban thì lọc ngay, gửi lên id dạng số', async () => {
    const { onSearch } = renderBar();
    const select = await screen.findByLabelText('Phòng ban');

    fireEvent.change(select, { target: { value: '7' } });

    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ donViId: 7 }));
  });

  it('chọn lại Tất cả thì bỏ lọc, gửi lên chuỗi rỗng', async () => {
    const { onSearch } = renderBar({ ...EMPTY, donViId: 7 });
    const select = await screen.findByLabelText('Phòng ban');

    fireEvent.change(select, { target: { value: '' } });

    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ donViId: '' }));
  });

  it('gọi danh mục hỏng thì ô chọn chỉ còn Tất cả, thanh lọc vẫn dùng được', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ detail: 'Không có quyền' }, 403)));
    const { onSearch } = renderBar();

    const select = (await screen.findByLabelText('Phòng ban')) as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual(['Tất cả phòng ban']);

    fireEvent.change(screen.getByLabelText('Tình trạng'), { target: { value: 'QUA_HAN' } });
    expect(onSearch).toHaveBeenCalledWith(expect.objectContaining({ status: 'QUA_HAN' }));
  });

  it('nút Xóa bộ lọc hiện khi chỉ đang lọc theo phòng ban, và xóa sạch', async () => {
    const { onSearch } = renderBar({ ...EMPTY, donViId: 7 });

    fireEvent.click(await screen.findByRole('button', { name: /Xóa bộ lọc/i }));

    expect(onSearch).toHaveBeenCalledWith({
      search: '',
      status: '',
      createdFrom: '',
      createdTo: '',
      dueFrom: '',
      dueTo: '',
      donViId: '',
    });
  });
});

describe('TaskFilterBar — lọc theo ngày, tháng, năm (#949)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 28, 9, 0, 0));
  });
  afterEach(() => vi.useRealTimers());

  function select(id: string): HTMLSelectElement {
    return document.getElementById(id) as HTMLSelectElement;
  }

  it('mặc định lọc khoảng ngày theo ngày tạo, giữ nguyên ô Từ / Đến ngày tạo', () => {
    renderBar();
    expect(select('work-filter-date-field').value).toBe('created');
    expect(select('work-filter-date-mode').value).toBe('range');
    expect(screen.getAllByText('Từ ngày tạo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Đến ngày tạo').length).toBeGreaterThan(0);
  });

  it('chọn Theo tháng thì lọc ngay tháng hiện tại; đổi sang tháng 2 năm 2027 ra đúng 28 ngày', () => {
    const { onSearch } = renderBar();

    fireEvent.change(select('work-filter-date-mode'), { target: { value: 'month' } });
    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ createdFrom: '2026-12-01', createdTo: '2026-12-31', dueFrom: '', dueTo: '' }),
    );

    fireEvent.change(select('work-filter-month'), { target: { value: '2' } });
    fireEvent.change(select('work-filter-year'), { target: { value: '2027' } });
    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ createdFrom: '2027-02-01', createdTo: '2027-02-28' }),
    );
  });

  it('chọn Theo năm theo hạn xử lý: lọc trọn năm trên dueFrom / dueTo, bỏ lọc ngày tạo', () => {
    const { onSearch } = renderBar();

    fireEvent.change(select('work-filter-date-field'), { target: { value: 'due' } });
    fireEvent.change(select('work-filter-date-mode'), { target: { value: 'year' } });
    fireEvent.change(select('work-filter-year'), { target: { value: '2025' } });

    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ createdFrom: '', createdTo: '', dueFrom: '2025-01-01', dueTo: '2025-12-31' }),
    );
  });

  it('đổi mốc thời gian khi đang lọc thì chuyển khoảng ngày sang mốc mới và lọc lại', () => {
    const { onSearch } = renderBar({ ...EMPTY, createdFrom: '2026-12-01', createdTo: '2026-12-31' });
    expect(select('work-filter-date-mode').value).toBe('month');
    expect(select('work-filter-month').value).toBe('12');

    fireEvent.change(select('work-filter-date-field'), { target: { value: 'due' } });

    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ createdFrom: '', createdTo: '', dueFrom: '2026-12-01', dueTo: '2026-12-31' }),
    );
  });

  it('mở lại trang đang lọc trọn năm theo hạn xử lý thì hiện đúng kiểu lọc cũ', () => {
    renderBar({ ...EMPTY, dueFrom: '2026-01-01', dueTo: '2026-12-31' });
    expect(select('work-filter-date-field').value).toBe('due');
    expect(select('work-filter-date-mode').value).toBe('year');
    expect(select('work-filter-year').value).toBe('2026');
    expect(screen.getByRole('button', { name: /Xóa bộ lọc/i })).toBeInTheDocument();
  });

  it('khoảng hạn xử lý ngược thì báo lỗi theo đúng nhãn hạn xử lý, không gọi tìm kiếm', () => {
    const { onSearch } = renderBar({ ...EMPTY, dueFrom: '2026-12-20', dueTo: '2026-12-10' });

    fireEvent.click(screen.getByRole('button', { name: /Tìm kiếm/ }));

    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByText(/"Từ hạn xử lý" \(20\/12\/2026\) đang sau "Đến hạn xử lý" \(10\/12\/2026\)/)).toBeInTheDocument();
  });
});

describe('TaskFilterBar — nút Thêm công việc theo quyền', () => {
  it('hiện nút khi có quyền (mặc định)', () => {
    render(<TaskFilterBar value={EMPTY} onSearch={vi.fn()} onCreate={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Thêm công việc/i })).toBeInTheDocument();
  });

  it('ẩn hẳn nút khi canCreate=false', () => {
    render(<TaskFilterBar value={EMPTY} onSearch={vi.fn()} onCreate={vi.fn()} canCreate={false} />);
    expect(screen.queryByRole('button', { name: /Thêm công việc/i })).not.toBeInTheDocument();
  });
});
