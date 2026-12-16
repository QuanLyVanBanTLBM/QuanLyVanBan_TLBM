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

export const MEETING_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const MEETING_GMT_OFFSET_HOURS = 7;
export const MEETING_GMT_LABEL = 'GMT+7';

export interface MeetingTimeParts {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  minutesOfDay: number;
}

export const padTwo = (n: number): string => String(n).padStart(2, '0');

/**
 * Quy đổi mốc thời gian Date bất kỳ (dù máy người dùng đặt UTC hay múi giờ khác)
 * sang ngày/giờ chuẩn của hệ thống phòng họp (Asia/Ho_Chi_Minh, cố định UTC+7).
 */
export function getMeetingNowParts(now: Date = new Date()): MeetingTimeParts {
  const shifted = new Date(now.getTime() + MEETING_GMT_OFFSET_HOURS * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    dateStr: `${year}-${padTwo(month)}-${padTwo(day)}`,
    year,
    month,
    day,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
  };
}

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
 * Kiểm tra xem ô bắt đầu lúc `hour:00` của ngày `dateStr` đã qua so với `now` (theo giờ Việt Nam GMT+7) chưa.
 * Ô của hôm nay có `hour * 60 <= nowMinutes` bị khóa để khớp ràng buộc `bookingInPast`.
 */
export function isTimelineHourSlotPast(
  dateStr: string,
  hour: number,
  now: Date = new Date()
): boolean {
  const { dateStr: todayStr, minutesOfDay: nowMinutes } = getMeetingNowParts(now);
  if (dateStr < todayStr) return true;
  if (dateStr > todayStr) return false;
  return hour * 60 <= nowMinutes;
}

/**
 * Tính khung giờ mặc định hợp lệ theo giờ Việt Nam (GMT+7) khi mở form đặt phòng.
 * Trả về `null` nếu ngày đã qua hoặc không còn khoảng trống hợp lệ trong ngày hôm nay.
 */
