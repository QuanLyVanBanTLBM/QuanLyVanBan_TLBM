import { request } from './client';
import type { TaskStatistics } from '../types/statistics';

export function getTaskStatistics(
  donViId: number | '',
  signal?: AbortSignal,
): Promise<TaskStatistics> {
  return request<TaskStatistics>('work/tasks/thong-ke/', { params: { donViId }, signal });
}
