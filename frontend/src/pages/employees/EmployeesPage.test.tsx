import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import EmployeesPage from './EmployeesPage';
import * as apiClientModule from '@lib/apiClient';
import { resetPermissionsCache } from '@lib/permissions';

vi.mock('@lib/apiClient', async () => {
  const actual = await vi.importActual<typeof apiClientModule>('@lib/apiClient');
  const mockClient = vi.fn() as unknown as typeof apiClientModule.apiClient;
  mockClient.get = vi.fn();
  mockClient.post = vi.fn();
  mockClient.patch = vi.fn();
  mockClient.put = vi.fn();
  mockClient.delete = vi.fn();

  return {
    ...actual,
    default: mockClient,
    apiClient: mockClient,
    downloadBlob: vi.fn(),
  };
});

const mockedApiClient = vi.mocked(apiClientModule.apiClient);

const mockEmployeeData = [
  {
    id: 1,
    username: 'binhnv',
    email: 'binhnv@baolong.vn',
    ho_ten: 'Nguyễn Văn Bình',
    ngay_sinh: '20/05/----',
    is_birthday_masked: true,
    don_vi_id: 1,
    don_vi_ten: 'Văn phòng Viện',
    khoi_ten: 'Khối Cơ quan',
    chuc_vu_id: 1,
    chuc_vu_ten: 'Chuyên viên',
    chuc_danh: 'Chuyên viên tổng hợp',
    sdt: '0912345678',
    trang_thai: 'LAM_VIEC' as const,
    trang_thai_display: 'Đang làm việc',
    is_active: true,
    is_public: true,
    ghi_chu: 'Ghi chú nhân viên',
    nhom_quyen: [],
    has_sensitive_permission: false,
    assignments: [
      {
        id: 10,
        don_vi_id: 2,
        don_vi_ten: 'Phòng Kế toán',
        chuc_vu_id: 2,
        chuc_vu_ten: 'Phó phòng',
        chuc_danh: 'Phó phòng kiêm nhiệm',
      },
      {
        id: 11,
        don_vi_id: 3,
        don_vi_ten: 'Phòng Nhân sự',
        chuc_vu_id: 3,
        chuc_vu_ten: 'Trưởng ban',
        chuc_danh: 'Trưởng ban kiêm nhiệm',
      },
    ],
    created_at: '2026-01-15T08:00:00Z',
    updated_at: '2026-01-15T08:00:00Z',
  },
  {
    id: 2,
    username: 'hungtv',
    email: 'hungtv@baolong.vn',
    ho_ten: 'Trần Văn Hùng',
    ngay_sinh: '15/10/1988',
    is_birthday_masked: false,
    don_vi_id: 2,
    don_vi_ten: 'Phòng Kế toán',
    khoi_ten: 'Khối Cơ quan',
    chuc_vu_id: 2,
    chuc_vu_ten: 'Trưởng phòng',
    chuc_danh: 'Trưởng phòng Kế toán',
    sdt: '0987654321',
    trang_thai: 'NGHI_VIEC' as const,
    trang_thai_display: 'Nghỉ việc',
    is_active: false,
    is_public: true,
    ghi_chu: '',
    nhom_quyen: [{ id: 1, name: 'Lãnh đạo đơn vị' }],
    has_sensitive_permission: true,
    assignments: [],
    created_at: '2026-01-10T08:00:00Z',
    updated_at: '2026-01-10T08:00:00Z',
  },
];

