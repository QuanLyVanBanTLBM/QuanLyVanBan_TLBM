// Dữ liệu trang Tổng quan công việc — GET /api/work/tasks/thong-ke/

import type { TaskStatus } from './task';

export interface MonthlyCount {
  /** Dạng YYYY-MM. */
  month: string;
  created: number;
  completed: number;
}

export interface DonViStatistics {
  id: number;
  ten: string;
  total: number;
  /** Chờ xử lý + Đang xử lý. */
  open: number;
  pendingApproval: number;
  /** Quá hạn + Chưa hoàn thành. */
  late: number;
  completed: number;
}

export interface AttentionTask {
  id: number;
  title: string;
  dueDate: string;
  status: TaskStatus;
  /** Họ tên người chủ trì. */
  hosts: string[];
}

export interface TaskStatistics {
  /** Ngày máy chủ dùng để tính (YYYY-MM-DD). */
  today: string;
  total: number;
  byStatus: Record<TaskStatus, number>;
  completedOnTime: number;
  completedLate: number;
  dueSoon: number;
  dueSoonDays: number;
  monthly: MonthlyCount[];
  byDonVi: DonViStatistics[];
  withoutDonVi: number;
  attention: {
    overdue: AttentionTask[];
    dueSoon: AttentionTask[];
  };
}
