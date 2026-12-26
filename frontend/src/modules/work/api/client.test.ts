import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiClientGet = vi.fn();
vi.mock('@lib/apiClient', () => ({ default: { get: (...args: unknown[]) => apiClientGet(...args) } }));

import { ApiError, request } from './client';

function jsonResponse(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: () => 'application/json' },
    json: async () => body,
  } as unknown as Response;
}

function authHeaderOfCall(fetchMock: ReturnType<typeof vi.fn>, index: number): string | undefined {
  const init = fetchMock.mock.calls[index][1] as RequestInit;
  return (init.headers as Record<string, string>).Authorization;
}

describe('request — phiên hết hạn (401)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    apiClientGet.mockReset();
    localStorage.clear();
    localStorage.setItem('tlbm_access_token', 'token-cu');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('làm mới phiên qua lớp gọi API chung rồi gửi lại đúng một lần với token mới', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { detail: 'Token hết hạn' }))
      .mockResolvedValueOnce(jsonResponse(200, [{ id: 3, ten: 'Ban Công nghệ thông tin' }]));
    apiClientGet.mockImplementation(async () => {
      localStorage.setItem('tlbm_access_token', 'token-moi');
      return {};
    });

    const result = await request('work/tasks/don-vi/');

    expect(result).toEqual([{ id: 3, ten: 'Ban Công nghệ thông tin' }]);
    expect(apiClientGet).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(authHeaderOfCall(fetchMock, 0)).toBe('Bearer token-cu');
    expect(authHeaderOfCall(fetchMock, 1)).toBe('Bearer token-moi');
  });

  it('request khác đã làm mới xong trong lúc chờ thì gửi lại luôn, không làm mới thêm lần nữa', async () => {
    fetchMock.mockImplementationOnce(async () => {
      localStorage.setItem('tlbm_access_token', 'token-moi');
      return jsonResponse(401, {});
    });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    await expect(request('work/tasks/')).resolves.toEqual({ ok: true });
    expect(apiClientGet).not.toHaveBeenCalled();
    expect(authHeaderOfCall(fetchMock, 1)).toBe('Bearer token-moi');
  });

  it('không làm mới được thì báo lỗi 401 kèm hướng dẫn đăng nhập lại, không gửi lại', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {}));
    apiClientGet.mockRejectedValueOnce(new Error('Refresh token invalid'));

    const error = await request('work/tasks/').catch((cause) => cause);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).message).toContain('đăng nhập lại');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gửi lại vẫn 401 thì dừng, không lặp vô hạn', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    apiClientGet.mockImplementation(async () => {
      localStorage.setItem('tlbm_access_token', `token-${apiClientGet.mock.calls.length}`);
      return {};
    });

    await expect(request('work/tasks/')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(apiClientGet).toHaveBeenCalledTimes(1);
  });

  it('chưa đăng nhập (không có token) thì không thử làm mới', async () => {
    localStorage.clear();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, {}));

    await expect(request('work/tasks/')).rejects.toMatchObject({ status: 401 });
    expect(apiClientGet).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('lỗi khác 401 (ví dụ 403) thì báo luôn, không làm mới phiên', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(403, {}));

    await expect(request('work/tasks/')).rejects.toMatchObject({ status: 403 });
    expect(apiClientGet).not.toHaveBeenCalled();
  });
});
