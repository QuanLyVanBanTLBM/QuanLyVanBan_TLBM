import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskFormValues } from '../types/task';

const requestMock = vi.fn();
vi.mock('./client', () => ({ request: (...args: unknown[]) => requestMock(...args) }));

import { createTask, updateTask } from './tasks';

function values(overrides: Partial<TaskFormValues> = {}): TaskFormValues {
  return {
    title: 'Báo cáo quý',
    createdDate: '2026-12-28',
    dueDate: '2026-12-31',
    requirement: 'Tổng hợp số liệu',
    hostId: 5,
    directorIds: [],
    participantIds: [],
    isPublic: true,
    isImportant: false,
    donViIds: [3],
    nhomQuyenIds: [],
    attachments: [],
    removeAttachmentIds: [],
    ...overrides,
  };
}

function sentBody(): FormData {
  return (requestMock.mock.calls[0][1] as { body: FormData }).body;
}

describe('buildTaskFormData — chỉ người chủ trì là bắt buộc (#947)', () => {
  beforeEach(() => {
    requestMock.mockReset();
    requestMock.mockResolvedValue({});
  });

  it('tạo mới không có chỉ đạo, tham gia: chỉ gửi hostId, không gửi cờ clear', async () => {
    await createTask(values());
    const body = sentBody();
    expect(body.get('hostId')).toBe('5');
    expect(body.getAll('directorIds')).toEqual([]);
    expect(body.getAll('participantIds')).toEqual([]);
    expect(body.has('clearDirectors')).toBe(false);
    expect(body.has('clearParticipants')).toBe(false);
  });

  it('sửa và bỏ hết chỉ đạo, tham gia: gửi cờ clear để backend xóa đúng', async () => {
    await updateTask(9, values());
    const body = sentBody();
    expect(body.get('clearDirectors')).toBe('true');
    expect(body.get('clearParticipants')).toBe('true');
  });

  it('sửa và còn người: gửi danh sách, không gửi cờ clear', async () => {
    await updateTask(9, values({ directorIds: [7], participantIds: [8, 9] }));
    const body = sentBody();
    expect(body.getAll('directorIds')).toEqual(['7']);
    expect(body.getAll('participantIds')).toEqual(['8', '9']);
    expect(body.has('clearDirectors')).toBe(false);
    expect(body.has('clearParticipants')).toBe(false);
  });
});
