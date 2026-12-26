import type { TaskStatus } from '../../types/task';

/** Thứ tự trạng thái trên dashboard: theo luồng xử lý, nhóm trễ hạn để cuối. */
export const STATUS_ORDER: TaskStatus[] = [
  'CHO_XU_LY',
  'DANG_XU_LY',
  'CHO_DUYET',
  'HOAN_THANH',
  'QUA_HAN',
  'CHUA_HOAN_THANH',
];

export const STATUS_COLORS: Record<TaskStatus, string> = {
  CHO_XU_LY: 'var(--color-warning)',
  DANG_XU_LY: 'var(--color-info)',
  CHO_DUYET: 'var(--color-purple)',
  HOAN_THANH: 'var(--color-success)',
  QUA_HAN: 'var(--color-danger)',
  CHUA_HOAN_THANH: 'var(--color-pink)',
};

/** Phần trăm làm tròn số nguyên; mẫu số 0 thì trả 0 để không hiện NaN. */
export function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/** Số ngày từ `from` tới `to` (YYYY-MM-DD), không lệch múi giờ. */
export function daysBetween(from: string, to: string): number {
  const toUtc = (iso: string) => {
    const [year, month, day] = iso.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

