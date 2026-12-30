import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import authService from '@lib/authService';
import TasksPage from './TasksPage';

// Hai trang con gọi API thật; ở đây chỉ cần biết trang nào đang hiển thị.
vi.mock('./TaskDetailPage', () => ({
  default: ({ taskId, onBack, backLabel }: { taskId: number; onBack: () => void; backLabel?: string }) => (
    <div>
      <span data-testid="detail">Chi tiết việc {taskId}</span>
      <button type="button" onClick={onBack}>{backLabel || 'Quay lại'}</button>
    </div>
  ),
}));

vi.mock('./TaskListPage', () => ({
  default: ({ onOpenTask }: { onOpenTask: (taskId: number) => void }) => (
    <div>
      <span data-testid="list">Danh sách công việc</span>
      <button type="button" onClick={() => onOpenTask(32)}>Mở việc 32</button>
    </div>
  ),
}));

vi.mock('./TaskDashboardPage', () => ({
  default: ({
    onOpenTask,
    onOpenList,
  }: {
    onOpenTask: (taskId: number) => void;
    onOpenList: (filters: Record<string, unknown>) => void;
  }) => (
    <div>
      <span data-testid="dashboard">Tổng quan</span>
      <button type="button" onClick={() => onOpenTask(41)}>Mở việc 41 từ tổng quan</button>
      <button type="button" onClick={() => onOpenList({ status: 'QUA_HAN', donViId: 7 })}>Mở danh sách quá hạn</button>
    </div>
  ),
}));

vi.mock('@lib/authService', () => ({
  default: { getSession: vi.fn() },
}));

const VIEW_STORAGE_KEY = 'work.view';

/** Trang mở Tổng quan trước: chuyển sang tab Danh sách rồi mở việc 32. */
function moViec32TuDanhSach() {
  fireEvent.click(screen.getByRole('tab', { name: /Danh sách/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Mở việc 32' }));
}

function dangNhap(id: number | undefined, username: string) {
  vi.mocked(authService.getSession).mockReturnValue({
    id,
    username,
    fullName: username,
    role: 'staff',
    roleTitle: 'Chuyên viên',
  });
}

describe('TasksPage — vị trí đã lưu gắn với từng tài khoản', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('cùng tài khoản: mở chi tiết rồi vào lại vẫn ở chi tiết', () => {
    dangNhap(5, 'vanthu');

    const { unmount } = render(<TasksPage />);
    moViec32TuDanhSach();
    expect(screen.getByTestId('detail').textContent).toBe('Chi tiết việc 32');
    unmount();

    render(<TasksPage />);
    expect(screen.getByTestId('detail').textContent).toBe('Chi tiết việc 32');
  });

  it('đổi tài khoản trên cùng tab: KHÔNG mở chi tiết việc của người trước', () => {
    // Văn thư (id 5) đang xem chi tiết việc 32.
    dangNhap(5, 'vanthu');
    const { unmount } = render(<TasksPage />);
    moViec32TuDanhSach();
    unmount();

    // Đăng xuất chỉ dọn localStorage, sessionStorage vẫn còn nguyên vị trí của Văn thư.
    expect(sessionStorage.getItem(VIEW_STORAGE_KEY)).toContain('"taskId":32');

    // Chuyên viên (id 6) đăng nhập trên cùng tab.
    dangNhap(6, 'chuyenvien');
    render(<TasksPage />);

    expect(screen.getByTestId('dashboard')).toBeDefined();
    expect(screen.queryByTestId('detail')).toBeNull();
  });

  it('dữ liệu cũ không có owner thì không khôi phục', () => {
    sessionStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ mode: 'detail', taskId: 32 }));
    dangNhap(5, 'vanthu');

    render(<TasksPage />);

    expect(screen.getByTestId('dashboard')).toBeDefined();
    expect(screen.queryByTestId('detail')).toBeNull();
  });

  it('chưa đăng nhập thì mở Tổng quan và không ghi đè vị trí đã lưu', () => {
    const daLuu = JSON.stringify({ mode: 'detail', taskId: 32, owner: '5' });
    sessionStorage.setItem(VIEW_STORAGE_KEY, daLuu);
    vi.mocked(authService.getSession).mockReturnValue(null);

    render(<TasksPage />);

    expect(screen.getByTestId('dashboard')).toBeDefined();
    expect(sessionStorage.getItem(VIEW_STORAGE_KEY)).toBe(daLuu);
  });

  it('tài khoản không có id thì gắn theo username', () => {
    dangNhap(undefined, 'vanthu');
    const { unmount } = render(<TasksPage />);
    moViec32TuDanhSach();
    expect(sessionStorage.getItem(VIEW_STORAGE_KEY)).toContain('"owner":"vanthu"');
    unmount();

    dangNhap(undefined, 'chuyenvien');
    render(<TasksPage />);
    expect(screen.getByTestId('dashboard')).toBeDefined();
  });
});

