import { describe, it, expect } from 'vitest';
import { MeetingBooking } from '@app-types/meeting';
import {
  buildDisplayTimelineItems,
  buildMonthGrid,
  buildWeekDays,
  getDefaultBookingTimeWindow,
  getMeetingNowParts,
  getTimelineHourBounds,
  isTimelineHourSlotPast,
  layoutDayTimelineEvents,
} from './meetingCalendar';

const makeBooking = (
  id: number,
  start: string,
  end: string,
  trangThai: MeetingBooking['trang_thai'] = 'CONFIRMED'
): MeetingBooking => ({
  id,
  room: id,
  organizer: 1,
  department: 1,
  department_name: 'Phòng HC',
  title: `Họp ${id}`,
  date: '2026-11-02',
  start_time: start,
  end_time: end,
  attendees_count: 5,
  purpose: '',
  trang_thai: trangThai,
  created_at: '2026-11-01T08:00:00Z',
});

describe('meetingCalendar utilities', () => {
  it('builds a Monday-to-Sunday month grid covering full weeks', () => {
    // Tháng 11/2026: ngày 1/11 là Chủ nhật -> cần bù T2..T7 tuần trước (26/10..31/10)
    const grid = buildMonthGrid(2026, 11);
    expect(grid.startStr).toBe('2026-10-26');
    expect(grid.endStr).toBe('2026-12-06');
    expect(grid.cells.length).toBe(42);
    expect(grid.cells[0].isCurrentMonth).toBe(false);
    expect(grid.cells[6].dateStr).toBe('2026-11-01');
    expect(grid.cells[6].isCurrentMonth).toBe(true);
    expect(grid.cells[6].isWeekend).toBe(true);
  });

  it('builds 7-day Monday-to-Sunday week containing focus date', () => {
    const week = buildWeekDays('2026-11-04'); // Thứ 4
    expect(week.startStr).toBe('2026-11-02');
    expect(week.endStr).toBe('2026-11-08');
    expect(week.days).toHaveLength(7);
  });

  it('assigns parallel columns to overlapping events on timeline', () => {
    const bookings = [
      makeBooking(1, '09:00:00', '10:30:00'),
      makeBooking(2, '09:30:00', '11:00:00'),
      makeBooking(3, '13:00:00', '14:00:00'),
    ];
    const placed = layoutDayTimelineEvents(bookings, 7, 20);
    expect(placed).toHaveLength(3);

    const b1 = placed.find((p) => p.booking.id === 1)!;
    const b2 = placed.find((p) => p.booking.id === 2)!;
    const b3 = placed.find((p) => p.booking.id === 3)!;

    expect(b1.totalColumns).toBe(2);
    expect(b2.totalColumns).toBe(2);
    expect(b1.column).not.toBe(b2.column);
    expect(b3.totalColumns).toBe(1);
    expect(b3.column).toBe(0);
  });

  it('expands timeline hour bounds when bookings fall outside 07:00-20:00', () => {
    const bounds = getTimelineHourBounds([
      makeBooking(1, '06:15:00', '07:30:00'),
      makeBooking(2, '19:30:00', '21:15:00'),
    ]);
    expect(bounds.startHour).toBe(6);
    expect(bounds.endHour).toBe(22);
  });

  it('locks past hourly slots on today in GMT+7 and allows future slots regardless of local TZ', () => {
    const now = new Date('2026-12-05T14:15:00+07:00');
    expect(isTimelineHourSlotPast('2026-12-04', 20, now)).toBe(true);
    expect(isTimelineHourSlotPast('2026-12-05', 13, now)).toBe(true);
    expect(isTimelineHourSlotPast('2026-12-05', 14, now)).toBe(true);
    expect(isTimelineHourSlotPast('2026-12-05', 15, now)).toBe(false);
    expect(isTimelineHourSlotPast('2026-12-06', 7, now)).toBe(false);

    // Mốc UTC: 02:15 UTC = 09:15 GMT+7 -> slot 09:00 đã qua, slot 10:00 còn đặt được
    const utcInstant = new Date('2026-12-15T02:15:00Z');
    expect(getMeetingNowParts(utcInstant)).toMatchObject({
      dateStr: '2026-12-15',
      hour: 9,
      minute: 15,
      minutesOfDay: 9 * 60 + 15,
    });
    expect(isTimelineHourSlotPast('2026-12-15', 9, utcInstant)).toBe(true);
    expect(isTimelineHourSlotPast('2026-12-15', 10, utcInstant)).toBe(false);

    // Mốc UTC qua ngày ở Việt Nam: 20:00 UTC ngày 14/12 = 03:00 GMT+7 ngày 15/12
    const crossDayUtc = new Date('2026-12-14T20:00:00Z');
    expect(getMeetingNowParts(crossDayUtc).dateStr).toBe('2026-12-15');
    expect(isTimelineHourSlotPast('2026-12-14', 20, crossDayUtc)).toBe(true);
    expect(isTimelineHourSlotPast('2026-12-15', 7, crossDayUtc)).toBe(false);
  });

  it('computes upcoming default booking window on today after 09:00 in GMT+7', () => {
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T08:20:00+07:00'))).toEqual({
      startTime: '09:00',
      endTime: '10:00',
    });
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T14:15:00+07:00'))).toEqual({
      startTime: '15:00',
      endTime: '16:00',
    });
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T22:20:00+07:00'))).toEqual({
      startTime: '23:00',
      endTime: '23:45',
    });
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T23:52:00+07:00'))).toEqual({
      startTime: '23:53',
      endTime: '23:59',
    });
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T23:57:00+07:00'))).toEqual({
      startTime: '23:58',
      endTime: '23:59',
    });
    expect(getDefaultBookingTimeWindow('2026-12-05', new Date('2026-12-05T23:59:00+07:00'))).toBeNull();
    expect(getDefaultBookingTimeWindow('2026-12-06', new Date('2026-12-05T18:00:00+07:00'))).toEqual({
      startTime: '09:00',
      endTime: '10:00',
    });
    expect(getDefaultBookingTimeWindow('2026-12-04', new Date('2026-12-05T10:00:00+07:00'))).toBeNull();
  });

  it('collapses overlapping clusters exceeding maxVisibleColumns without merging separate slots', () => {
    const overlappingAndSeparate = [
      makeBooking(1, '09:00:00', '10:30:00'),
      makeBooking(2, '09:00:00', '11:00:00'),
      makeBooking(3, '09:30:00', '11:30:00'),
      makeBooking(4, '09:45:00', '10:45:00'),
      makeBooking(5, '14:00:00', '15:00:00'),
    ];
    const placed = layoutDayTimelineEvents(overlappingAndSeparate, 7, 20);

    // Ngưỡng = 2 (Tuần / Mobile Ngày): cụm 09:00..11:30 có 4 lịch -> gộp 1 cluster; 14:00 -> giữ 1 single
    const weekItems = buildDisplayTimelineItems(placed, 2);
    expect(weekItems).toHaveLength(2);
    expect(weekItems[0].kind).toBe('cluster');
    if (weekItems[0].kind === 'cluster') {
      expect(weekItems[0].bookings).toHaveLength(4);
      expect(weekItems[0].primaryBooking.id).toBe(1);
      expect(weekItems[0].startMin).toBe(9 * 60);
      expect(weekItems[0].endMin).toBe(11 * 60 + 30);
    }
    expect(weekItems[1].kind).toBe('single');

    // Ngưỡng = 4 (Desktop Ngày): giữ nguyên cả 5 thẻ riêng lẻ
    const desktopDayItems = buildDisplayTimelineItems(placed, 4);
    expect(desktopDayItems).toHaveLength(5);
    expect(desktopDayItems.every((d) => d.kind === 'single')).toBe(true);

    // Trường hợp đúng 2 lịch trùng + ngưỡng 2: giữ nguyên 2 thẻ single
    const twoOverlaps = layoutDayTimelineEvents(overlappingAndSeparate.slice(0, 2), 7, 20);
    const twoItems = buildDisplayTimelineItems(twoOverlaps, 2);
    expect(twoItems).toHaveLength(2);
    expect(twoItems.every((d) => d.kind === 'single')).toBe(true);
  });

  it('keeps all-day spanning booking and afternoon events visible when only morning overflows', () => {
    const allDayAndAfternoon = [
      makeBooking(1, '08:00:00', '17:00:00'),
      makeBooking(2, '08:00:00', '09:00:00'),
      makeBooking(3, '08:30:00', '09:30:00'),
      makeBooking(4, '14:00:00', '15:00:00'),
      makeBooking(5, '16:00:00', '17:00:00'),
    ];
    const placed = layoutDayTimelineEvents(allDayAndAfternoon, 7, 20);
    const displayItems = buildDisplayTimelineItems(placed, 2);

    expect(displayItems).toHaveLength(4);

    const allDaySingle = displayItems.find(
      (d) => d.kind === 'single' && d.item.booking.id === 1
    );
    expect(allDaySingle).toBeDefined();
    if (allDaySingle?.kind === 'single') {
      expect(allDaySingle.item.column).toBe(0);
      expect(allDaySingle.item.totalColumns).toBe(2);
    }

    const morningCluster = displayItems.find((d) => d.kind === 'cluster');
    expect(morningCluster).toBeDefined();
    if (morningCluster?.kind === 'cluster') {
      expect(morningCluster.bookings.map((b) => b.id)).toEqual([2, 3]);
      expect(morningCluster.startMin).toBe(8 * 60);
      expect(morningCluster.endMin).toBe(9 * 60 + 30);
      expect(morningCluster.column).toBe(1);
      expect(morningCluster.totalColumns).toBe(2);
      expect(morningCluster.isOverlay).toBe(false);
    }

    const afternoon1 = displayItems.find(
      (d) => d.kind === 'single' && d.item.booking.id === 4
    );
    const afternoon2 = displayItems.find(
      (d) => d.kind === 'single' && d.item.booking.id === 5
    );
    expect(afternoon1).toBeDefined();
    expect(afternoon2).toBeDefined();
    if (afternoon1?.kind === 'single' && afternoon2?.kind === 'single') {
      expect(afternoon1.item.column).toBe(1);
      expect(afternoon1.item.totalColumns).toBe(2);
      expect(afternoon2.item.column).toBe(1);
      expect(afternoon2.item.totalColumns).toBe(2);
    }
  });

  it('uses overlay badge when 2 all-day bookings fill columns alongside morning overlaps', () => {
    const twoAllDayPlusMorning = [
      makeBooking(1, '08:00:00', '17:00:00'),
      makeBooking(2, '08:00:00', '17:00:00'),
      makeBooking(3, '08:00:00', '09:00:00'),
      makeBooking(4, '08:30:00', '09:30:00'),
    ];
    const placed = layoutDayTimelineEvents(twoAllDayPlusMorning, 7, 20);
    const displayItems = buildDisplayTimelineItems(placed, 2);

    const singles = displayItems.filter((d) => d.kind === 'single');
    const clusters = displayItems.filter((d) => d.kind === 'cluster');
    expect(singles).toHaveLength(2);
    expect(clusters).toHaveLength(1);
    if (clusters[0].kind === 'cluster') {
      expect(clusters[0].isOverlay).toBe(true);
      expect(clusters[0].bookings.map((b) => b.id)).toEqual([3, 4]);
    }
  });

  it('renders 3 staggered overlapping long bookings as 3 single non-overlapping columns without a +0 cluster', () => {
    const staggeredLong = [
      makeBooking(1, '12:30:00', '16:30:00'),
      makeBooking(2, '13:00:00', '18:00:00'),
      makeBooking(3, '14:30:00', '18:00:00'),
    ];
    const placed = layoutDayTimelineEvents(staggeredLong, 7, 20);
    const displayItems = buildDisplayTimelineItems(placed, 2);

    expect(displayItems).toHaveLength(3);
    expect(displayItems.every((d) => d.kind === 'single')).toBe(true);
    const cols = displayItems.map((d) => (d.kind === 'single' ? d.item.column : -1));
    expect(cols).toEqual([0, 1, 2]);
    for (const d of displayItems) {
      if (d.kind === 'single') {
        expect(d.item.totalColumns).toBe(3);
      }
    }
  });
});
