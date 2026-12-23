// Danh mục Phòng ban / Đơn vị dùng cho các ô chọn của module Công việc.

import { API_BASE_URL, authHeaders, request } from './client';

export interface DonViOption {
  id: number;
  ten: string;
}

function sortByTen(items: DonViOption[]): DonViOption[] {
  return items
    .map((item) => ({ id: item.id, ten: (item.ten || '').trim() }))
    .filter((item) => item.ten)
    .sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
}

/**
 * Phòng ban cho Ô LỌC của trang danh sách: chỉ những phòng ban thật sự có công việc
 * mà người đang đăng nhập được xem.
 *
 * Cố tình KHÔNG dùng /api/organizations/units/ như ô chọn của form: endpoint đó đòi
 * quyền riêng của phân hệ Tổ chức, tài khoản thường nhận 403 và ô lọc sẽ trống trơn.
 */
export function listDonViFilterOptions(signal?: AbortSignal): Promise<DonViOption[]> {
  return request<DonViOption[]>('work/tasks/don-vi/', { signal }).then(sortByTen);
}

/**
 * Toàn bộ phòng ban trong danh mục Tổ chức, dùng cho form thêm/sửa công việc
 * (người tạo phải gắn được cả phòng ban chưa có công việc nào).
 *
 * Gọi hỏng (mất mạng, thiếu quyền, API đổi dạng) thì trả mảng rỗng thay vì ném lỗi.
 */
export async function listAllDonVi(signal?: AbortSignal): Promise<DonViOption[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/organizations/units/?all=true`, {
      headers: authHeaders(),
      signal,
    });
    if (!response.ok) return [];
    const payload = await response.json();
    const items: Array<{ id: number; ten?: string; name?: string }> = Array.isArray(payload)
      ? payload
      : payload?.results || [];
    return sortByTen(items.map((item) => ({ id: item.id, ten: item.ten || item.name || '' })));
  } catch {
    return [];
  }
}
