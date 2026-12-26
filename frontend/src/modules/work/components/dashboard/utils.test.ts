import { describe, it, expect } from 'vitest';
import { daysBetween, percent } from './utils';

describe('dashboard utils', () => {
  it('percent làm tròn và không chia cho 0', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
    expect(percent(5, 0)).toBe(0);
  });

  it('daysBetween đếm theo ngày lịch, qua tháng và năm', () => {
    expect(daysBetween('2026-12-23', '2026-12-23')).toBe(0);
    expect(daysBetween('2026-12-23', '2026-12-30')).toBe(7);
    expect(daysBetween('2026-12-23', '2026-12-18')).toBe(-5);
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
  });
});