export function getDefaultBookingTimeWindow(
  targetDateStr: string,
  now: Date = new Date()
): { startTime: string; endTime: string } | null {
  const { dateStr: todayStr, minutesOfDay: nowMinutes } = getMeetingNowParts(now);
  if (targetDateStr < todayStr) return null;
  if (targetDateStr > todayStr) {
    return { startTime: '09:00', endTime: '10:00' };
  }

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

const LONG_SPAN_OUTSIDE_OVERLOAD_MINUTES = 90;

interface TimeInterval {
  startMin: number;
  endMin: number;
}

function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

/**
 * Chia danh sách khoảng thời gian đã sắp xếp thành các cụm giao nhau liên thông.
 */
function groupConnectedEvents<T extends TimeInterval>(items: T[]): T[][] {
  if (items.length === 0) return [];
  const sorted = [...items].sort(
    (a, b) => a.startMin - b.startMin || b.endMin - a.endMin
  );
  const clusters: T[][] = [];
  let current: T[] = [];
  let clusterMaxEnd = -1;

  for (const item of sorted) {
    if (current.length === 0 || item.startMin < clusterMaxEnd) {
      current.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
    } else {
      clusters.push(current);
      current = [item];
      clusterMaxEnd = item.endMin;
    }
  }
  if (current.length > 0) {
    clusters.push(current);
  }
  return clusters;
}

function assignColumnsGreedy<T extends TimeInterval>(
  items: T[]
): Array<{ item: T; column: number }> {
  const sorted = [...items].sort(
    (a, b) => a.startMin - b.startMin || b.endMin - a.endMin
  );
  const columnEnds: number[] = [];
  const placed: Array<{ item: T; column: number }> = [];

  for (const item of sorted) {
    let assignedCol = columnEnds.findIndex((colEnd) => colEnd <= item.startMin);
    if (assignedCol === -1) {
      assignedCol = columnEnds.length;
      columnEnds.push(item.endMin);
    } else {
      columnEnds[assignedCol] = item.endMin;
    }
    placed.push({ item, column: assignedCol });
  }
  return placed;
}

function findOverloadedIntervals(
  items: TimelineEventLayout[],
  maxVisibleColumns: number
): TimeInterval[] {
  const points: Array<{ minute: number; delta: number }> = [];
  for (const item of items) {
    points.push({ minute: item.startMin, delta: 1 });
    points.push({ minute: item.endMin, delta: -1 });
  }
  points.sort((a, b) => a.minute - b.minute || a.delta - b.delta);

  const overloaded: TimeInterval[] = [];
  let active = 0;
  let overloadStart: number | null = null;

  for (let i = 0; i < points.length; i++) {
    const curMin = points[i].minute;
    while (i < points.length && points[i].minute === curMin) {
      active += points[i].delta;
      i++;
    }
    i--;

    if (active > maxVisibleColumns && overloadStart === null) {
      overloadStart = curMin;
    } else if (active <= maxVisibleColumns && overloadStart !== null) {
      if (curMin > overloadStart) {
        overloaded.push({ startMin: overloadStart, endMin: curMin });
      }
      overloadStart = null;
    }
  }
  return overloaded;
}

function overlapMinutesWithIntervals(
  startMin: number,
  endMin: number,
  intervals: TimeInterval[]
): number {
  let total = 0;
  for (const iv of intervals) {
    const overlap = Math.min(endMin, iv.endMin) - Math.max(startMin, iv.startMin);
    if (overlap > 0) total += overlap;
  }
  return total;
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
    .filter((item) => item.endMin > item.startMin);

  if (normalized.length === 0) return [];

  const result: TimelineEventLayout[] = [];
  for (const cluster of groupConnectedEvents(normalized)) {
    const placed = assignColumnsGreedy(cluster);
    const totalColumns = placed.reduce((max, p) => Math.max(max, p.column + 1), 1);
    for (const p of placed) {
      result.push({
        booking: p.item.booking,
        startMin: p.item.startMin,
        endMin: p.item.endMin,
        column: p.column,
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
      column: number;
      totalColumns: number;
      isOverlay?: boolean;
    };

/**
 * Gom cụm lịch trùng giờ tại các khoảng giờ thực sự vượt `maxVisibleColumns`,
 * giữ nguyên lịch kéo dài và các lịch/khung giờ rời ở bên dưới không bị che khuất.
 */
export function buildDisplayTimelineItems(
  placedEvents: TimelineEventLayout[],
  maxVisibleColumns: number
): TimelineDisplayItem[] {
  if (placedEvents.length === 0) return [];

  const displayItems: TimelineDisplayItem[] = [];

  for (const cluster of groupConnectedEvents(placedEvents)) {
    const maxCols = cluster.reduce((max, c) => Math.max(max, c.totalColumns), 1);
    if (maxCols <= maxVisibleColumns) {
      for (const item of cluster) {
        displayItems.push({ kind: 'single', item });
      }
      continue;
    }

    const overloaded = findOverloadedIntervals(cluster, maxVisibleColumns);
    if (overloaded.length === 0) {
      for (const item of cluster) {
        displayItems.push({ kind: 'single', item });
      }
      continue;
    }

    const nonOverloaded = cluster.filter(
      (ev) => !overloaded.some((iv) => intervalsOverlap(ev.startMin, ev.endMin, iv.startMin, iv.endMin))
    );
    const touchingOverload = cluster.filter((ev) =>
      overloaded.some((iv) => intervalsOverlap(ev.startMin, ev.endMin, iv.startMin, iv.endMin))
    );

    const candidateAnchors = touchingOverload
      .filter((ev) => {
        if (ev.column >= maxVisibleColumns) return false;
        const duration = ev.endMin - ev.startMin;
        const overloadMins = overlapMinutesWithIntervals(ev.startMin, ev.endMin, overloaded);
        const outsideMins = duration - overloadMins;
        const overlapsNonOverloaded = nonOverloaded.some((n) =>
          intervalsOverlap(ev.startMin, ev.endMin, n.startMin, n.endMin)
        );
        return outsideMins > LONG_SPAN_OUTSIDE_OVERLOAD_MINUTES || overlapsNonOverloaded;
      })
      .sort((a, b) => a.column - b.column || b.endMin - b.startMin - (a.endMin - a.startMin));

    // Giữ tối đa maxVisibleColumns lịch nền kéo dài tại cùng thời điểm
    const keptAnchorSet = new Set<TimelineEventLayout>();
    for (const candidate of candidateAnchors) {
      const concurrentKept = [...keptAnchorSet].filter((k) =>
        intervalsOverlap(candidate.startMin, candidate.endMin, k.startMin, k.endMin)
      ).length;
      if (concurrentKept < maxVisibleColumns) {
        keptAnchorSet.add(candidate);
      }
    }

    const keptSinglesRaw = [...keptAnchorSet, ...nonOverloaded];
    const keptSinglesPlaced = assignColumnsGreedy(keptSinglesRaw).map((p) => ({
      ...p.item,
      column: p.column,
      totalColumns: Math.max(1, maxVisibleColumns),
    }));

    const keptBookingIds = new Set(keptSinglesRaw.map((k) => k.booking.id));
    const burstItems = cluster.filter((ev) => !keptBookingIds.has(ev.booking.id));

    type LayoutBox =
      | {
          kind: 'single';
          startMin: number;
          endMin: number;
          column: number;
          item: TimelineEventLayout;
        }
      | {
          kind: 'cluster';
          startMin: number;
          endMin: number;
          column: number;
          id: string;
          bookings: MeetingBooking[];
          primaryBooking: MeetingBooking;
          isOverlay: boolean;
        };

    const boxes: LayoutBox[] = keptSinglesPlaced.map((s) => ({
      kind: 'single',
      startMin: s.startMin,
      endMin: s.endMin,
      column: s.column,
      item: s,
    }));

    for (const burstGroup of groupConnectedEvents(burstItems)) {
      const gStart = burstGroup.reduce((m, b) => Math.min(m, b.startMin), burstGroup[0].startMin);
      const gEnd = burstGroup.reduce((m, b) => Math.max(m, b.endMin), burstGroup[0].endMin);
      const usedCols = new Set(
        boxes
          .filter(
            (b) =>
              (b.kind === 'single' || !b.isOverlay) &&
              intervalsOverlap(b.startMin, b.endMin, gStart, gEnd)
          )
          .map((b) => b.column)
      );
      let freeCol = -1;
      for (let col = 0; col < maxVisibleColumns; col++) {
        if (!usedCols.has(col)) {
          freeCol = col;
          break;
        }
      }

      const sortedBookings = sortDayBookings(burstGroup.map((b) => b.booking));
      // Không tạo cụm cho nhóm chỉ có 1 lịch (tránh "+0 cuộc họp" và đè lên lịch bên cạnh)
      if (burstGroup.length === 1) {
        let singleCol = freeCol;
        if (singleCol === -1) {
          singleCol = 0;
          while (usedCols.has(singleCol)) {
            singleCol++;
          }
        }
        boxes.push({
          kind: 'single',
          startMin: burstGroup[0].startMin,
          endMin: burstGroup[0].endMin,
          column: singleCol,
          item: {
            ...burstGroup[0],
            column: singleCol,
          },
        });
      } else {
        boxes.push({
          kind: 'cluster',
          id: `cluster-${sortedBookings.map((b) => b.id).join('-')}`,
          bookings: sortedBookings,
          primaryBooking: sortedBookings[0],
          startMin: gStart,
          endMin: gEnd,
          column: freeCol === -1 ? Math.max(0, maxVisibleColumns - 1) : freeCol,
          isOverlay: freeCol === -1,
        });
      }
    }

    const nonOverlayBoxes = boxes.filter((b) => b.kind === 'single' || !b.isOverlay);
    const totalColsByBox = new Map<LayoutBox, number>();
    for (const subCluster of groupConnectedEvents(nonOverlayBoxes)) {
      const subTotalCols = subCluster.reduce((m, b) => Math.max(m, b.column + 1), 1);
      for (const b of subCluster) {
        totalColsByBox.set(b, subTotalCols);
      }
    }

    for (const box of boxes) {
      if (box.kind === 'single') {
        const finalCols = totalColsByBox.get(box) ?? maxVisibleColumns;
        displayItems.push({
          kind: 'single',
          item: {
            ...box.item,
            column: box.column,
            totalColumns: finalCols,
          },
        });
      } else {
        const finalCols = box.isOverlay
          ? maxVisibleColumns
          : (totalColsByBox.get(box) ?? 1);
        displayItems.push({
          kind: 'cluster',
          id: box.id,
          bookings: box.bookings,
          primaryBooking: box.primaryBooking,
          startMin: box.startMin,
          endMin: box.endMin,
          column: box.column,
          totalColumns: finalCols,
          isOverlay: box.isOverlay,
        });
      }
    }
  }

  return displayItems;
}
