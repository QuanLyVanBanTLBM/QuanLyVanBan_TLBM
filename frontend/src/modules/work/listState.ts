// Trạng thái trang Danh sách công việc (bộ lọc, trang, số dòng) lưu trong sessionStorage.
// Tách khỏi TaskListPage để trang Tổng quan mở được danh sách với bộ lọc dựng sẵn.

import type { FilterDraft } from './components/TaskFilterBar';

export interface ListState {
  filters: FilterDraft;
  page: number;
  pageSize: number;
}

export const LIST_STATE_KEY = 'work.listState';
export const EMPTY_FILTERS: FilterDraft = {
  search: '',
  status: '',
  createdFrom: '',
  createdTo: '',
  dueFrom: '',
  dueTo: '',
  donViId: '',
};
export const DEFAULT_LIST_STATE: ListState = { filters: EMPTY_FILTERS, page: 1, pageSize: 10 };

export function readListState(): ListState {
  try {
    const raw = window.sessionStorage.getItem(LIST_STATE_KEY);
    if (!raw) return DEFAULT_LIST_STATE;
    const parsed = JSON.parse(raw) as Partial<ListState>;
    return {
      filters: { ...EMPTY_FILTERS, ...(parsed.filters || {}) },
      page: Number(parsed.page) > 0 ? Number(parsed.page) : 1,
      pageSize: [10, 20, 50].includes(Number(parsed.pageSize)) ? Number(parsed.pageSize) : 10,
    };
  } catch {
    return DEFAULT_LIST_STATE;
  }
}

export function writeListState(state: ListState): void {
  try {
    window.sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify(state));
  } catch {
    // Không lưu được thì chỉ mất vị trí khi quay lại, không ảnh hưởng dữ liệu.
  }
}

/** Đặt sẵn bộ lọc cho lần mở danh sách kế tiếp: bỏ bộ lọc cũ, về trang 1, giữ số dòng mỗi trang. */
export function presetListFilters(filters: Partial<FilterDraft>): void {
  const current = readListState();
  writeListState({ ...current, filters: { ...EMPTY_FILTERS, ...filters }, page: 1 });
}
