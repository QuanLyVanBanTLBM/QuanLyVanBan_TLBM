import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationStreams from './NotificationStreams';
import * as apiClientModule from '@lib/apiClient';

vi.mock('@lib/apiClient', async () => {
  const actual = await vi.importActual<typeof apiClientModule>('@lib/apiClient');
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

const mockedApiClient = vi.mocked(apiClientModule.apiClient);

describe('NotificationStreams Component (Approvals Tab Replacement)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('tlbm_access_token', 'test-token');
  });

  it('renders notification bell button', async () => {
    mockedApiClient.mockResolvedValue({});
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );

    const bellBtn = screen.getByRole('button', { name: /thông báo/i });
    expect(bellBtn).toBeInTheDocument();
    await waitFor(() => expect(mockedApiClient).toHaveBeenCalled());
  });

  it('opens notification popover with "Chờ Duyệt" tab instead of "Lịch Họp"', async () => {
    mockedApiClient.mockResolvedValue({});
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );

    await waitFor(() => expect(mockedApiClient).toHaveBeenCalled());

    // Click bell icon to open popover
    const bellBtn = screen.getByRole('button', { name: /thông báo/i });
    fireEvent.click(bellBtn);

    // Verify 4 stream tabs: Đến, Đi, Mật, Chờ Duyệt
    expect(screen.getByText('Đến')).toBeInTheDocument();
    expect(screen.getByText('Đi')).toBeInTheDocument();
    expect(screen.getByText('Mật')).toBeInTheDocument();
    expect(screen.getByText('Chờ Duyệt')).toBeInTheDocument();

    // Verify old "Lịch Họp" tab is NOT present in the notification tabs
    expect(screen.queryByRole('button', { name: /lịch họp/i })).not.toBeInTheDocument();
  });

  it('displays empty state and navigation footer when "Chờ Duyệt" tab is selected and no signing items', async () => {
    mockedApiClient.mockResolvedValue({
      kpis: { signingCount: 0 },
      recentSigning: [],
      tasks: [{ id: 1, title: 'Task cho duyet', status: 'pending' }],
    });

    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );

    const bellBtn = screen.getByRole('button', { name: /thông báo/i });
    fireEvent.click(bellBtn);

    const approvalsTab = screen.getByText('Chờ Duyệt');
    fireEvent.click(approvalsTab);

    // Empty state message for pending approvals must appear, not tasks
    await waitFor(() => {
      expect(screen.getByText('Không có hồ sơ trình ký chờ duyệt')).toBeInTheDocument();
    });
    expect(screen.queryByText('Task cho duyet')).not.toBeInTheDocument();
    expect(screen.getByText('Xem quy trình trình ký số điện tử »')).toBeInTheDocument();
  });

  it('only displays actionable signing documents (can_toi_ky: true) in "Chờ Duyệt" stream', async () => {
    mockedApiClient.mockResolvedValue({
      kpis: { signingCount: 1 },
      recentSigning: [
        { id: 101, ma_trinh_ky: 'TK-101', tieu_de: 'Ho so can toi ky', can_toi_ky: true },
        { id: 102, ma_trinh_ky: 'TK-102', tieu_de: 'Ho so nguoi khac ky', can_toi_ky: false },
      ],
    });

    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );

    const bellBtn = screen.getByRole('button', { name: /thông báo/i });
    fireEvent.click(bellBtn);

    const approvalsTab = screen.getByText('Chờ Duyệt');
    fireEvent.click(approvalsTab);

    await waitFor(() => {
      expect(screen.getByText('Ho so can toi ky')).toBeInTheDocument();
    });
    expect(screen.queryByText('Ho so nguoi khac ky')).not.toBeInTheDocument();
  });

  it('decreases unread count and marks item as read when clicked', async () => {
    mockedApiClient.mockResolvedValue({
      recentIncoming: [
        { id: 1, code: 'VBD-01', title: 'Van ban den 1', sender: 'Cuc Tin hoc' },
        { id: 2, code: 'VBD-02', title: 'Van ban den 2', sender: 'Cuc Thue' },
      ],
      recentOutgoing: [],
      recentSigning: [],
    });

    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );

    await waitFor(() => expect(mockedApiClient).toHaveBeenCalled());

    const bellBtn = screen.getByRole('button', { name: /thông báo/i });
    fireEvent.click(bellBtn);

    // Should have "2 chưa đọc" or tab Đến has badge 2
    expect(screen.getByText('2')).toBeInTheDocument();

    // Click on item 1
    const docItem = screen.getByText('Van ban den 1');
    fireEvent.click(docItem);

    // Reopen popover
    fireEvent.click(bellBtn);

    // Now unread count in Đến badge should be 1
    await waitFor(() => {
      expect(screen.getByText('1')).toBeInTheDocument();
    });
  });

  it('lists newly introduced staff in their own tab', async () => {
    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/api/accounts/new-staff/') {
        return {
          results: [
            { id: 3, ho_ten: 'Nguyễn Văn An', chuc_vu: 'Chuyên viên', don_vi: 'Phòng Pháp chế', created_at: '2026-12-04T03:00:00Z' },
          ],
        };
      }
      return {};
    });
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );
    await waitFor(() => expect(mockedApiClient).toHaveBeenCalledWith('/api/accounts/new-staff/'));

    fireEvent.click(screen.getByRole('button', { name: /thông báo/i }));
    fireEvent.click(screen.getByText('Nhân sự'));

    expect(await screen.findByText('Chào mừng nhân sự mới: Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('Chuyên viên - Phòng Pháp chế')).toBeInTheDocument();
  });

  it('hiện trao đổi mới của hồ sơ trình ký trong tab Chờ Duyệt', async () => {
    mockedApiClient.mockImplementation((async (url: string) => (url.includes('/signing/thong-bao/')
      ? { results: [{ id: 3, loai_thong_bao: 'BINH_LUAN', trinh_ky: 12, van_ban: 'Tờ trình mua sắm', nguoi_thao_tac: 'Lê Trình', ly_do: 'Nhờ xem', created_at: '2026-12-23T08:00:00+07:00' }] }
      : {})) as never);
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );
    expect(await screen.findByLabelText('Có thông báo mới')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /thông báo/i }));
    fireEvent.click(screen.getByText('Chờ Duyệt'));
    expect(await screen.findByText('Tờ trình mua sắm')).toBeInTheDocument();
    expect(screen.getByText('Lê Trình: Nhờ xem')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Tờ trình mua sắm'));
    await waitFor(() => expect(localStorage.getItem('tlbm_read_notifications')).toContain('comment-12-3'));
  });

  it('báo cho người ký bị thay kèm người thực hiện và lý do, bấm vào chỉ đánh dấu đã đọc', async () => {
    mockedApiClient.mockImplementation((async (url: string) => (url.includes('/signing/thong-bao/')
      ? { results: [{ id: 5, loai_thong_bao: 'THAY_NGUOI_KY', trinh_ky: 12, van_ban: 'Tờ trình mua sắm', nguoi_thao_tac: 'Lê Trình', ly_do: 'Nghỉ phép', created_at: '2026-12-25T08:00:00+07:00' }] }
      : {})) as never);
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );
    expect(await screen.findByLabelText('Có thông báo mới')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /thông báo/i }));
    fireEvent.click(screen.getByText('Chờ Duyệt'));
    expect(await screen.findByText('Đã thay người ký')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Lê Trình: Nghỉ phép'));
    await waitFor(() => expect(localStorage.getItem('tlbm_read_notifications')).toContain('replaced-5'));
    expect(screen.getByText('Tờ trình mua sắm')).toBeInTheDocument();
  });

  it('báo văn thư hồ sơ đã ký xong cần chuyển sang văn bản đi', async () => {
    mockedApiClient.mockImplementation((async (url: string) => (url.includes('/signing/thong-bao/')
      ? { results: [{ id: 6, loai_thong_bao: 'CAN_CHUYEN_VAN_BAN_DI', trinh_ky: 12, van_ban: 'Tờ trình mua sắm', nguoi_thao_tac: null, ly_do: null, created_at: '2026-12-25T08:00:00+07:00' }] }
      : {})) as never);
    render(
      <MemoryRouter>
        <NotificationStreams />
      </MemoryRouter>
    );
    expect(await screen.findByLabelText('Có thông báo mới')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /thông báo/i }));
    fireEvent.click(screen.getByText('Chờ Duyệt'));
    expect(await screen.findByText('Cần chuyển văn bản đi')).toBeInTheDocument();
    expect(screen.getByText('Hồ sơ đã ký xong, chờ chuyển sang văn bản đi')).toBeInTheDocument();
  });
});
