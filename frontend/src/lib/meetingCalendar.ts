import { MeetingBooking } from '@app-types/meeting';

export interface CalendarDayCell {
  dateStr: string;
  day: number;
  month: number; // 1-12
  year: number;
  isCurrentMonth: boolean;
  isWeekend: boolean;
}

export interface TimelineEventLayout {
  booking: MeetingBooking;
  startMin: number;
  endMin: number;
  column: number;
  totalColumns: number;
}

export const padTwo = (n: number): string => String(n).padStart(2, '0');

export function formatISODate(d: Date): string {
  return `${d.getFullYear()}-${padTwo(d.getMonth() + 1)}-${padTwo(d.getDate())}`;
}

export function parseISODate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(dateStr: string, deltaDays: number): string {
  const d = parseISODate(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return formatISODate(d);
}

export function addMonths(dateStr: string, deltaMonths: number): string {
  const d = parseISODate(dateStr);
  const targetDay = d.getDate();
  const nextMonthFirst = new Date(d.getFullYear(), d.getMonth() + deltaMonths, 1);
  const lastDayOfTarget = new Date(
    nextMonthFirst.getFullYear(),
    nextMonthFirst.getMonth() + 1,
    0
  ).getDate();
  nextMonthFirst.setDate(Math.min(targetDay, lastDayOfTarget));
  return formatISODate(nextMonthFirst);
}

/**
 * Tạo lưới lịch tháng bắt đầu từ Thứ 2 → Chủ nhật.
 */
export function buildMonthGrid(year: number, month1to12: number): {
  cells: CalendarDayCell[];
  startStr: string;
  endStr: string;
} {
  const firstDay = new Date(year, month1to12 - 1, 1);
  const offset = (firstDay.getDay() + 6) % 7; // Monday = 0 ... Sunday = 6
  const daysInMonth = new Date(year, month1to12, 0).getDate();
  const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

  const startCursor = new Date(year, month1to12 - 1, 1 - offset);
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(
      startCursor.getFullYear(),
      startCursor.getMonth(),
      startCursor.getDate() + i
    );
    const colIndex = i % 7;
    cells.push({
      dateStr: formatISODate(cellDate),
      day: cellDate.getDate(),
      month: cellDate.getMonth() + 1,
      year: cellDate.getFullYear(),
      isCurrentMonth: cellDate.getMonth() + 1 === month1to12 && cellDate.getFullYear() === year,
      isWeekend: colIndex >= 5,
    });
  }

  return {
    cells,
    startStr: cells[0].dateStr,
    endStr: cells[cells.length - 1].dateStr,
  };
}

/**
 * Tạo danh sách 7 ngày (Thứ 2 → Chủ nhật) chứa focusDateStr.
 */
export function buildWeekDays(focusDateStr: string): {
  days: CalendarDayCell[];
  startStr: string;
  endStr: string;
} {
  const focus = parseISODate(focusDateStr);
  const offset = (focus.getDay() + 6) % 7;
  const monday = new Date(focus.getFullYear(), focus.getMonth(), focus.getDate() - offset);
  const days: CalendarDayCell[] = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    days.push({
      dateStr: formatISODate(d),
      day: d.getDate(),
      month: d.getMonth() + 1,
      year: d.getFullYear(),
      isCurrentMonth: d.getMonth() === focus.getMonth() && d.getFullYear() === focus.getFullYear(),
      isWeekend: i >= 5,
    });
  }

  return {
    days,
    startStr: days[0].dateStr,
    endStr: days[6].dateStr,
  };
}

export function timeToMinutes(timeStr: string): number {
  const [hStr, mStr] = (timeStr || '00:00').split(':');
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.floor(totalMinutes)));
  return `${padTwo(Math.floor(clamped / 60))}:${padTwo(clamped % 60)}`;
}

/**
 * Kiểm tra xem ô bắt đầu lúc `hour:00` của ngày `dateStr` đã qua so với `now` chưa.
 * Ô của hôm nay có `hour * 60 <= nowMinutes` bị khóa để khớp ràng buộc `bookingInPast`.
 */
export function isTimelineHourSlotPast(
  dateStr: string,
  hour: number,
  now: Date = new Date()
): boolean {
  const todayStr = formatISODate(now);
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return hour * 60 <= nowMinutes;
}

/**
 * Tính khung giờ mặc định hợp lệ khi mở form đặt phòng (không chọn sẵn ô giờ).
 * Trả về `null` nếu ngày đã qua hoặc không còn khoảng trống hợp lệ trong ngày hôm nay.
 */