describe('EmployeesPage Component (Issue #24)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPermissionsCache();
    mockedApiClient.get.mockResolvedValue({ bat: false, can_xac_nhan_sdt: false });
    mockedApiClient.mockImplementation(async (endpoint: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        return mockedApiClient.post(endpoint, options.body, options);
      }
      if (endpoint.includes('/api/accounts/employees/import-jobs/')) {
        return mockedApiClient.get(endpoint);
      }
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return {
          is_superuser: true,
          permissions: [
            'view_list_cbnv',
            'export_cbnv',
            'add_cbnv',
            'change_full_cbnv',
            'change_self_cbnv',
            'delete_cbnv',
            'import_cbnv',
            'view_nhomquyen',
          ],
        };
      }
      if (endpoint.includes('/organizations/units/')) {
        return [
          { id: 1, ten: 'Văn phòng Viện', khoi: 1, khoi_ten: 'Khối Cơ quan', stt_uu_tien: 1, dia_chi: '', dien_thoai: '', email: '', is_public: true, ghi_chu: '' },
          { id: 2, ten: 'Phòng Kế toán', khoi: 1, khoi_ten: 'Khối Cơ quan', stt_uu_tien: 2, dia_chi: '', dien_thoai: '', email: '', is_public: true, ghi_chu: '' },
        ];
      }
      if (endpoint.includes('/api/positions/')) {
        return [
          { id: 1, name: 'Quản trị viên', display_order: 1, is_public: true, note: '' },
          { id: 2, name: 'Chuyên viên', display_order: 2, is_public: true, note: '' },
          { id: 3, name: 'Trưởng phòng', display_order: 3, is_public: true, note: '' },
        ];
      }
      if (endpoint.includes('/accounts/new-staff/greetings/')) {
        return {
          results: [
            { key: '1', label: 'Ngôi nhà chung', title: 'Chào mừng đồng nghiệp mới', text: 'Ngôi nhà chung mang tên Bảo Long', color: '#123D35' },
            { key: '2', label: 'Đồng nghiệp đầy tiềm năng', title: 'Chào đón nhân sự mới', text: 'Một đồng nghiệp đầy tiềm năng', color: '#14233B' },
          ],
        };
      }
      if (endpoint.includes('/accounts/groups/')) {
        return [
          { id: 1, name: 'Lãnh đạo đơn vị' },
          { id: 2, name: 'Văn thư' },
        ];
      }
      if (endpoint.includes('/accounts/employees/')) {
        return {
          count: 2,
          next: null,
          previous: null,
          results: mockEmployeeData,
        };
      }
      return [];
    });
  });

  it('renders employee management title, action buttons, and table rows', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
      expect(screen.getByText('Trần Văn Hùng')).toBeInTheDocument();
    });

    expect(screen.getByText('Văn phòng Viện')).toBeInTheDocument();
    expect(screen.getByText('Phòng Kế toán')).toBeInTheDocument();
  });

  it('does not show birthdays in the employee list but keeps them in the detail modal', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    const table = container.querySelector('table.employees-page__table') as HTMLElement;
    expect(within(table).queryByRole('columnheader', { name: 'Ngày sinh' })).not.toBeInTheDocument();
    expect(within(table).queryByText('20/05/----')).not.toBeInTheDocument();
    expect(within(table).queryByText('15/10/1988')).not.toBeInTheDocument();
    expect(container.querySelector('.employees-page__cell--birthday')).not.toBeInTheDocument();

    fireEvent.click((await screen.findAllByTitle('Xem chi tiết'))[0]);
    expect(await screen.findByText('20/05/----')).toBeInTheDocument();
  });

  it('does not show the username in the employee list but keeps it in the detail modal', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    const table = container.querySelector('table.employees-page__table') as HTMLElement;
    expect(within(table).getByText('binhnv@baolong.vn')).toBeInTheDocument();
    expect(table.textContent).not.toContain('@binhnv');
    expect(table.textContent).not.toContain('@hungtv');

    fireEvent.click((await screen.findAllByTitle('Xem chi tiết'))[0]);
    expect(await screen.findByText('@binhnv • binhnv@baolong.vn')).toBeInTheDocument();
  });

  it('lets an admin enter a replacement birthday without preloading the hidden year', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');

    const birthdayInput = container.querySelector<HTMLInputElement>('input[name="ngay_sinh"]');
    expect(birthdayInput).toHaveValue('20/05/----');
    expect(birthdayInput).toHaveAttribute('readonly');

    fireEvent.click(screen.getByRole('button', { name: 'Nhập ngày sinh mới' }));
    expect(birthdayInput).toHaveValue('');
    expect(birthdayInput).not.toHaveAttribute('readonly');

    fireEvent.change(birthdayInput!, { target: { value: '21/06/1985' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(mockedApiClient.patch).toHaveBeenCalledWith(
        '/api/accounts/employees/1/',
        expect.objectContaining({ ngay_sinh: '1985-06-21' }),
      );
    });
  });

  it('does not submit a masked birthday unless the admin explicitly replaces it', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');
    expect(container.querySelector<HTMLInputElement>('input[name="ngay_sinh"]')).toHaveValue('20/05/----');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => expect(mockedApiClient.patch).toHaveBeenCalled());
    const payload = mockedApiClient.patch.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('ngay_sinh');
    expect(payload).not.toHaveProperty('ngay_sinh_iso');
  });

  it('opens employee modal on clicking Add Employee button', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const addBtn = screen.getByRole('button', { name: /Thêm nhân viên/i });
    fireEvent.click(addBtn);

    await waitFor(() => {
      expect(screen.getByText('Thêm Mới Cán Bộ Nhân Viên')).toBeInTheDocument();
    });
  });

  it('lets an administrator switch signing verification only when saving the employee form', async () => {
    mockedApiClient.patch
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ bat: true, can_xac_nhan_sdt: false });
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    const toggle = screen.getByRole('switch', { name: 'Cho phép cá nhân này ký bằng OTP thay vì PIN' });
    const otpEndpoint = '/api/v1/signing/quan-tri/nguoi-dung/1/otp-ky/';
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(mockedApiClient.patch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(
        1,
        '/api/accounts/employees/1/',
        expect.objectContaining({ sdt: '0912345678' }),
      );
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(2, otpEndpoint, { bat: true });
    });
    await waitFor(() => {
      expect(screen.queryByText('Chỉnh Sửa Hồ Sơ Nhân Viên')).not.toBeInTheDocument();
    });
  });

  it('re-syncs OTP signing phone number when an admin updates sdt on an OTP-enabled account', async () => {
    mockedApiClient.get.mockResolvedValueOnce({ bat: true, can_xac_nhan_sdt: false });
    mockedApiClient.patch
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ bat: true, can_xac_nhan_sdt: false });
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    const toggle = screen.getByRole('switch', { name: 'Cho phép cá nhân này ký bằng OTP thay vì PIN' });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();

    fireEvent.change(container.querySelector('input[name="sdt"]')!, { target: { value: '0988888777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(
        1,
        '/api/accounts/employees/1/',
        expect.objectContaining({ sdt: '0988888777' }),
      );
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(
        2,
        '/api/v1/signing/quan-tri/nguoi-dung/1/otp-ky/',
        { bat: true },
      );
    });
  });

  it('blocks saving OTP signing when phone number is empty, then saves both once phone is entered', async () => {
    mockedApiClient.patch
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ bat: true, can_xac_nhan_sdt: false });
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    const toggle = screen.getByRole('switch', { name: 'Cho phép cá nhân này ký bằng OTP thay vì PIN' });
    await waitFor(() => expect(toggle).toBeEnabled());

    const phoneInput = container.querySelector<HTMLInputElement>('input[name="sdt"]')!;
    fireEvent.change(phoneInput, { target: { value: '' } });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    expect(await screen.findByText('Hãy lưu số điện thoại của tài khoản trước khi bật OTP ký.')).toBeInTheDocument();
    expect(mockedApiClient.patch).not.toHaveBeenCalled();

    fireEvent.change(phoneInput, { target: { value: '0911222333' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(
        1,
        '/api/accounts/employees/1/',
        expect.objectContaining({ sdt: '0911222333' }),
      );
      expect(mockedApiClient.patch).toHaveBeenNthCalledWith(
        2,
        '/api/v1/signing/quan-tri/nguoi-dung/1/otp-ky/',
        { bat: true },
      );
    });
  });

  it('requires a password reset reason and sends it with an admin reset request', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));

    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));

    expect(await screen.findByText('Vui lòng chọn lý do đặt lại mật khẩu.')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Lý do đặt lại mật khẩu' }));
    fireEvent.click(screen.getByRole('option', { name: 'Quên mật khẩu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));

    await waitFor(() => {
      expect(mockedApiClient.post).toHaveBeenCalledWith(
        '/api/accounts/employees/1/change-password/',
        {
          new_password: 'Secure-Reset-Password-42!',
          confirm_password: 'Secure-Reset-Password-42!',
          reason_code: 'FORGOT_PASSWORD',
          reason_detail: undefined,
        },
      );
    });
  });

  it('shows a translated message for a password-policy error returned by the API', async () => {
    mockedApiClient.post.mockRejectedValueOnce(
      new apiClientModule.ApiError(400, { detail: 'employees.messages.passwordNotAccepted' }),
    );

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lý do đặt lại mật khẩu' }));
    fireEvent.click(screen.getByRole('option', { name: 'Quên mật khẩu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));

    expect(await screen.findByText('Mật khẩu chưa đạt yêu cầu bảo mật của hệ thống.')).toBeInTheDocument();
    expect(screen.queryByText('employees.messages.passwordNotAccepted')).not.toBeInTheDocument();
  });

  it('uses a localized fallback instead of showing an unknown backend error code', async () => {
    mockedApiClient.post.mockRejectedValueOnce(
      new apiClientModule.ApiError(500, { detail: 'accounts.password_reset_internal_error' }),
    );

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'Secure-Reset-Password-42!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lý do đặt lại mật khẩu' }));
    fireEvent.click(screen.getByRole('option', { name: 'Quên mật khẩu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));

    expect(await screen.findByText('Không thể đổi mật khẩu. Vui lòng thử lại.')).toBeInTheDocument();
    expect(screen.queryByText('accounts.password_reset_internal_error')).not.toBeInTheDocument();
  });

  it('requires an explicit position instead of defaulting a new employee to the first position', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');

    expect(container.querySelector('input[name="chuc_vu_id"]')).toHaveValue('');

    fireEvent.change(container.querySelector('input[name="ho_ten"]')!, {
      target: { value: 'Nhân viên kiểm tra chức vụ' },
    });
    fireEvent.change(container.querySelector('input[name="email"]')!, {
      target: { value: 'position-required@baolong.vn' },
    });
    fireEvent.change(container.querySelector('input[name="ngay_sinh"]')!, {
      target: { value: '01/01/1990' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đơn vị / Phòng ban' }));
    fireEvent.click(screen.getByRole('option', { name: 'Văn phòng Viện' }));
    fireEvent.submit(container.querySelector('form')!);

    expect(await screen.findByText('Vui lòng chọn chức vụ cho cán bộ nhân viên.')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('does not block an email outside the company domain in the form', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');

    const nameField = container.querySelector('input[name="ho_ten"]')!;
    fireEvent.change(nameField, { target: { value: 'trần  Thị DIỂM my' } });
    fireEvent.blur(nameField);
    expect(nameField).toHaveValue('Trần Thị Diểm My');
    fireEvent.change(nameField, { target: { value: 'Nhân viên email ngoài' } });
    fireEvent.change(container.querySelector('input[name="email"]')!, { target: { value: 'nhanvien@gmail.com' } });
    fireEvent.change(container.querySelector('input[name="ngay_sinh"]')!, { target: { value: '01/01/1990' } });
    fireEvent.submit(container.querySelector('form')!);

    // Form chỉ dừng ở lỗi thiếu đơn vị (bước kiểm kế tiếp), không còn báo sai tên miền email
    expect(await screen.findByText('Tên Đơn vị / Phòng ban không được để trống.')).toBeInTheDocument();
    expect(screen.queryByText(/tên miền/i)).not.toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('rejects a phone number that is not exactly 10 digits before calling the API', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');

    fireEvent.change(container.querySelector('input[name="ho_ten"]')!, { target: { value: 'Nhân viên sai số' } });
    fireEvent.change(container.querySelector('input[name="email"]')!, { target: { value: 'sai.so@baolong.vn' } });
    fireEvent.change(container.querySelector('input[name="ngay_sinh"]')!, { target: { value: '01/01/1990' } });
    fireEvent.change(container.querySelector('input[name="sdt"]')!, { target: { value: '023243423' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đơn vị / Phòng ban' }));
    fireEvent.click(screen.getByRole('option', { name: 'Văn phòng Viện' }));
    fireEvent.submit(container.querySelector('form')!);

    expect(
      await screen.findByText('Số điện thoại phải gồm đúng 10 chữ số, bắt đầu bằng 0 (ví dụ: 0912345678).')
    ).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('requires an explicit primary unit for a new employee', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');

    fireEvent.change(container.querySelector('input[name="ho_ten"]')!, {
      target: { value: 'Nhân viên kiểm tra đơn vị' },
    });
    fireEvent.change(container.querySelector('input[name="email"]')!, {
      target: { value: 'unit-required@baolong.vn' },
    });
    fireEvent.change(container.querySelector('input[name="ngay_sinh"]')!, {
      target: { value: '01/01/1990' },
    });
    fireEvent.submit(container.querySelector('form')!);

    expect(await screen.findByText('Tên Đơn vị / Phòng ban không được để trống.')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  const openFilledCreateForm = async () => {
    const view = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );
    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');
    const field = (name: string) => view.container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    fireEvent.change(field('ho_ten'), { target: { value: 'Nguyễn Văn An' } });
    fireEvent.change(field('email'), { target: { value: 'annv@baolong.vn' } });
    fireEvent.change(field('ngay_sinh'), { target: { value: '01/01/1990' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đơn vị / Phòng ban' }));
    fireEvent.click(screen.getByRole('option', { name: 'Văn phòng Viện' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chức vụ' }));
    fireEvent.click(screen.getByRole('option', { name: 'Chuyên viên' }));
    return { ...view, field, submit: () => fireEvent.submit(view.container.querySelector('form')!) };
  };

  const fillIntro = (container: HTMLElement) => {
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gửi mail giới thiệu' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Email nhận thư giới thiệu' }), {
      target: { value: 'tsc@baolong.vn; phapche@baolong.vn' },
    });
    fireEvent.change(container.querySelector('#new_staff_photo')!, {
      target: { files: [new File(['x'], 'an.png', { type: 'image/png' })] },
    });
    fireEvent.change(container.querySelector('#new_staff_salutation')!, { target: { value: 'ONG' } });
  };

  it('keeps the introduction fields disabled and sends nothing when the box is not ticked', async () => {
    mockedApiClient.post.mockResolvedValue({ id: 9 });
    const { container, submit } = await openFilledCreateForm();

    expect(screen.getByRole('textbox', { name: 'Email nhận thư giới thiệu' })).toBeDisabled();
    expect(container.querySelector('#new_staff_photo')).toBeDisabled();
    expect(container.querySelector('#new_staff_salutation')).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Mẫu lời chào' })).toBeDisabled();
    submit();

    await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(1));
    expect(mockedApiClient.post.mock.calls[0][0]).toBe('/api/accounts/employees/');
  });

  it('checks the introduction fields before creating the employee', async () => {
    const { submit } = await openFilledCreateForm();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gửi mail giới thiệu' }));
    submit();

    expect(await screen.findByText('Nhập ít nhất một email nhận thư giới thiệu.')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('creates the employee, sends the introduction and closes the form', async () => {
    mockedApiClient.post.mockResolvedValueOnce({ id: 9 }).mockResolvedValueOnce({ recipients: 2 });
    const { container, submit } = await openFilledCreateForm();
    fillIntro(container);
    submit();

    await waitFor(() => expect(screen.queryByText('Thêm Mới Cán Bộ Nhân Viên')).not.toBeInTheDocument());
    const [url, form] = mockedApiClient.post.mock.calls[1] as unknown as [string, FormData];
    expect(url).toBe('/api/accounts/employees/9/announce/');
    expect(form.get('recipients')).toBe('tsc@baolong.vn; phapche@baolong.vn');
    expect(form.get('salutation')).toBe('ONG');
    expect((form.get('photo') as File).name).toBe('an.png');
  });

  it('lets the sender read and pick a greeting, and keeps the choice when sending again', async () => {
    mockedApiClient.post
      .mockResolvedValueOnce({ id: 9 })
      .mockRejectedValueOnce(new apiClientModule.ApiError(502, { detail: 'employees.messages.newStaffSendFailed' }))
      .mockResolvedValueOnce({ recipients: 2 });
    const { container, submit } = await openFilledCreateForm();
    fillIntro(container);

    await screen.findByRole('option', { name: '1. Ngôi nhà chung' });
    const greeting = screen.getByRole('combobox', { name: 'Mẫu lời chào' });
    expect(greeting).toHaveValue('1');
    expect(greeting).toHaveAccessibleDescription(/Chào mừng đồng nghiệp mới\s*Ngôi nhà chung mang tên Bảo Long/);
    fireEvent.change(greeting, { target: { value: '2' } });
    expect(greeting).toHaveAccessibleDescription(/Chào đón nhân sự mới\s*Một đồng nghiệp đầy tiềm năng/);
    expect(document.querySelector('#new_staff_greeting_text [aria-hidden="true"]')).toHaveStyle({ backgroundColor: '#14233B' });
    submit();

    fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại' }));
    await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(3));
    const forms = mockedApiClient.post.mock.calls.slice(1).map((call) => call[1] as unknown as FormData);
    expect(forms.map((form) => form.get('greeting'))).toEqual(['2', '2']);
  });

  it('keeps the form open when delivery fails and sends again without creating twice', async () => {
    mockedApiClient.post
      .mockResolvedValueOnce({ id: 9 })
      .mockRejectedValueOnce(
        new apiClientModule.ApiError(502, { detail: 'employees.messages.newStaffSendFailed' })
      )
      .mockResolvedValueOnce({ recipients: 2 });
    const { container, submit } = await openFilledCreateForm();
    fillIntro(container);
    submit();

    expect(await screen.findByText('Đã thêm nhân viên nhưng chưa gửi được thư giới thiệu.')).toBeInTheDocument();
    // Ảnh bị máy chủ từ chối thì phải đổi được ngay tại đây
    fireEvent.change(container.querySelector('#new_staff_photo')!, {
      target: { files: [new File(['y'], 'moi.jpg', { type: 'image/jpeg' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi lại' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Gửi lại' })).not.toBeInTheDocument());
    const urls = mockedApiClient.post.mock.calls.map((call) => call[0]);
    expect(urls).toEqual([
      '/api/accounts/employees/',
      '/api/accounts/employees/9/announce/',
      '/api/accounts/employees/9/announce/',
    ]);
    const resent = mockedApiClient.post.mock.calls[2] as unknown as [string, FormData];
    expect((resent[1].get('photo') as File).name).toBe('moi.jpg');
  });

  it('opens import modal on clicking Import Excel button', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const importBtn = screen.getByRole('button', { name: /Nhập từ Excel/i });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(screen.getByText('Nhập Danh Sách CBNV Từ Excel')).toBeInTheDocument();
    });
  });

  it('opens detail modal on clicking employee name', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const viewBtns = screen.getAllByTitle('Xem chi tiết');
    fireEvent.click(viewBtns[0]);

    await waitFor(() => {
      expect(screen.getByText('Thông Tin Chi Tiết Cán Bộ Nhân Viên')).toBeInTheDocument();
    });
  });

  it('hides add, import, edit, and delete buttons when user only has view_list_cbnv permission', async () => {
    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return {
          is_superuser: false,
          permissions: ['view_list_cbnv'],
        };
      }
      if (endpoint.includes('/organizations/units/')) return [];
      if (endpoint.includes('/api/positions/')) return [];
      if (endpoint.includes('/accounts/groups/')) return [];
      if (endpoint.includes('/accounts/employees/')) {
        return {
          count: 2,
          next: null,
          previous: null,
          results: mockEmployeeData,
        };
      }
      return [];
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    // Header administrative buttons should be hidden
    expect(screen.queryByRole('button', { name: /Thêm nhân viên/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nhập từ Excel/i })).not.toBeInTheDocument();
    // Export Excel is gated by export_cbnv and must be hidden
    expect(screen.queryByRole('button', { name: /Xuất Excel/i })).not.toBeInTheDocument();

    // Row edit and delete buttons should be hidden
    expect(screen.queryByTitle('Chỉnh sửa')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Xóa')).not.toBeInTheDocument();

    // View detail button should still be visible
    expect(screen.getAllByTitle('Xem chi tiết').length).toBeGreaterThan(0);
  });

  function mockPermissions(me: { is_superuser: boolean; is_system_admin?: boolean; permissions: string[] }) {
    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) return me;
      if (endpoint.includes('/organizations/units/')) return [];
      if (endpoint.includes('/api/positions/')) return [];
      if (endpoint.includes('/accounts/groups/')) return [];
      if (endpoint.includes('/accounts/employees/')) {
        return { count: 2, next: null, previous: null, results: mockEmployeeData };
      }
      return [];
    });
  }

  it('hides add and import buttons for a non-admin who holds add_cbnv and import_cbnv', async () => {
    mockPermissions({
      is_superuser: false,
      is_system_admin: false,
      permissions: ['view_list_cbnv', 'add_cbnv', 'import_cbnv', 'change_full_cbnv'],
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Thêm nhân viên/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Nhập từ Excel/i })).not.toBeInTheDocument();
    expect(screen.queryByTitle('Chỉnh sửa')).not.toBeInTheDocument();
  });

  it('shows add, import and edit buttons for an ADMIN group member who is not a superuser', async () => {
    mockPermissions({
      is_superuser: false,
      is_system_admin: true,
      permissions: ['view_list_cbnv', 'add_cbnv', 'import_cbnv', 'change_full_cbnv'],
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Thêm nhân viên/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nhập từ Excel/i })).toBeInTheDocument();
    expect(screen.getAllByTitle('Chỉnh sửa').length).toBeGreaterThan(0);
  });

  it('allows self-edit for own record with change_self_cbnv and disables administrative fields', async () => {
    localStorage.setItem(
      'tlbm_session',
      JSON.stringify({
        username: 'binhnv',
        fullName: 'Nguyễn Văn Bình',
        role: 'staff',
      })
    );

    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return {
          is_superuser: false,
          permissions: ['view_list_cbnv', 'change_self_cbnv'],
        };
      }
      if (endpoint.includes('/organizations/units/')) return [];
      if (endpoint.includes('/api/positions/')) return [];
      if (endpoint.includes('/accounts/groups/')) return [];
      if (endpoint.includes('/accounts/employees/')) {
        return {
          count: 2,
          next: null,
          previous: null,
          results: mockEmployeeData,
        };
      }
      return [];
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const detailButtons = screen.getAllByTitle('Xem chi tiết');
    fireEvent.click(detailButtons[1]);
    const detailDialog = await screen.findByRole('dialog', { name: 'Thông Tin Chi Tiết Cán Bộ Nhân Viên' });
    expect(within(detailDialog).queryByRole('button', { name: 'Chỉnh sửa' })).not.toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(detailDialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(detailDialog).toContainElement(document.activeElement as HTMLElement);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Thông Tin Chi Tiết Cán Bộ Nhân Viên' })).not.toBeInTheDocument();
    });
    await waitFor(() => expect(document.activeElement).toBe(detailButtons[1]));

    // Sửa button should appear for binhnv row (only 1 edit button on the page)
    const editBtns = screen.getAllByTitle('Chỉnh sửa');
    expect(editBtns.length).toBe(1);

    fireEvent.click(editBtns[0]);

    await waitFor(() => {
      expect(screen.getByText('Chỉnh Sửa Hồ Sơ Nhân Viên')).toBeInTheDocument();
    });

    // Check that selfEditNotice is displayed
    expect(screen.getByText(/Bạn đang cập nhật hồ sơ của chính mình/i)).toBeInTheDocument();

    // Check that administrative fields (e.g., name or note) are disabled
    const nameInput = document.querySelector<HTMLInputElement>('input[name="ho_ten"]')!;
    expect(nameInput).not.toBeNull();
    expect(nameInput).toBeDisabled();

    // Clean up
    localStorage.removeItem('tlbm_session');
  });

  it('opens the birthday picker and writes a selected date in DD/MM/YYYY format', async () => {
    const { container } = render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhân viên/i }));
    await screen.findByText('Thêm Mới Cán Bộ Nhân Viên');

    const datePicker = container.querySelector<HTMLInputElement>('input[type="date"]');
    expect(datePicker).not.toBeNull();
    expect(datePicker!).not.toHaveClass('sr-only');
    const showPicker = vi.fn();
    Object.defineProperty(datePicker!, 'showPicker', { configurable: true, value: showPicker });
    fireEvent.click(screen.getByRole('button', { name: 'Ngày sinh' }));
    expect(showPicker).toHaveBeenCalledOnce();
    fireEvent.change(datePicker!, { target: { value: '1990-01-02' } });

    expect(container.querySelector<HTMLInputElement>('input[name="ngay_sinh"]')).toHaveValue('02/01/1990');
  });

  it('displays error message from backend when delete fails', async () => {
    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return {
          is_superuser: true,
          permissions: ['view_list_cbnv', 'delete_cbnv'],
        };
      }
      if (endpoint.includes('/organizations/units/')) return [];
      if (endpoint.includes('/api/positions/')) return [];
      if (endpoint.includes('/accounts/groups/')) return [];
      if (endpoint.includes('/accounts/employees/')) {
        return {
          count: 2,
          next: null,
          previous: null,
          results: mockEmployeeData,
        };
      }
      return [];
    });

    mockedApiClient.delete.mockRejectedValueOnce({
      status: 400,
      data: {
        detail: 'employees.messages.cannotDeleteSelf',
      },
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const deleteBtns = screen.getAllByTitle('Xóa');
    fireEvent.click(deleteBtns[0]);

    await waitFor(() => {
      expect(screen.getByText('Xác nhận xóa cán bộ nhân viên')).toBeInTheDocument();
    });

    const passwordInput = screen.getByPlaceholderText(/Nhập mật khẩu/i);
    fireEvent.change(passwordInput, { target: { value: 'Admin@123' } });

    const confirmCheck = screen.getByRole('checkbox');
    fireEvent.click(confirmCheck);

    // The modal's confirm button is the last button with text "Xóa"
    const deleteActionBtns = screen.getAllByRole('button', { name: /^Xóa$/i });
    const confirmBtn = deleteActionBtns[deleteActionBtns.length - 1];
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    expect(mockedApiClient.delete).toHaveBeenCalledWith(
      '/api/accounts/employees/1/',
      expect.objectContaining({
        body: JSON.stringify({ password: 'Admin@123' }),
      })
    );

    await waitFor(() => {
      expect(screen.getByText('Bạn không thể tự xóa tài khoản của chính mình.')).toBeInTheDocument();
    });
  });

  it('requires password and confirmation checkbox to delete employee', async () => {
    const targetEmployee = {
      ...mockEmployeeData[0],
      id: 99,
      ho_ten: 'Lê Văn Thử',
      don_vi_id: 1,
      don_vi_ten: 'Văn phòng Viện',
    };

    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return {
          is_superuser: true,
          permissions: ['view_list_cbnv', 'delete_cbnv'],
        };
      }
      if (endpoint.includes('/accounts/employees/')) {
        return {
          count: 1,
          next: null,
          previous: null,
          results: [targetEmployee],
        };
      }
      return [];
    });

    mockedApiClient.delete.mockResolvedValueOnce({});

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Lê Văn Thử')).toBeInTheDocument();
    });

    // 1. Bấm nút xóa cán bộ
    const deleteBtn = screen.getByTitle('Xóa');
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.getByText('Xác nhận xóa cán bộ nhân viên')).toBeInTheDocument();
    });

    // 2. Nút Xóa phải bị vô hiệu hóa khi chưa nhập mật khẩu và chưa tick checkbox xác nhận
    const deleteActionBtns = screen.getAllByRole('button', { name: /^Xóa$/i });
    const confirmBtn = deleteActionBtns[deleteActionBtns.length - 1];
    expect(confirmBtn).toBeDisabled();

    // Nhập mật khẩu
    const passwordInput = screen.getByPlaceholderText(/Nhập mật khẩu/i);
    fireEvent.change(passwordInput, { target: { value: 'Admin@123' } });

    // Tick vào checkbox
    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    // 4. Nút Xóa được kích hoạt
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    // 5. API DELETE được gọi với body chứa password
    expect(mockedApiClient.delete).toHaveBeenCalledWith(
      '/api/accounts/employees/99/',
      expect.objectContaining({
        body: JSON.stringify({ password: 'Admin@123' }),
      })
    );
  });

  it('displays localized row errors when excel import fails with error codes', async () => {
    mockedApiClient.post.mockRejectedValueOnce({
      status: 400,
      data: {
        success: false,
        message: 'employees.messages.importHasErrors',
        errors: [
          {
            row: 3,
            field: 'email',
            code: 'employees.messages.emailExists',
            value: 'trung@baolong.vn',
            message: "Email 'trung@baolong.vn' đã tồn tại trên hệ thống.",
          },
          {
            row: 4,
            field: 'don_vi',
            code: 'employees.messages.unitNotFound',
            value: 'Phòng Ảo',
            message: "Không tìm thấy Đơn vị có tên 'Phòng Ảo' trong hệ thống.",
          },
        ],
      },
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const importBtn = screen.getByRole('button', { name: /Nhập từ Excel/i });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(screen.getByText('Nhập Danh Sách CBNV Từ Excel')).toBeInTheDocument();
    });

    const file = new File(['dummy content'], 'danh_sach.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    const submitBtn = screen.getByRole('button', { name: /Tiến hành nạp dữ liệu/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText('Dữ liệu tệp Excel chứa lỗi. Vui lòng kiểm tra lại theo danh sách bên dưới.')).toBeInTheDocument();
      expect(screen.getByText(/Địa chỉ email.*đã tồn tại/i)).toBeInTheDocument();
      expect(screen.getByText(/Không tìm thấy Đơn vị có tên 'Phòng Ảo' trong hệ thống/i)).toBeInTheDocument();
    });
  });

  it('clears file and error cache when clicking remove file or close button (x)', async () => {
    mockedApiClient.post.mockRejectedValue({
      status: 400,
      data: {
        success: false,
        message: 'employees.messages.importHasErrors',
        errors: [
          {
            row: 4,
            field: 'email',
            code: 'employees.messages.emailExists',
            value: 'dup@baolong.vn',
            message: "Email 'dup@baolong.vn' đã tồn tại trong hệ thống.",
          },
        ],
      },
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    // 1. Mở modal nhập Excel
    const importBtn = screen.getByRole('button', { name: /Nhập từ Excel/i });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(screen.getByText('Nhập Danh Sách CBNV Từ Excel')).toBeInTheDocument();
    });

    // 2. Chọn file lỗi và nhấn nạp
    const file = new File(['error content'], 'mau_danh_sach_cbnv (1).xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(screen.getByText('mau_danh_sach_cbnv (1).xlsx')).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /Tiến hành nạp dữ liệu/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText('Dữ liệu tệp Excel chứa lỗi. Vui lòng kiểm tra lại theo danh sách bên dưới.')).toBeInTheDocument();
      expect(screen.getByText(/Địa chỉ email.*đã tồn tại/i)).toBeInTheDocument();
    });

    // 3. Bấm nút "Xóa tệp đã chọn" (nút x tại preview file) -> xóa cache dữ liệu cũ ngay trên màn hình
    const removeFileBtn = screen.getByTitle('Xóa tệp đã chọn');
    fireEvent.click(removeFileBtn);

    expect(screen.queryByText('mau_danh_sach_cbnv (1).xlsx')).not.toBeInTheDocument();
    expect(screen.queryByText('Dữ liệu tệp Excel chứa lỗi. Vui lòng kiểm tra lại theo danh sách bên dưới.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Địa chỉ email.*đã tồn tại/i)).not.toBeInTheDocument();

    // 4. Chọn lại file và nạp lại để có lỗi
    const newFileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(newFileInput, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: /Tiến hành nạp dữ liệu/i }));

    await waitFor(() => {
      expect(screen.getByText(/Địa chỉ email.*đã tồn tại/i)).toBeInTheDocument();
    });

    // 5. Bấm nút "x" ở góc trên bên phải modal để đóng
    const closeHeaderBtn = screen.getByTitle('Đóng');
    fireEvent.click(closeHeaderBtn);

    // Modal đã đóng
    await waitFor(() => {
      expect(screen.queryByText('Nhập Danh Sách CBNV Từ Excel')).not.toBeInTheDocument();
    });

    // 6. Mở lại modal -> toàn bộ dữ liệu lỗi và file cũ đã bị xóa sạch (cache clear)
    fireEvent.click(screen.getByRole('button', { name: /Nhập từ Excel/i }));

    await waitFor(() => {
      expect(screen.getByText('Nhập Danh Sách CBNV Từ Excel')).toBeInTheDocument();
    });

    expect(screen.queryByText('mau_danh_sach_cbnv (1).xlsx')).not.toBeInTheDocument();
    expect(screen.queryByText('Dữ liệu tệp Excel chứa lỗi. Vui lòng kiểm tra lại theo danh sách bên dưới.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Địa chỉ email.*đã tồn tại/i)).not.toBeInTheDocument();
    expect(screen.getByText('Kéo thả tệp .xlsx vào đây hoặc bấm để chọn tệp')).toBeInTheDocument();
  });

  it('shows upload progress while the server accepts the file', async () => {
    let resolveUpload: ((value: { job_id: string }) => void) | undefined;
    mockedApiClient.post.mockReturnValue(new Promise((resolve) => {
      resolveUpload = resolve;
    }));
    mockedApiClient.get.mockResolvedValue({
      job_id: 'pending-upload-job',
      status: 'done',
      phase: 'complete',
      processed: 0,
      total: 0,
      created_count: 0,
      errors: [],
      message: 'employees.import.importSuccess',
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );
    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click(screen.getByRole('button', { name: /Nhập từ Excel/i }));
    await screen.findByText('Nhập Danh Sách CBNV Từ Excel');

    const file = new File(['xlsx'], 'danh_sach.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByRole('button', { name: /Tiến hành nạp dữ liệu/i }));

    expect(await screen.findByText('Đang tải tệp lên máy chủ...')).toBeInTheDocument();
    resolveUpload?.({ job_id: 'pending-upload-job' });
    await waitFor(() => {
      expect(screen.queryByText('Nhập Danh Sách CBNV Từ Excel')).not.toBeInTheDocument();
    });
  });

  it('supports selecting and importing valid .xlsx Excel files', async () => {
    mockedApiClient.post.mockResolvedValue({
      job_id: 'test-import-job',
    });
    mockedApiClient.get
      .mockResolvedValueOnce({
        job_id: 'test-import-job',
        status: 'processing',
        phase: 'validation',
        processed: 10,
        total: 20,
        created_count: 0,
        errors: [],
        message: 'employees.import.jobValidating',
      })
      .mockResolvedValueOnce({
      job_id: 'test-import-job',
      status: 'done',
      phase: 'complete',
      processed: 2,
      total: 2,
      created_count: 2,
      errors: [],
      message: 'employees.import.importSuccess',
      });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nhập từ Excel/i }));

    await waitFor(() => {
      expect(screen.getByText('Nhập Danh Sách CBNV Từ Excel')).toBeInTheDocument();
    });

    const file = new File(['xls dummy content'], 'danh_sach.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(screen.getByText('danh_sach.xlsx')).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /Tiến hành nạp dữ liệu/i });
    fireEvent.click(submitBtn);

    expect(await screen.findByText('Đang kiểm tra dữ liệu trong tệp...')).toBeInTheDocument();
    expect(screen.getByText('Đã xử lý 10/20 dòng')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Nhập thành công cán bộ nhân viên từ Excel!')).toBeInTheDocument();
    });

    expect(mockedApiClient.post).toHaveBeenCalledWith(
      '/api/accounts/employees/import-async/',
      expect.any(FormData),
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mockedApiClient.get).toHaveBeenCalledWith(
      '/api/accounts/employees/import-jobs/test-import-job/',
    );
  });

  it('renders the main and one concurrent position with a badge for remaining positions', async () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    expect(screen.getByText('+2 kiêm nhiệm')).toBeInTheDocument();
    expect(screen.getByText('Chức vụ')).toBeInTheDocument();
    expect(screen.getByText('kiêm Phó phòng')).toBeInTheDocument();
    const positionBadge = screen.getByText('+1 chức vụ');
    expect(positionBadge.parentElement).toHaveClass('mt-1');
    expect(positionBadge.parentElement?.querySelector('i')).toHaveClass('fa-solid', 'fa-briefcase');
    expect(screen.queryByText('Chuyên viên tổng hợp')).not.toBeInTheDocument();
    expect(screen.queryByText('Trưởng ban')).not.toBeInTheDocument();
  });

  it('triggers export excel download on clicking Export Excel button', async () => {
    const mockBlob = new Blob(['test-excel-content'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    vi.mocked(apiClientModule.downloadBlob).mockReturnValue(undefined);

    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/accounts/employees/export/')) {
        return mockBlob;
      }
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return { is_superuser: false, permissions: ['view_list_cbnv', 'export_cbnv'] };
      }
      if (endpoint.includes('/accounts/employees/')) {
        return { count: 2, next: null, previous: null, results: mockEmployeeData };
      }
      return [];
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    });

    const exportBtn = screen.getByRole('button', { name: /Xuất Excel/i });
    expect(exportBtn).toBeInTheDocument();
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(apiClientModule.downloadBlob).toHaveBeenCalledWith(
        expect.stringContaining('/api/accounts/employees/export/'),
        'danh_sach_cbnv.xlsx'
      );
    });
  });

  it('allows admin to disable 2FA for an employee in edit modal', async () => {
    const employeesWith2fa = [
      { ...mockEmployeeData[0], is_2fa_enabled: true },
      { ...mockEmployeeData[1], is_2fa_enabled: false },
    ];
    mockedApiClient.mockImplementation(async (endpoint: string) => {
      if (endpoint.includes('/api/auth/me/permissions/')) {
        return { is_superuser: true, permissions: ['view_list_cbnv', 'change_full_cbnv'] };
      }
      if (endpoint.includes('/accounts/employees/')) {
        return { count: 2, next: null, previous: null, results: employeesWith2fa };
      }
      if (endpoint.includes('/organizations/donvis/')) {
        return { results: [] };
      }
      return [];
    });

    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>
    );

    await screen.findByText('Nguyễn Văn Bình');
    fireEvent.click((await screen.findAllByTitle('Chỉnh sửa'))[0]);
    await screen.findByText('Chỉnh Sửa Hồ Sơ Nhân Viên');

    expect(screen.getByText('Xác thực 2 bước (2FA)')).toBeInTheDocument();
    expect(screen.getByText('Đang bật')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tắt 2FA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận tắt 2FA' }));

    await waitFor(() => {
      expect(mockedApiClient.post).toHaveBeenCalledWith(
        '/api/accounts/employees/1/reset-2fa/',
        {},
      );
    });
    expect(await screen.findByText('Chưa bật')).toBeInTheDocument();
  });
});
