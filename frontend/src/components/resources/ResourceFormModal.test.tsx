import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ResourceFormModal } from './ResourceFormModal';
import { ResourceItem, ResourceCategory, ResourceType } from '@app-types/resource';
import { Unit } from '@app-types/organization';

const mockCategories: ResourceCategory[] = [
  { id: 1, stt_uu_tien: 1, ten_tai_lieu: 'Thư mục 1' },
];

const mockTypes: ResourceType[] = [
  { id: 1, dm_tai_lieu: 1, ten_loai: 'Loại 1', is_public: true },
];

describe('ResourceFormModal Component', () => {
  it('renders default Active badge and optional expiration date input in Add Mode', () => {
    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={mockCategories}
        types={mockTypes}
      />
    );

    // Không hiển thị 4 nút chọn trạng thái khi thêm mới
    expect(screen.queryByRole('button', { name: /^Còn hiệu lực$/i })).not.toBeInTheDocument();
    // Hiển thị badge Còn hiệu lực mặc định
    expect(screen.getByText(/Còn hiệu lực \(Mặc định khi tạo mới\)/i)).toBeInTheDocument();
    // Hiển thị nhãn Hẹn ngày tự động hết hiệu lực (Tùy chọn)
    expect(screen.getByText(/Hẹn ngày tự động hết hiệu lực \(Tùy chọn\)/i)).toBeInTheDocument();
    // Hiển thị gợi ý tự động hết hiệu lực
    expect(screen.getByText(/tự động chuyển sang Hết hiệu lực khi tới ngày/i)).toBeInTheDocument();
    // Ô chọn ngày hết hiệu lực có min attribute để không cho chọn ngày trước ngày tạo
    const expDateInput = document.getElementById('field-ngay_het_hieu_luc') as HTMLInputElement;
    expect(expDateInput).toBeInTheDocument();
    expect(expDateInput.min).toBeTruthy();
  });

  it('renders status selector buttons in Edit Mode', () => {
    const editItem: ResourceItem = {
      id: 5,
      dm_tai_lieu: 1,
      loai_tai_lieu: [1],
      tieu_de: 'Tài liệu đang sửa',
      ngay_dang: '2026-01-01',
      hieu_luc: 'CON_HIEU_LUC',
      file_dinh_kem: '/media/test.pdf',
      hien_thi: 'TAT_CA',
    };

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        initialData={editItem}
        categories={mockCategories}
        types={mockTypes}
      />
    );

    // Ở chế độ chỉnh sửa, hiển thị 4 nút chọn trạng thái
    expect(screen.getByRole('button', { name: /^Còn hiệu lực$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Còn hiệu lực 1 phần$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hết hiệu lực$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hết hiệu lực và thay thế$/i })).toBeInTheDocument();
  });

  it('allows opening folder dropdown portal and selecting a category', () => {
    const multiCategories: ResourceCategory[] = [
      { id: 1, stt_uu_tien: 1, ten_tai_lieu: 'Thư mục 1' },
      { id: 2, stt_uu_tien: 2, ten_tai_lieu: 'Thư mục 2' },
    ];
    const multiTypes: ResourceType[] = [
      { id: 1, dm_tai_lieu: 1, ten_loai: 'Loại 1', is_public: true },
      { id: 2, dm_tai_lieu: 2, ten_loai: 'Loại 2', is_public: true },
    ];

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={multiCategories}
        types={multiTypes}
      />
    );

    // Mở dropdown chọn thư mục
    const folderDropdownBtn = screen.getByRole('button', { name: /^Thư mục \*/i });
    fireEvent.click(folderDropdownBtn);

    // Tìm kiếm trong dropdown portal
    const searchInput = screen.getByPlaceholderText('Tìm kiếm thư mục...');
    expect(searchInput).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: 'Thư mục 2' } });

    // Chọn "Thư mục 2"
    const option2 = screen.getByRole('button', { name: /Thư mục 2/i });
    fireEvent.click(option2);

    // Dropdown đóng lại và hiển thị Thư mục 2
    expect(folderDropdownBtn).toHaveTextContent('Thư mục 2');
    // Danh sách loại tài liệu tương ứng cũng chuyển sang Loại 2
    expect(screen.getByText('Loại 2')).toBeInTheDocument();
  });

  it('automatically sets expiration date to today when user selects Expired status in Edit Mode', () => {
    const editItem: ResourceItem = {
      id: 5,
      dm_tai_lieu: 1,
      loai_tai_lieu: [1],
      tieu_de: 'Tài liệu đang sửa',
      ngay_dang: '2026-01-01',
      hieu_luc: 'CON_HIEU_LUC',
      ngay_het_hieu_luc: null,
      file_dinh_kem: '/media/test.pdf',
      hien_thi: 'TAT_CA',
    };

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        initialData={editItem}
        categories={mockCategories}
        types={mockTypes}
      />
    );

    const expDateInput = document.getElementById('field-ngay_het_hieu_luc') as HTMLInputElement;
    expect(expDateInput.value).toBe('');

    // Bấm nút Hết hiệu lực
    const expiredBtn = screen.getByRole('button', { name: /^Hết hiệu lực$/i });
    fireEvent.click(expiredBtn);

    // Ô ngày hết hiệu lực được tự động điền ngày hôm nay
    expect(expDateInput.value).toBeTruthy();
  });

  it('shows multi-department picker when Internal Scope is selected, pre-checks editing units, searches, toggles all, and validates selection', async () => {
    const mockUnits: Unit[] = [
      {
        id: 10,
        khoi: 1,
        khoi_ten: 'Khối Kiểm soát',
        ten: 'Ban Kiểm toán nội bộ',
        stt_uu_tien: 1,
        dia_chi: null,
        dien_thoai: null,
        email: null,
        is_public: true,
        ghi_chu: null,
      },
      {
        id: 20,
        khoi: 2,
        khoi_ten: 'Khối Hỗ trợ',
        ten: 'Phòng Nhân sự',
        stt_uu_tien: 2,
        dia_chi: null,
        dien_thoai: null,
        email: null,
        is_public: true,
        ghi_chu: null,
      },
      {
        id: 30,
        khoi: 2,
        khoi_ten: 'Khối Hỗ trợ',
        ten: 'Ban Công nghệ thông tin',
        stt_uu_tien: 3,
        dia_chi: null,
        dien_thoai: null,
        email: null,
        is_public: true,
        ghi_chu: null,
      },
    ];
    const onSubmit = vi.fn();

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={onSubmit}
        categories={mockCategories}
        types={mockTypes}
        units={mockUnits}
        initialData={{
          id: 99,
          dm_tai_lieu: 1,
          loai_tai_lieu: [1],
          tieu_de: 'Tài liệu nội bộ',
          ngay_dang: '2026-01-01',
          noi_ban_hanh: 'Ban Kiểm toán nội bộ',
          don_vi_id: 10,
          don_vi_hien_thi: [10, 20],
          don_vi_hien_thi_names: ['Ban Kiểm toán nội bộ', 'Phòng Nhân sự'],
          hieu_luc: 'CON_HIEU_LUC',
          file_dinh_kem: '/media/test.pdf',
          hien_thi: 'NOI_BO_PHONG_BAN',
          can_edit: true,
        }}
      />
    );

    expect(screen.getByText('Chọn các phòng ban được hiển thị')).toBeInTheDocument();
    expect(screen.getByText('2 phòng ban')).toBeInTheDocument();

    const cbAudit = screen.getByRole('checkbox', { name: 'Ban Kiểm toán nội bộ' }) as HTMLInputElement;
    const cbHr = screen.getByRole('checkbox', { name: 'Phòng Nhân sự' }) as HTMLInputElement;
    const cbIt = screen.getByRole('checkbox', { name: 'Ban Công nghệ thông tin' }) as HTMLInputElement;
    expect(cbAudit.checked).toBe(true);
    expect(cbHr.checked).toBe(true);
    expect(cbIt.checked).toBe(false);

    // Lọc không dấu chỉ còn Ban Công nghệ thông tin rồi tick chọn thêm
    const deptSearchInput = screen.getByPlaceholderText('Tìm nhanh phòng ban...');
    fireEvent.change(deptSearchInput, { target: { value: 'cong nghe' } });
    expect(screen.queryByRole('checkbox', { name: 'Phòng Nhân sự' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ban Công nghệ thông tin' }));
    expect(screen.getByText('3 phòng ban')).toBeInTheDocument();

    const deptScopeContainer = document.getElementById('field-don_vi_hien_thi') as HTMLElement;

    // Xóa tìm kiếm và kiểm tra nút Bỏ chọn tất cả -> báo lỗi khi Lưu nếu chưa chọn đơn vị nào
    fireEvent.click(within(deptScopeContainer).getByRole('button', { name: 'Xóa tìm kiếm' }));
    fireEvent.click(within(deptScopeContainer).getByRole('button', { name: 'Bỏ chọn tất cả' }));
    expect(screen.queryByText('3 phòng ban')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật thay đổi' }));
    expect(screen.getByText('Vui lòng chọn ít nhất một phòng ban được hiển thị')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    // Chọn tất cả rồi Lưu -> FormData và payload gửi đầy đủ cả 3 phòng ban
    fireEvent.click(within(deptScopeContainer).getByRole('button', { name: 'Chọn tất cả' }));
    expect(screen.getByText('3 phòng ban')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật thay đổi' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const submitArg = onSubmit.mock.calls[0][0];
    expect(submitArg.payload.hien_thi).toBe('NOI_BO_PHONG_BAN');
    expect(submitArg.payload.don_vi_hien_thi).toEqual([10, 20, 30]);
    expect(submitArg.formData.getAll('don_vi_hien_thi')).toEqual(['10', '20', '30']);
  });

  it('auto-selects issuing unit when toggling Internal Scope in Add Mode and clears when switching back to All Departments', () => {
    const mockUnits: Unit[] = [
      {
        id: 10,
        khoi: 1,
        ten: 'Ban Kiểm toán nội bộ',
        stt_uu_tien: 1,
        dia_chi: null,
        dien_thoai: null,
        email: null,
        is_public: true,
        ghi_chu: null,
      },
      {
        id: 20,
        khoi: 1,
        ten: 'Phòng Nhân sự',
        stt_uu_tien: 2,
        dia_chi: null,
        dien_thoai: null,
        email: null,
        is_public: true,
        ghi_chu: null,
      },
    ];

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={mockCategories}
        types={mockTypes}
        units={mockUnits}
      />
    );

    // Chọn Nơi ban hành là Ban Kiểm toán nội bộ
    const authorityBtn = screen.getByRole('button', { name: /Chọn hoặc tìm kiếm phòng ban ban hành/i });
    fireEvent.click(authorityBtn);
    fireEvent.click(screen.getByRole('option', { name: /Ban Kiểm toán nội bộ/i }));

    // Chuyển sang Nội bộ phòng ban -> tự tick sẵn Ban Kiểm toán nội bộ
    fireEvent.click(screen.getByRole('radio', { name: 'Nội bộ phòng ban' }));
    const cbAudit = screen.getByRole('checkbox', { name: 'Ban Kiểm toán nội bộ' }) as HTMLInputElement;
    expect(cbAudit.checked).toBe(true);
    expect(screen.getByText('1 phòng ban')).toBeInTheDocument();

    // Chuyển lại Tất cả phòng ban -> ẩn danh sách và làm sạch lựa chọn
    fireEvent.click(screen.getByRole('radio', { name: 'Tất cả phòng ban' }));
    expect(screen.queryByText('Chọn các phòng ban được hiển thị')).not.toBeInTheDocument();
  });

  it('formats posted date (ngay_dang) as dd/mm/yyyy in read-only input', () => {
    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={mockCategories}
        types={mockTypes}
        initialData={{
          id: 100,
          dm_tai_lieu: 1,
          loai_tai_lieu: [1],
          tieu_de: 'Tài liệu test ngày',
          ngay_dang: '2026-10-24',
          hieu_luc: 'CON_HIEU_LUC',
          file_dinh_kem: '/media/test.pdf',
          hien_thi: 'TAT_CA',
        }}
      />
    );

    const postedDateInput = document.getElementById('field-ngay_dang') as HTMLInputElement;
    expect(postedDateInput).toBeInTheDocument();
    expect(postedDateInput.value).toBe('24/10/2026');
  });

  it('preserves and displays custom noi_ban_hanh correctly even when don_vi_id belongs to another department', () => {
    const mockUnits: Unit[] = [
      { id: 24, khoi: 1, stt_uu_tien: 1, ten: 'Ban công nghệ thông tin', dia_chi: null, dien_thoai: null, email: null, is_public: true, ghi_chu: null, khoi_ten: 'Khối Hỗ trợ' },
      { id: 25, khoi: 1, stt_uu_tien: 2, ten: 'Ban Kế toán', dia_chi: null, dien_thoai: null, email: null, is_public: true, ghi_chu: null, khoi_ten: 'Khối Kế toán' },
    ];

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={mockCategories}
        types={mockTypes}
        units={mockUnits}
        initialData={{
          id: 4,
          dm_tai_lieu: 1,
          loai_tai_lieu: [1],
          ky_hieu: '04/HSDT-TM-2026',
          tieu_de: 'Hồ sơ đề xuất báo giá',
          ngay_dang: '2026-10-24',
          noi_ban_hanh: 'Khối Phát triển Kinh doanh',
          don_vi_id: 24,
          hieu_luc: 'HET_HIEU_LUC',
          file_dinh_kem: '/media/test.pdf',
          hien_thi: 'TAT_CA',
        }}
      />
    );

    // Kiểm tra dropdown Nơi ban hành hiển thị đúng "Khối Phát triển Kinh doanh" chứ không bị đổi thành "Ban công nghệ thông tin"
    expect(screen.getByText('Khối Phát triển Kinh doanh')).toBeInTheDocument();
  });

  it('does not include the placeholder as a selectable option in authority options list', () => {
    const mockUnits: Unit[] = [
      { id: 1, khoi: 1, stt_uu_tien: 1, ten: 'Ban Tổng Giám đốc', dia_chi: null, dien_thoai: null, email: null, is_public: true, ghi_chu: null, khoi_ten: 'Ban Tổng Giám đốc' },
    ];

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={mockCategories}
        types={mockTypes}
        units={mockUnits}
      />
    );

    // Mở menu dropdown Nơi ban hành
    const authorityBtn = screen.getByRole('button', { name: /Chọn hoặc tìm kiếm phòng ban ban hành/i });
    fireEvent.click(authorityBtn);

    // Dòng placeholder không được hiển thị như một mục chọn bên trong listbox
    const listbox = screen.getByRole('listbox');
    expect(listbox).toBeInTheDocument();
    expect(listbox.textContent).not.toContain('-- Chọn hoặc tìm kiếm phòng');
  });

  it('renders document type selector with internal-style multi-select search, count badge, select-all toggle, and resets search when switching folder', () => {
    const multiCategories: ResourceCategory[] = [
      { id: 1, stt_uu_tien: 1, ten_tai_lieu: 'Thư mục 1' },
      { id: 2, stt_uu_tien: 2, ten_tai_lieu: 'Thư mục 2' },
    ];
    const multiTypes: ResourceType[] = [
      { id: 1, dm_tai_lieu: 1, ten_loai: 'Biểu mẫu thanh toán', is_public: true },
      { id: 2, dm_tai_lieu: 1, ten_loai: 'Quy trình nội bộ', is_public: true },
      { id: 3, dm_tai_lieu: 2, ten_loai: 'Hướng dẫn nghiệp vụ', is_public: true },
    ];

    render(
      <ResourceFormModal
        isOpen={true}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        categories={multiCategories}
        types={multiTypes}
      />
    );

    const typeField = document.getElementById('field-loai_tai_lieu') as HTMLElement;
    expect(within(typeField).getByText('Loại tài liệu')).toBeInTheDocument();
    expect(within(typeField).getByText('(chọn một hoặc nhiều loại)')).toBeInTheDocument();

    // Lọc không dấu chỉ còn "Quy trình nội bộ"
    const typeSearch = within(typeField).getByPlaceholderText('Tìm tên loại tài liệu...');
    fireEvent.change(typeSearch, { target: { value: 'quy trinh' } });
    expect(within(typeField).queryByRole('checkbox', { name: 'Biểu mẫu thanh toán' })).not.toBeInTheDocument();
    fireEvent.click(within(typeField).getByRole('checkbox', { name: 'Quy trình nội bộ' }));
    expect(within(typeField).getByText('1 loại')).toBeInTheDocument();

    // Tìm chuỗi không khớp -> hiện thông báo trống
    fireEvent.change(typeSearch, { target: { value: 'khong ton tai' } });
    expect(within(typeField).getByText('Không tìm thấy loại tài liệu nào phù hợp')).toBeInTheDocument();

    // Xóa tìm kiếm và thử Chọn tất cả / Bỏ chọn tất cả
    fireEvent.click(within(typeField).getByRole('button', { name: 'Xóa tìm kiếm' }));
    fireEvent.click(within(typeField).getByRole('button', { name: 'Chọn tất cả' }));
    expect(within(typeField).getByText('2 loại')).toBeInTheDocument();

    fireEvent.click(within(typeField).getByRole('button', { name: 'Bỏ chọn tất cả' }));
    expect(within(typeField).queryByText('2 loại')).not.toBeInTheDocument();

    // Đổi thư mục -> từ khóa tìm kiếm loại tài liệu được làm sạch
    fireEvent.change(within(typeField).getByPlaceholderText('Tìm tên loại tài liệu...'), {
      target: { value: 'quy trinh' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Thư mục \*/i }));
    fireEvent.click(screen.getByRole('button', { name: /Thư mục 2/i }));
    expect(within(typeField).getByPlaceholderText('Tìm tên loại tài liệu...')).toHaveValue('');
    expect(within(typeField).getByRole('checkbox', { name: 'Hướng dẫn nghiệp vụ' })).toBeInTheDocument();
  });
});
