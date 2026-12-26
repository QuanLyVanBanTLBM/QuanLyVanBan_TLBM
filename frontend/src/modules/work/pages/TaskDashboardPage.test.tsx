import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import TaskDashboardPage from './TaskDashboardPage';
import type { TaskStatistics } from '../types/statistics';

const STATS: TaskStatistics = {
  today: '2026-12-23',
  total: 7,
  byStatus: { CHO_XU_LY: 1, DANG_XU_LY: 1, CHO_DUYET: 1, HOAN_THANH: 2, CHUA_HOAN_THANH: 1, QUA_HAN: 1 },
  completedOnTime: 1,
  completedLate: 1,
  dueSoon: 1,
  dueSoonDays: 7,
  monthly: [
    { month: '2026-07', created: 0, completed: 0 },
    { month: '2026-08', created: 0, completed: 0 },
    { month: '2026-09', created: 0, completed: 0 },
    { month: '2026-10', created: 0, completed: 0 },
    { month: '2026-11', created: 2, completed: 0 },
    { month: '2026-12', created: 5, completed: 2 },
  ],
  byDonVi: [
    { id: 83, ten: 'Ban Công nghệ thông tin', total: 4, open: 2, pendingApproval: 1, late: 0, completed: 1 },
    { id: 84, ten: 'Ban Tài chính kế toán', total: 2, open: 0, pendingApproval: 0, late: 1, completed: 1 },
  ],
  withoutDonVi: 2,
  attention: {
    overdue: [
      { id: 11, title: 'Trễ đã mở', dueDate: '2026-12-18', status: 'CHUA_HOAN_THANH', hosts: ['Phan Quốc Dũng'] },
    ],
    dueSoon: [
      { id: 12, title: 'Sắp đến hạn', dueDate: '2026-12-26', status: 'CHO_XU_LY', hosts: [] },
    ],
  },
};

const DON_VI = [
  { id: 83, ten: 'Ban Công nghệ thông tin' },
  { id: 84, ten: 'Ban Tài chính kế toán' },
];

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  };
}

let statsResponse: () => ReturnType<typeof jsonResponse>;
const fetchMock = vi.fn(async (url: string) => {
  if (String(url).includes('/don-vi/')) return jsonResponse(DON_VI);
  return statsResponse();
});

function renderPage() {
  const onOpenTask = vi.fn();
  const onOpenList = vi.fn();
  render(<TaskDashboardPage onOpenTask={onOpenTask} onOpenList={onOpenList} />);
  return { onOpenTask, onOpenList };
}

function statsCalls(): string[] {
  return fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('/thong-ke/'));
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockClear();
  statsResponse = () => jsonResponse(STATS);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TaskDashboardPage', () => {
  it('hiện 5 chỉ số tổng hợp đúng số liệu', async () => {
    renderPage();
    await screen.findByText('Tổng công việc');

    // Thẻ chỉ số đứng trước bảng phòng ban (bảng có cột cùng tên) nên lấy phần tử đầu tiên.
    const card = (label: string) => screen.getAllByText(label)[0].closest('div')!.parentElement as HTMLElement;
    expect(within(card('Tổng công việc')).getByText('7')).toBeDefined();
    // Đang thực hiện = Chờ xử lý + Đang xử lý.
    expect(within(card('Đang thực hiện')).getByText('2')).toBeDefined();
    expect(within(card('Đang thực hiện')).getByText('1 việc đến hạn trong 7 ngày tới')).toBeDefined();
    // Trễ hạn = Quá hạn + Chưa hoàn thành.
    expect(within(card('Trễ hạn')).getByText('1 chưa mở · 1 đã mở nhưng chưa xong')).toBeDefined();
    expect(within(card('Hoàn thành')).getByText('50% hoàn thành đúng hạn')).toBeDefined();
    expect(screen.getByText(/tính đến ngày 23\/12\/2026/)).toBeDefined();
  });

  it('bấm một trạng thái thì mở danh sách lọc sẵn trạng thái đó', async () => {
    const { onOpenList } = renderPage();
    await screen.findByText('Phân bổ theo trạng thái');

    fireEvent.click(screen.getAllByTitle('Mở danh sách công việc ở trạng thái này')[4]);

    expect(onOpenList).toHaveBeenCalledWith({ status: 'QUA_HAN', donViId: '' });
  });

  it('bấm tên phòng ban thì tải lại số liệu riêng của phòng đó', async () => {
    renderPage();
    const link = await screen.findByRole('button', { name: 'Ban Tài chính kế toán' });

    fireEvent.click(link);

    await waitFor(() => expect(statsCalls().some((url) => url.includes('donViId=84'))).toBe(true));
    expect((screen.getByLabelText('Phòng ban') as HTMLSelectElement).value).toBe('84');
    expect(sessionStorage.getItem('work.dashboard.donViId')).toBe('84');
  });

  it('ghi chú số việc chưa gắn phòng ban', async () => {
    renderPage();
    expect(await screen.findByText('2 công việc chưa gắn phòng ban (không có trong bảng).')).toBeDefined();
  });

  it('danh sách cần chú ý: số ngày trễ, số ngày còn lại, chủ trì; bấm tên mở chi tiết', async () => {
    const { onOpenTask } = renderPage();

    expect(await screen.findByText('Trễ 5 ngày')).toBeDefined();
    expect(screen.getByText('Còn 3 ngày')).toBeDefined();
    expect(screen.getByText(/Chủ trì: Phan Quốc Dũng/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Trễ đã mở' }));
    expect(onOpenTask).toHaveBeenCalledWith(11);
  });

  it('không có công việc nào thì báo rỗng kèm hướng dẫn', async () => {
    statsResponse = () => jsonResponse({
      ...STATS,
      total: 0,
      byStatus: { CHO_XU_LY: 0, DANG_XU_LY: 0, CHO_DUYET: 0, HOAN_THANH: 0, CHUA_HOAN_THANH: 0, QUA_HAN: 0 },
      completedOnTime: 0,
      completedLate: 0,
      dueSoon: 0,
      byDonVi: [],
      withoutDonVi: 0,
      attention: { overdue: [], dueSoon: [] },
    });
    renderPage();

    expect(await screen.findByText(/Chưa có công việc nào trong phạm vi bạn được xem/)).toBeDefined();
    expect(screen.getByText('Chưa có việc được duyệt hoàn thành')).toBeDefined();
    expect(screen.getByText('Không có công việc trễ hạn.')).toBeDefined();
  });

  it('lỗi tải số liệu thì báo lỗi và Thử lại gọi lại API', async () => {
    statsResponse = () => jsonResponse({ detail: 'Máy chủ đang bảo trì, hãy thử lại sau ít phút.' }, 503);
    renderPage();

    expect(await screen.findByText('Không tải được số liệu tổng quan')).toBeDefined();
    expect(screen.getByText('Máy chủ đang bảo trì, hãy thử lại sau ít phút.')).toBeDefined();

    statsResponse = () => jsonResponse(STATS);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Tổng công việc')).toBeDefined();
    expect(screen.queryByText('Không tải được số liệu tổng quan')).toBeNull();
  });
});
