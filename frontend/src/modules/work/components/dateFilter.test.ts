import { describe, expect, it } from 'vitest';
import {
  dateFieldOf,
  daysInMonth,
  detectDateMode,
  monthRange,
  withDateRange,
  yearOptions,
  yearRange,
} from './dateFilter';
import type { FilterDraft } from './TaskFilterBar';

const EMPTY: FilterDraft = {
  search: '',
  status: '',
  createdFrom: '',
  createdTo: '',
  dueFrom: '',
  dueTo: '',
  donViId: '',
};

describe('dateFilter — quy đổi tháng / năm thành khoảng ngày (#949)', () => {
  it('số ngày trong tháng, kể cả tháng 2 năm nhuận', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('tháng và năm ra đúng khoảng ngày ISO', () => {
    expect(monthRange(2026, 3)).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(yearRange(2026)).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });

  it('nhận ra kiểu lọc từ khoảng ngày đã lưu', () => {
    expect(detectDateMode(yearRange(2025))).toEqual({ mode: 'year', year: 2025, month: null });
    expect(detectDateMode(monthRange(2028, 2))).toEqual({ mode: 'month', year: 2028, month: 2 });
    expect(detectDateMode({ from: '2026-03-01', to: '2026-03-30' }).mode).toBe('range');
    expect(detectDateMode({ from: '2026-03-01', to: '' }).mode).toBe('range');
    expect(detectDateMode({ from: '', to: '' }).mode).toBe('range');
  });

  it('mốc thời gian: chỉ có hạn xử lý thì là hạn xử lý, còn lại là ngày tạo', () => {
    expect(dateFieldOf(EMPTY)).toBe('created');
    expect(dateFieldOf({ ...EMPTY, dueTo: '2026-12-31' })).toBe('due');
    expect(dateFieldOf({ ...EMPTY, createdFrom: '2026-12-01', dueTo: '2026-12-31' })).toBe('created');
  });

  it('đặt khoảng ngày cho một mốc thì bỏ khoảng ngày của mốc còn lại', () => {
    const next = withDateRange({ ...EMPTY, createdFrom: '2026-01-01', search: 'báo cáo' }, 'due', yearRange(2026));
    expect(next).toEqual({ ...EMPTY, search: 'báo cáo', dueFrom: '2026-01-01', dueTo: '2026-12-31' });
  });

  it('danh sách năm: từ năm sau lùi 5 năm, thêm năm đang chọn nếu nằm ngoài', () => {
    expect(yearOptions(2026)).toEqual([2027, 2026, 2025, 2024, 2023, 2022, 2021]);
    expect(yearOptions(2026, 2015)).toEqual([2027, 2026, 2025, 2024, 2023, 2022, 2021, 2015]);
  });
});
