import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TaskTable from './TaskTable';
import TaskFormModal from './TaskFormModal';
import { TaskListItem } from '../types/task';
import * as employeeApi from '../api/employees';
import * as taskApi from '../api/tasks';

const baseEmployee = {
  id: 1,
  fullName: 'Nguyễn Văn A',
  position: 'Chuyên viên',
  department: 'Ban CNTT',
};

function makeTask(overrides: Partial<TaskListItem> = {}): TaskListItem {
  return {
    id: 1,
    title: 'Công việc mẫu',
    requirement: 'Yêu cầu xử lý mẫu',
    createdDate: '2026-12-20',
    dueDate: '2026-12-30',
    status: 'CHO_XU_LY',
    statusLabel: 'Chờ xử lý',
    isPublic: true,
    isImportant: false,
    creator: baseEmployee,
    host: baseEmployee,
    directors: [baseEmployee],
    participants: [baseEmployee],
    myRoles: ['NGUOI_TAO'],
    permissions: {
      canEdit: true,
      canDelete: true,
      canApprove: false,
      canUnapprove: false,
      canExtend: false,
    },
    ...overrides,
  };
}

describe('TaskTable — Công việc quan trọng & tông nền đỏ', () => {
  it('hiển thị nền đỏ khi isImportant=true, ưu tiên trên nền tím khi vừa ẩn vừa quan trọng và giữ nguyên khi quá hạn', () => {
    const importantOverdue = makeTask({
      id: 10,
      title: 'Việc quan trọng quá hạn',
      status: 'QUA_HAN',
      statusLabel: 'Quá hạn',
      isImportant: true,
      isPublic: false,
    });
    const hiddenOnly = makeTask({
      id: 11,
      title: 'Việc chỉ ẩn',
      isImportant: false,
      isPublic: false,
    });
    const normalTask = makeTask({
      id: 12,
      title: 'Việc thường',
      isImportant: false,
      isPublic: true,
    });

    const noop = vi.fn();
    render(
      <TaskTable
        tasks={[importantOverdue, hiddenOnly, normalTask]}
        startIndex={1}
        busy={false}
        onOpenTask={noop}
        onEdit={noop}
        onDelete={noop}
        onApprove={noop}
        onUnapprove={noop}
        onExtend={noop}
      />,
    );

    const importantRow = screen.getByText('Việc quan trọng quá hạn').closest('tr');
    const hiddenRow = screen.getByText('Việc chỉ ẩn').closest('tr');
    const normalRow = screen.getByText('Việc thường').closest('tr');

    expect(importantRow?.getAttribute('data-important')).toBe('true');
    expect(importantRow?.style.background).toContain('--color-danger-subtle');
    expect(screen.getByText('Quan trọng')).toBeInTheDocument();
    // Vẫn giữ badge Đang ẩn bên cạnh badge Quan trọng
    expect(screen.getAllByText('Đang ẩn').length).toBe(2);

    expect(hiddenRow?.getAttribute('data-important')).toBe('false');
    expect(hiddenRow?.style.background).toContain('--color-purple-subtle');

    expect(normalRow?.getAttribute('data-important')).toBe('false');
    expect(normalRow?.style.background).toContain('--bg-surface');
  });
});

describe('TaskFormModal — Quan trọng & Nhóm phân quyền được xem', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [{ id: 1, ten: 'Ban CNTT' }],
      }),
    );
  });

  it('nạp động danh sách nhóm quyền và cho phép đánh dấu công việc quan trọng + chọn nhóm quyền', async () => {
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([
      { id: 10, name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' },
      { id: 11, name: 'Nhóm Kiểm toán mới', ma_nhom_quyen: 'KT' },
    ]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([]);
    vi.spyOn(taskApi, 'createTask').mockResolvedValue({} as never);

    render(<TaskFormModal open={true} taskId={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    const importantCb = screen.getByTestId('task-important-checkbox') as HTMLInputElement;
    expect(importantCb.checked).toBe(false);
    fireEvent.click(importantCb);
    expect(importantCb.checked).toBe(true);

    await waitFor(() => {
      expect(screen.getByText('Ban Giám đốc')).toBeInTheDocument();
      expect(screen.getByText('Nhóm Kiểm toán mới')).toBeInTheDocument();
    });
  });
});

describe('TaskFormModal — chỉ người chủ trì là bắt buộc (#947)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([]);
  });

  function labelOf(text: string): HTMLElement {
    const label = screen.getByText(text).closest('label');
    if (!label) throw new Error(`Không thấy nhãn ${text}`);
    return label;
  }

  it('chỉ ô Chủ trì có dấu *, Chỉ đạo và Cán bộ tham gia không bắt buộc', () => {
    render(<TaskFormModal open={true} taskId={null} onClose={vi.fn()} onSaved={vi.fn()} />);

    expect(labelOf('Chủ trì giải quyết công việc').textContent).toContain('*');
    expect(labelOf('Chỉ đạo - Theo dõi tiến độ xử lý công việc').textContent).not.toContain('*');
    expect(labelOf('Cán bộ tham gia giải quyết công việc').textContent).not.toContain('*');
  });
});