describe('TasksPage — tab Danh sách / Tổng quan', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    dangNhap(5, 'vanthu');
  });

  it('vào trang Công việc thì mở Tổng quan trước, tab Tổng quan đứng đầu', () => {
    render(<TasksPage />);
    expect(screen.getByTestId('dashboard')).toBeDefined();
    expect(screen.queryByTestId('list')).toBeNull();
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0].textContent).toContain('Tổng quan');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    fireEvent.click(screen.getByRole('tab', { name: /Danh sách/ }));

    expect(screen.getByTestId('list')).toBeDefined();
    expect(screen.queryByTestId('dashboard')).toBeNull();
    expect(screen.getByRole('tab', { name: /Danh sách/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('đang ở Danh sách thì vào lại trang (cùng phiên) vẫn ở Danh sách', () => {
    const { unmount } = render(<TasksPage />);
    fireEvent.click(screen.getByRole('tab', { name: /Danh sách/ }));
    unmount();

    render(<TasksPage />);
    expect(screen.getByTestId('list')).toBeDefined();
  });

  it('dữ liệu lưu bị hỏng thì mở Tổng quan', () => {
    sessionStorage.setItem(VIEW_STORAGE_KEY, '{hỏng');
    render(<TasksPage />);
    expect(screen.getByTestId('dashboard')).toBeDefined();
  });

  it('mở việc từ Tổng quan rồi Quay lại thì về Tổng quan, không về Danh sách', () => {
    render(<TasksPage />);
    fireEvent.click(screen.getByRole('tab', { name: /Tổng quan/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mở việc 41 từ tổng quan' }));
    expect(screen.getByTestId('detail').textContent).toBe('Chi tiết việc 41');
    expect(screen.queryByRole('tablist')).toBeNull();

    // Nút quay lại ghi rõ về Tổng quan, không ghi "danh sách".
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại tổng quan' }));

    expect(screen.getByTestId('dashboard')).toBeDefined();
  });

  it('Tổng quan mở danh sách đã lọc: đặt sẵn bộ lọc, về trang 1, giữ số dòng mỗi trang', () => {
    sessionStorage.setItem('work.listState', JSON.stringify({
      filters: { search: 'cũ', status: 'HOAN_THANH', createdFrom: '', createdTo: '', dueFrom: '', dueTo: '', donViId: '' },
      page: 4,
      pageSize: 20,
    }));
    render(<TasksPage />);
    fireEvent.click(screen.getByRole('tab', { name: /Tổng quan/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Mở danh sách quá hạn' }));

    expect(screen.getByTestId('list')).toBeDefined();
    expect(JSON.parse(sessionStorage.getItem('work.listState') || '{}')).toEqual({
      filters: { search: '', status: 'QUA_HAN', createdFrom: '', createdTo: '', dueFrom: '', dueTo: '', donViId: 7 },
      page: 1,
      pageSize: 20,
    });
  });
});
