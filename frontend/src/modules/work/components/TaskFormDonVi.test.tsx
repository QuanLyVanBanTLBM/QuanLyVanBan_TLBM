import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TaskFormModal from './TaskFormModal';
import { emptyOptionsMessage, selectableEmployees } from './EmployeeSelect';
import * as donViApi from '../api/donVi';
import * as employeeApi from '../api/employees';
import type { Employee } from '../types/employee';

const CNTT = { id: 1, ten: 'Ban Công nghệ thông tin' };
const KE_TOAN = { id: 2, ten: 'Phòng Kế toán' };

const AN: Employee = { id: 11, fullName: 'Nguyễn Văn An', position: 'Chuyên viên', department: CNTT.ten, donViId: 1 };
const BINH: Employee = { id: 12, fullName: 'Trần Thị Bình', position: 'Kế toán', department: KE_TOAN.ten, donViId: 2 };
const KHONG_PHONG: Employee = { id: 13, fullName: 'Lê Văn Chưa', position: '', department: '', donViId: null };

describe('selectableEmployees — lọc cán bộ theo phòng ban (#948)', () => {
  const all = [AN, BINH, KHONG_PHONG];

  it('không truyền phòng ban thì không giới hạn', () => {
    expect(selectableEmployees(all, [], undefined)).toEqual(all);
  });

  it('chỉ giữ cán bộ thuộc phòng ban đã chọn, bỏ người đã giữ vai trò khác', () => {
    expect(selectableEmployees(all, [], [1])).toEqual([AN]);
    expect(selectableEmployees(all, [11], [1, 2])).toEqual([BINH]);
  });

  it('chưa chọn phòng ban thì không có ai, và câu hướng dẫn yêu cầu chọn phòng ban trước', () => {
    const t = (key: string) => key;
    expect(selectableEmployees(all, [], [])).toEqual([]);
    expect(emptyOptionsMessage(t, [])).toBe('work.employees.chooseDonViFirst');
    expect(emptyOptionsMessage(t, [1])).toBe('work.employees.noResultsInDonVi');
    expect(emptyOptionsMessage(t, undefined)).toBe('work.employees.noResults');
  });
});

describe('TaskFormModal — phòng ban và cán bộ giải quyết (#948)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(donViApi, 'listAllDonVi').mockResolvedValue([CNTT, KE_TOAN]);
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([AN, BINH, KHONG_PHONG]);
  });

  function renderCreate() {
    render(<TaskFormModal open={true} taskId={null} onClose={vi.fn()} onSaved={vi.fn()} />);
  }

  it('tạo mới: phòng ban bắt buộc, lưu khi chưa chọn thì báo lỗi kèm hướng dẫn', async () => {
    renderCreate();
    const label = screen.getByText('Phòng ban thực hiện công việc').closest('label');
    expect(label?.textContent).toContain('*');

    fireEvent.click(screen.getByRole('button', { name: /Lưu công việc/ }));

    expect(
      await screen.findByText(/Hãy chọn ít nhất một phòng ban cho công việc/),
    ).toBeInTheDocument();
  });

  it('ô chủ trì chỉ liệt kê cán bộ của phòng ban đã tick', async () => {
    renderCreate();
    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));
    expect(await screen.findByText(/Hãy chọn phòng ban của công việc trước/)).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('checkbox', { name: CNTT.ten }));

    await waitFor(() => expect(screen.getByText(/Nguyễn Văn An/)).toBeInTheDocument());
    expect(screen.queryByText(/Trần Thị Bình/)).toBeNull();
    expect(screen.queryByText(/Lê Văn Chưa/)).toBeNull();
  });

  it('bỏ tick phòng ban thì bỏ chọn chủ trì không còn thuộc phòng ban và báo cho người dùng', async () => {
    renderCreate();
    const cntt = await screen.findByRole('checkbox', { name: CNTT.ten });
    fireEvent.click(cntt);

    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));
    fireEvent.click(await screen.findByText(/Nguyễn Văn An/));
    expect(screen.getByRole('button', { name: /Nguyễn Văn An/ })).toBeInTheDocument();

    fireEvent.click(cntt);

    expect(await screen.findByText(/Đã bỏ chọn 1 cán bộ/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chọn người chủ trì/ })).toBeInTheDocument();
  });
});
