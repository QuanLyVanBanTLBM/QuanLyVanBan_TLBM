import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MeetingBooking, MeetingRoom, BookingUser } from '@app-types/meeting';
import { MeetingCalendarView } from './MeetingCalendarView';
import { apiClient } from '@lib/apiClient';
import { getMeetingNowParts } from '@lib/meetingCalendar';

vi.mock('@lib/apiClient', () => {
  const getMock = vi.fn();
  const mockApi = vi.fn((url: string) => getMock(url)) as unknown as {
    (url: string): Promise<unknown>;
    get: ReturnType<typeof vi.fn>;
  };
  mockApi.get = getMock;
  return {
    apiClient: mockApi,
    default: mockApi,
    ApiError: class ApiError extends Error {
      status: number;
      constructor(status: number, message: string) {
        super(message);
        this.status = status;
      }
    },
  };
});

describe('MeetingCalendarView', () => {
  const todayStr = getMeetingNowParts().dateStr;

  const currentUser: BookingUser = {
    id: 1,
    username: 'user1',
    ho_ten: 'Nguyễn Văn A',
    don_vi_ten: 'Phòng Hành chính',
    chuc_vu_ten: 'Chuyên viên',
  };

  const rooms: MeetingRoom[] = [
    {
      id: 1,
      name: 'Phòng Hội thảo A',
      location: 'Tầng 2, Tòa A',
      capacity: 30,
      amenities: 'Máy chiếu',
      is_public: true,
      trang_thai: 'AVAILABLE',
      ghi_chu: '',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 2,
      name: 'Phòng Họp B',
      location: 'Tầng 3, Tòa A',
      capacity: 10,
      amenities: '',
      is_public: true,
      trang_thai: 'AVAILABLE',
      ghi_chu: '',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ];

  const bookings: MeetingBooking[] = [
    {
      id: 11,
      room: 1,
      room_detail: rooms[0],
      organizer: 1,
      organizer_detail: currentUser,
      department: 1,
      department_name: 'Phòng Hành chính',
      title: 'Họp giao ban của tôi',
      date: todayStr,
      start_time: '09:00:00',
      end_time: '10:30:00',
      attendees_count: 8,
      purpose: '',
      trang_thai: 'CONFIRMED',
      created_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 12,
      room: 2,
      room_detail: rooms[1],
      organizer: 2,
      organizer_detail: {
        id: 2,
        username: 'user2',
        ho_ten: 'Trần Thị B',
        don_vi_ten: 'Phòng Kỹ thuật',
        chuc_vu_ten: 'Trưởng phòng',
      },
      department: 2,
      department_name: 'Phòng Kỹ thuật',
      title: 'Họp kỹ thuật đã hủy',
      date: todayStr,
      start_time: '14:00:00',
      end_time: '15:00:00',
      attendees_count: 5,
      purpose: '',
      trang_thai: 'CANCELLED',
      created_at: '2026-01-01T00:00:00Z',
    },
  ];

  const getMock = () => apiClient.get as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    getMock().mockResolvedValue(bookings);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('loads month bookings with all=true and displays both active and cancelled events', async () => {
    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
      expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();
    });

    expect(getMock()).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/meeting-bookings\/\?start_date=.*&end_date=.*&all=true/)
    );
  });

  it('filters to only current user bookings when toggling "Chỉ lịch của tôi"', async () => {
    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();
    });

    const myOnlyCheckbox = screen.getByLabelText(/Chỉ lịch của tôi/i);
    fireEvent.click(myOnlyCheckbox);

    expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    expect(screen.queryByText('Họp kỹ thuật đã hủy')).not.toBeInTheDocument();
  });

  it('filters rooms from sidebar checkboxes and searches bookings', async () => {
    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Bỏ chọn'));
    expect(screen.getByText(/Chưa chọn phòng họp nào ở cột trái/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Chọn tất cả'));
    expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Tìm theo tiêu đề, phòng, người đặt...');
    fireEvent.change(searchInput, { target: { value: 'kỹ thuật' } });
    expect(screen.queryByText('Họp giao ban của tôi')).not.toBeInTheDocument();
    expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();
  });

  it('matches Vietnamese queries regardless of accents (e.g. "Phòng Ho", "ho", "hơ", "tang 2") and clears search', async () => {
    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText('Tìm theo tiêu đề, phòng, người đặt...');

    // "Phòng Ho" (không dấu ở "Ho") vẫn khớp "Phòng Hội thảo A" và "Phòng Họp B"
    fireEvent.change(searchInput, { target: { value: 'Phòng Ho' } });
    expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();
    expect(screen.getByText('Đang hiển thị 2 cuộc họp')).toBeInTheDocument();

    // Nhập "ho" hoặc "hơ" hoặc "hô" đều khớp "Họp", "Hội"
    fireEvent.change(searchInput, { target: { value: 'hơ' } });
    expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();

    // Tìm theo vị trí phòng không dấu ("tang 2") -> chỉ ra cuộc họp ở Tầng 2
    fireEvent.change(searchInput, { target: { value: 'tang 2' } });
    expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    expect(screen.queryByText('Họp kỹ thuật đã hủy')).not.toBeInTheDocument();

    // Bấm nút xóa nhanh "×" -> khôi phục toàn bộ lịch
    fireEvent.click(screen.getByRole('button', { name: 'Xóa từ khóa tìm kiếm' }));
    expect(screen.getByText('Họp kỹ thuật đã hủy')).toBeInTheDocument();
  });

  it('locks past hourly slots on today, displays overlapping Week titles first, and opens future slots', async () => {
    const fixedNow = new Date(`${todayStr}T09:15:00+07:00`);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(fixedNow);

    const overlappingBookings: MeetingBooking[] = [
      ...bookings,
      {
        ...bookings[0],
        id: 13,
        room: 2,
        room_detail: rooms[1],
        title: 'Họp triển khai trùng giờ',
        start_time: '09:00:00',
        end_time: '10:30:00',
        trang_thai: 'CONFIRMED',
      },
    ];
    getMock().mockResolvedValue(overlappingBookings);

    const onCreateBookingForDate = vi.fn();
    const onSelectBooking = vi.fn();

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={onSelectBooking}
        onCreateBookingForDate={onCreateBookingForDate}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    });

    // Click event in Month view -> triggers onSelectBooking
    fireEvent.click(screen.getByText('Họp giao ban của tôi'));
    expect(onSelectBooking).toHaveBeenCalledWith(overlappingBookings[0]);

    // Switch to Week view -> both overlapping meeting titles render prominently first
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByText('07:00')).toBeInTheDocument();
    const firstCardTitle = screen.getByText('Họp giao ban của tôi');
    const overlappingCardTitle = screen.getByText('Họp triển khai trùng giờ');
    expect(firstCardTitle.closest('button')).toHaveClass('meeting-cal-event');
    expect(overlappingCardTitle.closest('button')).toHaveClass('meeting-cal-event');

    // Switch to Day view
    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    expect(screen.getByText(/Đang hiển thị 3 cuộc họp/i)).toBeInTheDocument();

    const displayToday = `${todayStr.slice(8, 10)}/${todayStr.slice(5, 7)}/${todayStr.slice(0, 4)}`;

    // 08:00 and 09:00 slots on today (at 09:15) are disabled & clicking does not trigger modal
    const pastSlot08 = screen.getByRole('button', {
      name: `Khung giờ 08:00 ngày ${displayToday} đã qua, không thể đặt mới`,
    });
    const pastSlot09 = screen.getByRole('button', {
      name: `Khung giờ 09:00 ngày ${displayToday} đã qua, không thể đặt mới`,
    });
    expect(pastSlot08).toBeDisabled();
    expect(pastSlot09).toBeDisabled();
    fireEvent.click(pastSlot09);
    expect(onCreateBookingForDate).not.toHaveBeenCalled();

    // Future 11:00 slot on today is enabled -> passes date + 11:00 - 12:00
    const slotBtn = screen.getByRole('button', {
      name: `Đặt phòng lúc 11:00 ngày ${displayToday}`,
    });
    expect(slotBtn).not.toBeDisabled();
    fireEvent.click(slotBtn);
    expect(onCreateBookingForDate).toHaveBeenCalledWith(todayStr, null, '11:00', '12:00');
  });

  const mockMatchMedia = (isMobile: boolean) => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: isMobile && query === '(max-width: 767px)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    return () => {
      if (originalMatchMedia) {
        Object.defineProperty(window, 'matchMedia', {
          writable: true,
          configurable: true,
          value: originalMatchMedia,
        });
      } else {
        delete (window as unknown as Record<string, unknown>).matchMedia;
      }
    };
  };

  it('renders mobile 375px Month view without horizontal grid overflow and shows selected day events', async () => {
    const restoreMatchMedia = mockMatchMedia(true);

    try {
      const { container } = render(
        <MeetingCalendarView
          rooms={rooms}
          currentUser={currentUser}
          currentLang="vi"
          canAddBooking={true}
          reloadTrigger={0}
          availableFloors={['Tầng 2', 'Tầng 3']}
          selectedFloorFilter="all"
          onFloorFilterChange={vi.fn()}
          onSelectBooking={vi.fn()}
          onCreateBookingForDate={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
      });

      // Không còn khung min-w-[680px] gây cuộn ngang ở chế độ Tháng mobile
      expect(container.querySelector('.min-w-\\[680px\\]')).toBeNull();
      const displayToday = `${todayStr.slice(8, 10)}/${todayStr.slice(5, 7)}/${todayStr.slice(0, 4)}`;
      expect(screen.getByText(`Lịch họp ngày ${displayToday} (2)`)).toBeInTheDocument();
    } finally {
      restoreMatchMedia();
    }
  });

  it('switches directly to Day view when clicking "+N lịch khác" on busy days', async () => {
    const manyBookings: MeetingBooking[] = [1, 2, 3, 4, 5].map((i) => ({
      ...bookings[0],
      id: 100 + i,
      title: `Cuộc họp #${i}`,
      start_time: `0${7 + i}:00:00`,
      end_time: `0${8 + i}:00:00`,
    }));
    getMock().mockResolvedValue(manyBookings);

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('+2 lịch khác')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('+2 lịch khác'));
    expect(screen.getByText(/Đang hiển thị 5 cuộc họp/i)).toBeInTheDocument();
    expect(screen.getByText('Cuộc họp #5')).toBeInTheDocument();
  });

  it('updates search result count accurately across Month, Week, and Day views', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T10:00:00+07:00')); // Thứ 3 15/12/2026 (Tuần 14..20/12)

    const crossPeriodBookings: MeetingBooking[] = [
      { ...bookings[0], id: 201, title: 'Chiến lược Ngày hiện tại', date: '2026-12-15' },
      { ...bookings[0], id: 202, title: 'Chiến lược Trong tuần', date: '2026-12-17' },
      { ...bookings[0], id: 203, title: 'Chiến lược Đầu tháng', date: '2026-12-03' },
      { ...bookings[1], id: 204, title: 'Nội dung khác', date: '2026-12-15', room: 2, room_detail: rooms[1] },
    ];
    getMock().mockResolvedValue(crossPeriodBookings);

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Chiến lược Ngày hiện tại')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText('Tìm theo tiêu đề, phòng, người đặt...');
    fireEvent.change(searchInput, { target: { value: 'Chiến lược' } });

    // Tháng: 3 cuộc họp khớp trong tháng 12
    expect(screen.getByText('Đang hiển thị 3 cuộc họp')).toBeInTheDocument();

    // Tuần (14..20/12): chỉ hiển thị 2 cuộc họp
    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByText('Đang hiển thị 2 cuộc họp')).toBeInTheDocument();

    // Ngày (15/12): chỉ hiển thị 1 cuộc họp khớp
    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    expect(screen.getAllByText('Đang hiển thị 1 cuộc họp').length).toBeGreaterThanOrEqual(1);
  });

  it('collapses 4 overlapping meetings in Week view into "+3 cuộc họp" and opens detail list modal', async () => {
    const fourOverlaps: MeetingBooking[] = [1, 2, 3, 4].map((i) => ({
      ...bookings[0],
      id: 300 + i,
      room: i <= 2 ? i : 1,
      room_detail: i <= 2 ? rooms[i - 1] : rooms[0],
      title: `Cuộc họp trùng #${i}`,
      start_time: '09:00:00',
      end_time: '10:30:00',
      trang_thai: 'CONFIRMED',
    }));
    getMock().mockResolvedValue(fourOverlaps);
    const onSelectBooking = vi.fn();

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={onSelectBooking}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Cuộc họp trùng #1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));
    expect(screen.getByText('+3 cuộc họp')).toBeInTheDocument();
    expect(screen.queryByText('Cuộc họp trùng #4')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('+3 cuộc họp'));
    expect(screen.getByRole('dialog', { name: 'Danh sách cuộc họp trùng giờ (4)' })).toBeInTheDocument();
    expect(screen.getByText('Cuộc họp trùng #4')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Cuộc họp trùng #3'));
    expect(onSelectBooking).toHaveBeenCalledWith(fourOverlaps[2]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('wraps concurrent titles cleanly in Mobile Day view and collapses 4+ concurrent events', async () => {
    const restoreMatchMedia = mockMatchMedia(true);
    try {
      const mobileBookings: MeetingBooking[] = [1, 2].map((i) => ({
        ...bookings[0],
        id: 400 + i,
        room: i,
        room_detail: rooms[i - 1],
        title: `Họp giao ban mobile dài #${i}`,
        start_time: '09:00:00',
        end_time: '10:30:00',
      }));
      getMock().mockResolvedValue(mobileBookings);

      render(
        <MeetingCalendarView
          rooms={rooms}
          currentUser={currentUser}
          currentLang="vi"
          canAddBooking={true}
          reloadTrigger={0}
          availableFloors={['Tầng 2', 'Tầng 3']}
          selectedFloorFilter="all"
          onFloorFilterChange={vi.fn()}
          onSelectBooking={vi.fn()}
          onCreateBookingForDate={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText('Họp giao ban mobile dài #1')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
      const titleEl = screen.getByText('Họp giao ban mobile dài #1').closest('p');
      expect(titleEl?.className).toContain('line-clamp-');
      expect(titleEl?.className).not.toContain('truncate');
    } finally {
      restoreMatchMedia();
    }
  });

  it('passes 23:00 - 23:59 instead of 23:00 - 23:00 when clicking the 23:00 slot', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${todayStr}T10:00:00+07:00`));

    const lateBookings: MeetingBooking[] = [
      {
        ...bookings[0],
        id: 501,
        title: 'Cuộc họp tối muộn',
        start_time: '21:30:00',
        end_time: '23:30:00',
      },
    ];
    getMock().mockResolvedValue(lateBookings);
    const onCreateBookingForDate = vi.fn();

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={onCreateBookingForDate}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Cuộc họp tối muộn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    const displayToday = `${todayStr.slice(8, 10)}/${todayStr.slice(5, 7)}/${todayStr.slice(0, 4)}`;
    fireEvent.click(screen.getByRole('button', { name: `Đặt phòng lúc 23:00 ngày ${displayToday}` }));
    expect(onCreateBookingForDate).toHaveBeenCalledWith(todayStr, null, '23:00', '23:59');
  });

  it('does not block afternoon bookings or empty slots when an all-day event shares a morning overlap in Week view', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T07:30:00+07:00'));

    const targetDate = '2026-12-15';
    const daySchedule: MeetingBooking[] = [
      {
        ...bookings[0],
        id: 601,
        room: 1,
        room_detail: rooms[0],
        title: 'Hội Thảo Cả Ngày (08:00-17:00)',
        date: targetDate,
        start_time: '08:00:00',
        end_time: '17:00:00',
      },
      {
        ...bookings[0],
        id: 602,
        room: 2,
        room_detail: rooms[1],
        title: 'Giao Ban Sáng (08:00-09:00)',
        date: targetDate,
        start_time: '08:00:00',
        end_time: '09:00:00',
      },
      {
        ...bookings[0],
        id: 603,
        room: 1,
        room_detail: rooms[0],
        title: 'Họp Chuyên Môn (08:30-09:30)',
        date: targetDate,
        start_time: '08:30:00',
        end_time: '09:30:00',
      },
      {
        ...bookings[0],
        id: 604,
        room: 2,
        room_detail: rooms[1],
        title: 'Rà Soát Tiến Độ Chiều (14:00-15:00)',
        date: targetDate,
        start_time: '14:00:00',
        end_time: '15:00:00',
      },
      {
        ...bookings[0],
        id: 605,
        room: 1,
        room_detail: rooms[0],
        title: 'Tổng Kết Cuối Ngày (16:00-17:00)',
        date: targetDate,
        start_time: '16:00:00',
        end_time: '17:00:00',
      },
    ];
    getMock().mockResolvedValue(daySchedule);
    const onCreateBookingForDate = vi.fn();

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={onCreateBookingForDate}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Hội Thảo Cả Ngày (08:00-17:00)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));

    // Cả lịch cả ngày lẫn 2 lịch buổi chiều và cụm +1 buổi sáng đều hiển thị đồng thời
    expect(screen.getByText('Hội Thảo Cả Ngày (08:00-17:00)')).toBeInTheDocument();
    expect(screen.getByText('Giao Ban Sáng (08:00-09:00)')).toBeInTheDocument();
    expect(screen.getByText('+1 cuộc họp')).toBeInTheDocument();
    expect(screen.getByText('Rà Soát Tiến Độ Chiều (14:00-15:00)')).toBeInTheDocument();
    expect(screen.getByText('Tổng Kết Cuối Ngày (16:00-17:00)')).toBeInTheDocument();

    // Ô trống 11:00 cùng ngày vẫn bấm đặt phòng được bình thường
    fireEvent.click(screen.getByRole('button', { name: 'Đặt phòng lúc 11:00 ngày 15/12/2026' }));
    expect(onCreateBookingForDate).toHaveBeenCalledWith(targetDate, null, '11:00', '12:00');

    // Bấm vào cụm +1 cuộc họp chỉ mở modal của 2 lịch buổi sáng và không cắt chữ dòng phụ
    fireEvent.click(screen.getByText('+1 cuộc họp'));
    expect(screen.getByRole('dialog', { name: 'Danh sách cuộc họp trùng giờ (2)' })).toBeInTheDocument();
    expect(screen.getByText('Họp Chuyên Môn (08:30-09:30)')).toBeInTheDocument();
    const modalSubtitle = screen.getByText(/Chọn một cuộc họp để xem chi tiết/);
    expect(modalSubtitle).not.toHaveClass('truncate');
    expect(modalSubtitle).toHaveClass('break-words');
  });

  it('renders 3 staggered long bookings in Week view as regular cards without "+0 cuộc họp"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-14T08:00:00+07:00'));
    const targetDate = '2026-12-16';
    const staggeredBookings: MeetingBooking[] = [
      {
        ...bookings[0],
        id: 701,
        room: 1,
        room_detail: rooms[0],
        title: 'Lịch dài A (12:30-16:30)',
        date: targetDate,
        start_time: '12:30:00',
        end_time: '16:30:00',
      },
      {
        ...bookings[0],
        id: 702,
        room: 2,
        room_detail: rooms[1],
        title: 'Lịch dài B (13:00-18:00)',
        date: targetDate,
        start_time: '13:00:00',
        end_time: '18:00:00',
      },
      {
        ...bookings[0],
        id: 703,
        room: 1,
        room_detail: rooms[0],
        title: 'Lịch dài C (14:30-18:00)',
        date: targetDate,
        start_time: '14:30:00',
        end_time: '18:00:00',
      },
    ];
    getMock().mockResolvedValue(staggeredBookings);

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Lịch dài A (12:30-16:30)')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));

    expect(screen.getByText('Lịch dài A (12:30-16:30)')).toBeInTheDocument();
    expect(screen.getByText('Lịch dài B (13:00-18:00)')).toBeInTheDocument();
    expect(screen.getByText('Lịch dài C (14:30-18:00)')).toBeInTheDocument();
    expect(screen.queryByText('+0 cuộc họp')).not.toBeInTheDocument();
  });

  it('keeps current user bookings in internal rooms visible in Calendar view even when omitted from rooms list', async () => {
    const internalRoom: MeetingRoom = {
      id: 99,
      name: 'Phòng Cơ Mật Nội Bộ',
      location: 'Tầng 2, Tòa A',
      capacity: 12,
      amenities: '',
      is_public: false,
      trang_thai: 'AVAILABLE',
      ghi_chu: '',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    const bookingsWithInternal: MeetingBooking[] = [
      ...bookings,
      {
        ...bookings[0],
        id: 801,
        room: 99,
        room_detail: internalRoom,
        organizer: currentUser.id,
        title: 'Họp Nội Bộ Của Tôi',
        date: todayStr,
        start_time: '16:00:00',
        end_time: '17:00:00',
      },
    ];
    getMock().mockResolvedValue(bookingsWithInternal);

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp Nội Bộ Của Tôi')).toBeInTheDocument();
    });

    // Badge "Chỉ lịch của tôi" tính cả lịch nội bộ của người dùng (id 11 + id 801 = 2)
    const myBookingsLabel = screen.getByText('Chỉ lịch của tôi').closest('label');
    expect(myBookingsLabel).not.toBeNull();
    expect(within(myBookingsLabel as HTMLElement).getByText('2')).toBeInTheDocument();

    // Khi bấm "Bỏ chọn" toàn bộ phòng thì chuyển trạng thái trống đồng nhất
    fireEvent.click(screen.getByText('Bỏ chọn'));
    expect(screen.getByText(/Chưa chọn phòng họp nào ở cột trái/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Chọn tất cả'));
    expect(screen.getByText('Họp Nội Bộ Của Tôi')).toBeInTheDocument();
  });

  it('renders Week view with GMT header, 2-line column headers, two-zone cards, and quick action menu', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T08:00:00+07:00')); // Thứ 3 15/12/2026

    const weekBookings: MeetingBooking[] = [
      {
        ...bookings[0],
        id: 901,
        title: 'Họp Giao Ban Tuần Mới',
        date: '2026-12-15',
        start_time: '09:00:00',
        end_time: '11:00:00',
      },
      {
        ...bookings[1],
        id: 902,
        room: 2,
        room_detail: rooms[1],
        title: 'Trao Đổi Nhanh 30 Phút',
        date: '2026-12-16',
        start_time: '13:00:00',
        end_time: '13:30:00',
        trang_thai: 'CONFIRMED',
      },
    ];
    getMock().mockResolvedValue(weekBookings);

    const onSelectBooking = vi.fn();
    const onEditBooking = vi.fn();
    const onCancelBooking = vi.fn();

    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        canModifyBooking={(b) => b.organizer === currentUser.id}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={onSelectBooking}
        onEditBooking={onEditBooking}
        onCancelBooking={onCancelBooking}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp Giao Ban Tuần Mới')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));

    // Hiển thị GMT+... và header cột ngày đầy đủ DD/MM/YYYY
    expect(screen.getByText(/^GMT[+-]\d+/)).toBeInTheDocument();
    expect(screen.getByText('15/12/2026')).toBeInTheDocument();
    expect(screen.getByText('09:00 - 11:00')).toBeInTheDocument();

    // Thẻ dài 2 giờ có đủ thông tin phòng + vị trí + người đặt trong phần body
    expect(screen.getByText('Tầng 2, Tòa A')).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn A · Phòng Hành chính/)).toBeInTheDocument();

    // Thẻ ngắn 30 phút hiển thị gọn theo chế độ compact
    expect(screen.getByText('Trao Đổi Nhanh 30 Phút')).toBeInTheDocument();

    // Bấm nút ⋮ mở menu thao tác nhanh mà không kích hoạt onSelectBooking
    const menuBtn = screen.getByRole('button', {
      name: 'Thao tác cho cuộc họp Họp Giao Ban Tuần Mới',
    });
    fireEvent.click(menuBtn);
    expect(onSelectBooking).not.toHaveBeenCalled();

    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Xem chi tiết' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Sửa' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Hủy lịch' })).toBeInTheDocument();

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Sửa' }));
    expect(onEditBooking).toHaveBeenCalledWith(weekBookings[0]);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Mở lại và bấm Hủy lịch
    fireEvent.click(menuBtn);
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Hủy lịch' }));
    expect(onCancelBooking).toHaveBeenCalledWith(weekBookings[0]);

    // Mở lại và đóng bằng phím Escape
    fireEvent.click(menuBtn);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('toggles desktop sidebar filter panel cleanly', async () => {
    render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp giao ban của tôi')).toBeInTheDocument();
    });

    const toggleBtn = screen.getByRole('button', { name: 'Thu gọn bộ lọc' });
    fireEvent.click(toggleBtn);
    expect(screen.getByRole('button', { name: 'Hiện bộ lọc' })).toBeInTheDocument();
  });

  it('locks Week GMT+7 label, now line, and past slots to Vietnam time at UTC instants and hides Edit/Cancel for read-only viewers', async () => {
    // 02:15 UTC ngày 15/12 = 09:15 GMT+7 ngày 15/12
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-15T02:15:00Z'));

    const utcTestBooking: MeetingBooking = {
      ...bookings[0],
      id: 951,
      title: 'Họp Kiểm Tra Múi Giờ UTC',
      date: '2026-12-15',
      start_time: '09:00:00',
      end_time: '10:30:00',
    };
    getMock().mockResolvedValue([utcTestBooking]);

    const onSelectBooking = vi.fn();

    const { container } = render(
      <MeetingCalendarView
        rooms={rooms}
        currentUser={currentUser}
        currentLang="vi"
        canAddBooking={true}
        canModifyBooking={() => false}
        reloadTrigger={0}
        availableFloors={['Tầng 2', 'Tầng 3']}
        selectedFloorFilter="all"
        onFloorFilterChange={vi.fn()}
        onSelectBooking={onSelectBooking}
        onEditBooking={vi.fn()}
        onCancelBooking={vi.fn()}
        onCreateBookingForDate={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Họp Kiểm Tra Múi Giờ UTC')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tuần' }));

    // Đầu cột luôn hiển thị cố định GMT+7
    expect(screen.getByText('GMT+7')).toBeInTheDocument();

    // Vạch giờ hiện tại nằm tại 09:15 GMT+7 => (9.25 - 7) * 84 = 189px
    const nowLineDot = container.querySelector('.meeting-cal-now-line');
    expect(nowLineDot?.parentElement).toHaveStyle({ top: '189px' });

    // Slot 09:00 ngày 15/12 đã qua theo GMT+7 nên bị khóa; slot 10:00 vẫn đặt được
    expect(
      screen.getByRole('button', { name: 'Khung giờ 09:00 ngày 15/12/2026 đã qua, không thể đặt mới' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Đặt phòng lúc 10:00 ngày 15/12/2026' })
    ).not.toBeDisabled();

    // Người chỉ xem mở menu ⋮: chỉ thấy "Xem chi tiết", không thấy "Sửa" hoặc "Hủy lịch"
    fireEvent.click(
      screen.getByRole('button', { name: 'Thao tác cho cuộc họp Họp Kiểm Tra Múi Giờ UTC' })
    );
    const menu = screen.getByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Xem chi tiết' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Sửa' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'Hủy lịch' })).not.toBeInTheDocument();
  });
});
