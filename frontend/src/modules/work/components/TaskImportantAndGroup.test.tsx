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

  it('chuyển đổi 3 chế độ Theo Phòng ban / Theo Nhóm phân quyền / Kết hợp cả 2, thu gọn dropdown và giữ lựa chọn tạm khi đổi tab', async () => {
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

    // Mặc định đang ở chế độ Theo Phòng ban: chỉ hiện Phòng ban phối hợp (thu gọn)
    const donViBox = screen.getByTestId('task-don-vi-box');
    const donViTrigger = within(donViBox).getByRole('button');
    expect(donViTrigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('task-nhom-quyen-box')).not.toBeInTheDocument();

    // Chọn 2 phòng ban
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

    // Chuyển sang Theo Nhóm phân quyền -> ẩn Phòng ban, hiện Nhóm quyền (thu gọn)
    fireEvent.click(screen.getByTestId('task-scope-mode-group'));
    expect(screen.queryByTestId('task-don-vi-box')).not.toBeInTheDocument();
    const groupBox = screen.getByTestId('task-nhom-quyen-box');
    const groupTrigger = within(groupBox).getByRole('button');
    expect(groupTrigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(groupTrigger);
    await waitFor(() => {
      expect(within(groupBox).getByText('Ban Giám đốc')).toBeInTheDocument();
      expect(within(groupBox).getByText('Nhóm Kiểm toán mới')).toBeInTheDocument();
    });

    const groupSearch = within(groupBox).getByPlaceholderText('Tìm nhóm phân quyền...');
    fireEvent.change(groupSearch, { target: { value: 'KT' } });
    expect(within(groupBox).queryByText('Ban Giám đốc')).not.toBeInTheDocument();
    expect(within(groupBox).getByText('Nhóm Kiểm toán mới')).toBeInTheDocument();

    fireEvent.click(within(groupBox).getByRole('checkbox'));
    expect(within(groupBox).getByText('Đã chọn: 1')).toBeInTheDocument();
    fireEvent.click(within(groupBox).getByRole('button', { name: 'Xong' }));
    expect(groupTrigger).toHaveTextContent('Nhóm Kiểm toán mới');

    // Chuyển sang Kết hợp cả 2 -> hiện đồng thời cả Phòng ban (vẫn giữ 2 phòng ban đã tick) & Nhóm quyền
    fireEvent.click(screen.getByTestId('task-scope-mode-both'));
    expect(screen.getByTestId('task-don-vi-box')).toHaveTextContent('2 phòng ban');
    expect(screen.getByTestId('task-nhom-quyen-box')).toHaveTextContent('Nhóm Kiểm toán mới');

    fireEvent.click(within(screen.getByTestId('task-don-vi-box')).getByRole('button', { name: 'Bỏ chọn phòng ban' }));
    expect(screen.getByTestId('task-don-vi-box')).toHaveTextContent('-- Chọn phòng ban phối hợp --');
  });

  it('tự động bật đúng chế độ Kết hợp cả 2 hoặc Theo Nhóm phân quyền khi mở sửa công việc cũ', async () => {
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([
      { id: 10, name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' },
    ]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([]);
    vi.spyOn(taskApi, 'getTask')
      .mockResolvedValueOnce({
        id: 55,
        title: 'Việc cũ cả 2 nguồn',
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
      } as never)
      .mockResolvedValueOnce({
        id: 56,
        title: 'Việc cũ chỉ nhóm quyền',
        requirement: 'Yêu cầu nhóm quyền',
        createdDate: '2026-12-20',
        dueDate: '2026-12-30',
        status: 'CHO_XU_LY',
        statusLabel: 'Chờ xử lý',
        isPublic: true,
        isImportant: false,
        creator: baseEmployee,
        host: baseEmployee,
        directors: [baseEmployee],
        participants: [],
        donViIds: [],
        donViList: [],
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

    const { rerender } = render(
      <TaskFormModal open={true} taskId={55} onClose={vi.fn()} onSaved={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('task-don-vi-box')).toHaveTextContent('Ban CNTT');
      expect(screen.getByTestId('task-nhom-quyen-box')).toHaveTextContent('Ban Giám đốc');
    });

    rerender(<TaskFormModal open={true} taskId={56} onClose={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => {
      expect(screen.queryByTestId('task-don-vi-box')).not.toBeInTheDocument();
      expect(screen.getByTestId('task-nhom-quyen-box')).toHaveTextContent('Ban Giám đốc');
    });
  });

  it('khi lưu ở chế độ Theo Nhóm phân quyền sẽ chỉ gửi nhomQuyenIds và xóa donViIds không thuộc tab đang chọn', async () => {
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([
      { id: 10, name: 'Ban Giám đốc', ma_nhom_quyen: 'BGD' },
    ]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([]);
    const updateSpy = vi.spyOn(taskApi, 'updateTask').mockResolvedValue({
      id: 57,
      title: 'Việc đổi sang nhóm quyền',
    } as never);
    vi.spyOn(taskApi, 'getTask').mockResolvedValue({
      id: 57,
      title: 'Việc đổi sang nhóm quyền',
      requirement: 'Yêu cầu xử lý',
      createdDate: '2026-12-20',
      dueDate: '2099-12-30',
      status: 'CHO_XU_LY',
      statusLabel: 'Chờ xử lý',
      isPublic: true,
      isImportant: false,
      creator: baseEmployee,
      host: baseEmployee,
      directors: [{ ...baseEmployee, id: 2, fullName: 'Trần Thị B' }],
      participants: [{ ...baseEmployee, id: 3, fullName: 'Lê Văn C' }],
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

    render(<TaskFormModal open={true} taskId={57} onClose={vi.fn()} onSaved={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('task-don-vi-box')).toHaveTextContent('Ban CNTT');
      expect(screen.getByTestId('task-nhom-quyen-box')).toHaveTextContent('Ban Giám đốc');
    });

    fireEvent.click(screen.getByTestId('task-scope-mode-group'));
    fireEvent.click(screen.getByRole('button', { name: /Lưu công việc/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(updateSpy.mock.calls[0][0]).toBe(57);
    expect(updateSpy.mock.calls[0][1].donViIds).toEqual([]);
    expect(updateSpy.mock.calls[0][1].nhomQuyenIds).toEqual([10]);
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
