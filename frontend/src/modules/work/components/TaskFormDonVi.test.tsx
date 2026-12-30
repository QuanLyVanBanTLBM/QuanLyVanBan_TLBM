import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

describe('selectableEmployees — lọc cán bộ theo phòng ban phối hợp (#948)', () => {
  const all = [AN, BINH, KHONG_PHONG];
  const t = (key: string) => key;

  it('không chọn phòng ban (undefined hoặc rỗng) thì không giới hạn', () => {
    expect(selectableEmployees(all, [], undefined)).toEqual(all);
    expect(selectableEmployees(all, [], [])).toEqual(all);
    expect(emptyOptionsMessage(t, undefined)).toBe('work.employees.noResults');
    expect(emptyOptionsMessage(t, [])).toBe('work.employees.noResults');
  });

  it('có phòng ban thì chỉ giữ cán bộ thuộc các phòng ban đó, bỏ người đã giữ vai trò khác', () => {
    expect(selectableEmployees(all, [], [1])).toEqual([AN]);
    expect(selectableEmployees(all, [11], [1, 2])).toEqual([BINH]);
    expect(emptyOptionsMessage(t, [1])).toBe('work.employees.noResultsInDonVi');
  });
});

describe('TaskFormModal — phòng ban phối hợp và cán bộ giải quyết (#948)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(donViApi, 'listAllDonVi').mockResolvedValue([CNTT, KE_TOAN]);
    vi.spyOn(employeeApi, 'listTaskRecipientGroups').mockResolvedValue([]);
    vi.spyOn(employeeApi, 'listEmployees').mockResolvedValue([AN, BINH, KHONG_PHONG]);
  });

  function renderCreate() {
    render(<TaskFormModal open={true} taskId={null} onClose={vi.fn()} onSaved={vi.fn()} />);
  }

  async function chonPhongBan(ten: string) {
    const box = screen.getByTestId('task-don-vi-box');
    const trigger = within(box).getAllByRole('button')[0];
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
    fireEvent.click(await within(box).findByRole('checkbox', { name: ten }));
    fireEvent.click(within(box).getByRole('button', { name: 'Xong' }));
  }

  it('phòng ban phối hợp không bắt buộc: chưa chọn thì ô chủ trì liệt kê mọi cán bộ, không có gợi ý giới hạn', async () => {
    renderCreate();
    const label = screen.getByText('Phòng ban phối hợp').closest('label');
    expect(label?.textContent).not.toContain('*');
    expect(screen.queryByText(/chỉ chọn được trong các phòng ban phối hợp/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));

    expect(await screen.findByText(/Nguyễn Văn An/)).toBeInTheDocument();
    expect(screen.getByText(/Trần Thị Bình/)).toBeInTheDocument();
    expect(screen.getByText(/Lê Văn Chưa/)).toBeInTheDocument();
  });

  it('chọn phòng ban thì ô chủ trì chỉ liệt kê cán bộ của phòng ban đó và hiện gợi ý', async () => {
    renderCreate();
    await chonPhongBan(CNTT.ten);
    expect(screen.getByText(/chỉ chọn được trong các phòng ban phối hợp đã chọn/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));

    await waitFor(() => expect(screen.getByText(/Nguyễn Văn An/)).toBeInTheDocument());
    expect(screen.queryByText(/Trần Thị Bình/)).toBeNull();
    expect(screen.queryByText(/Lê Văn Chưa/)).toBeNull();
  });

  it('đổi phòng ban thì bỏ chọn chủ trì không còn thuộc phòng ban và báo cho người dùng', async () => {
    renderCreate();
    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));
    fireEvent.click(await screen.findByText(/Trần Thị Bình/));
    expect(screen.getByRole('button', { name: /Trần Thị Bình/ })).toBeInTheDocument();

    await chonPhongBan(CNTT.ten);

    expect(await screen.findByText(/Đã bỏ chọn 1 cán bộ/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Chọn người chủ trì/ })).toBeInTheDocument();
  });

  it('chế độ Theo nhóm phân quyền: không giới hạn cán bộ theo phòng ban đã chọn trước đó', async () => {
    renderCreate();
    await chonPhongBan(CNTT.ten);

    fireEvent.click(screen.getByTestId('task-scope-mode-group'));

    expect(screen.queryByText(/chỉ chọn được trong các phòng ban phối hợp/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Chọn người chủ trì/ }));
    expect(await screen.findByText(/Trần Thị Bình/)).toBeInTheDocument();
    expect(screen.getByText(/Nguyễn Văn An/)).toBeInTheDocument();
  });
});
