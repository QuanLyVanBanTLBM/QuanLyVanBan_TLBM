import { CurrentUser, Employee } from '../types/employee';
import { TaskRecipientGroup } from '../types/task';
import { request } from './client';

/** Danh sách cán bộ cho các ô chọn người. Truyền search và/hoặc groupId / donViId để lọc. */
export function listEmployees(
  search = '',
  signal?: AbortSignal,
  filters?: { groupId?: number | null; donViId?: number | null },
): Promise<Employee[]> {
  return request<Employee[]>('work/employees/', {
    params: {
      search,
      groupId: filters?.groupId ?? undefined,
      donViId: filters?.donViId ?? undefined,
    },
    signal,
  });
}

/** Danh sách nhóm phân quyền động từ danh mục phân quyền (auth_group). */
export function listTaskRecipientGroups(signal?: AbortSignal): Promise<TaskRecipientGroup[]> {
  return request<TaskRecipientGroup[]>('work/tasks/recipient-groups/', { signal });
}

/** Người dùng đang đăng nhập (xác định theo token JWT gửi kèm request). */
export function getMe(signal?: AbortSignal): Promise<CurrentUser> {
  return request<CurrentUser>('work/me/', { signal });
}
