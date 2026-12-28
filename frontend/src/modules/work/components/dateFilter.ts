// Lọc danh sách công việc theo ngày / tháng / năm (issue #949).
// Backend chỉ nhận khoảng ngày (createdFrom/createdTo, dueFrom/dueTo); tháng và năm được quy đổi
// thành khoảng ngày ở đây. Kiểu lọc đang dùng được suy ra lại từ khoảng ngày nên không cần lưu riêng.

import type { FilterDraft } from './TaskFilterBar';

export type DateField = 'created' | 'due';
export type DateMode = 'range' | 'month' | 'year';

export interface DateRange {
  from: string;
  to: string;
}

const FIELD_KEYS: Record<DateField, { from: 'createdFrom' | 'dueFrom'; to: 'createdTo' | 'dueTo' }> = {
  created: { from: 'createdFrom', to: 'createdTo' },
  due: { from: 'dueFrom', to: 'dueTo' },
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Số ngày của tháng (month tính từ 1); tháng 2 năm nhuận là 29. */
export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function monthRange(year: number, month: number): DateRange {
  return {
    from: `${year}-${pad(month)}-01`,
    to: `${year}-${pad(month)}-${pad(daysInMonth(year, month))}`,
  };
}

export function yearRange(year: number): DateRange {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Khoảng ngày trùng trọn một năm hoặc một tháng thì coi là đang lọc theo năm / tháng. */
export function detectDateMode(range: DateRange): { mode: DateMode; year: number | null; month: number | null } {
  const from = /^(\d{4})-(\d{2})-(\d{2})$/.exec(range.from);
  const to = /^(\d{4})-(\d{2})-(\d{2})$/.exec(range.to);
  if (from && to) {
    const year = Number(from[1]);
    const month = Number(from[2]);
    const yearly = yearRange(year);
    if (range.from === yearly.from && range.to === yearly.to) return { mode: 'year', year, month: null };
    const monthly = monthRange(year, month);
    if (range.from === monthly.from && range.to === monthly.to) return { mode: 'month', year, month };
  }
  return { mode: 'range', year: null, month: null };
}

/** Mốc thời gian đang lọc: theo hạn xử lý nếu chỉ có hạn xử lý, còn lại là ngày tạo. */
export function dateFieldOf(filters: FilterDraft): DateField {
  const hasCreated = Boolean(filters.createdFrom || filters.createdTo);
  const hasDue = Boolean(filters.dueFrom || filters.dueTo);
  return hasDue && !hasCreated ? 'due' : 'created';
}

export function rangeOf(filters: FilterDraft, field: DateField): DateRange {
  const keys = FIELD_KEYS[field];
  return { from: filters[keys.from], to: filters[keys.to] };
}

/** Đặt khoảng ngày cho một mốc và bỏ khoảng ngày của mốc còn lại (mỗi lúc chỉ lọc theo một mốc). */
export function withDateRange(filters: FilterDraft, field: DateField, range: DateRange): FilterDraft {
  const other: DateField = field === 'created' ? 'due' : 'created';
  return {
    ...filters,
    [FIELD_KEYS[field].from]: range.from,
    [FIELD_KEYS[field].to]: range.to,
    [FIELD_KEYS[other].from]: '',
    [FIELD_KEYS[other].to]: '',
  };
}

/** Các năm cho ô chọn năm: từ năm sau lùi về 5 năm trước, kèm năm đang chọn nếu nằm ngoài. */
export function yearOptions(currentYear: number, selectedYear?: number | null): number[] {
  const years: number[] = [];
  for (let year = currentYear + 1; year >= currentYear - 5; year -= 1) years.push(year);
  if (selectedYear && !years.includes(selectedYear)) {
    years.push(selectedYear);
    years.sort((a, b) => b - a);
  }
  return years;
}
