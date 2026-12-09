import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookingUser, MeetingBooking, MeetingRoom, PaginatedResponse } from '@app-types/meeting';
import { apiClient, ApiError } from '@lib/apiClient';
import { Button } from '@components/common/Button';
import { useTranslation } from '@i18n/translate';
import { extractFloor, getFloorKey } from '@lib/meetingFloor';
import { normalizeSearchText } from '@lib/resourceSearch';
import {
  CalendarDayCell,
  addDays,
  addMonths,
  buildDisplayTimelineItems,
  buildMonthGrid,
  buildWeekDays,
  formatISODate,
  getTimelineHourBounds,
  isTimelineHourSlotPast,
  layoutDayTimelineEvents,
  minutesToHHMM,
  padTwo,
  parseISODate,
  sortDayBookings,
} from '@lib/meetingCalendar';
import { WeekTimelineEventCard } from './WeekTimelineEventCard';
import './MeetingCalendarView.css';

export type CalendarViewMode = 'month' | 'week' | 'day';

export interface MeetingCalendarViewProps {
  rooms: MeetingRoom[];
  currentUser: BookingUser | null;
  currentLang: 'vi' | 'en';
  canAddBooking: boolean;
  canModifyBooking?: (booking: MeetingBooking) => boolean;
  reloadTrigger: number;
  availableFloors: string[];
  selectedFloorFilter: string;
  onFloorFilterChange: (floor: string) => void;
  onSelectBooking: (booking: MeetingBooking) => void;
  onEditBooking?: (booking: MeetingBooking) => void;
  onCancelBooking?: (booking: MeetingBooking) => void;
  onCreateBookingForDate: (
    dateStr: string,
    roomId?: number | null,
    startTime?: string | null,
    endTime?: string | null
  ) => void;
  onError?: (message: string) => void;
}

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const MAX_MONTH_CELL_EVENTS = 3;
const MAX_CALENDAR_PAGES = 20;
const HOUR_HEIGHT_PX = 56;
const WEEK_HOUR_HEIGHT_PX = 84;
const WEEK_TOP_BUFFER_PX = 24;
const WEEK_BOTTOM_BUFFER_PX = 16;

interface RoomVisualStyle {
  dot: string;
  event: string;
  weekHead: string;
}

const ROOM_PALETTES: RoomVisualStyle[] = [
  {
    dot: 'meeting-cal-dot--teal',
    event: 'meeting-cal-event meeting-cal-event--success',
    weekHead: 'meeting-cal-week-card__head--teal',
  },
  {
    dot: 'meeting-cal-dot--navy',
    event: 'meeting-cal-event meeting-cal-event--primary',
    weekHead: 'meeting-cal-week-card__head--navy',
  },
  {
    dot: 'meeting-cal-dot--blue',
    event: 'meeting-cal-event meeting-cal-event--info',
    weekHead: 'meeting-cal-week-card__head--blue',
  },
  {
    dot: 'meeting-cal-dot--orange',
    event: 'meeting-cal-event meeting-cal-event--pink',
    weekHead: 'meeting-cal-week-card__head--orange',
  },
  {
    dot: 'meeting-cal-dot--amber',
    event: 'meeting-cal-event meeting-cal-event--warning',
    weekHead: 'meeting-cal-week-card__head--amber',
  },
  {
    dot: 'meeting-cal-dot--purple',
    event: 'meeting-cal-event meeting-cal-event--purple',
    weekHead: 'meeting-cal-week-card__head--purple',
  },
];

function getRoomPalette(roomId: number): RoomVisualStyle {
  const idx = Math.abs(roomId) % ROOM_PALETTES.length;
  return ROOM_PALETTES[idx];
}

function getWeekCardHeaderClass(booking: MeetingBooking): string {
  if (booking.trang_thai === 'CANCELLED') {
    return 'meeting-cal-week-card__head--cancelled';
  }
  if (booking.trang_thai === 'COMPLETED') {
    return 'meeting-cal-week-card__head--completed';
  }
  return getRoomPalette(booking.room).weekHead;
}

function formatGmtOffsetLabel(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(offsetMin);
  const hrs = Math.floor(absMin / 60);
  const mins = absMin % 60;
  return mins === 0 ? `GMT${sign}${hrs}` : `GMT${sign}${hrs}:${padTwo(mins)}`;
}

function getBookingCardClasses(booking: MeetingBooking): string {
  if (booking.trang_thai === 'CANCELLED') {
    return 'meeting-cal-event meeting-cal-event--cancelled line-through opacity-85 hover:opacity-100';
  }
  if (booking.trang_thai === 'COMPLETED') {
    return 'meeting-cal-event meeting-cal-event--completed';
  }
  return getRoomPalette(booking.room).event;
}

function formatDisplayDate(dateStr: string): string {
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
}

function formatShortDate(dateStr: string): string {
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : dateStr;
}

function extractEndpointPath(nextUrl: string): string {
  if (!nextUrl.startsWith('http')) return nextUrl;
  try {
    const parsed = new URL(nextUrl);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return nextUrl;
  }
}

function roomMatchesFloorFilter(
  location: string | undefined,
  selectedFloorFilter: string,
  currentLang: 'vi' | 'en'
): boolean {
  if (!selectedFloorFilter || selectedFloorFilter.toLowerCase() === 'all') {
    return true;
  }
  const rFloor = extractFloor(location, currentLang);
  const rFloorVi = extractFloor(location, 'vi');
  const rFloorEn = extractFloor(location, 'en');
  const rFloorKey = getFloorKey(location);
  return (
    selectedFloorFilter === rFloor ||
    selectedFloorFilter === rFloorVi ||
    selectedFloorFilter === rFloorEn ||
    selectedFloorFilter === rFloorKey
  );
}

