import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
        json: async () => [
          { id: 1, ten: 'Ban CNTT' },
          { id: 2, ten: 'Ban Nhân sự' },
        ],
      }),
    );
  });

  it('mặc định thu gọn Phòng ban phối hợp & Nhóm phân quyền, bấm mở để tìm/chọn/bỏ chọn và đánh dấu quan trọng', async () => {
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

    // Ban đầu 2 ô chọn đều thu gọn
    const donViBox = screen.getByTestId('task-don-vi-box');
    const groupBox = screen.getByTestId('task-nhom-quyen-box');
    const donViTrigger = within(donViBox).getByRole('button');
    const groupTrigger = within(groupBox).getByRole('button');
    expect(donViTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(groupTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Ban Giám đốc')).not.toBeInTheDocument();

    // Bấm mở Nhóm phân quyền được xem -> hiện danh sách động, tìm kiếm & chọn mục
    fireEvent.click(groupTrigger);
    expect(groupTrigger).toHaveAttribute('aria-expanded', 'true');

    await waitFor(() => {
      expect(within(groupBox).getByText('Ban Giám đốc')).toBeInTheDocument();
      expect(within(groupBox).getByText('Nhóm Kiểm toán mới')).toBeInTheDocument();
    });

    const groupSearch = within(groupBox).getByPlaceholderText('Tìm nhóm phân quyền...');
    fireEvent.change(groupSearch, { target: { value: 'KT' } });
    expect(within(groupBox).queryByText('Ban Giám đốc')).not.toBeInTheDocument();
    expect(within(groupBox).getByText('Nhóm Kiểm toán mới')).toBeInTheDocument();

    const ktCheckbox = within(groupBox).getByRole('checkbox');
    fireEvent.click(ktCheckbox);
    expect(within(groupBox).getByText('Đã chọn: 1')).toBeInTheDocument();

    // Bấm Xong đóng dropdown và giữ tên mục đã chọn trên nút thu gọn
    fireEvent.click(within(groupBox).getByRole('button', { name: 'Xong' }));
    expect(groupTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(groupTrigger).toHaveTextContent('Nhóm Kiểm toán mới');

    // Mở Phòng ban phối hợp -> tự đóng Nhóm quyền nếu đang mở, chọn 2 phòng ban và xóa nhanh
    fireEvent.click(donViTrigger);
    await waitFor(() => {
      expect(within(donViBox).getByText('Ban CNTT')).toBeInTheDocument();
      expect(within(donViBox).getByText('Ban Nhân sự')).toBeInTheDocument();
    });
    const dvCheckboxes = within(donViBox).getAllByRole('checkbox');
    fireEvent.click(dvCheckboxes[0]);
    fireEvent.click(dvCheckboxes[1]);
    fireEvent.click(within(donViBox).getByRole('button', { name: 'Xong' }));
    expect(donViTrigger).toHaveTextContent('2 phòng ban');

    fireEvent.click(within(donViBox).getByRole('button', { name: 'Bỏ chọn phòng ban' }));
    expect(donViTrigger).toHaveTextContent('-- Chọn phòng ban phối hợp --');
  });

  it('hiển thị đúng phòng ban và nhóm phân quyền đã lưu khi mở sửa công việc cũ', async () => {
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([
      { id: 10, name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' },
    ]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([]);
    vi.spyOn(taskApi, 'getTask').mockResolvedValue({
      id: 55,
      title: 'Việc cũ cần sửa',
      requirement: 'Yêu cầu cũ',
      createdDate: '2026-12-20',
      dueDate: '2026-12-30',
      status: 'CHO_XU_LY',
      statusLabel: 'Chờ xử lý',
      isPublic: true,
      isImportant: true,
      creator: baseEmployee,
      host: baseEmployee,
      directors: [baseEmployee],
      participants: [],
      donViIds: [1],
      donViList: [{ id: 1, ten: 'Ban CNTT' }],
      nhomQuyenIds: [10],
      nhomQuyenList: [{ id: 10, name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' }],
      attachments: [],
      evidenceFiles: [],
      comments: [],
      logs: [],
      myRoles: ['NGUOI_TAO'],
      permissions: {
        canEdit: true,
        canDelete: true,
        canApprove: false,
        canUnapprove: false,
        canExtend: false,
      },
    } as never);

    render(<TaskFormModal open={true} taskId={55} onClose={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('task-don-vi-box')).toHaveTextContent('Ban CNTT');
      expect(screen.getByTestId('task-nhom-quyen-box')).toHaveTextContent('Ban Giám đốc');
    });
  });
});