export function getDefaultBookingTimeWindow(
  targetDateStr: string,
  now: Date = new Date()
): { startTime: string; endTime: string } | null {
  const todayStr = formatISODate(now);
  if (targetDateStr < todayStr) return null;
  if (targetDateStr > todayStr) {
    return { startTime: '09:00', endTime: '10:00' };
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (nowMinutes < 9 * 60) {
    return { startTime: '09:00', endTime: '10:00' };
  }

  const nextHourStart = (Math.floor(nowMinutes / 60) + 1) * 60;
  if (nextHourStart < 23 * 60) {
    return {
      startTime: minutesToHHMM(nextHourStart),
      endTime: minutesToHHMM(nextHourStart + 60),
    };
  }
  if (nextHourStart === 23 * 60) {
    return { startTime: '23:00', endTime: '23:45' };
  }

  const candidateStart = Math.ceil((nowMinutes + 5) / 5) * 5;
  if (candidateStart <= 23 * 60 + 55) {
    return {
      startTime: minutesToHHMM(candidateStart),
      endTime: minutesToHHMM(Math.min(23 * 60 + 59, candidateStart + 30)),
    };
  }
  if (nowMinutes < 23 * 60 + 58) {
    return {
      startTime: minutesToHHMM(nowMinutes + 1),
      endTime: '23:59',
    };
  }
  return null;
}

export function sortDayBookings(list: MeetingBooking[]): MeetingBooking[] {
  return [...list].sort((a, b) => {
    const aCancelled = a.trang_thai === 'CANCELLED' ? 1 : 0;
    const bCancelled = b.trang_thai === 'CANCELLED' ? 1 : 0;
    if (aCancelled !== bCancelled) return aCancelled - bCancelled;
    const startDiff = a.start_time.localeCompare(b.start_time);
    if (startDiff !== 0) return startDiff;
    const endDiff = a.end_time.localeCompare(b.end_time);
    if (endDiff !== 0) return endDiff;
    return a.id - b.id;
  });
}

export function getTimelineHourBounds(bookings: MeetingBooking[]): {
  startHour: number;
  endHour: number;
} {
  let startHour = 7;
  let endHour = 20;
  for (const b of bookings) {
    const s = Math.floor(timeToMinutes(b.start_time) / 60);
    const eMin = timeToMinutes(b.end_time);
    const e = Math.ceil(eMin / 60);
    if (s < startHour) startHour = Math.max(0, s);
    if (e > endHour) endHour = Math.min(24, e);
  }
  return { startHour, endHour };
}

/**
 * Sắp xếp các cuộc họp trùng giờ thành các cột song song trong trục giờ (Week/Day view).
 */
export function layoutDayTimelineEvents(
  bookings: MeetingBooking[],
  startHour: number,
  endHour: number
): TimelineEventLayout[] {
  const minBound = startHour * 60;
  const maxBound = endHour * 60;

  const normalized = sortDayBookings(bookings)
    .map((booking) => {
      const rawStart = Math.max(minBound, timeToMinutes(booking.start_time));
      const rawEnd = Math.min(maxBound, Math.max(rawStart + 20, timeToMinutes(booking.end_time)));
      return {
        booking,
        startMin: rawStart,
        endMin: Math.min(maxBound, rawEnd),
      };
    })
    .filter((item) => item.endMin > item.startMin)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);

  if (normalized.length === 0) return [];

  // Chia thành các cụm giao nhau liên thông (connected clusters)
  const clusters: Array<typeof normalized> = [];
  let currentCluster: typeof normalized = [];
  let clusterMaxEnd = -1;

  for (const item of normalized) {
    if (currentCluster.length === 0 || item.startMin < clusterMaxEnd) {
      currentCluster.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterMaxEnd = item.endMin;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const result: TimelineEventLayout[] = [];
  for (const cluster of clusters) {
    const columnEnds: number[] = [];
    const placed: Array<{ item: (typeof normalized)[number]; col: number }> = [];

    for (const item of cluster) {
      let assignedCol = columnEnds.findIndex((colEnd) => colEnd <= item.startMin);
      if (assignedCol === -1) {
        assignedCol = columnEnds.length;
        columnEnds.push(item.endMin);
      } else {
        columnEnds[assignedCol] = item.endMin;
      }
      placed.push({ item, col: assignedCol });
    }

    const totalColumns = Math.max(1, columnEnds.length);
    for (const p of placed) {
      result.push({
        booking: p.item.booking,
        startMin: p.item.startMin,
        endMin: p.item.endMin,
        column: p.col,
        totalColumns,
      });
    }
  }

  return result;
}

export type TimelineDisplayItem =
  | {
      kind: 'single';
      item: TimelineEventLayout;
    }
  | {
      kind: 'cluster';
      id: string;
      bookings: MeetingBooking[];
      primaryBooking: MeetingBooking;
      startMin: number;
      endMin: number;
    };

/**
 * Gom cụm lịch trùng giờ thành thẻ đại diện + "+N cuộc họp" khi số cột song song vượt `maxVisibleColumns`.
 */
export function buildDisplayTimelineItems(
  placedEvents: TimelineEventLayout[],
  maxVisibleColumns: number
): TimelineDisplayItem[] {
  if (placedEvents.length === 0) return [];

  const sorted = [...placedEvents].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin
  );

  const clusters: TimelineEventLayout[][] = [];
  let current: TimelineEventLayout[] = [];
  let clusterMaxEnd = -1;

  for (const ev of sorted) {
    if (current.length === 0 || ev.startMin < clusterMaxEnd) {
      current.push(ev);
      clusterMaxEnd = Math.max(clusterMaxEnd, ev.endMin);
    } else {
      clusters.push(current);
      current = [ev];
      clusterMaxEnd = ev.endMin;
    }
  }
  if (current.length > 0) {
    clusters.push(current);
  }

  const displayItems: TimelineDisplayItem[] = [];
  for (const cluster of clusters) {
    const maxCols = cluster.reduce((max, c) => Math.max(max, c.totalColumns), 1);
    if (maxCols <= maxVisibleColumns) {
      for (const item of cluster) {
        displayItems.push({ kind: 'single', item });
      }
      continue;
    }

    const sortedBookings = sortDayBookings(cluster.map((c) => c.booking));
    const startMin = cluster.reduce((min, c) => Math.min(min, c.startMin), cluster[0].startMin);
    const endMin = cluster.reduce((max, c) => Math.max(max, c.endMin), cluster[0].endMin);
    displayItems.push({
      kind: 'cluster',
      id: `cluster-${sortedBookings.map((b) => b.id).join('-')}`,
      bookings: sortedBookings,
      primaryBooking: sortedBookings[0],
      startMin,
      endMin,
    });
  }

  return displayItems;
}