export const MeetingCalendarView: React.FC<MeetingCalendarViewProps> = ({
  rooms,
  currentUser,
  currentLang,
  canAddBooking,
  canModifyBooking,
  reloadTrigger,
  availableFloors,
  selectedFloorFilter,
  onFloorFilterChange,
  onSelectBooking,
  onEditBooking,
  onCancelBooking,
  onCreateBookingForDate,
  onError,
}) => {
  const { t } = useTranslation();
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowDate(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const todayStr = useMemo(() => formatISODate(nowDate), [nowDate]);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobileViewport(e.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);

  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [focusDate, setFocusDate] = useState<string>(() => formatISODate(new Date()));
  const [loadState, setLoadState] = useState<{ key: string; bookings: MeetingBooking[] }>({
    key: '',
    bookings: [],
  });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [myBookingsOnly, setMyBookingsOnly] = useState<boolean>(false);
  const [deselectedRoomIds, setDeselectedRoomIds] = useState<Set<number>>(() => new Set());
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState<boolean>(false);
  const [openWeekMenuKey, setOpenWeekMenuKey] = useState<string | null>(null);
  const [overlapModalState, setOverlapModalState] = useState<{
    dateStr: string;
    timeLabel: string;
    bookings: MeetingBooking[];
  } | null>(null);

  useEffect(() => {
    if (!openWeekMenuKey) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-week-card-menu-root="open"]')) return;
      setOpenWeekMenuKey(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenWeekMenuKey(null);
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openWeekMenuKey]);

  useEffect(() => {
    if (!overlapModalState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOverlapModalState(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overlapModalState]);

  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const focusParsed = useMemo(() => parseISODate(focusDate), [focusDate]);
  const focusYear = focusParsed.getFullYear();
  const focusMonth = focusParsed.getMonth() + 1;

  // Lưới tháng hiện tại (bao gồm đủ mọi tuần Thứ 2 → CN trong tháng để dùng chung cho Month, Week, Day & Mini Calendar)
  const monthGrid = useMemo(
    () => buildMonthGrid(focusYear, focusMonth),
    [focusYear, focusMonth]
  );

  const weekGrid = useMemo(() => buildWeekDays(focusDate), [focusDate]);

  const focusDayCell = useMemo<CalendarDayCell>(() => {
    const jsDay = focusParsed.getDay();
    const mondayIndex = (jsDay + 6) % 7;
    return {
      dateStr: focusDate,
      day: focusParsed.getDate(),
      month: focusMonth,
      year: focusYear,
      isCurrentMonth: true,
      isWeekend: mondayIndex >= 5,
    };
  }, [focusDate, focusParsed, focusMonth, focusYear]);

  const requestKey = `${monthGrid.startStr}:${monthGrid.endStr}:${statusFilter}:${reloadTrigger}`;
  const loading = loadState.key !== requestKey;
  const bookings = loadState.bookings;

  // Tải lịch đặt phòng cho toàn bộ lưới tháng đang xem
  useEffect(() => {
    let isMounted = true;

    const loadCalendarBookings = async () => {
      try {
        let baseUrl = `/api/meeting-bookings/?start_date=${monthGrid.startStr}&end_date=${monthGrid.endStr}&all=true`;
        if (statusFilter !== 'all') {
          baseUrl += `&trang_thai=${statusFilter}`;
        }

        const firstRes = await apiClient.get<PaginatedResponse<MeetingBooking> | MeetingBooking[]>(
          baseUrl
        );

        if (!isMounted) return;

        if (Array.isArray(firstRes)) {
          setLoadState({ key: requestKey, bookings: firstRes });
          return;
        }

        const accumulated: MeetingBooking[] = [...(firstRes?.results || [])];
        let nextUrl = firstRes?.next || null;
        let pagesFetched = 1;

        while (nextUrl && pagesFetched < MAX_CALENDAR_PAGES && isMounted) {
          const nextRes = await apiClient.get<PaginatedResponse<MeetingBooking> | MeetingBooking[]>(
            extractEndpointPath(nextUrl)
          );
          if (!isMounted) return;
          if (Array.isArray(nextRes)) {
            accumulated.push(...nextRes);
            nextUrl = null;
          } else {
            accumulated.push(...(nextRes?.results || []));
            nextUrl = nextRes?.next || null;
          }
          pagesFetched += 1;
        }

        setLoadState({ key: requestKey, bookings: accumulated });
      } catch (err: unknown) {
        if (!isMounted) return;
        setLoadState((prev) => ({ key: requestKey, bookings: prev.bookings }));
        if (err instanceof ApiError && onErrorRef.current) {
          onErrorRef.current(err.message);
        }
      }
    };

    loadCalendarBookings();

    return () => {
      isMounted = false;
    };
  }, [monthGrid.startStr, monthGrid.endStr, statusFilter, requestKey]);

  const knownRoomIds = useMemo(() => new Set(rooms.map((r) => r.id)), [rooms]);

  // Danh sách phòng ở sidebar lọc theo tầng (nếu đang chọn tầng)
  const sidebarRooms = useMemo(() => {
    return rooms.filter((r) =>
      roomMatchesFloorFilter(r.location, selectedFloorFilter, currentLang)
    );
  }, [rooms, selectedFloorFilter, currentLang]);

  const activeSidebarRoomIds = useMemo(
    () => new Set(sidebarRooms.filter((r) => !deselectedRoomIds.has(r.id)).map((r) => r.id)),
    [sidebarRooms, deselectedRoomIds]
  );

  const hasClearedAllSidebarRooms =
    sidebarRooms.length > 0 && activeSidebarRoomIds.size === 0;

  // Cho phép lịch của chính người đặt tại phòng nội bộ (không có trong `rooms`) hiển thị bình thường
  const isBookingRoomVisible = useMemo(() => {
    return (b: MeetingBooking): boolean => {
      if (knownRoomIds.has(b.room)) {
        return activeSidebarRoomIds.has(b.room);
      }
      if (hasClearedAllSidebarRooms) return false;
      return roomMatchesFloorFilter(
        b.room_detail?.location,
        selectedFloorFilter,
        currentLang
      );
    };
  }, [
    knownRoomIds,
    activeSidebarRoomIds,
    hasClearedAllSidebarRooms,
    selectedFloorFilter,
    currentLang,
  ]);

  const selectedAvailableRooms = useMemo(
    () =>
      sidebarRooms.filter(
        (r) => !deselectedRoomIds.has(r.id) && (r.trang_thai || 'AVAILABLE') === 'AVAILABLE'
      ),
    [sidebarRooms, deselectedRoomIds]
  );

  // Nếu sidebar đang lọc chỉ đúng 1 phòng khả dụng, gợi ý sẵn phòng đó khi tạo mới
  const singleSelectedRoomId =
    selectedAvailableRooms.length === 1 ? selectedAvailableRooms[0].id : null;

  // Lọc cuộc họp theo phòng đã tick, bộ lọc "Chỉ lịch của tôi" và ô tìm kiếm (không phân biệt dấu tiếng Việt)
  const filteredBookings = useMemo(() => {
    const q = normalizeSearchText(searchQuery).replace(/\s+/g, ' ');

    return bookings.filter((b) => {
      if (!isBookingRoomVisible(b)) return false;

      if (myBookingsOnly && currentUser?.id && b.organizer !== currentUser.id) {
        return false;
      }

      if (q) {
        const roomObj = rooms.find((r) => r.id === b.room) || b.room_detail;
        const searchableFields = [
          b.title,
          roomObj?.name,
          roomObj?.location,
          b.organizer_detail?.ho_ten,
          b.organizer_detail?.username,
          b.department_name || b.organizer_detail?.don_vi_ten,
          b.purpose,
        ];
        const matched = searchableFields.some((field) =>
          normalizeSearchText(field).replace(/\s+/g, ' ').includes(q)
        );
        if (!matched) {
          return false;
        }
      }

      return true;
    });
  }, [bookings, isBookingRoomVisible, myBookingsOnly, currentUser, searchQuery, rooms]);

  // Nhóm cuộc họp theo ngày YYYY-MM-DD
  const bookingsByDate = useMemo(() => {
    const grouped = new Map<string, MeetingBooking[]>();
    for (const b of filteredBookings) {
      const existing = grouped.get(b.date);
      if (existing) {
        existing.push(b);
      } else {
        grouped.set(b.date, [b]);
      }
    }
    for (const [key, list] of grouped.entries()) {
      grouped.set(key, sortDayBookings(list));
    }
    return grouped;
  }, [filteredBookings]);

  const myBookingsCountInMonth = useMemo(() => {
    if (!currentUser?.id) return 0;
    return bookings.filter(
      (b) => b.organizer === currentUser.id && isBookingRoomVisible(b)
    ).length;
  }, [bookings, currentUser, isBookingRoomVisible]);

  const handleToggleRoom = (roomId: number) => {
    setDeselectedRoomIds((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) {
        next.delete(roomId);
      } else {
        next.add(roomId);
      }
      return next;
    });
  };

  const handleSelectAllRooms = () => {
    setDeselectedRoomIds((prev) => {
      const next = new Set(prev);
      sidebarRooms.forEach((r) => next.delete(r.id));
      return next;
    });
  };

  const handleClearAllRooms = () => {
    setDeselectedRoomIds((prev) => {
      const next = new Set(prev);
      sidebarRooms.forEach((r) => next.add(r.id));
      return next;
    });
  };

  const handleNavigatePeriod = (direction: -1 | 1) => {
    setOpenWeekMenuKey(null);
    if (viewMode === 'month') {
      setFocusDate((prev) => addMonths(prev, direction));
    } else if (viewMode === 'week') {
      setFocusDate((prev) => addDays(prev, direction * 7));
    } else {
      setFocusDate((prev) => addDays(prev, direction));
    }
  };

  const handleGoToday = () => {
    setOpenWeekMenuKey(null);
    setFocusDate(todayStr);
  };

  const handleOpenDayView = (dateStr: string) => {
    setOpenWeekMenuKey(null);
    setFocusDate(dateStr);
    setViewMode('day');
  };

  const getRoomName = (booking: MeetingBooking): string => {
    const roomObj = rooms.find((r) => r.id === booking.room) || booking.room_detail;
    return roomObj?.name || t('meetings.table.roomFallback', { id: booking.room });
  };

  const getRoomLocation = (booking: MeetingBooking): string => {
    const roomObj = rooms.find((r) => r.id === booking.room) || booking.room_detail;
    return roomObj?.location || '';
  };

  const getDepartmentName = (booking: MeetingBooking): string => {
    return booking.department_name || booking.organizer_detail?.don_vi_ten || '';
  };

  const getOrganizerName = (booking: MeetingBooking): string => {
    return (
      booking.organizer_detail?.ho_ten ||
      booking.organizer_detail?.username ||
      t('meetings.table.staffFallback')
    );
  };

  const periodTitle = useMemo(() => {
    const monthName = t(`meetings.calendar.months.m${focusMonth}`);
    if (viewMode === 'month') {
      return t('meetings.calendar.monthYearLabel', {
        monthName,
        year: String(focusYear),
      });
    }
    if (viewMode === 'week') {
      return t('meetings.calendar.weekRangeLabel', {
        start: formatShortDate(weekGrid.startStr),
        end: formatDisplayDate(weekGrid.endStr),
      });
    }
    const jsDay = focusParsed.getDay();
    const mondayIdx = (jsDay + 6) % 7;
    const weekdayLabel = t(`meetings.calendar.weekdays.${WEEKDAY_KEYS[mondayIdx]}`);
    return t('meetings.calendar.dayLabel', {
      weekday: weekdayLabel,
      date: formatDisplayDate(focusDate),
    });
  }, [viewMode, focusMonth, focusYear, weekGrid, focusParsed, focusDate, t]);

  // Danh sách ngày hiển thị trong Week/Day time grid
  const timelineDays = useMemo(
    () => (viewMode === 'week' ? weekGrid.days : [focusDayCell]),
    [viewMode, weekGrid.days, focusDayCell]
  );

  const timelineBookings = useMemo(() => {
    const visibleDates = new Set(timelineDays.map((d) => d.dateStr));
    return filteredBookings.filter((b) => visibleDates.has(b.date));
  }, [filteredBookings, timelineDays]);

  const visibleBookings = useMemo(() => {
    if (viewMode === 'month') {
      const monthDateSet = new Set(monthGrid.cells.map((c) => c.dateStr));
      return filteredBookings.filter((b) => monthDateSet.has(b.date));
    }
    return timelineBookings;
  }, [viewMode, monthGrid.cells, filteredBookings, timelineBookings]);

  const maxVisibleColumns = viewMode === 'day' && !isMobileViewport ? 4 : 2;

  const timelineBounds = useMemo(
    () => getTimelineHourBounds(timelineBookings),
    [timelineBookings]
  );

  const timelineHours = useMemo(() => {
    const hours: number[] = [];
    for (let h = timelineBounds.startHour; h < timelineBounds.endHour; h++) {
      hours.push(h);
    }
    return hours;
  }, [timelineBounds]);

  const weekTickHours = useMemo(
    () => [...timelineHours, timelineBounds.endHour],
    [timelineHours, timelineBounds.endHour]
  );

  const gmtOffsetLabel = useMemo(() => formatGmtOffsetLabel(nowDate), [nowDate]);

  const renderHourlySlots = (dateStr: string, slotHeightPx: number) =>
    timelineHours.map((hour) => {
      const slotStart = `${padTwo(hour)}:00`;
      const slotEnd = hour === 23 ? '23:59' : `${padTwo(hour + 1)}:00`;
      const isPastSlot = isTimelineHourSlotPast(dateStr, hour, nowDate);
      const canBookSlot = canAddBooking && !isPastSlot;

      return (
        <button
          key={hour}
          type="button"
          disabled={!canBookSlot}
          onClick={() =>
            canBookSlot &&
            onCreateBookingForDate(dateStr, singleSelectedRoomId, slotStart, slotEnd)
          }
          title={isPastSlot && canAddBooking ? t('meetings.calendar.pastSlotTitle') : undefined}
          aria-label={
            canBookSlot
              ? t('meetings.calendar.bookAtSlot', {
                  time: slotStart,
                  date: formatDisplayDate(dateStr),
                })
              : isPastSlot && canAddBooking
                ? t('meetings.calendar.slotPassed', {
                    time: slotStart,
                    date: formatDisplayDate(dateStr),
                  })
                : undefined
          }
          style={{ height: `${slotHeightPx}px` }}
          className={`w-full block border-b border-border-subtle transition-colors ${
            canBookSlot
              ? 'meeting-cal-slot--open cursor-pointer'
              : isPastSlot
                ? 'meeting-cal-slot--past'
                : 'cursor-default'
          }`}
        />
      );
    });

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Thanh điều khiển Calendar (Toolbar) */}
      <div className="bg-surface p-4 rounded-2xl border border-border-subtle shadow-sm flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Trái: Điều hướng kỳ + Tiêu đề */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleNavigatePeriod(-1)}
              title={t('meetings.calendar.prevPeriod')}
              aria-label={t('meetings.calendar.prevPeriod')}
            >
              <i className="fa-solid fa-chevron-left" />
            </Button>
            <Button
              variant={focusDate === todayStr ? 'primary' : 'secondary'}
              size="sm"
              onClick={handleGoToday}
              className="font-bold whitespace-nowrap"
            >
              {t('meetings.calendar.today')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleNavigatePeriod(1)}
              title={t('meetings.calendar.nextPeriod')}
              aria-label={t('meetings.calendar.nextPeriod')}
            >
              <i className="fa-solid fa-chevron-right" />
            </Button>

            <h2 className="text-lg font-black text-main ml-1 sm:ml-2 tracking-tight">
              {periodTitle}
            </h2>
          </div>

          {/* Phải: Chuyển đổi Month / Week / Day + Nút mở sidebar mobile */}
          <div className="flex items-center gap-2 flex-wrap justify-between lg:justify-end">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-elevated border border-border-subtle text-xs font-bold text-main hover:bg-surface-hover transition-colors"
            >
              <i className="fa-solid fa-sliders text-primary" />
              <span>{t('meetings.calendar.toggleSidebar')}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDesktopSidebarCollapsed((prev) => !prev)}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-elevated border border-border-subtle text-xs font-bold text-main hover:bg-surface-hover transition-colors cursor-pointer"
            >
              <i className={`fa-solid ${isDesktopSidebarCollapsed ? 'fa-sliders' : 'fa-angles-left'} text-primary`} />
              <span>
                {isDesktopSidebarCollapsed
                  ? t('meetings.calendar.showSidebar')
                  : t('meetings.calendar.hideSidebar')}
              </span>
            </button>

            <div
              className="inline-flex rounded-xl border border-border-subtle bg-surface-elevated p-1 gap-1"
              role="group"
              aria-label={t('meetings.tabCalendar')}
            >
              {(['month', 'week', 'day'] as const).map((mode) => {
                const isActive = viewMode === mode;
                const labelKey =
                  mode === 'month'
                    ? 'meetings.calendar.viewMonth'
                    : mode === 'week'
                      ? 'meetings.calendar.viewWeek'
                      : 'meetings.calendar.viewDay';
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setOpenWeekMenuKey(null);
                      setViewMode(mode);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      isActive
                        ? 'bg-primary text-white shadow-xs'
                        : 'text-secondary hover:text-main hover:bg-surface-hover'
                    }`}
                  >
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Hàng 2: Tìm kiếm & Bộ lọc Tầng / Trạng thái */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-border-subtle">
          <div className="flex items-center gap-2 flex-1 max-w-xl">
            <div className="relative flex-1 max-w-md">
              <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-muted text-xs" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('meetings.calendar.searchPlaceholder')}
                aria-label={t('meetings.calendar.searchPlaceholder')}
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-surface-elevated border border-border-subtle text-main placeholder:text-muted text-xs font-medium focus:outline-none focus:ring-2 focus:ring-primary"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('meetings.calendar.clearSearch')}
                  title={t('meetings.calendar.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-muted hover:text-main hover:bg-surface-hover transition-colors"
                >
                  <i className="fa-solid fa-xmark text-xs" />
                </button>
              )}
            </div>
            {searchQuery.trim() && (
              <span className="text-[11px] font-bold text-primary bg-primary-subtle px-2.5 py-1 rounded-lg whitespace-nowrap">
                {t('meetings.calendar.allDayRoomsShown', {
                  count: String(visibleBookings.length),
                })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={selectedFloorFilter}
              onChange={(e) => onFloorFilterChange(e.target.value)}
              aria-label={t('meetings.filterFloorAria')}
              className="px-3 py-2 rounded-xl bg-surface-elevated border border-border-subtle text-main text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
            >
              <option value="all">{t('meetings.allFloors')}</option>
              {availableFloors.map((floor) => (
                <option key={floor} value={floor}>
                  {floor}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label={t('meetings.table.status')}
              className="px-3 py-2 rounded-xl bg-surface-elevated border border-border-subtle text-main text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer"
            >
              <option value="all">{t('meetings.allStatuses')}</option>
              <option value="CONFIRMED">{t('meetings.filterConfirmed')}</option>
              <option value="COMPLETED">{t('meetings.filterCompleted')}</option>
              <option value="CANCELLED">{t('meetings.filterCancelled')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bố cục chính: Sidebar trái (Mini Calendar + Lọc phòng + Chỉ lịch của tôi) | Lưới lịch phải */}
      <div className="flex flex-col lg:flex-row gap-4 items-start">
        {/* LEFT SIDEBAR */}
        <aside
          className={`w-full lg:w-64 xl:w-72 shrink-0 space-y-4 ${
            isMobileSidebarOpen ? 'block' : 'hidden'
          } ${isDesktopSidebarCollapsed ? 'lg:hidden' : 'lg:block'}`}
        >
          {/* Mini Month Calendar */}
          <div className="bg-surface p-4 rounded-2xl border border-border-subtle shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-main uppercase tracking-wider">
                {t('meetings.calendar.monthYearLabel', {
                  monthName: t(`meetings.calendar.months.m${focusMonth}`),
                  year: String(focusYear),
                })}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setFocusDate((prev) => addMonths(prev, -1))}
                  aria-label={t('meetings.calendar.prevPeriod')}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-secondary hover:text-main hover:bg-surface-hover transition-colors"
                >
                  <i className="fa-solid fa-chevron-left text-xs" />
                </button>
                <button
                  type="button"
                  onClick={() => setFocusDate((prev) => addMonths(prev, 1))}
                  aria-label={t('meetings.calendar.nextPeriod')}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-secondary hover:text-main hover:bg-surface-hover transition-colors"
                >
                  <i className="fa-solid fa-chevron-right text-xs" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 text-center gap-y-1">
              {WEEKDAY_KEYS.map((wk) => (
                <div
                  key={wk}
                  className="text-[11px] font-bold text-muted py-1"
                >
                  {t(`meetings.calendar.shortWeekdays.${wk}`)}
                </div>
              ))}

              {monthGrid.cells.map((cell) => {
                const isToday = cell.dateStr === todayStr;
                const isSelected = cell.dateStr === focusDate;
                const hasEvents = (bookingsByDate.get(cell.dateStr)?.length || 0) > 0;

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setFocusDate(cell.dateStr)}
                    className={`relative h-8 w-8 mx-auto rounded-lg text-xs font-semibold flex flex-col items-center justify-center transition-colors ${
                      isToday
                        ? 'bg-primary text-white font-black shadow-xs'
                        : isSelected
                          ? 'bg-primary-subtle text-primary font-bold ring-1 ring-primary'
                          : cell.isCurrentMonth
                            ? 'text-main hover:bg-surface-hover'
                            : 'text-muted opacity-50 hover:bg-surface-hover'
                    }`}
                  >
                    <span>{cell.day}</span>
                    {hasEvents && (
                      <span
                        className={`w-1 h-1 rounded-full mt-0.5 ${
                          isToday ? 'bg-white' : 'bg-primary'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bộ lọc "Chỉ lịch của tôi" */}
          {currentUser && currentUser.id > 0 && (
            <div className="bg-surface p-3.5 rounded-2xl border border-border-subtle shadow-sm">
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={myBookingsOnly}
                  onChange={(e) => setMyBookingsOnly(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border-subtle text-primary focus:ring-primary cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-main">
                      {t('meetings.calendar.myBookingsOnly')}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-primary-subtle text-primary">
                      {myBookingsCountInMonth}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted mt-0.5">
                    {t('meetings.calendar.myBookingsHint')}
                  </p>
                </div>
              </label>
            </div>
          )}

          {/* Danh sách Phòng họp ("Lịch phòng họp") */}
          <div className="bg-surface p-4 rounded-2xl border border-border-subtle shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black text-main uppercase tracking-wider">
                {t('meetings.calendar.roomCalendarsTitle')}
              </h3>
              <span className="text-[11px] font-semibold text-muted">
                {t('meetings.calendar.selectedRoomsCount', {
                  selected: String(activeSidebarRoomIds.size),
                  total: String(sidebarRooms.length),
                })}
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-bold">
              <button
                type="button"
                onClick={handleSelectAllRooms}
                className="text-primary hover:underline cursor-pointer"
              >
                {t('meetings.calendar.selectAllRooms')}
              </button>
              <span className="text-border-subtle">|</span>
              <button
                type="button"
                onClick={handleClearAllRooms}
                className="text-secondary hover:text-main hover:underline cursor-pointer"
              >
                {t('meetings.calendar.clearAllRooms')}
              </button>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {sidebarRooms.map((room) => {
                const isChecked = !deselectedRoomIds.has(room.id);
                const palette = getRoomPalette(room.id);
                return (
                  <label
                    key={room.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-surface-hover transition-colors cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => handleToggleRoom(room.id)}
                      className="h-4 w-4 rounded border-border-subtle text-primary focus:ring-primary cursor-pointer shrink-0"
                    />
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${palette.dot}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-main truncate">{room.name}</p>
                      <p className="text-[11px] text-muted truncate">
                        {room.location || t('meetings.table.notUpdated')} · {room.capacity}{' '}
                        {t('meetings.fields.people')}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </aside>

        {/* MAIN CALENDAR PANEL */}
        <section className="flex-1 min-w-0 w-full">
          {loading ? (
            <div className="bg-surface rounded-2xl border border-border-subtle p-12 text-center text-muted shadow-sm">
              <i className="fa-solid fa-spinner fa-spin text-3xl text-primary mb-3" />
              <p className="text-sm font-medium">{t('meetings.loadingBookings')}</p>
            </div>
          ) : hasClearedAllSidebarRooms ? (
            <div className="bg-surface rounded-2xl border border-border-subtle p-12 text-center shadow-sm">
              <div className="w-14 h-14 rounded-2xl bg-surface-elevated mx-auto flex items-center justify-center text-muted text-xl mb-3">
                <i className="fa-regular fa-calendar" />
              </div>
              <p className="text-sm font-semibold text-secondary">
                {t('meetings.calendar.noRoomsSelected')}
              </p>
            </div>
          ) : viewMode === 'month' ? (
            isMobileViewport ? (
              /* ===== CHẾ ĐỘ THÁNG MOBILE (< 768px): LƯỚI GỌN + DANH SÁCH NGÀY ĐÃ CHỌN (KHÔNG CUỘN NGANG) ===== */
              <div className="space-y-3">
                <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden p-3">
                  <div className="grid grid-cols-7 text-center mb-1">
                    {WEEKDAY_KEYS.map((wk, idx) => (
                      <div
                        key={wk}
                        className={`py-1.5 text-[11px] font-black uppercase ${
                          idx >= 5 ? 'text-danger' : 'text-secondary'
                        }`}
                      >
                        {t(`meetings.calendar.shortWeekdays.${wk}`)}
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {monthGrid.cells.map((cell) => {
                      const dayBookings = bookingsByDate.get(cell.dateStr) || [];
                      const isToday = cell.dateStr === todayStr;
                      const isSelected = cell.dateStr === focusDate;

                      return (
                        <button
                          key={cell.dateStr}
                          type="button"
                          onClick={() => setFocusDate(cell.dateStr)}
                          aria-pressed={isSelected}
                          aria-label={t('meetings.calendar.viewDaySchedule', {
                            date: formatDisplayDate(cell.dateStr),
                          })}
                          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 py-1 transition-colors cursor-pointer ${
                            isToday
                              ? 'bg-primary text-white font-black shadow-xs'
                              : isSelected
                                ? 'bg-primary-subtle text-primary font-bold ring-1 ring-primary'
                                : cell.isCurrentMonth
                                  ? 'text-main hover:bg-surface-hover font-semibold'
                                  : 'text-muted opacity-50 hover:bg-surface-hover'
                          }`}
                        >
                          <span className="text-xs leading-none">
                            {cell.day === 1 ? `${cell.day}/${cell.month}` : String(cell.day)}
                          </span>
                          {dayBookings.length > 0 && (
                            <span className="inline-flex items-center gap-0.5">
                              {dayBookings.slice(0, 3).map((b) => (
                                <span
                                  key={b.id}
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    isToday ? 'bg-white' : getRoomPalette(b.room).dot
                                  }`}
                                />
                              ))}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Danh sách cuộc họp của ngày đang chọn */}
                <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm p-3.5 space-y-2.5">
                  {(() => {
                    const selectedBookings = bookingsByDate.get(focusDate) || [];
                    const canBookSelectedDay = canAddBooking && focusDate >= todayStr;

                    return (
                      <>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h3 className="text-xs font-black text-main">
                            {t('meetings.calendar.mobileSelectedDayEvents', {
                              date: formatDisplayDate(focusDate),
                              count: String(selectedBookings.length),
                            })}
                          </h3>
                          {canBookSelectedDay && (
                            <Button
                              variant="primary"
                              size="sm"
                              icon="fa-plus"
                              onClick={() =>
                                onCreateBookingForDate(focusDate, singleSelectedRoomId)
                              }
                            >
                              {t('meetings.bookNowBtn')}
                            </Button>
                          )}
                        </div>

                        {selectedBookings.length === 0 ? (
                          <p className="text-xs text-muted py-4 text-center">
                            {t('meetings.calendar.emptyDayBookings')}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {selectedBookings.map((booking) => {
                              const timeRange = `${booking.start_time.slice(0, 5)} - ${booking.end_time.slice(0, 5)}`;
                              const isCancelled = booking.trang_thai === 'CANCELLED';
                              return (
                                <button
                                  key={booking.id}
                                  type="button"
                                  onClick={() => onSelectBooking(booking)}
                                  className={`w-full text-left px-3 py-2 rounded-xl transition-all cursor-pointer ${getBookingCardClasses(
                                    booking
                                  )}`}
                                >
                                  <p className="text-xs font-bold leading-snug break-words">
                                    {isCancelled && (
                                      <span className="mr-1 text-danger font-extrabold">
                                        {t('meetings.calendar.cancelledPrefix')}
                                      </span>
                                    )}
                                    <span>{booking.title}</span>
                                  </p>
                                  <p className="text-[11px] opacity-85 mt-0.5">
                                    {timeRange} · {getRoomName(booking)} · {getOrganizerName(booking)}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            ) : (
              /* ===== CHẾ ĐỘ THÁNG DESKTOP (>= 768px): LƯỚI 7 CỘT ĐẦY ĐỦ ===== */
              <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <div className="min-w-[680px]">
                    {/* Weekday Headers */}
                    <div className="grid grid-cols-7 border-b border-border-subtle meeting-cal-header-band">
                      {WEEKDAY_KEYS.map((wk, idx) => (
                        <div
                          key={wk}
                          className={`py-2.5 px-2 text-center text-xs font-black uppercase tracking-wider border-r last:border-r-0 border-border-subtle ${
                            idx >= 5 ? 'text-danger' : 'text-secondary'
                          }`}
                        >
                          {t(`meetings.calendar.weekdays.${wk}`)}
                        </div>
                      ))}
                    </div>

                    {/* Month Cells */}
                    <div className="grid grid-cols-7">
                      {monthGrid.cells.map((cell) => {
                        const dayBookings = bookingsByDate.get(cell.dateStr) || [];
                        const visibleEvents = dayBookings.slice(0, MAX_MONTH_CELL_EVENTS);
                        const hiddenCount = dayBookings.length - visibleEvents.length;
                        const isToday = cell.dateStr === todayStr;
                        const canBookCell = canAddBooking && cell.dateStr >= todayStr;

                        return (
                          <div
                            key={cell.dateStr}
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest('button')) return;
                              if (canBookCell) {
                                onCreateBookingForDate(cell.dateStr, singleSelectedRoomId);
                              }
                            }}
                            className={`group min-h-[128px] p-1.5 border-r border-b border-border-subtle flex flex-col gap-1 transition-colors ${
                              isToday
                                ? 'meeting-cal-today-cell'
                                : cell.isCurrentMonth
                                  ? 'hover:bg-surface-hover'
                                  : 'meeting-cal-outside-cell opacity-80 hover:opacity-100'
                            } ${canBookCell ? 'cursor-pointer' : ''}`}
                          >
                            {/* Day Number Row */}
                            <div className="flex items-center justify-between gap-1 px-0.5">
                              <button
                                type="button"
                                onClick={() => handleOpenDayView(cell.dateStr)}
                                title={t('meetings.calendar.viewDaySchedule', {
                                  date: formatDisplayDate(cell.dateStr),
                                })}
                                className={`inline-flex items-center justify-center rounded-lg px-1.5 py-0.5 text-xs font-bold transition-colors cursor-pointer ${
                                  isToday
                                    ? 'bg-primary text-white font-black shadow-xs'
                                    : cell.dateStr === focusDate
                                      ? 'bg-primary-subtle text-primary'
                                      : cell.isCurrentMonth
                                        ? 'text-main hover:bg-surface-hover'
                                        : 'text-muted hover:bg-surface-hover'
                                }`}
                              >
                                {cell.day === 1
                                  ? `${cell.day}/${cell.month}`
                                  : String(cell.day)}
                              </button>

                              {canBookCell && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onCreateBookingForDate(cell.dateStr, singleSelectedRoomId)
                                  }
                                  aria-label={t('meetings.calendar.bookOnDate', {
                                    date: formatDisplayDate(cell.dateStr),
                                  })}
                                  title={t('meetings.calendar.bookOnDate', {
                                    date: formatDisplayDate(cell.dateStr),
                                  })}
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-5 h-5 rounded-md flex items-center justify-center text-primary hover:bg-primary-subtle transition-opacity cursor-pointer"
                                >
                                  <i className="fa-solid fa-plus text-[10px]" />
                                </button>
                              )}
                            </div>

                            {/* Day Events */}
                            <div className="space-y-1 flex-1 min-w-0">
                              {visibleEvents.map((booking) => {
                                const startShort = booking.start_time.slice(0, 5);
                                const roomName = getRoomName(booking);
                                const organizerName = getOrganizerName(booking);
                                const isCancelled = booking.trang_thai === 'CANCELLED';

                                return (
                                  <button
                                    key={booking.id}
                                    type="button"
                                    onClick={() => onSelectBooking(booking)}
                                    title={`${startShort} - ${booking.end_time.slice(0, 5)} | ${booking.title} | ${roomName}`}
                                    className={`w-full text-left px-1.5 py-1 rounded-md text-[11px] leading-tight transition-all cursor-pointer ${getBookingCardClasses(
                                      booking
                                    )}`}
                                  >
                                    <p className="font-bold truncate">
                                      <span className="mr-1 font-black">{startShort}</span>
                                      {isCancelled && (
                                        <span className="mr-1 text-danger font-extrabold">
                                          {t('meetings.calendar.cancelledPrefix')}
                                        </span>
                                      )}
                                      <span>{booking.title}</span>
                                    </p>
                                    <p className="text-[10px] opacity-85 truncate">
                                      {roomName} · {organizerName}
                                    </p>
                                  </button>
                                );
                              })}

                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenDayView(cell.dateStr)}
                                  className="w-full text-left px-1.5 py-0.5 rounded text-[11px] font-bold text-primary hover:bg-primary-subtle transition-colors cursor-pointer"
                                >
                                  {t('meetings.calendar.moreCount', {
                                    count: String(hiddenCount),
                                  })}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )
          ) : viewMode === 'week' ? (
            /* ===== CHẾ ĐỘ TUẦN (WEEK) — LƯỚI SẠCH GMT+X & THẺ 2 PHẦN NỔI KHỐI ===== */
            <div className="meeting-cal-week-shell overflow-hidden">
              <div className="meeting-cal-week-topbar px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-primary-subtle text-primary flex items-center justify-center shrink-0">
                    <i className="fa-regular fa-calendar-check text-[13px]" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-bold text-primary truncate">
                    {t('meetings.calendar.weekPanelTitle')}
                  </span>
                </div>
                {canAddBooking && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon="fa-plus"
                    onClick={() =>
                      onCreateBookingForDate(
                        focusDate >= todayStr ? focusDate : todayStr,
                        singleSelectedRoomId
                      )
                    }
                  >
                    {t('meetings.bookNowBtn')}
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-[840px]">
                  {/* Header cột ngày 2 dòng + ô góc trái GMT+X */}
                  <div className="flex meeting-cal-week-header">
                    <div className="w-16 shrink-0 py-2 px-1 flex flex-col items-center justify-center gap-0.5 text-muted">
                      <i className="fa-regular fa-clock text-[12px]" aria-hidden="true" />
                      <span className="text-[11px] font-semibold leading-none tabular-nums">
                        {gmtOffsetLabel}
                      </span>
                    </div>
                    <div className="flex-1 grid grid-cols-7">
                      {timelineDays.map((dayCell) => {
                        const isToday = dayCell.dateStr === todayStr;
                        const jsDay = parseISODate(dayCell.dateStr).getDay();
                        const mondayIdx = (jsDay + 6) % 7;
                        const weekdayText = t(`meetings.calendar.weekdays.${WEEKDAY_KEYS[mondayIdx]}`);

                        return (
                          <div key={dayCell.dateStr} className="py-2.5 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => handleOpenDayView(dayCell.dateStr)}
                              title={t('meetings.calendar.viewDaySchedule', {
                                date: formatDisplayDate(dayCell.dateStr),
                              })}
                              className="inline-flex flex-col items-center gap-0.5 cursor-pointer group"
                            >
                              <span
                                className={`text-[12px] font-bold leading-tight tabular-nums px-2 py-0.5 rounded-md transition-colors ${
                                  isToday
                                    ? 'bg-primary text-white shadow-xs'
                                    : 'text-main group-hover:text-primary'
                                }`}
                              >
                                {formatDisplayDate(dayCell.dateStr)}
                              </span>
                              <span
                                className={`text-[11px] font-medium leading-tight ${
                                  isToday ? 'text-primary font-bold' : 'text-muted'
                                }`}
                              >
                                {weekdayText}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hàng đệm trên cùng giúp nhãn mốc giờ đầu tiên (07:00) căn giữa vạch mà không bị cắt */}
                  <div className="flex">
                    <div
                      style={{ height: `${WEEK_TOP_BUFFER_PX}px` }}
                      className="w-16 shrink-0 border-r border-b border-border-subtle meeting-cal-week-gutter"
                    />
                    <div className="flex-1 grid grid-cols-7">
                      {timelineDays.map((dayCell) => {
                        const isToday = dayCell.dateStr === todayStr;
                        return (
                          <div
                            key={`top-buf-${dayCell.dateStr}`}
                            style={{ height: `${WEEK_TOP_BUFFER_PX}px` }}
                            className={`border-r last:border-r-0 border-b border-border-subtle ${
                              isToday ? 'meeting-cal-today-col' : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Lưới trục giờ Tuần */}
                  <div className="flex relative">
                    {/* Cột trục giờ bên trái (nhãn nằm thẳng giữa vạch kẻ ngang) */}
                    <div className="w-16 shrink-0 border-r border-border-subtle meeting-cal-week-gutter select-none">
                      <div
                        className="relative"
                        style={{ height: `${timelineHours.length * WEEK_HOUR_HEIGHT_PX}px` }}
                      >
                        {weekTickHours.map((hour) => (
                          <span
                            key={hour}
                            style={{
                              top: `${(hour - timelineBounds.startHour) * WEEK_HOUR_HEIGHT_PX}px`,
                            }}
                            className="absolute right-2.5 -translate-y-1/2 text-[11px] font-semibold text-muted tabular-nums leading-none"
                          >
                            {`${padTwo(hour)}:00`}
                          </span>
                        ))}
                      </div>
                      <div style={{ height: `${WEEK_BOTTOM_BUFFER_PX}px` }} />
                    </div>

                    {/* 7 Cột ngày */}
                    <div className="flex-1 grid grid-cols-7">
                      {timelineDays.map((dayCell, dayIdx) => {
                        const dayBookings = bookingsByDate.get(dayCell.dateStr) || [];
                        const placedEvents = layoutDayTimelineEvents(
                          dayBookings,
                          timelineBounds.startHour,
                          timelineBounds.endHour
                        );
                        const isToday = dayCell.dateStr === todayStr;
                        const showNowIndicator =
                          isToday &&
                          nowMinutes >= timelineBounds.startHour * 60 &&
                          nowMinutes <= timelineBounds.endHour * 60;
                        const nowTopPx =
                          ((nowMinutes - timelineBounds.startHour * 60) / 60) *
                          WEEK_HOUR_HEIGHT_PX;

                        return (
                          <div
                            key={dayCell.dateStr}
                            className={`border-r last:border-r-0 border-border-subtle ${
                              isToday ? 'meeting-cal-today-col' : ''
                            }`}
                          >
                            <div className="relative">
                              {renderHourlySlots(dayCell.dateStr, WEEK_HOUR_HEIGHT_PX)}

                              {showNowIndicator && (
                                <div
                                  aria-hidden="true"
                                  style={{ top: `${nowTopPx}px` }}
                                  className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                                >
                                  <span className="w-2 h-2 -ml-1 rounded-full meeting-cal-now-line shrink-0" />
                                  <span className="h-[2px] flex-1 meeting-cal-now-line" />
                                </div>
                              )}

                              {buildDisplayTimelineItems(placedEvents, maxVisibleColumns).map(
                                (displayItem) => {
                                  if (
                                    displayItem.kind === 'cluster' &&
                                    displayItem.bookings.length > 1
                                  ) {
                                    const primary = displayItem.primaryBooking;
                                    const clusterTimeLabel = `${minutesToHHMM(
                                      displayItem.startMin
                                    )} - ${minutesToHHMM(displayItem.endMin)}`;
                                    return (
                                      <WeekTimelineEventCard
                                        key={displayItem.id}
                                        variant="cluster"
                                        booking={primary}
                                        clusterBookings={displayItem.bookings}
                                        startMin={displayItem.startMin}
                                        endMin={displayItem.endMin}
                                        column={displayItem.column}
                                        totalColumns={displayItem.totalColumns}
                                        isOverlay={displayItem.isOverlay}
                                        timelineStartHour={timelineBounds.startHour}
                                        timelineEndHour={timelineBounds.endHour}
                                        hourHeightPx={WEEK_HOUR_HEIGHT_PX}
                                        roomName={getRoomName(primary)}
                                        roomLocation={getRoomLocation(primary)}
                                        organizerName={getOrganizerName(primary)}
                                        departmentName={getDepartmentName(primary)}
                                        headerClass={getWeekCardHeaderClass(primary)}
                                        isMenuOpen={false}
                                        canModify={false}
                                        onToggleMenu={() => {}}
                                        onCloseMenu={() => {}}
                                        onSelect={() => {
                                          setOpenWeekMenuKey(null);
                                          setOverlapModalState({
                                            dateStr: dayCell.dateStr,
                                            timeLabel: clusterTimeLabel,
                                            bookings: displayItem.bookings,
                                          });
                                        }}
                                      />
                                    );
                                  }

                                  const { booking, startMin, endMin, column, totalColumns } =
                                    displayItem.kind === 'single'
                                      ? displayItem.item
                                      : {
                                          booking: displayItem.primaryBooking,
                                          startMin: displayItem.startMin,
                                          endMin: displayItem.endMin,
                                          column: displayItem.column,
                                          totalColumns: displayItem.totalColumns,
                                        };
                                  const menuKey = `week-card-${booking.id}`;
                                  const canModify = Boolean(
                                    canModifyBooking && canModifyBooking(booking)
                                  );

                                  return (
                                    <WeekTimelineEventCard
                                      key={booking.id}
                                      variant="single"
                                      booking={booking}
                                      startMin={startMin}
                                      endMin={endMin}
                                      column={column}
                                      totalColumns={totalColumns}
                                      timelineStartHour={timelineBounds.startHour}
                                      timelineEndHour={timelineBounds.endHour}
                                      hourHeightPx={WEEK_HOUR_HEIGHT_PX}
                                      roomName={getRoomName(booking)}
                                      roomLocation={getRoomLocation(booking)}
                                      organizerName={getOrganizerName(booking)}
                                      departmentName={getDepartmentName(booking)}
                                      headerClass={getWeekCardHeaderClass(booking)}
                                      isFirstColumn={dayIdx === 0}
                                      isMenuOpen={openWeekMenuKey === menuKey}
                                      canModify={canModify}
                                      onToggleMenu={() =>
                                        setOpenWeekMenuKey((prev) =>
                                          prev === menuKey ? null : menuKey
                                        )
                                      }
                                      onCloseMenu={() => setOpenWeekMenuKey(null)}
                                      onSelect={() => {
                                        setOpenWeekMenuKey(null);
                                        onSelectBooking(booking);
                                      }}
                                      onEdit={
                                        onEditBooking
                                          ? () => onEditBooking(booking)
                                          : undefined
                                      }
                                      onCancel={
                                        onCancelBooking
                                          ? () => onCancelBooking(booking)
                                          : undefined
                                      }
                                    />
                                  );
                                }
                              )}
                            </div>
                            <div style={{ height: `${WEEK_BOTTOM_BUFFER_PX}px` }} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* ===== CHẾ ĐỘ NGÀY (DAY) — LƯỚI TRỤC GIỜ DỌC ===== */
            <div className="bg-surface rounded-2xl border border-border-subtle shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 border-b border-border-subtle meeting-cal-header-band flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-secondary">
                  {timelineBookings.length > 0
                    ? t('meetings.calendar.allDayRoomsShown', {
                        count: String(timelineBookings.length),
                      })
                    : t('meetings.calendar.emptyDayBookings')}
                </span>
                {canAddBooking && focusDate >= todayStr && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon="fa-plus"
                    onClick={() => onCreateBookingForDate(focusDate, singleSelectedRoomId)}
                  >
                    {t('meetings.bookNowBtn')}
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto">
                <div className="min-w-full">
                  {/* Sticky Day Column Headers */}
                  <div className="flex border-b border-border-subtle meeting-cal-header-band">
                    <div className="w-14 shrink-0 border-r border-border-subtle" />
                    <div className="flex-1 grid grid-cols-1">
                      {timelineDays.map((dayCell) => {
                        const isToday = dayCell.dateStr === todayStr;
                        const jsDay = parseISODate(dayCell.dateStr).getDay();
                        const mondayIdx = (jsDay + 6) % 7;
                        const weekdayText = t(`meetings.calendar.weekdays.${WEEKDAY_KEYS[mondayIdx]}`);

                        return (
                          <div
                            key={dayCell.dateStr}
                            className={`py-2.5 px-2 text-center border-r last:border-r-0 border-border-subtle ${
                              isToday ? 'meeting-cal-today-cell' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenDayView(dayCell.dateStr)}
                              className="inline-flex items-center gap-1.5 text-xs font-black cursor-pointer hover:text-primary transition-colors"
                            >
                              <span className={isToday ? 'text-primary' : 'text-secondary'}>
                                {weekdayText}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-lg ${
                                  isToday ? 'bg-primary text-white' : 'text-main'
                                }`}
                              >
                                {formatShortDate(dayCell.dateStr)}
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Hourly Time Grid */}
                  <div className="flex relative">
                    {/* Time Gutter */}
                    <div className="w-14 shrink-0 border-r border-border-subtle meeting-cal-gutter-band select-none">
                      {timelineHours.map((hour) => (
                        <div
                          key={hour}
                          style={{ height: `${HOUR_HEIGHT_PX}px` }}
                          className="pr-2 pt-1 text-right text-[11px] font-bold text-muted border-b border-border-subtle"
                        >
                          {`${padTwo(hour)}:00`}
                        </div>
                      ))}
                    </div>

                    {/* Day Column */}
                    <div className="flex-1 grid grid-cols-1">
                      {timelineDays.map((dayCell) => {
                        const dayBookings = bookingsByDate.get(dayCell.dateStr) || [];
                        const placedEvents = layoutDayTimelineEvents(
                          dayBookings,
                          timelineBounds.startHour,
                          timelineBounds.endHour
                        );
                        const isToday = dayCell.dateStr === todayStr;
                        const showNowIndicator =
                          isToday &&
                          nowMinutes >= timelineBounds.startHour * 60 &&
                          nowMinutes <= timelineBounds.endHour * 60;
                        const nowTopPx =
                          ((nowMinutes - timelineBounds.startHour * 60) / 60) * HOUR_HEIGHT_PX;

                        return (
                          <div
                            key={dayCell.dateStr}
                            className={`relative border-r last:border-r-0 border-border-subtle ${
                              isToday ? 'meeting-cal-today-col' : ''
                            }`}
                          >
                            {/* Clickable / Locked Hourly Slots */}
                            {renderHourlySlots(dayCell.dateStr, HOUR_HEIGHT_PX)}

                            {/* Mốc thời gian hiện tại trên cột Hôm nay */}
                            {showNowIndicator && (
                              <div
                                aria-hidden="true"
                                style={{ top: `${nowTopPx}px` }}
                                className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                              >
                                <span className="w-2 h-2 -ml-1 rounded-full meeting-cal-now-line shrink-0" />
                                <span className="h-[2px] flex-1 meeting-cal-now-line" />
                              </div>
                            )}

                            {/* Positioned Event Blocks */}
                            {buildDisplayTimelineItems(placedEvents, maxVisibleColumns).map((displayItem) => {
                              if (displayItem.kind === 'cluster' && displayItem.bookings.length > 1) {
                                const primary = displayItem.primaryBooking;
                                const hiddenCount = displayItem.bookings.length - 1;
                                const clusterTimeLabel = `${minutesToHHMM(displayItem.startMin)} - ${minutesToHHMM(displayItem.endMin)}`;
                                const topPx =
                                  ((displayItem.startMin - timelineBounds.startHour * 60) / 60) *
                                  HOUR_HEIGHT_PX;
                                const heightPx = Math.max(
                                  28,
                                  ((displayItem.endMin - displayItem.startMin) / 60) *
                                    HOUR_HEIGHT_PX -
                                    2
                                );
                                const isShortCluster = heightPx < 50;
                                const clusterWidthPct = displayItem.isOverlay
                                  ? 38
                                  : 100 / displayItem.totalColumns;
                                const clusterLeftPct = displayItem.isOverlay
                                  ? 62
                                  : displayItem.column * clusterWidthPct;
                                const clusterMargin = displayItem.isOverlay ? 1 : 2;
                                const isCancelled = primary.trang_thai === 'CANCELLED';
                                const tooltipText = displayItem.bookings
                                  .map(
                                    (b) =>
                                      `${b.start_time.slice(0, 5)} - ${b.end_time.slice(0, 5)} | ${b.title} | ${getRoomName(b)}`
                                  )
                                  .join('\n');

                                return (
                                  <button
                                    key={displayItem.id}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOverlapModalState({
                                        dateStr: dayCell.dateStr,
                                        timeLabel: clusterTimeLabel,
                                        bookings: displayItem.bookings,
                                      });
                                    }}
                                    style={{
                                      top: `${topPx + 1}px`,
                                      height: `${heightPx}px`,
                                      left: `calc(${clusterLeftPct}% + ${clusterMargin}px)`,
                                      width: `calc(${clusterWidthPct}% - ${clusterMargin * 2}px)`,
                                    }}
                                    title={tooltipText}
                                    aria-label={`${primary.title} (${t('meetings.calendar.overlapClusterCount', { count: String(hiddenCount) })})`}
                                    className={`absolute ${
                                      displayItem.isOverlay ? 'z-20' : 'z-10'
                                    } rounded-lg text-left overflow-hidden shadow-xs transition-all cursor-pointer px-2 py-1 ${getBookingCardClasses(
                                      primary
                                    )}`}
                                  >
                                    {isShortCluster ? (
                                      <div className="flex items-center justify-between gap-1 min-w-0">
                                        <p className="text-[11px] font-bold leading-tight truncate flex-1">
                                          {isCancelled && (
                                            <span className="mr-1 text-danger font-extrabold">
                                              {t('meetings.calendar.cancelledPrefix')}
                                            </span>
                                          )}
                                          <span>{primary.title}</span>
                                        </p>
                                        <span className="meeting-cal-cluster-badge shrink-0 px-1.5 py-0.5 rounded text-[10px] font-black leading-none">
                                          {`+${hiddenCount}`}
                                        </span>
                                      </div>
                                    ) : (
                                      <>
                                        <p className="text-[11px] font-bold leading-tight break-words line-clamp-2">
                                          {isCancelled && (
                                            <span className="mr-1 text-danger font-extrabold">
                                              {t('meetings.calendar.cancelledPrefix')}
                                            </span>
                                          )}
                                          <span>{primary.title}</span>
                                        </p>
                                        <div className="mt-1 flex items-center justify-between gap-1 flex-wrap">
                                          <span className="meeting-cal-cluster-badge inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-black leading-none whitespace-nowrap">
                                            {t('meetings.calendar.overlapClusterCount', {
                                              count: String(hiddenCount),
                                            })}
                                          </span>
                                          {heightPx >= 64 && (
                                            <span className="text-[10px] opacity-85 truncate">
                                              {`${primary.start_time.slice(0, 5)} · ${getRoomName(primary)}`}
                                            </span>
                                          )}
                                        </div>
                                      </>
                                    )}
                                  </button>
                                );
                              }

                              const { booking, startMin, endMin, column, totalColumns } =
                                displayItem.kind === 'single'
                                  ? displayItem.item
                                  : {
                                      booking: displayItem.primaryBooking,
                                      startMin: displayItem.startMin,
                                      endMin: displayItem.endMin,
                                      column: displayItem.column,
                                      totalColumns: displayItem.totalColumns,
                                    };
                              const topPx =
                                ((startMin - timelineBounds.startHour * 60) / 60) * HOUR_HEIGHT_PX;
                              const heightPx = Math.max(
                                26,
                                ((endMin - startMin) / 60) * HOUR_HEIGHT_PX - 2
                              );
                              const widthPct = 100 / totalColumns;
                              const leftPct = column * widthPct;
                              const isCancelled = booking.trang_thai === 'CANCELLED';
                              const startShort = booking.start_time.slice(0, 5);
                              const timeRange = `${startShort} - ${booking.end_time.slice(0, 5)}`;
                              const roomName = getRoomName(booking);
                              const organizerName = getOrganizerName(booking);
                              const shouldWrapTitle = isMobileViewport || totalColumns > 1;
                              const titleClampClass =
                                heightPx >= 64
                                  ? 'line-clamp-3'
                                  : heightPx >= 40
                                    ? 'line-clamp-2'
                                    : 'truncate';

                              return (
                                <button
                                  key={booking.id}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectBooking(booking);
                                  }}
                                  style={{
                                    top: `${topPx + 1}px`,
                                    height: `${heightPx}px`,
                                    left: `calc(${leftPct}% + 2px)`,
                                    width: `calc(${widthPct}% - 4px)`,
                                  }}
                                  title={`${timeRange} | ${booking.title} | ${roomName} | ${organizerName}`}
                                  className={`absolute z-10 rounded-lg text-left overflow-hidden shadow-xs transition-all cursor-pointer px-2 py-1 ${getBookingCardClasses(
                                    booking
                                  )}`}
                                >
                                  <p
                                    className={`text-[11px] font-bold leading-tight break-words ${
                                      shouldWrapTitle ? titleClampClass : 'truncate'
                                    }`}
                                  >
                                    {isCancelled && (
                                      <span className="mr-1 text-danger font-extrabold">
                                        {t('meetings.calendar.cancelledPrefix')}
                                      </span>
                                    )}
                                    <span>{booking.title}</span>
                                  </p>
                                  {heightPx >= 38 && (
                                    <p className="text-[10px] opacity-85 truncate mt-0.5">
                                      {`${timeRange} · ${roomName} · ${organizerName}`}
                                    </p>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Modal danh sách cuộc họp trùng giờ */}
      {overlapModalState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('meetings.calendar.overlapModalTitle', {
            count: String(overlapModalState.bookings.length),
          })}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOverlapModalState(null);
          }}
          className="meeting-cal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-border-subtle rounded-2xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-border-subtle flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-main leading-snug break-words">
                  {t('meetings.calendar.overlapModalTitle', {
                    count: String(overlapModalState.bookings.length),
                  })}
                </h3>
                <p className="text-xs text-secondary mt-0.5 leading-snug break-words">
                  {`${formatDisplayDate(overlapModalState.dateStr)} · ${overlapModalState.timeLabel} · ${t('meetings.calendar.overlapModalSubtitle')}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverlapModalState(null)}
                aria-label={t('meetings.modalDetail.close')}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-secondary hover:text-main hover:bg-surface-hover transition-colors cursor-pointer shrink-0"
              >
                <i className="fa-solid fa-xmark" />
              </button>
            </div>

            <div className="p-4 space-y-2 overflow-y-auto">
              {overlapModalState.bookings.map((booking) => {
                const timeRange = `${booking.start_time.slice(0, 5)} - ${booking.end_time.slice(0, 5)}`;
                const isCancelled = booking.trang_thai === 'CANCELLED';
                return (
                  <button
                    key={booking.id}
                    type="button"
                    onClick={() => {
                      setOverlapModalState(null);
                      onSelectBooking(booking);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl transition-all cursor-pointer ${getBookingCardClasses(
                      booking
                    )}`}
                  >
                    <p className="text-xs font-bold leading-snug break-words">
                      {isCancelled && (
                        <span className="mr-1 text-danger font-extrabold">
                          {t('meetings.calendar.cancelledPrefix')}
                        </span>
                      )}
                      <span>{booking.title}</span>
                    </p>
                    <p className="text-[11px] opacity-85 mt-1 break-words">
                      {`${timeRange} · ${getRoomName(booking)} · ${getOrganizerName(booking)}`}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="px-4 py-3 border-t border-border-subtle flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setOverlapModalState(null)}
              >
                {t('meetings.modalDetail.close')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MeetingCalendarView;
