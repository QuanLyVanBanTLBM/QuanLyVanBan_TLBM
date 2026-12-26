/* eslint-disable react-refresh/only-export-components -- file này export kèm các helper tiện ích parse và format chuỗi thay thế dùng chung cho modal và test */
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import apiClient, { ApiError } from '@lib/apiClient';
import { authService } from '@lib/authService';
import { DocumentDetail, DocumentItem, DocumentRecipientGroup, DocumentStatus, PaginatedResponse } from '@app-types/document';
import { Button, Select, SelectOption } from '@components/common';
import AlertModal from '@components/common/AlertModal';
import { useTranslation } from '@i18n/translate';
import { usePermissions } from '@lib/permissions';
import { previewAttachmentInNewTab, AttachmentPreviewTarget } from '@lib/filePreview';

export type InitialDocType =
  | DocumentItem
  | DocumentDetail
  | (Omit<Partial<DocumentDetail>, 'hieu_luc'> & { hieu_luc?: string; [key: string]: unknown });

interface UserOption {
  id: number;
  ho_ten?: string;
  full_name?: string;
  username: string;
  don_vi_id?: number;
  don_vi_ten?: string;
  department?: string;
  chuc_vu_id?: number;
  chuc_vu_ten?: string;
  group_ids?: number[];
  group_names?: string[];
}

type RecipientSourceMode = 'unit' | 'group' | 'both';

interface ExistingAttachment {
  id: number;
  file: string;
  file_name: string;
  file_size?: number;
}

interface SuggestedDoc {
  id: number;
  so_hieu: string;
  so_thu_tu?: number;
  so_den?: number;
  trich_yeu: string;
  noi_ban_hanh?: string;
  nguoi_ky?: string;
  loai_display?: string;
  nam?: number;
  ngay_ban_hanh?: string;
  ngay_den?: string;
  hieu_luc?: string;
  link_thay_the?: string;
}

interface FormState {
  loai: 'DEN' | 'DI' | 'MAT';
  nam: number;
  so_hieu: string;
  so_thu_tu?: number | null;
  ngay_den: string;
  ngay_van_ban: string;
  noi_ban_hanh: string;
  trich_yeu: string;
  danh_muc_ho_so: string;
  ten_loai_van_ban: string;
  nguoi_ky: string;
  chuc_vu: string;
  hieu_luc: 'CON_HIEU_LUC' | 'CON_HIEU_LUC_1_PHAN' | 'HET_HIEU_LUC' | 'HET_VA_THAY_THE';
  ngay_het_hieu_luc: string;
  link_thay_the: string;
  ghi_chu: string;
  pham_vi: 'NOI_BO' | 'HAN_CHE';
  hien_thi: boolean;
  gui_mail_toan_he_thong: boolean;
  quan_trong: boolean;
  nguoi_nhan: (number | string)[];
  nhom_quyen: number[];
}

interface DocumentFormInput extends Omit<Partial<DocumentDetail>, 'nhom_quyen'> {
  soHieu?: string;
  soDen?: number;
  ngayDen?: string;
  ngayVanBan?: string;
  ngay_thang_van_ban?: string;
  coQuanBanHanh?: string;
  co_quan_ban_hanh?: string;
  trichYeu?: string;
  danh_muc_ho_so?: string;
  danhMucHoSo?: string;
  ten_loai_van_ban?: string;
  loaiVanBan?: string;
  nguoiKy?: string;
  chucVu?: string;
  hieuLuc?: DocumentStatus;
  ngayHetHieuLuc?: string;
  linkThayThe?: string;
  ghiChu?: string;
  guiMailToanHeThong?: boolean;
  quan_trong?: boolean;
  pham_vi?: 'NOI_BO' | 'HAN_CHE';
  nguoi_nhan?: (number | string | { id: number })[];
  nhom_quyen?: (number | string | { id: number })[];
  don_vi_nhan?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initial?: InitialDocType | DocumentFormInput | null;
  onSaved?: (doc: Record<string, unknown> | DocumentFormInput) => void;
  defaultLoai?: 'DEN' | 'DI' | 'MAT';
}

const DEFAULT_UNITS = [
  'Ban Giám hiệu',
  'Phòng Hành chính - Tổng hợp',
  'Phòng Đào tạo',
  'Phòng Công tác Sinh viên',
  'Phòng Kế hoạch - Tài chính',
  'Khoa Công nghệ Thông tin',
  'Khoa Điện - Điện tử',
  'Khoa Kinh tế',
];

const DEFAULT_DOC_TYPES = [
  'Công văn',
  'Quyết định',
  'Thông báo',
  'Kế hoạch',
  'Hướng dẫn',
  'Báo cáo',
  'Tờ trình',
  'Chỉ thị',
  'Nghị quyết',
];

const DEFAULT_INTERNAL_FOLDERS: Record<string, string[]> = {
  'Hồ sơ Hành chính - Quản trị': ['Công văn', 'Thông báo', 'Tờ trình', 'Kế hoạch', 'Báo cáo'],
  'Hồ sơ Tổ chức - Cán bộ': ['Quyết định', 'Thông báo', 'Hướng dẫn', 'Tờ trình'],
  'Hồ sơ Kế hoạch - Tài chính': ['Kế hoạch', 'Quyết định', 'Báo cáo', 'Tờ trình'],
  'Hồ sơ Chuyên môn - Nghiệp vụ': ['Hướng dẫn', 'Công văn', 'Kế hoạch', 'Quyết định'],
  'Hồ sơ Thanh tra - Pháp chế': ['Quyết định', 'Chỉ thị', 'Nghị quyết', 'Báo cáo'],
  'Hồ sơ Kế hoạch - Dự án': ['Kế hoạch', 'Báo cáo', 'Quyết định', 'Tờ trình'],
  'Hồ sơ Lưu trữ cơ quan': ['Công văn', 'Quyết định', 'Thông báo', 'Báo cáo'],
};

const MOCK_STAFF_BY_UNIT: Record<string, UserOption[]> = {
  'Ban công nghệ thông tin': [
    { id: 1, ho_ten: 'Quản trị hệ thống', username: 'admin', don_vi_ten: 'Ban công nghệ thông tin' },
    { id: 2, ho_ten: 'Trưởng Phòng CNTT', username: 'truongphong_cntt', don_vi_ten: 'Ban công nghệ thông tin' },
    { id: 3, ho_ten: 'Chuyên Viên CNTT', username: 'chuyenvien_cntt', don_vi_ten: 'Ban công nghệ thông tin' },
    { id: 4, ho_ten: 'Văn Thư Lưu Trữ', username: 'vanthu_cntt', don_vi_ten: 'Ban công nghệ thông tin' },
  ],
  'Hội đồng quản trị': [
    { id: 5, ho_ten: 'Cán bộ Văn thư', username: 'canbo', don_vi_ten: 'Hội đồng quản trị' },
  ],
  'Ban Giám hiệu': [
    { id: 1, ho_ten: 'Quản trị viên (Admin)', username: 'admin', don_vi_ten: 'Ban Giám hiệu' },
  ],
  'Phòng Hành chính - Tổng hợp': [
    { id: 2, ho_ten: 'Trần Cán Bộ', username: 'canbo', don_vi_ten: 'Phòng Hành chính - Tổng hợp' },
  ],
  'Phòng Đào tạo': [
    { id: 3, ho_ten: 'Lê Cán Bộ 2', username: 'canbo2', don_vi_ten: 'Phòng Đào tạo' },
  ],
};

export interface ParsedReplacement {
  raw: string;
  baseSoHieu: string;
  stt?: number;
  extraInfo?: string;
}

export const parseReplacementString = (str: string): ParsedReplacement => {
  const raw = (str || '').trim();
  if (!raw) return { raw: '', baseSoHieu: '' };
  const match = raw.match(/^(.+?)\s*(?:\[|\()([^\])]+)(?:\]|\))$/);
  if (match) {
    const baseSoHieu = match[1].trim();
    const bracketContent = match[2].trim();
    const sttMatch = bracketContent.match(/#(\d+)/) || bracketContent.match(/(?:Số đến|Số đi|STT)\s*[:#]?\s*(\d+)/i);
    const stt = sttMatch ? parseInt(sttMatch[1], 10) : undefined;
    let extra = bracketContent;
    if (sttMatch) {
      extra = extra.replace(/(?:Số đến|Số đi|STT)\s*[:#]?\s*\d+/gi, '');
      extra = extra.replace(/#\d+/g, '');
      extra = extra.replace(/Nơi ban hành\s*:\s*/gi, '');
      extra = extra.replace(/Người ký\s*:\s*/gi, '');
      extra = extra.replace(/^[\s-:;,]+|[\s-:;,]+$/g, '').trim();
    }
    return { raw, baseSoHieu, stt, extraInfo: extra };
  }
  return { raw, baseSoHieu: raw };
};

export const matchDocWithReplacement = (doc: SuggestedDoc, sh: string): boolean => {
  const parsed = parseReplacementString(sh);
  if (!doc.so_hieu) return false;
  const docSoHieu = doc.so_hieu.trim().toLowerCase();
  const baseSoHieu = parsed.baseSoHieu.trim().toLowerCase();
  if (docSoHieu !== baseSoHieu) return false;

  if (parsed.stt !== undefined && doc.so_thu_tu !== undefined) {
    return doc.so_thu_tu === parsed.stt;
  }
  if (parsed.extraInfo && doc.noi_ban_hanh) {
    return doc.noi_ban_hanh.toLowerCase().includes(parsed.extraInfo.toLowerCase());
  }
  return true;
};

export const formatDocReplacementString = (doc: SuggestedDoc, isDen: boolean): string => {
  const soHieu = (doc.so_hieu || '').trim();
  if (!doc.so_thu_tu) return soHieu;
  if (isDen) {
    return doc.noi_ban_hanh
      ? `${soHieu} [Nơi ban hành: ${doc.noi_ban_hanh.trim()} - Số đến #${doc.so_thu_tu}]`
      : `${soHieu} [Số đến #${doc.so_thu_tu}]`;
  } else {
    return doc.nguoi_ky
      ? `${soHieu} [Người ký: ${doc.nguoi_ky.trim()} - Số đi #${doc.so_thu_tu}]`
      : `${soHieu} [Số đi #${doc.so_thu_tu}]`;
  }
};

function toLocalDateString(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateTimePayload(dateStr: string, originalDateStr?: string | null): string {
  if (!dateStr) return '';
  if (dateStr.includes('T') || (dateStr.includes(':') && dateStr.length > 10)) return dateStr;

  if (originalDateStr) {
    const orig = new Date(originalDateStr);
    if (!isNaN(orig.getTime()) && (orig.getHours() !== 0 || orig.getMinutes() !== 0 || orig.getSeconds() !== 0)) {
      const h = String(orig.getHours()).padStart(2, '0');
      const m = String(orig.getMinutes()).padStart(2, '0');
      const s = String(orig.getSeconds()).padStart(2, '0');
      return `${dateStr}T${h}:${m}:${s}`;
    }
  }

  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${dateStr}T${hours}:${minutes}:${seconds}`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function getFileIcon(fileName: string) {
  if (/\.pdf$/i.test(fileName)) return 'fa-solid fa-file-pdf text-rose-500';
  if (/\.docx?$/i.test(fileName)) return 'fa-solid fa-file-word text-blue-500';
  if (/\.(png|jpe?g)$/i.test(fileName)) return 'fa-solid fa-file-image text-emerald-500';
  return 'fa-solid fa-file text-slate-400';
}

function parseUnitList(raw?: unknown): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[,;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function buildInitialForm(initDocInput?: InitialDocType | DocumentFormInput | null, defaultLoai: 'DEN' | 'DI' | 'MAT' = 'DEN'): FormState {
  const now = new Date();
  const defaultDate = toLocalDateString(now);
  const initDoc = initDocInput as (Partial<DocumentDetail> & Record<string, unknown>) | null | undefined;
  const targetLoai = ((initDoc?.loai as 'DEN' | 'DI' | 'MAT') || defaultLoai);
  const isMat = targetLoai === 'MAT';

  if (!initDoc) {
    return {
      loai: defaultLoai,
      nam: now.getFullYear(),
      so_hieu: '',
      so_thu_tu: undefined,
      ngay_den: defaultDate,
      ngay_van_ban: defaultDate,
      noi_ban_hanh: '',
      trich_yeu: '',
      danh_muc_ho_so: '',
      ten_loai_van_ban: '',
      nguoi_ky: '',
      chuc_vu: '',
      hieu_luc: 'CON_HIEU_LUC',
      ngay_het_hieu_luc: '',
      link_thay_the: '',
      ghi_chu: '',
      pham_vi: isMat ? 'HAN_CHE' : 'NOI_BO',
      hien_thi: true,
      gui_mail_toan_he_thong: false,
      quan_trong: false,
      nguoi_nhan: [],
      nhom_quyen: [],
    };
  }

  const recipients: (number | string)[] = [];
  if (Array.isArray(initDoc.nguoi_nhan)) {
    initDoc.nguoi_nhan.forEach((u: unknown) => recipients.push(typeof u === 'object' && u !== null && 'id' in u ? (u as { id: number | string }).id : (u as number | string)));
  } else if (Array.isArray(initDoc.nguoi_nhan_list)) {
    initDoc.nguoi_nhan_list.forEach((u: unknown) => { if (typeof u === 'object' && u !== null && 'id' in u) recipients.push((u as { id: number | string }).id); });
  }

  const recipientGroupIds: number[] = [];
  if (Array.isArray(initDoc.nhom_quyen)) {
    initDoc.nhom_quyen.forEach((g: unknown) => {
      const id = typeof g === 'object' && g !== null && 'id' in g ? Number((g as { id: number | string }).id) : Number(g);
      if (Number.isInteger(id) && id > 0 && !recipientGroupIds.includes(id)) recipientGroupIds.push(id);
    });
  } else if (Array.isArray(initDoc.nhom_quyen_list)) {
    initDoc.nhom_quyen_list.forEach((g: unknown) => {
      if (typeof g === 'object' && g !== null && 'id' in g) {
        const id = Number((g as { id: number | string }).id);
        if (Number.isInteger(id) && id > 0 && !recipientGroupIds.includes(id)) recipientGroupIds.push(id);
      }
    });
  }

  return {
    loai: targetLoai,
    nam: (initDoc.nam as number) ?? now.getFullYear(),
    so_hieu: (initDoc.so_hieu as string) ?? (initDoc.soHieu as string) ?? '',
    so_thu_tu: isMat ? undefined : ((initDoc.so_thu_tu as number) ?? (initDoc.soDen as number) ?? undefined),
    ngay_den: toLocalDateString((initDoc.ngay_den || initDoc.ngayDen || initDoc.ngay_ban_hanh || initDoc.ngayBanHanh) as string) || defaultDate,
    ngay_van_ban: toLocalDateString((initDoc.ngay_van_ban || initDoc.ngayVanBan || initDoc.ngay_thang_van_ban) as string) || defaultDate,
    noi_ban_hanh: (initDoc.noi_ban_hanh || initDoc.coQuanBanHanh || initDoc.co_quan_ban_hanh || '') as string,
    trich_yeu: (initDoc.trich_yeu || initDoc.trichYeu || '') as string,
    danh_muc_ho_so: (initDoc.danh_muc_ho_so || initDoc.danhMucHoSo || '') as string,
    ten_loai_van_ban: (initDoc.ten_loai_van_ban || initDoc.loaiVanBan || 'Công văn') as string,
    nguoi_ky: (initDoc.nguoi_ky || initDoc.nguoiKy || '') as string,
    chuc_vu: (initDoc.chuc_vu || initDoc.chucVu || '') as string,
    hieu_luc: ((initDoc.hieu_luc || initDoc.hieuLuc) === 'HET_VA_THAY_THE'
      ? 'HET_HIEU_LUC'
      : ((initDoc.hieu_luc || initDoc.hieuLuc) as FormState['hieu_luc'])) || 'CON_HIEU_LUC',
    ngay_het_hieu_luc: toLocalDateString((initDoc.ngay_het_hieu_luc || initDoc.ngayHetHieuLuc) as string),
    link_thay_the: (initDoc.link_thay_the || initDoc.linkThayThe || '') as string,
    ghi_chu: (initDoc.ghi_chu || initDoc.ghiChu || '') as string,
    pham_vi: isMat ? 'HAN_CHE' : (initDoc.pham_vi === 'HAN_CHE' ? 'HAN_CHE' : 'NOI_BO'),
    hien_thi: initDoc.hien_thi !== undefined ? Boolean(initDoc.hien_thi) : true,
    gui_mail_toan_he_thong: isMat ? false : Boolean(initDoc.gui_mail_toan_he_thong ?? initDoc.guiMailToanHeThong),
    quan_trong: Boolean(initDoc.quan_trong),
    nguoi_nhan: recipients,
    nhom_quyen: recipientGroupIds,
  };
}

export default function DocumentFormModal({ open, onClose, initial, onSaved, defaultLoai = 'DEN' }: Props) {
  const { t } = useTranslation();
  const { can, isSystemAdmin } = usePermissions();
  const currentSession = useMemo(() => authService.getSession(), []);
  const isAdmin = isSystemAdmin;
  const initDoc = initial as (Partial<DocumentDetail> & Record<string, unknown>) | null | undefined;
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<FormState>(() => buildInitialForm(initial, defaultLoai));

  // Phân quyền đổi hiệu lực (Nhóm 7 contract: change_hieu_luc_vanbanden / change_hieu_luc_vanbandi)
  const isDi = form.loai === 'DI';
  const isRestrictedRecipients = form.loai === 'MAT' || form.pham_vi === 'HAN_CHE';
  const hasHieuLucPerm = Boolean(
    !currentSession ||
    isAdmin ||
    can(isDi ? 'change_hieu_luc_vanbandi' : 'change_hieu_luc_vanbanden') ||
    Boolean(initDoc?.can_change_hieu_luc)
  );

  const isCreator = Boolean(
    currentSession?.username &&
    initDoc?.nguoi_tao_username &&
    currentSession.username === initDoc.nguoi_tao_username
  );

  // Quyền sửa thông tin chung văn bản (change_*) hoặc Admin
  const hasEditGeneralPerm = Boolean(
    !currentSession ||
    isAdmin ||
    can(isDi ? 'change_vanbandi' : 'change_vanbanden') ||
    Boolean(initDoc?.can_edit_full)
  );

  // canEditGeneral: Cho phép sửa các trường thông tin hành chính (Phần 1, 2, 4, người ký)
  // Nếu là tạo mới (!initDoc?.id) hoặc Admin hoặc có quyền change_*: được sửa.
  // Nếu là người tạo (isCreator): chỉ được sửa khi vai trò không bị giới hạn riêng là "chỉ đổi hiệu lực".
  const canEditGeneral = Boolean(
    !initDoc?.id ||
    !currentSession ||
    isAdmin ||
    hasEditGeneralPerm ||
    (isCreator && !can(isDi ? 'change_hieu_luc_vanbandi' : 'change_hieu_luc_vanbanden'))
  );

  // Cho phép chỉnh sửa trạng thái hiệu lực: CHỈ KHI Thêm mới (!initDoc?.id) HOẶC Admin HOẶC có quyền Đổi hiệu lực (hasHieuLucPerm)
  // Tuyệt đối không tự động kế thừa từ quyền sửa thông tin chung canEditGeneral.
  const canModifyHieuLuc = Boolean(!initDoc?.id || !currentSession || isAdmin || hasHieuLucPerm);

  // Chế độ "Chỉ đổi hiệu lực": khi sửa văn bản mà user KHÔNG có quyền sửa thông tin chung, nhưng CÓ quyền đổi hiệu lực
  const isOnlyHieuLuc = Boolean(initDoc?.id) && !canEditGeneral && hasHieuLucPerm;

  // Phân quyền gửi mail toàn hệ thống (Nhóm 7 contract: send_mail_all_vanbanden / send_mail_all_vanbandi)
  const canSendMailAll = Boolean(
    isAdmin ||
    can(isDi ? 'send_mail_all_vanbandi' : 'send_mail_all_vanbanden') ||
    Boolean(initDoc?.can_send_mail_all)
  );
  // Phân quyền thêm văn bản thường (contract: add_vanbanden / add_vanbandi)
  const canAddNoiBo = Boolean(isAdmin || can(isDi ? 'add_vanbandi' : 'add_vanbanden'));
  // Phân quyền thêm văn bản hạn chế (contract: add_han_che_vanbanden / add_han_che_vanbandi)
  const canAddHanChe = Boolean(isAdmin || can(isDi ? 'add_han_che_vanbandi' : 'add_han_che_vanbanden'));
  const [units, setUnits] = useState<string[]>(DEFAULT_UNITS);
  const [staff, setStaff] = useState<UserOption[]>([]);
  const [isStaffLoading, setIsStaffLoading] = useState(false);
  const [selectedRecipientUnits, setSelectedRecipientUnits] = useState<string[]>(() => {
    const raw = (initDoc?.don_vi_nhan as string) || '';
    if (!raw) return [];
    return raw.split(',').map((s) => s.trim()).filter(Boolean);
  });
  const [previewingName, setPreviewingName] = useState<string | null>(null);
  const [isScopeDropdownOpen, setIsScopeDropdownOpen] = useState(false);
  const scopeDropdownRef = useRef<HTMLDivElement | null>(null);
  const [existingAttachments, setExistingAttachments] = useState<ExistingAttachment[]>(() =>
    initDoc?.attachments && Array.isArray(initDoc.attachments) ? (initDoc.attachments as ExistingAttachment[]) : []
  );
  const [deletedAttachmentIds, setDeletedAttachmentIds] = useState<number[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [alertOpen, setAlertOpen] = useState(false);
  const [alertMsg, setAlertMsg] = useState('');

  // Danh mục hồ sơ & loại văn bản động nạp từ Nhóm 3 (app records)
  const [dynamicFolders, setDynamicFolders] = useState<string[]>([]);
  const [dynamicRecordDossiers, setDynamicRecordDossiers] = useState<Array<{ id: number | string; ten_ho_so: string; so_ky_hieu?: string }>>([]);
  const [dynamicFolderDocTypesMap, setDynamicFolderDocTypesMap] = useState<Record<string, string[]>>({});

  // Danh sách options cho Select Danh mục hồ sơ (Áp dụng giao diện Select tìm kiếm thông minh từ FilterBar)
  const formDossierOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [
      { value: '', label: t('documents_ui.formModal.dossierSelectPlaceholder') || '-- Chọn danh mục hồ sơ nội bộ --' },
    ];
    dynamicFolders.forEach((f) => {
      const matched = dynamicRecordDossiers.find((d) => d.ten_ho_so === f);
      const label = matched?.so_ky_hieu ? `[${matched.so_ky_hieu}] ${f}` : f;
      opts.push({ value: f, label });
    });
    if (form.danh_muc_ho_so && !dynamicFolders.includes(form.danh_muc_ho_so)) {
      opts.push({ value: form.danh_muc_ho_so, label: form.danh_muc_ho_so });
    }
    return opts;
  }, [dynamicFolders, dynamicRecordDossiers, form.danh_muc_ho_so, t]);

  // Danh sách options cho Select Loại văn bản (phụ thuộc danh mục hồ sơ)
  const formDocTypeOptions: SelectOption[] = useMemo(() => {
    const placeholder = !form.danh_muc_ho_so?.trim()
      ? (t('documents_ui.formModal.docTypePromptSelect') || '— Vui lòng chọn danh mục hồ sơ trước —')
      : (t('documents_ui.formModal.docTypeSelectPlaceholder') || '-- Chọn loại văn bản --');
    const opts: SelectOption[] = [
      { value: '', label: placeholder },
    ];
    if (form.danh_muc_ho_so?.trim()) {
      const dynamicTypes = dynamicFolderDocTypesMap[form.danh_muc_ho_so];
      const allowedTypes = (dynamicTypes && dynamicTypes.length > 0)
        ? dynamicTypes
        : (DEFAULT_INTERNAL_FOLDERS[form.danh_muc_ho_so] || DEFAULT_DOC_TYPES);
      allowedTypes.forEach((tOpt) => {
        opts.push({ value: tOpt, label: tOpt });
      });
      if (form.ten_loai_van_ban && !allowedTypes.includes(form.ten_loai_van_ban)) {
        opts.push({ value: form.ten_loai_van_ban, label: form.ten_loai_van_ban });
      }
    }
    return opts;
  }, [form.danh_muc_ho_so, form.ten_loai_van_ban, dynamicFolderDocTypesMap, t]);

  // Gợi ý và tìm kiếm văn bản thay thế (hỗ trợ chọn nhiều văn bản cùng hệ & cùng phạm vi)
  const [replacementSuggestions, setReplacementSuggestions] = useState<SuggestedDoc[]>([]);
  const [isSearchingReplacement, setIsSearchingReplacement] = useState(false);
  const [showReplacementDropdown, setShowReplacementDropdown] = useState(false);
  const [selectedReplacementDocs, setSelectedReplacementDocs] = useState<SuggestedDoc[]>([]);
  const [replacementSearchText, setReplacementSearchText] = useState('');
  const [isReplacingOther, setIsReplacingOther] = useState(() => {
    return Boolean(initDoc?.link_thay_the || initDoc?.linkThayThe);
  });
  const [autoUpdateReplaced, setAutoUpdateReplaced] = useState(true);
  const [isReplacementListModalOpen, setIsReplacementListModalOpen] = useState(false);
  const [replacementListPage, setReplacementListPage] = useState(1);
  const replacementDropdownRef = useRef<HTMLDivElement | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tìm kiếm và lọc nhanh phòng ban ban hành theo thời gian thực
  const [unitSearch, setUnitSearch] = useState('');
  const [isUnitDropdownOpen, setIsUnitDropdownOpen] = useState(false);
  const unitDropdownRef = useRef<HTMLDivElement | null>(null);
  const unitSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Tìm kiếm và chọn đơn vị nhận / chủ trì xử lý (Dropdown Custom chống lỗi văng tọa độ)
  const [recipientUnitSearch, setRecipientUnitSearch] = useState('');
  const [isRecipientUnitDropdownOpen, setIsRecipientUnitDropdownOpen] = useState(false);
  const recipientUnitDropdownRef = useRef<HTMLDivElement | null>(null);

  // Trạng thái hiệu lực (Custom Dropdown Popover đồng bộ UI)
  const [isHieuLucDropdownOpen, setIsHieuLucDropdownOpen] = useState(false);
  const hieuLucDropdownRef = useRef<HTMLDivElement | null>(null);

  // Bộ chọn Cán bộ nhận / xử lý (Custom Popover Dropdown)
  const [isStaffDropdownOpen, setIsStaffDropdownOpen] = useState(false);
  const [staffSearch, setStaffSearch] = useState('');
  const staffDropdownRef = useRef<HTMLDivElement | null>(null);

  // Bộ chọn Nhóm phân quyền để lọc cán bộ cho Văn bản Hạn chế (đồng bộ động từ auth_group)
  const [recipientGroups, setRecipientGroups] = useState<DocumentRecipientGroup[]>([]);
  const [isRecipientGroupsLoading, setIsRecipientGroupsLoading] = useState(false);
  const [isRecipientGroupDropdownOpen, setIsRecipientGroupDropdownOpen] = useState(false);
  const [recipientGroupSearch, setRecipientGroupSearch] = useState('');
  const [recipientSourceMode, setRecipientSourceMode] = useState<RecipientSourceMode>('unit');
  const [selectedFilterGroupIds, setSelectedFilterGroupIds] = useState<number[]>([]);
  const recipientGroupDropdownRef = useRef<HTMLDivElement | null>(null);

  const filePattern = /\.(pdf|docx?|png|jpe?g)$/i;
  const maxFiles = 10;

  const [previousProps, setPreviousProps] = useState({ open, initial });
  if (previousProps.open !== open || previousProps.initial !== initial) {
    setPreviousProps({ open, initial });
    if (open) {
      setForm(buildInitialForm(initial, defaultLoai));
      setFiles([]);
      setDeletedAttachmentIds([]);
      setIsDragging(false);
      setReplacementSuggestions([]);
      setShowReplacementDropdown(false);
      setSelectedReplacementDocs([]);
      setReplacementSearchText('');
      setAutoUpdateReplaced(true);
      setIsReplacementListModalOpen(false);
      setReplacementListPage(1);
      const hasReplacement = Boolean(initDoc?.link_thay_the || initDoc?.linkThayThe);
      setIsReplacingOther(hasReplacement);
      if (initDoc?.attachments && Array.isArray(initDoc.attachments)) {
        setExistingAttachments(initDoc.attachments as ExistingAttachment[]);
      } else {
        setExistingAttachments([]);
      }
      const initialUnits = parseUnitList(initDoc?.don_vi_nhan);
      setSelectedRecipientUnits(initialUnits);
      setSelectedFilterGroupIds([]);
      setRecipientSourceMode('unit');
      setIsScopeDropdownOpen(false);
      setPreviewingName(null);
      setStaff([]);
      setUnitSearch('');
      setIsUnitDropdownOpen(false);
      setRecipientUnitSearch('');
      setIsRecipientUnitDropdownOpen(false);
      setIsHieuLucDropdownOpen(false);
      setIsStaffDropdownOpen(false);
      setStaffSearch('');
      setIsRecipientGroupDropdownOpen(false);
      setRecipientGroupSearch('');
    }
  }

  async function fetchUnits() {
    try {
      // 1. Ưu tiên nạp trực tiếp toàn bộ danh mục phòng ban CSDL (organizations_donvi)
      const res = await apiClient.get<
        PaginatedResponse<{ id: number; ten?: string; name?: string; khoi_ten?: string }> |
        Array<{ id: number; ten?: string; name?: string; khoi_ten?: string } | string>
      >('/api/organizations/units/?all=true');
      const items = Array.isArray(res) ? res : res?.results || [];
      if (items.length > 0) {
        // Đếm số lần xuất hiện của từng tên phòng ban để phát hiện các đơn vị trùng tên
        const nameCounts = new Map<string, number>();
        items.forEach(item => {
          const rawName = typeof item === 'string' ? item.trim() : (item.ten || item.name)?.trim();
          if (rawName) {
            nameCounts.set(rawName, (nameCounts.get(rawName) || 0) + 1);
          }
        });

        // Định dạng tên: nếu trùng tên giữa các khối thì gắn thêm tên khối trực thuộc để phân biệt và hiển thị đủ 100% số lượng đơn vị
        const depts = items
          .map(item => {
            if (typeof item === 'string') return item.trim();
            const rawName = (item.ten || item.name)?.trim();
            if (!rawName) return null;
            if ((nameCounts.get(rawName) || 0) > 1 && item.khoi_ten?.trim()) {
              return `${rawName} (${item.khoi_ten.trim()})`;
            }
            return rawName;
          })
          .filter(Boolean) as string[];

        const uniqueDepts = Array.from(new Set(depts));
        if (uniqueDepts.length > 0) {
          setUnits(uniqueDepts);
          return;
        }
      }
    } catch {
      // Fallback nếu endpoint organizations chưa sẵn sàng
    }

    try {
      // 2. Fallback từ staffs
      const data = await apiClient.get<UserOption[] | PaginatedResponse<UserOption>>('/api/accounts/staffs/');
      const items = Array.isArray(data) ? data : data?.results || [];
      const depts = Array.from(new Set(items.map((u) => u.don_vi_ten || u.department).filter(Boolean))) as string[];
      if (depts.length > 0) {
        const merged = Array.from(new Set([...depts, ...DEFAULT_UNITS]));
        setUnits(merged);
        return;
      }
    } catch {
      // Fallback to default units
    }
    setUnits(DEFAULT_UNITS);
  }

  async function fetchStaffByUnits(unitList: string[]) {
    if (!unitList || unitList.length === 0) {
      return [];
    }
    const results = await Promise.all(
      unitList.map(async (unit) => {
        const cleanUnit = unit.replace(/\s*\([^)]*\)$/, '').trim();
        try {
          const data = await apiClient.get<UserOption[] | PaginatedResponse<UserOption>>(
            `/api/accounts/staffs/?department=${encodeURIComponent(cleanUnit)}`
          );
          const list: UserOption[] = Array.isArray(data) ? data : data?.results || [];
          if (list.length > 0) return list;
        } catch {
          // Use fallback
        }
        return MOCK_STAFF_BY_UNIT[cleanUnit] || MOCK_STAFF_BY_UNIT[unit] || [];
      })
    );
    return results.flat();
  }

  async function fetchStaffByGroups(groupIds: number[]) {
    if (!groupIds || groupIds.length === 0) {
      return [];
    }
    try {
      const data = await apiClient.get<UserOption[] | PaginatedResponse<UserOption>>(
        `/api/accounts/staffs/?group_ids=${encodeURIComponent(groupIds.join(','))}`
      );
      return Array.isArray(data) ? data : data?.results || [];
    } catch {
      return [];
    }
  }

  async function fetchStaffBySources(
    mode: RecipientSourceMode,
    unitList: string[],
    groupIdList: number[],
  ) {
    const useUnits = mode === 'unit' || mode === 'both';
    const useGroups = mode === 'group' || mode === 'both';
    const hasUnits = useUnits && unitList.length > 0;
    const hasGroups = useGroups && groupIdList.length > 0;

    if (!hasUnits && !hasGroups) {
      setStaff([]);
      setIsStaffLoading(false);
      return;
    }

    setIsStaffLoading(true);
    try {
      const [unitStaff, groupStaff] = await Promise.all([
        hasUnits ? fetchStaffByUnits(unitList) : Promise.resolve([] as UserOption[]),
        hasGroups ? fetchStaffByGroups(groupIdList) : Promise.resolve([] as UserOption[]),
      ]);
      const staffMap = new Map<number, UserOption>();
      [...unitStaff, ...groupStaff].forEach((u) => {
        if (!staffMap.has(u.id)) {
          staffMap.set(u.id, u);
        }
      });
      setStaff(Array.from(staffMap.values()));
    } catch {
      setStaff([]);
    } finally {
      setIsStaffLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    if (open) {
      const targetSoHieu = (initDoc?.link_thay_the || initDoc?.linkThayThe) as string | undefined;
      if (targetSoHieu) {
        const targetLoai = form.loai || defaultLoai || (initDoc as { loai?: string })?.loai || 'DEN';
        const targetPhamVi = form.loai === 'MAT' ? 'HAN_CHE' : (form.pham_vi || (initDoc as { pham_vi?: string })?.pham_vi || 'NOI_BO');
        const codes = targetSoHieu.split(',').map(s => s.trim()).filter(Boolean);
        if (codes.length > 0) {
          Promise.all(
            codes.map(code =>
              apiClient.get<PaginatedResponse<SuggestedDoc> | SuggestedDoc[]>(
                `/api/documents/?loai=${encodeURIComponent(targetLoai)}&pham_vi=${encodeURIComponent(targetPhamVi)}&q=${encodeURIComponent(code)}&page_size=5`
              ).then(res => {
                const items = Array.isArray(res) ? res : res?.results || [];
                return items.find(d => d.so_hieu && d.so_hieu.trim().toLowerCase() === code.toLowerCase()) || {
                  id: Math.random(),
                  so_hieu: code,
                  trich_yeu: 'Văn bản thay thế trong hệ thống',
                };
              }).catch(() => ({
                id: Math.random(),
                so_hieu: code,
                trich_yeu: 'Văn bản thay thế trong hệ thống',
              }))
            )
          ).then(docs => {
            if (cancelled) return;
            setSelectedReplacementDocs(docs);
          });
        }
      }

      const initialUnits = parseUnitList(initDoc?.don_vi_nhan);
      Promise.resolve().then(() => {
        if (cancelled) return;
        void fetchUnits();
        if (initialUnits.length > 0) {
          void fetchStaffBySources('unit', initialUnits, []);
        } else {
          // Bắt buộc chọn nguồn phân phối (đơn vị hoặc nhóm quyền) trước khi nạp cán bộ
          setStaff([]);
        }
      });

      // Tự động nạp danh mục hồ sơ và loại văn bản từ Nhóm 3 (app records)
      Promise.resolve().then(async () => {
        if (cancelled) return;
        try {
          const dossiersRes = await apiClient.get<unknown>('/api/records/dossiers/?page_size=100');
          const rawDossiers = Array.isArray(dossiersRes)
            ? dossiersRes
            : (dossiersRes as { results?: Array<{ ten_ho_so?: string }>; items?: Array<{ ten_ho_so?: string }> })?.results
            || (dossiersRes as { results?: Array<{ ten_ho_so?: string }>; items?: Array<{ ten_ho_so?: string }> })?.items
            || [];

          if (Array.isArray(rawDossiers) && rawDossiers.length > 0 && !cancelled) {
            const parsedDossiers: Array<{ id: number | string; ten_ho_so: string; so_ky_hieu?: string }> = [];
            const folderNames: string[] = [];
            rawDossiers.forEach((d) => {
              const rawD = d as { id?: number | string; ten_ho_so?: string; so_ky_hieu?: string };
              const name = rawD?.ten_ho_so?.trim();
              if (name) {
                folderNames.push(name);
                parsedDossiers.push({
                  id: rawD.id ?? '',
                  ten_ho_so: name,
                  so_ky_hieu: rawD.so_ky_hieu,
                });
              }
            });
            if (folderNames.length > 0) {
              const hscIdx = folderNames.findIndex((f) => f.toLowerCase() === 'hồ sơ chung');
              if (hscIdx > 0) {
                const [hsc] = folderNames.splice(hscIdx, 1);
                folderNames.unshift(hsc);
                const [hscD] = parsedDossiers.splice(hscIdx, 1);
                parsedDossiers.unshift(hscD);
              }
              setDynamicFolders(folderNames);
              setDynamicRecordDossiers(parsedDossiers);
            }
          }
        } catch {
          // Fallback an toàn
        }

        try {
          const docTypesRes = await apiClient.get<unknown>('/api/records/document-types/?page_size=100');
          const rawDocTypes = Array.isArray(docTypesRes)
            ? docTypesRes
            : (docTypesRes as { results?: Array<{ ten_ho_so?: string; ten_loai?: string }>; items?: Array<{ ten_ho_so?: string; ten_loai?: string }> })?.results
            || (docTypesRes as { results?: Array<{ ten_ho_so?: string; ten_loai?: string }>; items?: Array<{ ten_ho_so?: string; ten_loai?: string }> })?.items
            || [];

          if (Array.isArray(rawDocTypes) && rawDocTypes.length > 0 && !cancelled) {
            const mapping: Record<string, string[]> = {};
            rawDocTypes.forEach((dt) => {
              const folderName = dt?.ten_ho_so?.trim();
              const typeName = dt?.ten_loai?.trim();
              if (folderName && typeName) {
                if (!mapping[folderName]) {
                  mapping[folderName] = [];
                }
                if (!mapping[folderName].includes(typeName)) {
                  mapping[folderName].push(typeName);
                }
              }
            });
            setDynamicFolderDocTypesMap(mapping);
          }
        } catch {
          // Fallback an toàn
        }
      });

      // Tự động nạp chi tiết đầy đủ khi đang ở chế độ Chỉnh sửa văn bản (Edit mode)
      if (initial && initial.id) {
        const targetLoai = form.loai || defaultLoai || (initial as { loai?: string })?.loai || 'DEN';
        const req = apiClient.get<DocumentDetail>(`/api/documents/${initial.id}/?loai=${encodeURIComponent(targetLoai)}`);
        if (req && typeof req.then === 'function') {
          req.then((detail) => {
            if (cancelled || !detail) return;
            // 1. Cập nhật danh sách tệp đính kèm hiện có
            if (detail.attachments && Array.isArray(detail.attachments)) {
              setExistingAttachments(
                detail.attachments.map((a: unknown) => {
                  const item = a as Record<string, unknown>;
                  return {
                    id: Number(item.id),
                    file: String(item.file || item.path || ''),
                    file_name: String(item.name || item.file_name || 'Tệp đính kèm'),
                    file_size: item.file_size ? Number(item.file_size) : undefined,
                  };
                })
              );
            }
            // 2. Tự động xác định danh sách các đơn vị nhận / nhóm quyền và nạp đúng cán bộ đã phân công
            const explicitUnits = parseUnitList(detail.don_vi_nhan);
            const recipientList = (detail.nguoi_nhan_list || []) as Array<{
              id: number;
              username?: string;
              full_name?: string;
              ho_ten?: string;
              department?: string;
              don_vi_ten?: string;
            }>;

            if (explicitUnits.length > 0) {
              setSelectedRecipientUnits(explicitUnits);
              setRecipientSourceMode('unit');
              void fetchStaffBySources('unit', explicitUnits, []);
            } else if (recipientList.length > 0) {
              // Trường hợp văn bản hạn chế tạo theo Nhóm phân quyền (không gắn đơn vị) -> vẫn nạp sẵn cán bộ đã chọn
              setSelectedRecipientUnits([]);
              setRecipientSourceMode('group');
              setStaff(
                recipientList.map((r) => ({
                  id: r.id,
                  username: r.username || String(r.id),
                  ho_ten: r.ho_ten || r.full_name,
                  full_name: r.full_name || r.ho_ten,
                  don_vi_ten: r.don_vi_ten || r.department,
                  department: r.department || r.don_vi_ten,
                }))
              );
            } else if ('don_vi_nhan' in detail) {
              setSelectedRecipientUnits([]);
              setStaff([]);
            }

            if (recipientList.length > 0) {
              const userIds = recipientList.map(u => u.id);
              setForm(prev => ({ ...prev, nguoi_nhan: userIds }));
            } else if (Array.isArray(detail.nguoi_nhan) && detail.nguoi_nhan.length > 0) {
              const userIds = detail.nguoi_nhan.map((u: unknown) =>
                typeof u === 'object' && u !== null && 'id' in u ? (u as { id: number }).id : Number(u)
              );
              setForm(prev => ({ ...prev, nguoi_nhan: userIds }));
            } else if ('nguoi_nhan' in detail || 'nguoi_nhan_list' in detail) {
              setForm(prev => ({ ...prev, nguoi_nhan: [] }));
            }
            // 3. Tự động điền nơi ban hành
            if (detail.noi_ban_hanh) {
              setForm(prev => ({ ...prev, noi_ban_hanh: detail.noi_ban_hanh || prev.noi_ban_hanh }));
            }
            // 4. Tự động điền người ký
            if (detail.nguoi_ky) {
              setForm(prev => ({ ...prev, nguoi_ky: detail.nguoi_ky || prev.nguoi_ky }));
            }
            // 5. Tự động điền chức vụ
            if (detail.chuc_vu) {
              setForm(prev => ({ ...prev, chuc_vu: detail.chuc_vu || prev.chuc_vu }));
            }
            // 6. Đồng bộ cờ Văn bản quan trọng và danh sách Nhóm quyền được xem
            const detailGroupIds: number[] = Array.isArray(detail.nhom_quyen_list)
              ? detail.nhom_quyen_list.map(g => Number(g.id)).filter(id => Number.isInteger(id) && id > 0)
              : Array.isArray(detail.nhom_quyen)
              ? detail.nhom_quyen.map(g => Number(g)).filter(id => Number.isInteger(id) && id > 0)
              : [];
            setForm(prev => ({
              ...prev,
              quan_trong: detail.quan_trong !== undefined ? Boolean(detail.quan_trong) : prev.quan_trong,
              nhom_quyen: ('nhom_quyen_list' in detail || 'nhom_quyen' in detail) ? detailGroupIds : prev.nhom_quyen,
            }));
          })
          .catch(() => undefined);
        }
      }
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initDoc?.don_vi_nhan, initDoc?.linkThayThe, initDoc?.link_thay_the, initial?.id]);

  function handleChangeRecipientSourceMode(nextMode: RecipientSourceMode) {
    setRecipientSourceMode(nextMode);
    setIsRecipientUnitDropdownOpen(false);
    setIsRecipientGroupDropdownOpen(false);
    setIsStaffDropdownOpen(false);
    void fetchStaffBySources(nextMode, selectedRecipientUnits, selectedFilterGroupIds);
  }

  function handleToggleRecipientUnit(unit: string) {
    const nextUnits = selectedRecipientUnits.includes(unit)
      ? selectedRecipientUnits.filter((u) => u !== unit)
      : [...selectedRecipientUnits, unit];
    setSelectedRecipientUnits(nextUnits);
    const hasRemainingSource =
      nextUnits.length > 0 || (recipientSourceMode === 'both' && selectedFilterGroupIds.length > 0);
    if (!hasRemainingSource) {
      setStaff([]);
      setForm((prev) => ({ ...prev, nguoi_nhan: [] }));
    } else {
      void fetchStaffBySources(recipientSourceMode, nextUnits, selectedFilterGroupIds);
    }
  }

  function handleClearAllRecipientUnits() {
    setSelectedRecipientUnits([]);
    const hasRemainingGroup = recipientSourceMode === 'both' && selectedFilterGroupIds.length > 0;
    if (!hasRemainingGroup) {
      setStaff([]);
      setForm((prev) => ({ ...prev, nguoi_nhan: [] }));
    } else {
      void fetchStaffBySources(recipientSourceMode, [], selectedFilterGroupIds);
    }
  }

  function handleToggleFilterGroup(groupId: number) {
    const nextGroupIds = selectedFilterGroupIds.includes(groupId)
      ? selectedFilterGroupIds.filter((id) => id !== groupId)
      : [...selectedFilterGroupIds, groupId];
    setSelectedFilterGroupIds(nextGroupIds);
    const hasRemainingSource =
      nextGroupIds.length > 0 || (recipientSourceMode === 'both' && selectedRecipientUnits.length > 0);
    if (!hasRemainingSource) {
      setStaff([]);
      setForm((prev) => ({ ...prev, nguoi_nhan: [] }));
    } else {
      void fetchStaffBySources(recipientSourceMode, selectedRecipientUnits, nextGroupIds);
    }
  }

  function handleClearAllFilterGroups() {
    setSelectedFilterGroupIds([]);
    const hasRemainingUnit = recipientSourceMode === 'both' && selectedRecipientUnits.length > 0;
    if (!hasRemainingUnit) {
      setStaff([]);
      setForm((prev) => ({ ...prev, nguoi_nhan: [] }));
    } else {
      void fetchStaffBySources(recipientSourceMode, selectedRecipientUnits, []);
    }
  }

  // Quản lý ManyToMany đơn vị phòng ban nội bộ (chỉ chọn từ CSDL, không tự tạo)
  const selectedUnitsList = form.noi_ban_hanh
    ? form.noi_ban_hanh.split(',').map(s => s.trim()).filter(Boolean)
    : [];

  function handleAddUnit(unitName: string) {
    if (!unitName) return;
    if (!selectedUnitsList.includes(unitName)) {
      const nextList = [...selectedUnitsList, unitName];
      setForm(prev => ({ ...prev, noi_ban_hanh: nextList.join(', ') }));
    }
  }

  function handleRemoveUnit(unitName: string) {
    const nextList = selectedUnitsList.filter(u => u !== unitName);
    setForm(prev => ({ ...prev, noi_ban_hanh: nextList.join(', ') }));
  }

  function handleClearAllUnits() {
    setForm(prev => ({ ...prev, noi_ban_hanh: '' }));
  }

  // Danh sách phòng ban được lọc theo từ khóa tìm kiếm (lọc ngay khi gõ từng ký tự)
  const filteredUnits = units.filter(u =>
    u.toLowerCase().includes(unitSearch.trim().toLowerCase())
  );

  // Danh sách đơn vị nhận được lọc theo từ khóa tìm kiếm
  const filteredRecipientUnits = units.filter(u =>
    u.toLowerCase().includes(recipientUnitSearch.trim().toLowerCase())
  );

  // Lọc danh sách cán bộ theo từ khóa tìm kiếm
  const filteredStaff = useMemo(() => {
    if (!staffSearch.trim()) return staff;
    const term = staffSearch.trim().toLowerCase();
    return staff.filter(s => {
      const name = (s.ho_ten || s.full_name || '').toLowerCase();
      const username = (s.username || '').toLowerCase();
      const dept = (s.don_vi_ten || s.department || '').toLowerCase();
      const groupsText = (s.group_names || []).join(' ').toLowerCase();
      return name.includes(term) || username.includes(term) || dept.includes(term) || groupsText.includes(term);
    });
  }, [staff, staffSearch]);

  const isAllStaffSelected = staff.length > 0 && staff.every(s => form.nguoi_nhan.includes(s.id));

  function handleToggleSelectAllStaff() {
    if (isAllStaffSelected) {
      setForm(prev => ({ ...prev, nguoi_nhan: [] }));
    } else {
      setForm(prev => ({ ...prev, nguoi_nhan: staff.map(s => s.id) }));
    }
  }

  // Nạp danh sách nhóm quyền động từ danh mục phân quyền (auth_group) mỗi khi mở form ở phạm vi Hạn chế
  useEffect(() => {
    let cancelled = false;
    if (!open || !isRestrictedRecipients) return;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setIsRecipientGroupsLoading(true);
      try {
        const res = await apiClient.get<DocumentRecipientGroup[] | PaginatedResponse<DocumentRecipientGroup>>(
          '/api/documents/recipient-groups/'
        );
        if (cancelled) return;
        const items = Array.isArray(res) ? res : res?.results || [];
        setRecipientGroups(items);
      } catch {
        if (!cancelled) setRecipientGroups([]);
      } finally {
        if (!cancelled) setIsRecipientGroupsLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, isRestrictedRecipients]);

  const filteredRecipientGroups = useMemo(() => {
    if (!recipientGroupSearch.trim()) return recipientGroups;
    const term = recipientGroupSearch.trim().toLowerCase();
    return recipientGroups.filter((g) => {
      const name = (g.name || '').toLowerCase();
      const code = (g.ma_nhom_quyen || '').toLowerCase();
      return name.includes(term) || code.includes(term);
    });
  }, [recipientGroups, recipientGroupSearch]);

  // Đóng dropdown gợi ý khi click ra ngoài
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (replacementDropdownRef.current && !replacementDropdownRef.current.contains(e.target as Node)) {
        setShowReplacementDropdown(false);
      }
      if (unitDropdownRef.current && !unitDropdownRef.current.contains(e.target as Node)) {
        setIsUnitDropdownOpen(false);
      }
      if (recipientUnitDropdownRef.current && !recipientUnitDropdownRef.current.contains(e.target as Node)) {
        setIsRecipientUnitDropdownOpen(false);
      }
      if (scopeDropdownRef.current && !scopeDropdownRef.current.contains(e.target as Node)) {
        setIsScopeDropdownOpen(false);
      }
      if (hieuLucDropdownRef.current && !hieuLucDropdownRef.current.contains(e.target as Node)) {
        setIsHieuLucDropdownOpen(false);
      }
      if (staffDropdownRef.current && !staffDropdownRef.current.contains(e.target as Node)) {
        setIsStaffDropdownOpen(false);
      }
      if (recipientGroupDropdownRef.current && !recipientGroupDropdownRef.current.contains(e.target as Node)) {
        setIsRecipientGroupDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  // Tự động cấp và hiển thị sẵn số thứ tự tiếp theo (Số đến / Số đi) khi tạo mới
  useEffect(() => {
    let cancelled = false;
    if (open && !initial?.id && form.loai !== 'MAT') {
      try {
        const req = apiClient.get<{ next_so: number }>(`/api/documents/next-so/?loai=${form.loai || 'DEN'}&nam=${form.nam || new Date().getFullYear()}`);
        if (req && typeof req.then === 'function') {
          req
            .then((res) => {
              if (!cancelled && res && res.next_so) {
                setForm((prev) => ({ ...prev, so_thu_tu: res.next_so }));
              }
            })
            .catch(() => undefined);
        }
      } catch {
        // Safe fallback
      }
    }
    return () => {
      cancelled = true;
    };
  }, [open, initial?.id, form.loai, form.nam]);

  const selectedSoHieus = useMemo(() => {
    return (form.link_thay_the || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }, [form.link_thay_the]);

  // Tự động tải trước siêu dữ liệu (Số đến/Số đi, Trích yếu, Nơi ban hành) cho các văn bản bị thay thế đã chọn
  useEffect(() => {
    let cancelled = false;
    if (!open || selectedSoHieus.length === 0) return;

    const missing = selectedSoHieus.filter(
      sh => !selectedReplacementDocs.some(d => matchDocWithReplacement(d, sh))
    );
    if (missing.length === 0) return;

    const targetLoai = form.loai || defaultLoai || 'DEN';
    const targetPhamVi = form.loai === 'MAT' ? 'HAN_CHE' : (form.pham_vi || 'NOI_BO');

    Promise.all(
      missing.map(sh => {
        const parsed = parseReplacementString(sh);
        return apiClient.get<PaginatedResponse<SuggestedDoc> | SuggestedDoc[]>(
          `/api/documents/?loai=${encodeURIComponent(targetLoai)}&pham_vi=${encodeURIComponent(targetPhamVi)}&q=${encodeURIComponent(parsed.baseSoHieu)}&page_size=5`
        ).catch(() => null);
      })
    ).then(results => {
      if (cancelled) return;
      const fetchedDocs: SuggestedDoc[] = [];
      results.forEach(res => {
        const items = Array.isArray(res) ? res : res?.results || [];
        items.forEach(doc => {
          if (doc && doc.so_hieu && selectedSoHieus.some(sh => matchDocWithReplacement(doc, sh))) {
            if (!fetchedDocs.some(fd => fd.id === doc.id || (fd.so_hieu === doc.so_hieu && fd.so_thu_tu === doc.so_thu_tu))) {
              fetchedDocs.push(doc);
            }
          }
        });
      });
      if (fetchedDocs.length > 0) {
        setSelectedReplacementDocs(prev => {
          const map = new Map<string, SuggestedDoc>();
          prev.forEach(d => {
            const key = `${d.so_hieu?.trim().toLowerCase()}_#${d.so_thu_tu || ''}`;
            map.set(key, d);
          });
          fetchedDocs.forEach(d => {
            const key = `${d.so_hieu?.trim().toLowerCase()}_#${d.so_thu_tu || ''}`;
            if (!map.has(key)) {
              map.set(key, d);
            }
          });
          return Array.from(map.values());
        });
      }
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedSoHieus, form.loai, form.pham_vi]);

  const searchReplacementDocs = (query: string) => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    const trimmed = (query || '').trim();
    setIsSearchingReplacement(true);
    setShowReplacementDropdown(true);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const targetLoai = form.loai || defaultLoai || 'DEN';
        const targetPhamVi = form.loai === 'MAT' ? 'HAN_CHE' : (form.pham_vi || 'NOI_BO');
        const endpoint = trimmed
          ? `/api/documents/?loai=${encodeURIComponent(targetLoai)}&pham_vi=${encodeURIComponent(targetPhamVi)}&q=${encodeURIComponent(trimmed)}&page_size=10`
          : `/api/documents/?loai=${encodeURIComponent(targetLoai)}&pham_vi=${encodeURIComponent(targetPhamVi)}&page_size=8`;
        const res = await apiClient.get<PaginatedResponse<SuggestedDoc> | SuggestedDoc[]>(endpoint);
        const items: SuggestedDoc[] = Array.isArray(res) ? res : res?.results || [];
        const currentSoHieu = (form.so_hieu || '').trim().toLowerCase();
        const filtered = items.filter(d => {
          // 1. Chặn chọn chính bản ghi đang chỉnh sửa
          if (initial?.id && d.id === initial.id) return false;
          // 2. Chặn chọn văn bản đang trỏ ngược lại văn bản hiện tại (tránh vòng lặp)
          if (initial?.id && currentSoHieu) {
            const otherLinks = (d.link_thay_the || '').toLowerCase().split(',').map(s => s.trim());
            const pointsToCurrent = otherLinks.some(link => {
              const p = parseReplacementString(link);
              if (p.baseSoHieu.toLowerCase() !== currentSoHieu) return false;
              if (initial.so_thu_tu !== undefined && p.stt !== undefined) {
                return p.stt === initial.so_thu_tu;
              }
              return true;
            });
            if (pointsToCurrent) return false;
          }
          return true;
        });
        setReplacementSuggestions(filtered);
      } catch {
        setReplacementSuggestions([]);
      } finally {
        setIsSearchingReplacement(false);
      }
    }, 250);
  };

  const handleReplacementSearchChange = (val: string) => {
    if (!canModifyHieuLuc) return;
    setReplacementSearchText(val);
    searchReplacementDocs(val);
  };

  const handleToggleReplacementDoc = (doc: SuggestedDoc) => {
    if (!canModifyHieuLuc) return;
    const docSoHieu = (doc.so_hieu || '').trim();
    if (!docSoHieu) return;

    const isDen = (form.loai || defaultLoai || 'DEN') === 'DEN';
    const docStr = formatDocReplacementString(doc, isDen);
    const isAlreadySelected = selectedSoHieus.some(s => matchDocWithReplacement(doc, s));
    let nextList: string[];
    let nextDocs: SuggestedDoc[];

    if (isAlreadySelected) {
      nextList = selectedSoHieus.filter(s => !matchDocWithReplacement(doc, s));
      nextDocs = selectedReplacementDocs.filter(d => !matchDocWithReplacement(d, docStr) && d.id !== doc.id);
    } else {
      nextList = [...selectedSoHieus, docStr];
      nextDocs = [...selectedReplacementDocs.filter(d => !matchDocWithReplacement(d, docStr) && d.id !== doc.id), doc];
    }

    setForm(prev => ({ ...prev, link_thay_the: nextList.join(', ') }));
    setSelectedReplacementDocs(nextDocs);
    // Tự động xóa trắng ô tìm kiếm để người dùng gõ tìm tiếp văn bản khác
    setReplacementSearchText('');
    searchReplacementDocs('');
  };

  const handleRemoveReplacementDoc = (soHieuToRemove: string) => {
    if (!canModifyHieuLuc) return;
    const trimmedToRemove = soHieuToRemove.trim().toLowerCase();
    const nextList = selectedSoHieus.filter(s => s.trim().toLowerCase() !== trimmedToRemove);
    const nextDocs = selectedReplacementDocs.filter(d => !matchDocWithReplacement(d, soHieuToRemove));
    setForm(prev => ({ ...prev, link_thay_the: nextList.join(', ') }));
    setSelectedReplacementDocs(nextDocs);
  };

  const handleClearAllReplacementDocs = () => {
    if (!canModifyHieuLuc) return;
    setForm(prev => ({ ...prev, link_thay_the: '' }));
    setSelectedReplacementDocs([]);
    setReplacementSearchText('');
    searchReplacementDocs('');
  };

  const handleReplacementKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!canModifyHieuLuc) return;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const trimmed = replacementSearchText.trim().replace(/^,|,$/g, '').trim();
      if (trimmed) {
        if (!selectedSoHieus.some(s => parseReplacementString(s).baseSoHieu.toLowerCase() === trimmed.toLowerCase())) {
          const nextList = [...selectedSoHieus, trimmed];
          setForm(prev => ({ ...prev, link_thay_the: nextList.join(', ') }));
        }
        setReplacementSearchText('');
        searchReplacementDocs('');
      }
    }
  };

  const handleReplacementInputFocus = () => {
    if (!canModifyHieuLuc) return;
    setShowReplacementDropdown(true);
    searchReplacementDocs(replacementSearchText);
  };

  function pushFiles(list: File[]) {
    const invalidFiles = list.filter(file => !filePattern.test(file.name));
    const validFiles = list.filter(file => filePattern.test(file.name));
    const remainingSlots = Math.max(maxFiles - files.length, 0);
    const acceptedFiles = validFiles.slice(0, remainingSlots);
    const warnings: string[] = [];

    if (invalidFiles.length) {
      warnings.push(`${invalidFiles.map(file => file.name).join(', ')} không được hỗ trợ. Chỉ chấp nhận PDF, DOC, DOCX, PNG, JPG.`);
    }

    if (validFiles.length > acceptedFiles.length) {
      warnings.push(`Chỉ được tải tối đa ${maxFiles} tệp.`);
    }

    if (warnings.length) {
      setAlertMsg(warnings.join(' '));
      setAlertOpen(true);
    }

    if (!acceptedFiles.length) return;

    setFiles(prev => [...prev, ...acceptedFiles].slice(0, maxFiles));
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const list = e.target.files ? Array.from(e.target.files) : [];
    pushFiles(list);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleRemoveFile(index: number) {
    setFiles(prev => prev.filter((_, i) => i !== index));
  }

  function handleRemoveExistingAttachment(id: number) {
    setExistingAttachments(prev => prev.filter(att => att.id !== id));
    setDeletedAttachmentIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  }

  async function handlePreviewAttachment(target: AttachmentPreviewTarget) {
    if (previewingName) return;
    try {
      setPreviewingName(target.name);
      await previewAttachmentInNewTab(target);
    } catch (err) {
      console.error('Lỗi khi mở xem trước tệp trong tab mới:', err);
    } finally {
      setPreviewingName(null);
    }
  }


  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();

    // Chế độ chỉ đổi hiệu lực: Chỉ gửi payload cập nhật hiệu lực
    if (isOnlyHieuLuc && initial?.id) {
      setLoading(true);
      try {
        const payload: Record<string, unknown> = {
          hieu_luc: form.hieu_luc,
          ngay_het_hieu_luc: form.hieu_luc === 'CON_HIEU_LUC' ? null : (form.ngay_het_hieu_luc || null),
          link_thay_the: isReplacingOther ? (form.link_thay_the || '') : '',
        };
        const endpoint = form.loai === 'DI' ? `/api/documents/di/${initial.id}/` : `/api/documents/den/${initial.id}/`;
        const res = await apiClient.patch(endpoint, payload);
        onSaved?.(res as unknown as Record<string, unknown>);
        onClose();
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Có lỗi xảy ra khi cập nhật hiệu lực.';
        setAlertMsg(message);
        setAlertOpen(true);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!form.so_hieu?.trim()) {
      setAlertMsg('Vui lòng nhập Số, ký hiệu văn bản (*)');
      setAlertOpen(true);
      return;
    }
    if (!form.danh_muc_ho_so?.trim()) {
      setAlertMsg('Vui lòng nhập Danh mục hồ sơ (*)');
      setAlertOpen(true);
      return;
    }
    if (!form.ten_loai_van_ban?.trim()) {
      setAlertMsg('Vui lòng nhập Loại văn bản (*)');
      setAlertOpen(true);
      return;
    }
    if (form.loai === 'DEN') {
      if (!form.noi_ban_hanh?.trim()) {
        setAlertMsg('Vui lòng nhập Cơ quan / Đơn vị ban hành văn bản (*)');
        setAlertOpen(true);
        return;
      }
    } else {
      const selectedList = form.noi_ban_hanh
        ? form.noi_ban_hanh.split(',').map(s => s.trim()).filter(Boolean)
        : [];
      if (selectedList.length === 0) {
        setAlertMsg('Vui lòng chọn ít nhất một Đơn vị / Phòng ban ban hành từ danh mục hệ thống (*)');
        setAlertOpen(true);
        return;
      }
      const invalidUnits = selectedList.filter(u => !units.includes(u));
      if (invalidUnits.length > 0 && units.length > 0) {
        setAlertMsg(`Đơn vị "${invalidUnits.join(', ')}" không tồn tại trong danh mục hệ thống. Vui lòng chỉ chọn các phòng ban có sẵn (*).`);
        setAlertOpen(true);
        return;
      }
    }
    if (!form.trich_yeu?.trim()) {
      setAlertMsg('Vui lòng nhập Trích yếu nội dung văn bản (*)');
      setAlertOpen(true);
      return;
    }
    if (isReplacingOther) {
      let rawLink = (form.link_thay_the || '').trim();
      if (replacementSearchText.trim()) {
        const extra = replacementSearchText.trim().replace(/^,|,$/g, '').trim();
        const curTargets = rawLink.split(',').map(s => s.trim()).filter(Boolean);
        if (extra && !curTargets.some(t => t.toLowerCase() === extra.toLowerCase())) {
          curTargets.push(extra);
          rawLink = curTargets.join(', ');
          setForm(prev => ({ ...prev, link_thay_the: rawLink }));
        }
      }
      if (!rawLink) {
        setAlertMsg('Vui lòng chọn hoặc nhập ít nhất một Số hiệu văn bản thay thế (*)');
        setAlertOpen(true);
        return;
      }
      const targets = rawLink.split(',').map(s => s.trim()).filter(Boolean);
      if (targets.length === 0) {
        setAlertMsg('Vui lòng chọn hoặc nhập ít nhất một Số hiệu văn bản thay thế (*)');
        setAlertOpen(true);
        return;
      }
      const currentSoHieu = (form.so_hieu || '').trim().toLowerCase();
      if (currentSoHieu && targets.some(t => parseReplacementString(t).baseSoHieu.toLowerCase() === currentSoHieu)) {
        setAlertMsg('Văn bản không thể tự thiết lập thay thế chính nó (*)');
        setAlertOpen(true);
        return;
      }

      // Khóa nghiệp vụ: Bắt buộc văn bản thay thế phải tồn tại trong đúng phân hệ và phạm vi
      const targetLoai = form.loai || defaultLoai || 'DEN';
      const targetPhamVi = form.loai === 'MAT' ? 'HAN_CHE' : (form.pham_vi || 'NOI_BO');
      for (const target of targets) {
        const parsed = parseReplacementString(target);
        const inSelected = selectedReplacementDocs.some(
          d => matchDocWithReplacement(d, target)
        );
        const inSuggestions = replacementSuggestions.some(
          d => matchDocWithReplacement(d, target)
        );
        if (!inSelected && !inSuggestions) {
          try {
            const checkRes = await apiClient.get<{ results?: SuggestedDoc[] } | SuggestedDoc[]>(
              `/api/documents/?loai=${encodeURIComponent(targetLoai)}&pham_vi=${encodeURIComponent(targetPhamVi)}&q=${encodeURIComponent(parsed.baseSoHieu)}&page_size=5`
            );
            const items: SuggestedDoc[] = Array.isArray(checkRes) ? checkRes : checkRes?.results || [];
            const exists = items.some(
              d => matchDocWithReplacement(d, target)
            );
            if (!exists) {
              const loaiLabel = targetLoai === 'DI' ? 'Văn bản Đi' : targetLoai === 'MAT' ? 'Văn bản Mật' : 'Văn bản Đến';
              const scopeLabel = targetPhamVi === 'HAN_CHE' ? 'Hạn chế' : 'Nội bộ';
              setAlertMsg(`Văn bản mục tiêu "${parsed.baseSoHieu}" không tồn tại trong hệ thống (${loaiLabel} - ${scopeLabel}). Vui lòng chọn văn bản từ danh sách gợi ý (*).`);
              setAlertOpen(true);
              return;
            }
          } catch {
            // Bỏ qua lỗi mạng cục bộ để backend serializer thực thi chốt chặn cuối cùng
          }
        }
      }
    }
    if (!form.nguoi_ky?.trim()) {
      setAlertMsg('Vui lòng nhập họ và tên Người ký văn bản (*)');
      setAlertOpen(true);
      return;
    }
    if (!form.chuc_vu?.trim()) {
      setAlertMsg('Vui lòng nhập Chức vụ người ký (*)');
      setAlertOpen(true);
      return;
    }
    const parsedNam = Number(form.nam);
    if (!Number.isInteger(parsedNam) || parsedNam < 1 || parsedNam > 32767) {
      setAlertMsg('Vui lòng nhập Năm hợp lệ (số nguyên dương từ 1 đến 32767)');
      setAlertOpen(true);
      return;
    }
    if (isRestrictedRecipients) {
      if (recipientSourceMode === 'unit' && selectedRecipientUnits.length === 0) {
        setAlertMsg('Vui lòng chọn Đơn vị nhận / chủ trì xử lý (*)');
        setAlertOpen(true);
        return;
      }
      if (recipientSourceMode === 'group' && selectedFilterGroupIds.length === 0) {
        setAlertMsg('Vui lòng chọn ít nhất một Nhóm phân quyền (*)');
        setAlertOpen(true);
        return;
      }
      if (recipientSourceMode === 'both' && selectedRecipientUnits.length === 0 && selectedFilterGroupIds.length === 0) {
        setAlertMsg('Vui lòng chọn ít nhất một Đơn vị nhận hoặc Nhóm phân quyền (*)');
        setAlertOpen(true);
        return;
      }
    }
    if (isRestrictedRecipients && (!form.nguoi_nhan || form.nguoi_nhan.length === 0)) {
      setAlertMsg('Vui lòng chọn ít nhất một Cán bộ nhận / xử lý (*)');
      setAlertOpen(true);
      return;
    }

    // Kiểm tra phân quyền tạo mới văn bản thường vs văn bản hạn chế
    if (!initial?.id) {
      const isHanChe = form.loai === 'MAT' || form.pham_vi === 'HAN_CHE';
      if (isHanChe && !canAddHanChe) {
        setAlertMsg('Bạn không có quyền tạo văn bản phạm vi Hạn chế. Vui lòng liên hệ Quản trị viên để được cấp quyền.');
        setAlertOpen(true);
        return;
      }
      if (!isHanChe && !canAddNoiBo) {
        setAlertMsg('Bạn không có quyền tạo văn bản mới. Vui lòng liên hệ Quản trị viên để được cấp quyền.');
        setAlertOpen(true);
        return;
      }
    }

    setLoading(true);
    try {
      const payload = new FormData();
      payload.append('loai', form.loai || defaultLoai);
      payload.append('nam', String(form.nam));
      payload.append('so_hieu', form.so_hieu.trim());
      payload.append('noi_ban_hanh', form.noi_ban_hanh.trim());
      payload.append('trich_yeu', form.trich_yeu.trim());
      payload.append('hieu_luc', form.hieu_luc);
      payload.append('pham_vi', form.loai === 'MAT' ? 'HAN_CHE' : (form.pham_vi || 'NOI_BO'));
      payload.append('hien_thi', form.hien_thi ? 'true' : 'false');
      payload.append('gui_mail_toan_he_thong', (form.loai === 'MAT' || form.pham_vi === 'HAN_CHE') ? 'false' : (form.gui_mail_toan_he_thong ? 'true' : 'false'));
      payload.append('quan_trong', form.quan_trong ? 'true' : 'false');

      const origDate = initial ? ((initial as Partial<DocumentDetail>).ngay_den || (initial as Partial<DocumentDetail>).ngay_ban_hanh) : null;
      if (form.loai === 'DI') {
        if (form.ngay_den) {
          payload.append('ngay_ban_hanh', formatDateTimePayload(form.ngay_den, origDate));
        }
      } else {
        if (form.ngay_den) {
          payload.append('ngay_den', formatDateTimePayload(form.ngay_den, origDate));
        }
      }
      if (form.ngay_van_ban) {
        payload.append('ngay_van_ban', form.ngay_van_ban);
      }
      if (form.danh_muc_ho_so?.trim()) {
        payload.append('danh_muc_ho_so', form.danh_muc_ho_so.trim());
      }
      if (form.ten_loai_van_ban?.trim()) {
        payload.append('ten_loai_van_ban', form.ten_loai_van_ban.trim());
      }
      if (form.nguoi_ky?.trim()) {
        payload.append('nguoi_ky', form.nguoi_ky.trim());
      }
      if (form.chuc_vu?.trim()) {
        payload.append('chuc_vu', form.chuc_vu.trim());
      }
      if (form.ghi_chu?.trim()) {
        payload.append('ghi_chu', form.ghi_chu.trim());
      }
      if (isReplacingOther && form.link_thay_the?.trim()) {
        payload.append('link_thay_the', form.link_thay_the.trim());
        payload.append('auto_update_replaced_doc', autoUpdateReplaced ? 'true' : 'false');
      } else {
        payload.append('link_thay_the', '');
      }
      payload.append(
        'ngay_het_hieu_luc',
        form.hieu_luc === 'CON_HIEU_LUC' ? '' : (form.ngay_het_hieu_luc || '')
      );

      const validRecipientIds = Array.isArray(form.nguoi_nhan) ? form.nguoi_nhan.filter(Boolean) : [];
      if (validRecipientIds.length > 0) {
        validRecipientIds.forEach(userId => {
          payload.append('nguoi_nhan', String(userId));
        });
      } else {
        payload.append('nguoi_nhan', '');
      }

      payload.append(
        'don_vi_nhan',
        recipientSourceMode === 'group' ? '' : selectedRecipientUnits.join(', ')
      );

      if (isRestrictedRecipients) {
        const validGroupIds = Array.isArray(form.nhom_quyen)
          ? form.nhom_quyen.filter((gid) => Number.isInteger(Number(gid)) && Number(gid) > 0)
          : [];
        if (validGroupIds.length > 0) {
          validGroupIds.forEach((groupId) => {
            payload.append('nhom_quyen', String(groupId));
          });
        } else {
          payload.append('nhom_quyen', '');
        }
      }

      if (deletedAttachmentIds.length > 0) {
        deletedAttachmentIds.forEach(id => {
          payload.append('delete_attachment_ids', String(id));
        });
      }

      files.forEach(f => payload.append('files', f));

      const token = localStorage.getItem('tlbm_access_token') || localStorage.getItem('tlbm_token') || '';

      // Mock giả lập khi chạy offline ở chế độ Dev
      if (import.meta.env.DEV && !token) {
        setTimeout(() => {
          const fakeData = {
            id: (initial?.id as number) || Date.now(),
            ...form,
            so_thu_tu: (initial?.so_thu_tu as number) || Math.floor(Math.random() * 50 + 1),
            ngay_den: form.ngay_den || toLocalDateString(new Date()),
            created_at: new Date().toISOString(),
            attachment_count: files.length + existingAttachments.length,
          };
          onSaved?.(fakeData);
          onClose();
        }, 500);
        return;
      }

      const targetLoai = form.loai || defaultLoai || (initial as { loai?: string })?.loai || 'DEN';
      const endpoint = initial && initial.id
        ? `/api/documents/${initial.id}/?loai=${encodeURIComponent(targetLoai)}`
        : `/api/documents/?loai=${encodeURIComponent(targetLoai)}`;
      const method = initial && initial.id ? 'PUT' : 'POST';

      const data = await apiClient<Record<string, unknown>>(endpoint, {
        method,
        body: payload,
      });

      onSaved?.(data);
      onClose();
    } catch (err: unknown) {
      let msg = 'Không thể kết nối đến máy chủ';
      if (err instanceof ApiError) {
        msg = err.data?.error || err.data?.detail || err.message;
        if (typeof err.data === 'object' && err.data !== null && !err.data.error && !err.data.detail) {
          const fieldErrors = Object.entries(err.data)
            .map(([field, errs]) => `${field}: ${Array.isArray(errs) ? errs.join(', ') : errs}`)
            .join('; ');
          if (fieldErrors) msg = fieldErrors;
        }
      } else if (err instanceof Error) {
        msg = err.message;
      }
      setAlertMsg('Lỗi: ' + msg);
      setAlertOpen(true);
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity" onClick={onClose} />

      {/* Modal Dialog Card */}
      <form
        className="bg-surface border border-border-subtle rounded-2xl shadow-2xl z-10 w-[940px] max-w-full flex flex-col max-h-[92vh] sm:max-h-[88vh] my-auto animate-in fade-in duration-150"
        onSubmit={handleSubmit}
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-border-subtle shrink-0">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-primary-subtle text-primary flex items-center justify-center text-lg">
              <i className={initial?.id ? 'fa-solid fa-file-pen' : 'fa-solid fa-file-circle-plus'} />
            </span>
            <div>
              <h3 className="text-base font-bold text-main m-0 flex items-center gap-2">
                {isOnlyHieuLuc
                  ? (t('documents_ui.formModal.titleChangeHieuLuc') || 'Đổi Hiệu Lực Văn Bản')
                  : initial?.id
                  ? (form.loai === 'MAT'
                      ? (t('documents_ui.formModal.titleEditConfidential') || 'Cập Nhật Văn Bản Mật')
                      : form.loai === 'DI'
                      ? (t('documents_ui.formModal.titleEditOutbound') || 'Cập Nhật Văn Bản Đi')
                      : (t('documents_ui.formModal.titleEditInbound') || 'Cập Nhật Văn Bản Đến'))
                  : (form.loai === 'MAT'
                      ? (t('documents_ui.formModal.titleAddConfidential') || 'Thêm Mới Văn Bản Mật')
                      : form.loai === 'DI'
                      ? (t('documents_ui.formModal.titleAddOutbound') || 'Thêm Mới Văn Bản Đi')
                      : (t('documents_ui.formModal.titleAddInbound') || 'Thêm Mới Văn Bản Đến'))}
              </h3>
              <p className="text-xs text-muted m-0">
                {initial?.id
                  ? (t('documents_ui.formModal.subtitleEdit', { code: form.so_hieu || '' }) || `Chỉnh sửa thông tin hồ sơ văn bản ${form.so_hieu || ''}`)
                  : (form.loai === 'MAT'
                      ? (t('documents_ui.formModal.subtitleAddConfidential') || 'Lưu trữ và phân quyền văn bản mật theo quy định bảo mật')
                      : form.loai === 'DI'
                      ? (t('documents_ui.formModal.subtitleAddOutbound') || 'Vào sổ công văn đi và quản lý phát hành nội bộ')
                      : (t('documents_ui.formModal.subtitleAddInbound') || 'Tiếp nhận, vào sổ công văn đến và phân phối xử lý nội bộ'))}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-muted hover:text-main hover:bg-hover flex items-center justify-center transition-fast"
            title={t('documents_ui.formModal.close') || 'Đóng cửa sổ'}
          >
            <i className="fa-solid fa-xmark text-sm" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-4 sm:space-y-6 custom-scrollbar">
          {isOnlyHieuLuc && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-xs text-amber-700 dark:text-amber-400">
              <i className="fa-solid fa-circle-info text-sm shrink-0" />
              <span>
                <strong>{t('documents_ui.formModal.onlyHieuLucMode') || 'Chế độ Đổi hiệu lực văn bản:'}</strong>{' '}
                {t('documents_ui.formModal.onlyHieuLucNotice') || 'Bạn chỉ có quyền thay đổi trạng thái hiệu lực văn bản. Các trường thông tin khác được khóa ở chế độ chỉ đọc.'}
              </span>
            </div>
          )}
          {/* PHẦN 1: TIẾP NHẬN & VÀO SỔ */}
          <fieldset disabled={!canEditGeneral} className={`bg-canvas/40 border border-border-subtle rounded-xl p-3.5 sm:p-5 space-y-3.5 ${!canEditGeneral ? 'opacity-70' : ''}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle/60 gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-blue-500/10 text-blue-600 flex items-center justify-center text-xs font-bold shrink-0">
                  <i className="fa-solid fa-inbox" />
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-main m-0 truncate">
                  {t('documents_ui.formModal.section1Title') || '1. Tiếp nhận & Vào sổ công văn'}
                </h4>
              </div>
              <span className="text-xs text-muted shrink-0 text-right">{t('documents_ui.formModal.section1Subtitle') || 'Thông tin định danh văn bản'}</span>
            </div>

            <div className="grid grid-cols-12 gap-3.5">
              {/* Năm */}
              <div className={`col-span-12 ${form.loai === 'MAT' ? 'sm:col-span-3' : 'sm:col-span-2'}`}>
                <label className="block text-xs font-semibold text-secondary mb-1.5">{t('documents_ui.formModal.year') || 'Năm'}</label>
                <input
                  type="number"
                  value={form.nam}
                  onChange={e => setForm({ ...form, nam: Number(e.target.value) })}
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main text-center focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                />
              </div>

              {/* Số đến / Số đi (Ẩn khi là Văn bản Mật) */}
              {form.loai !== 'MAT' && (
                <div className="col-span-12 sm:col-span-3">
                  <label className="block text-xs font-semibold text-secondary mb-1.5">
                    {form.loai === 'DI' ? (t('documents_ui.formModal.outboundNo') || 'Số đi') : (t('documents_ui.formModal.inboundNo') || 'Số đến')} <span className="text-muted font-normal text-xs">{t('documents_ui.formModal.autoGenerated') || '(Tự động)'}</span>
                  </label>
                  <input
                    readOnly
                    value={form.so_thu_tu ? `#${form.so_thu_tu}` : (t('documents_ui.formModal.fetchingNumber') || 'Đang lấy số...')}
                    className="w-full text-sm bg-hover/70 border border-border-subtle rounded-xl px-3 py-2 text-main font-semibold cursor-not-allowed select-none"
                    title={t('documents_ui.formModal.numberTooltip') || 'Số thứ tự được hệ thống tự động sinh tăng dần theo năm (chỉ xem, không thể sửa)'}
                  />
                </div>
              )}

              {/* Ngày đến / Ngày ban hành */}
              <div className={`col-span-12 ${form.loai === 'MAT' ? 'sm:col-span-4' : 'sm:col-span-4'}`}>
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {form.loai === 'MAT' 
                    ? (t('documents_ui.formModal.confidentialDate') || 'Ngày lưu văn bản mật') 
                    : form.loai === 'DI' 
                    ? (t('documents_ui.formModal.issueDate') || 'Ngày ban hành') 
                    : (t('documents_ui.formModal.receivedDate') || 'Ngày đến')} <span className="text-danger">*</span>
                </label>
                <input
                  type="date"
                  value={form.ngay_den}
                  onChange={e => setForm({ ...form, ngay_den: e.target.value })}
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                  required
                />
              </div>

              {/* Số, ký hiệu */}
              <div className={`col-span-12 ${form.loai === 'MAT' ? 'sm:col-span-5' : 'sm:col-span-3'}`}>
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {form.loai === 'MAT' ? (t('documents_ui.formModal.confidentialCode') || 'Số, ký hiệu VB mật') : (t('documents_ui.formModal.refCode') || 'Số, ký hiệu')} <span className="text-danger">*</span>
                </label>
                <input
                  value={form.so_hieu}
                  onChange={e => setForm({ ...form, so_hieu: e.target.value })}
                  placeholder={form.loai === 'MAT' ? 'VD: 01/BC-MẬT' : 'VD: 125/BGDDT-VP'}
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main font-medium placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                  required
                />
              </div>

              {/* Ngày văn bản */}
              <div className="col-span-12 sm:col-span-4">
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {t('documents_ui.formModal.docDateOnPaper') || 'Ngày ban hành trên VB'}
                </label>
                <input
                  type="date"
                  value={form.ngay_van_ban}
                  onChange={e => setForm({ ...form, ngay_van_ban: e.target.value })}
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                />
              </div>

              {/* Danh mục hồ sơ */}
              <div className="col-span-12 sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-secondary mb-1.5 flex items-center justify-between">
                  <span>{t('documents_ui.formModal.dossierCatalog') || 'Danh mục hồ sơ'} <span className="text-rose-500 font-bold">*</span></span>
                  {form.loai !== 'DEN' && (
                    <span className="text-[10px] text-primary font-medium">{t('documents_ui.formModal.internalBadge') || 'Nội bộ'}</span>
                  )}
                </label>
                {form.loai === 'DEN' ? (
                  <input
                    type="text"
                    value={form.danh_muc_ho_so}
                    onChange={e => {
                      const newFolder = e.target.value;
                      setForm({
                        ...form,
                        danh_muc_ho_so: newFolder,
                        ten_loai_van_ban: newFolder.trim() ? form.ten_loai_van_ban : '',
                      });
                    }}
                    placeholder={t('documents_ui.formModal.dossierPlaceholderInbound') || 'Nhập danh mục hồ sơ (VD: Hồ sơ công văn đến)...'}
                    className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                    required
                  />
                ) : (
                  <div className="relative w-full max-w-full min-w-0">
                    <Select
                      nativeSelect
                      title="Chọn danh mục hồ sơ"
                      value={form.danh_muc_ho_so}
                      onChange={newFolder => {
                        setForm({
                          ...form,
                          danh_muc_ho_so: newFolder,
                          ten_loai_van_ban: '', // Khóa nghiệp vụ: Reset loại văn bản để bắt buộc chọn lại theo hồ sơ mới
                        });
                      }}
                      options={formDossierOptions}
                      placeholder={t('documents_ui.formModal.dossierSelectPlaceholder') || '-- Chọn danh mục hồ sơ nội bộ --'}
                      size="md"
                      searchable={formDossierOptions.length > 5}
                    />
                  </div>
                )}
              </div>

              {/* Loại văn bản */}
              <div className="col-span-12 sm:col-span-4 min-w-0">
                <label className="block text-xs font-semibold text-secondary mb-1.5 flex items-center justify-between">
                  <span>{t('documents_ui.formModal.docType') || 'Loại văn bản'} <span className="text-rose-500 font-bold">*</span></span>
                  {!form.danh_muc_ho_so?.trim() ? (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-medium italic flex items-center gap-1">
                      <i className="fa-solid fa-lock text-[9px]" /> {t('documents_ui.formModal.needDossierFirst') || 'Cần nhập hồ sơ trước'}
                    </span>
                  ) : (
                    form.loai !== 'DEN' ? (
                      <span className="text-[10px] text-primary font-medium">{t('documents_ui.formModal.bySelectedDossier') || 'Theo hồ sơ đã chọn'}</span>
                    ) : (
                      <span className="text-[10px] text-muted italic">{t('documents_ui.formModal.freeText') || 'Gõ tay tự do'}</span>
                    )
                  )}
                </label>
                {form.loai === 'DEN' ? (
                  <input
                    type="text"
                    disabled={!form.danh_muc_ho_so?.trim()}
                    value={form.ten_loai_van_ban}
                    onChange={e => setForm({ ...form, ten_loai_van_ban: e.target.value })}
                    placeholder={!form.danh_muc_ho_so?.trim() 
                      ? (t('documents_ui.formModal.docTypePromptInbound') || '— Vui lòng nhập Danh mục hồ sơ trước —') 
                      : (t('documents_ui.formModal.docTypePlaceholderInbound') || 'Nhập loại văn bản (VD: Công văn, Quyết định...)')}
                    className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-hover/60"
                    required
                  />
                ) : (
                  <div className="relative w-full max-w-full min-w-0">
                    <Select
                      nativeSelect
                      disabled={!form.danh_muc_ho_so?.trim()}
                      title="Chọn loại văn bản"
                      value={form.ten_loai_van_ban}
                      onChange={newType => setForm({ ...form, ten_loai_van_ban: newType })}
                      options={formDocTypeOptions}
                      placeholder={!form.danh_muc_ho_so?.trim()
                        ? (t('documents_ui.formModal.docTypePromptSelect') || '— Vui lòng chọn danh mục hồ sơ trước —')
                        : (t('documents_ui.formModal.docTypeSelectPlaceholder') || '-- Chọn loại văn bản --')}
                      size="md"
                      searchable={formDocTypeOptions.length > 7}
                    />
                  </div>
                )}
              </div>

              {/* Phạm vi lưu hành (Issue #82) */}
              <div className="col-span-12 sm:col-span-4">
                <label className="block text-xs font-semibold text-secondary mb-1.5 flex items-center justify-between">
                  <span>{t('documents_ui.formModal.scope') || 'Phạm vi lưu hành'}</span>
                  {(form.pham_vi === 'HAN_CHE' || form.loai === 'MAT') && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 font-bold uppercase">
                      {t('documents_ui.formModal.scopeRestricted') || 'Hạn chế'}
                    </span>
                  )}
                </label>
                {form.loai === 'MAT' ? (
                  <div
                    className="w-full h-10 text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main flex items-center justify-between opacity-80 cursor-not-allowed select-none"
                    title="Văn bản mật bắt buộc lưu hành ở phạm vi hạn chế"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                      <span className="text-xs truncate font-medium">
                        {t('documents_ui.formModal.scopeConfidentialOnly') || 'Hạn chế (Chỉ người nhận xem)'}
                      </span>
                    </div>
                    <i className="fa-solid fa-lock text-xs text-muted/60 shrink-0" />
                  </div>
                ) : (
                  <div className="relative" ref={scopeDropdownRef}>
                    <button
                      type="button"
                      disabled={Boolean(initial?.id) && !isAdmin}
                      onClick={() => setIsScopeDropdownOpen((prev) => !prev)}
                      className={`w-full h-10 text-sm bg-surface border rounded-xl px-3 py-2 flex items-center justify-between text-left transition-fast ${
                        Boolean(initial?.id) && !isAdmin
                          ? 'opacity-60 cursor-not-allowed border-border-subtle'
                          : 'cursor-pointer hover:border-border-subtle/80 focus:outline-none'
                      } ${isScopeDropdownOpen ? 'border-primary ring-1 ring-primary' : 'border-border-subtle'}`}
                      title={
                        Boolean(initial?.id) && !isAdmin
                          ? (t('documents_ui.formModal.scopeAdminOnlyTooltip') || 'Chỉ Quản trị viên (Admin) mới có quyền thay đổi phạm vi lưu hành của văn bản sau khi thêm.')
                          : 'Chọn phạm vi lưu hành'
                      }
                    >
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            form.pham_vi === 'HAN_CHE' ? 'bg-rose-500' : 'bg-blue-500'
                          }`}
                        />
                        <span className="truncate text-main text-xs font-medium">
                          {form.pham_vi === 'HAN_CHE'
                            ? (t('documents_ui.formModal.scopeRestrictedOption') || 'Hạn chế (Chỉ người nhận xem)')
                            : (t('documents_ui.formModal.scopeInternal') || 'Nội bộ (Toàn cơ quan)')}
                        </span>
                      </div>
                      <i
                        className={`fa-solid fa-chevron-down text-muted text-xs transition-transform duration-200 shrink-0 ml-2 ${
                          isScopeDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {isScopeDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-border-subtle rounded-xl shadow-2xl z-30 p-1.5 space-y-1 animate-fadeIn">
                        {/* Option 1: Nội bộ */}
                        <button
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              pham_vi: 'NOI_BO',
                              nhom_quyen: [],
                            }));
                            setReplacementSuggestions([]);
                            setIsScopeDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-fast cursor-pointer ${
                            form.pham_vi === 'NOI_BO'
                              ? 'bg-blue-500/10 text-blue-600 font-semibold'
                              : 'text-secondary hover:bg-hover hover:text-main'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" />
                            <span className="truncate">{t('documents_ui.formModal.scopeInternal') || 'Nội bộ (Toàn cơ quan)'}</span>
                          </div>
                          {form.pham_vi === 'NOI_BO' && <i className="fa-solid fa-check text-xs text-blue-600 shrink-0" />}
                        </button>

                        {/* Option 2: Hạn chế */}
                        <button
                          type="button"
                          disabled={!canAddHanChe && form.pham_vi !== 'HAN_CHE'}
                          onClick={() => {
                            setForm((prev) => ({
                              ...prev,
                              pham_vi: 'HAN_CHE',
                              gui_mail_toan_he_thong: false,
                            }));
                            setReplacementSuggestions([]);
                            setIsScopeDropdownOpen(false);
                          }}
                          title={
                            !canAddHanChe && form.pham_vi !== 'HAN_CHE'
                              ? (t('documents_ui.formModal.scopeRestrictedNoPermission') || 'Bạn chưa được cấp quyền thêm văn bản hạn chế.')
                              : undefined
                          }
                          className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-fast ${
                            !canAddHanChe && form.pham_vi !== 'HAN_CHE'
                              ? 'opacity-50 cursor-not-allowed text-muted'
                              : form.pham_vi === 'HAN_CHE'
                              ? 'bg-rose-500/10 text-rose-600 font-semibold cursor-pointer'
                              : 'text-secondary hover:bg-hover hover:text-main cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 truncate">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                            <span className="truncate">{t('documents_ui.formModal.scopeRestrictedOption') || 'Hạn chế (Chỉ người nhận xem)'}</span>
                          </div>
                          {form.pham_vi === 'HAN_CHE' && <i className="fa-solid fa-check text-xs text-rose-600 shrink-0" />}
                        </button>
                      </div>
                    )}
                    {/* Accessible/form-compatible select for screen readers and automated tests */}
                    <select
                      aria-label="Phạm vi lưu hành"
                      className="sr-only"
                      tabIndex={-1}
                      value={form.pham_vi}
                      disabled={!canEditGeneral}
                      onChange={(e) => {
                        const val = e.target.value as 'NOI_BO' | 'HAN_CHE';
                        setForm((prev) => ({
                          ...prev,
                          pham_vi: val,
                          ...(val === 'HAN_CHE' ? { gui_mail_toan_he_thong: false } : { nhom_quyen: [] }),
                        }));
                        setReplacementSuggestions([]);
                      }}
                    >
                      <option value="NOI_BO">
                        {t('documents_ui.formModal.scopeInternal') || 'Nội bộ (Toàn cơ quan)'}
                      </option>
                      <option
                        value="HAN_CHE"
                        disabled={!canAddHanChe && form.pham_vi !== 'HAN_CHE'}
                        title={
                          !canAddHanChe && form.pham_vi !== 'HAN_CHE'
                            ? (t('documents_ui.formModal.scopeRestrictedNoPermission') || 'Bạn chưa được cấp quyền thêm văn bản hạn chế.')
                            : undefined
                        }
                      >
                        {t('documents_ui.formModal.scopeRestrictedOption') || 'Hạn chế (Chỉ người nhận xem)'}
                      </option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </fieldset>

          {/* PHẦN 2: NGUỒN BAN HÀNH & NỘI DUNG VĂN BẢN */}
          <fieldset disabled={!canEditGeneral} className={`bg-canvas/40 border border-border-subtle rounded-xl p-4 sm:p-5 space-y-3.5 ${!canEditGeneral ? 'opacity-70' : ''}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle/60 gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-indigo-500/10 text-indigo-600 flex items-center justify-center text-xs font-bold shrink-0">
                  <i className="fa-solid fa-building-columns" />
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-main m-0 truncate">
                  {t('documents_ui.formModal.section2Title') || '2. Nguồn ban hành & Nội dung văn bản'}
                </h4>
              </div>
              <span className="text-xs text-muted shrink-0 text-right">{t('documents_ui.formModal.section2Subtitle') || 'Cơ quan gửi & Trích yếu'}</span>
            </div>

            <div className="space-y-3.5">
              {/* Cơ quan ban hành (Phân định rõ Văn bản Đến vs Văn bản Đi & Mật theo CSDL) */}
              {form.loai === 'DEN' ? (
                <div>
                  <label className="block text-xs font-semibold text-secondary mb-1.5">
                    {t('documents_ui.formModal.issuerInbound') || 'Cơ quan / Đơn vị ban hành'} <span className="text-danger">*</span>
                  </label>
                  <input
                    value={form.noi_ban_hanh}
                    onChange={e => setForm({ ...form, noi_ban_hanh: e.target.value })}
                    placeholder={t('documents_ui.formModal.issuerInboundPlaceholder') || 'Ví dụ: Bộ Giáo dục và Đào tạo, UBND Thành phố Hồ Chí Minh, ...'}
                    className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                    required
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="block text-xs font-semibold text-secondary m-0">
                      {t('documents_ui.formModal.issuerOutbound') || 'Đơn vị ban hành (Phòng / Ban nội bộ)'} <span className="text-danger">*</span>
                    </label>
                    <span className="text-[10px] text-muted hidden sm:inline">
                      {t('documents_ui.formModal.multipleUnitsHint') || '(Có thể chọn nhiều đơn vị)'}
                    </span>
                  </div>

                  {/* Thanh tìm kiếm chứa trực tiếp các thẻ phòng ban đã chọn */}
                  <div className="relative" ref={unitDropdownRef}>
                    <div
                      className="w-full min-h-[42px] bg-surface border border-border-subtle rounded-xl p-1.5 flex flex-wrap items-center gap-1.5 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary transition-fast cursor-text"
                      onClick={() => {
                        unitSearchInputRef.current?.focus();
                        setIsUnitDropdownOpen(true);
                      }}
                    >
                      <div className="pl-1.5 text-muted text-xs pointer-events-none">
                        <i className="fa-solid fa-building-columns text-primary/70" />
                      </div>

                      {/* Các phòng ban đã chọn hiện NGAY TRÊN THANH TÌM KIẾM */}
                      {selectedUnitsList.map(unitName => (
                        <span
                          key={unitName}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 border border-primary/20 text-primary text-xs font-medium animate-fadeIn shrink-0"
                        >
                          <span>{unitName}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveUnit(unitName);
                            }}
                            className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-rose-500/20 hover:text-rose-600 transition-fast text-[11px] ml-0.5 cursor-pointer"
                            title={`Bỏ chọn ${unitName}`}
                          >
                            <i className="fa-solid fa-xmark text-[10px]" />
                          </button>
                        </span>
                      ))}

                      {/* Ô gõ tìm kiếm co dãn tự nhiên ngay sau các thẻ */}
                      <input
                        ref={unitSearchInputRef}
                        type="text"
                        value={unitSearch}
                        onChange={e => {
                          setUnitSearch(e.target.value);
                          setIsUnitDropdownOpen(true);
                        }}
                        onFocus={() => setIsUnitDropdownOpen(true)}
                        placeholder={selectedUnitsList.length === 0 ? "Tìm kiếm và chọn phòng / ban..." : "Gõ để tìm thêm..."}
                        className="flex-1 min-w-[130px] bg-transparent text-sm text-main placeholder:text-muted focus:outline-none px-2 py-0.5"
                      />

                      {/* Nút xóa nhanh / toggle danh sách */}
                      <div className="ml-auto flex items-center gap-1 pr-1">
                        {unitSearch ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUnitSearch('');
                              setIsUnitDropdownOpen(true);
                            }}
                            className="text-muted hover:text-main text-xs p-1 cursor-pointer"
                            title="Xóa chữ tìm kiếm"
                          >
                            <i className="fa-solid fa-xmark text-xs" />
                          </button>
                        ) : selectedUnitsList.length > 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleClearAllUnits();
                            }}
                            className="text-[11px] text-muted hover:text-rose-500 transition-fast px-1 cursor-pointer"
                            title="Bỏ chọn tất cả"
                          >
                            <i className="fa-solid fa-xmark text-xs" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsUnitDropdownOpen(prev => !prev);
                          }}
                          className="text-muted hover:text-main text-xs p-1 cursor-pointer"
                          title="Đóng / mở danh sách"
                        >
                          <i className={`fa-solid fa-chevron-down text-[11px] transition-transform ${isUnitDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* Popover danh sách phòng ban: Sạch sẽ, không chữ rườm rà */}
                    {isUnitDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 bg-surface border border-border-subtle rounded-xl shadow-xl z-30 max-h-56 overflow-y-auto p-1.5 animate-fadeIn">
                        <div className="px-2.5 py-1 text-[11px] text-muted border-b border-border-subtle/50 mb-1">
                          {unitSearch.trim() ? (
                            <>Kết quả: <strong className="text-primary">{filteredUnits.length}</strong> phòng/ban</>
                          ) : (
                            <>Danh sách phòng/ban ({units.length}):</>
                          )}
                        </div>

                        {filteredUnits.length > 0 ? (
                          <div className="space-y-0.5">
                            {filteredUnits.map(u => {
                              const isChosen = selectedUnitsList.includes(u);
                              return (
                                <button
                                  key={u}
                                  type="button"
                                  onClick={() => {
                                    if (isChosen) {
                                      handleRemoveUnit(u);
                                    } else {
                                      handleAddUnit(u);
                                      setUnitSearch('');
                                    }
                                    unitSearchInputRef.current?.focus();
                                  }}
                                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-fast cursor-pointer ${
                                    isChosen
                                      ? 'bg-primary/10 text-primary font-semibold'
                                      : 'hover:bg-hover text-secondary hover:text-main'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0 pr-2">
                                    <i className={`fa-solid fa-building-columns text-[10px] ${isChosen ? 'text-primary' : 'text-muted'}`} />
                                    <span className="truncate">{u}</span>
                                  </div>
                                  {isChosen && (
                                    <i className="fa-solid fa-check text-primary text-xs shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3 text-center text-xs text-muted">
                            <i className="fa-solid fa-magnifying-glass text-muted/60 text-base mb-1 block" />
                            Không tìm thấy phòng/ban nào khớp với "<strong>{unitSearch}</strong>"
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Trích yếu nội dung */}
              <div>
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {t('documents_ui.formModal.summary') || 'Trích yếu nội dung văn bản'} <span className="text-danger">*</span>
                </label>
                <textarea
                  rows={3}
                  value={form.trich_yeu}
                  onChange={e => setForm({ ...form, trich_yeu: e.target.value })}
                  placeholder={t('documents_ui.formModal.summaryPlaceholder') || 'Nhập tóm tắt ngắn gọn mục đích và nội dung cốt lõi của văn bản...'}
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl p-3 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast resize-y"
                  required
                />
              </div>
            </div>
          </fieldset>

          {/* PHẦN 3: KÝ DUYỆT & HIỆU LỰC VĂN BẢN */}
          <div className="bg-canvas/40 border border-border-subtle rounded-xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle/60 gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-emerald-500/10 text-emerald-600 flex items-center justify-center text-xs font-bold shrink-0">
                  <i className="fa-solid fa-stamp" />
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-main m-0 truncate">
                  {t('documents_ui.formModal.section3Title') || '3. Ký duyệt & Hiệu lực văn bản'}
                </h4>
              </div>
              <span className="text-xs text-muted shrink-0 text-right">{t('documents_ui.formModal.section3Subtitle') || 'Thông tin người ký & Trạng thái pháp lý'}</span>
            </div>

            <div className="grid grid-cols-12 gap-3.5">
              {/* Người ký */}
              <div className="col-span-12 sm:col-span-6">
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {t('documents_ui.formModal.signer') || 'Người ký văn bản'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  disabled={!canEditGeneral} value={form.nguoi_ky}
                  onChange={e => setForm({ ...form, nguoi_ky: e.target.value })}
                  placeholder={t('documents_ui.formModal.signerPlaceholder') || 'Họ và tên người ký (VD: Nguyễn Văn A)'}
                  required
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                />
              </div>

              {/* Chức vụ */}
              <div className="col-span-12 sm:col-span-6">
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {t('documents_ui.formModal.position') || 'Chức vụ người ký'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  disabled={!canEditGeneral} value={form.chuc_vu}
                  onChange={e => setForm({ ...form, chuc_vu: e.target.value })}
                  placeholder={t('documents_ui.formModal.positionPlaceholder') || 'VD: Thứ trưởng, Giám đốc, Hiệu trưởng...'}
                  required
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                />
              </div>

              {/* Trạng thái hiệu lực (Hiển thị màu sắc động & hiệu ứng tương ứng với trạng thái) */}
              <div className="col-span-12 sm:col-span-6">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-secondary m-0">
                    {t('documents_ui.formModal.validityStatus') || 'Trạng thái hiệu lực'}
                  </label>
                  {form.hieu_luc === 'CON_HIEU_LUC' && (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {t('documents_ui.formModal.statusInEffect') || 'Đang áp dụng'}
                    </span>
                  )}
                  {form.hieu_luc === 'CON_HIEU_LUC_1_PHAN' && (
                    <span className="text-xs font-semibold text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse" />
                      {t('documents_ui.formModal.statusPartiallyInEffect') || 'Hiệu lực 1 phần'}
                    </span>
                  )}
                  {form.hieu_luc === 'HET_HIEU_LUC' && (
                    <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                      {t('documents_ui.formModal.statusExpired') || 'Hết giá trị'}
                    </span>
                  )}
                </div>

                <div>
                  <div className="relative" ref={hieuLucDropdownRef}>
                    <button
                      type="button"
                      disabled={!canModifyHieuLuc}
                      title={!canModifyHieuLuc ? (t('documents_ui.formModal.noHieuLucPermission') || 'Chỉ Quản trị viên hoặc người có quyền sửa/đổi hiệu lực mới được phép thay đổi') : undefined}
                      onClick={() => {
                        if (canModifyHieuLuc) {
                          setIsHieuLucDropdownOpen(prev => !prev);
                        }
                      }}
                      className={`w-full text-sm rounded-xl px-3 py-2 font-semibold transition-all duration-200 border flex items-center justify-between text-left ${
                        !canModifyHieuLuc
                          ? 'opacity-65 cursor-not-allowed bg-slate-100 dark:bg-slate-800 border-border-subtle text-muted'
                          : form.hieu_luc === 'CON_HIEU_LUC'
                          ? `cursor-pointer bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 focus:outline-none shadow-xs ${isHieuLucDropdownOpen ? 'ring-1 ring-emerald-500' : ''}`
                          : form.hieu_luc === 'CON_HIEU_LUC_1_PHAN'
                          ? `cursor-pointer bg-purple-500/10 border-purple-500/40 text-purple-700 dark:text-purple-400 focus:outline-none shadow-xs ${isHieuLucDropdownOpen ? 'ring-1 ring-purple-500' : ''}`
                          : `cursor-pointer bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-400 focus:outline-none shadow-xs ${isHieuLucDropdownOpen ? 'ring-1 ring-rose-500' : ''}`
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="relative flex h-2.5 w-2.5 shrink-0">
                          {form.hieu_luc === 'CON_HIEU_LUC' && (
                            <>
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                            </>
                          )}
                          {form.hieu_luc === 'CON_HIEU_LUC_1_PHAN' && (
                            <>
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75" />
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-purple-500" />
                            </>
                          )}
                          {(form.hieu_luc === 'HET_HIEU_LUC' || form.hieu_luc === 'HET_VA_THAY_THE') && (
                            <span className="inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                          )}
                        </span>
                        <span className="truncate">
                          {form.hieu_luc === 'CON_HIEU_LUC'
                            ? (t('documents_ui.formModal.statusActive') || 'Còn hiệu lực')
                            : form.hieu_luc === 'CON_HIEU_LUC_1_PHAN'
                            ? (t('documents_ui.formModal.statusPartiallyActive') || 'Còn hiệu lực 1 phần')
                            : (t('documents_ui.formModal.statusInactive') || 'Hết hiệu lực')}
                        </span>
                      </div>
                      <i className={`fa-solid fa-chevron-down text-xs transition-transform duration-200 ml-2 shrink-0 ${isHieuLucDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {isHieuLucDropdownOpen && canModifyHieuLuc && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-border-subtle rounded-xl shadow-2xl z-30 overflow-hidden animate-fadeIn p-1 space-y-0.5">
                        {[
                          {
                            val: 'CON_HIEU_LUC' as const,
                            label: t('documents_ui.formModal.statusActive') || 'Còn hiệu lực',
                            dot: 'bg-emerald-500',
                            activeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30',
                            hoverClass: 'hover:bg-emerald-500/10 text-secondary hover:text-main',
                          },
                          {
                            val: 'CON_HIEU_LUC_1_PHAN' as const,
                            label: t('documents_ui.formModal.statusPartiallyActive') || 'Còn hiệu lực 1 phần',
                            dot: 'bg-purple-500',
                            activeClass: 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/30',
                            hoverClass: 'hover:bg-purple-500/10 text-secondary hover:text-main',
                          },
                          {
                            val: 'HET_HIEU_LUC' as const,
                            label: t('documents_ui.formModal.statusInactive') || 'Hết hiệu lực',
                            dot: 'bg-rose-500',
                            activeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30',
                            hoverClass: 'hover:bg-rose-500/10 text-secondary hover:text-main',
                          },
                        ].map(opt => {
                          const isSelected = (form.hieu_luc === 'HET_VA_THAY_THE' ? 'HET_HIEU_LUC' : form.hieu_luc) === opt.val;
                          return (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => {
                                setForm(prev => ({
                                  ...prev,
                                  hieu_luc: opt.val,
                                  ngay_het_hieu_luc: opt.val === 'CON_HIEU_LUC' ? '' : prev.ngay_het_hieu_luc,
                                  link_thay_the: (opt.val === 'CON_HIEU_LUC' && !isReplacingOther) ? '' : prev.link_thay_the,
                                }));
                                if (opt.val === 'CON_HIEU_LUC' && !isReplacingOther) {
                                  setShowReplacementDropdown(false);
                                }
                                setIsHieuLucDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition-fast cursor-pointer ${
                                isSelected ? opt.activeClass : opt.hoverClass
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className={`inline-flex rounded-full h-2.5 w-2.5 shrink-0 ${opt.dot}`} />
                                <span className="truncate">{opt.label}</span>
                              </div>
                              {isSelected && <i className="fa-solid fa-check text-xs text-primary shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {!canModifyHieuLuc && (
                    <p className="text-[11px] text-muted mt-1 italic flex items-center gap-1">
                      <i className="fa-solid fa-lock text-[10px]" />
                      {t('documents_ui.formModal.noHieuLucPermission') || 'Chỉ Quản trị viên hoặc người có quyền sửa/đổi hiệu lực mới được phép thay đổi'}
                    </p>
                  )}
                </div>
              </div>

              {/* Ngày hết hiệu lực */}
              <div className="col-span-12 sm:col-span-6">
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  {t('documents_ui.formModal.expirationDate') || 'Ngày hết hiệu lực'} <span className="text-muted font-normal text-xs">{t('documents_ui.formModal.optional') || '(Tùy chọn)'}</span>
                </label>
                <input
                  type="date"
                  disabled={!canModifyHieuLuc}
                  title={!canModifyHieuLuc ? (t('documents_ui.formModal.noHieuLucPermission') || 'Chỉ Quản trị viên hoặc người có quyền sửa/đổi hiệu lực mới được phép thay đổi') : undefined}
                  value={form.ngay_het_hieu_luc}
                  onChange={e => setForm({ ...form, ngay_het_hieu_luc: e.target.value })}
                  className={`w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast ${
                    !canModifyHieuLuc ? 'opacity-65 cursor-not-allowed bg-slate-100 dark:bg-slate-800' : ''
                  }`}
                />
              </div>

              {/* Tùy chọn thay thế cho văn bản khác khi trạng thái Còn hiệu lực hoặc Còn hiệu lực 1 phần */}
              {(form.hieu_luc === 'CON_HIEU_LUC' || form.hieu_luc === 'CON_HIEU_LUC_1_PHAN') && (
                <div className="col-span-12 pt-1">
                  <label className={`inline-flex items-center gap-2 select-none ${!canModifyHieuLuc ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      disabled={!canModifyHieuLuc}
                      checked={isReplacingOther}
                      onChange={e => {
                        setIsReplacingOther(e.target.checked);
                        if (!e.target.checked) {
                          setForm(prev => ({ ...prev, link_thay_the: '' }));
                          setSelectedReplacementDocs([]);
                          setShowReplacementDropdown(false);
                        }
                      }}
                      className="w-4 h-4 text-primary rounded border-border-subtle focus:ring-primary/20 transition-fast"
                    />
                    <span className="text-xs font-semibold text-main">
                      <i className="fa-solid fa-repeat text-primary mr-1" />
                      {t('documents_ui.formModal.replacesOtherCheckbox') || 'Văn bản này thay thế cho văn bản khác trong hệ thống'}
                    </span>
                  </label>
                </div>
              )}

              {/* Link văn bản thay thế (Hỗ trợ 1-nhiều văn bản, phân hệ & phạm vi riêng biệt) */}
              {(isReplacingOther || form.hieu_luc === 'CON_HIEU_LUC_1_PHAN' || Boolean(form.link_thay_the)) && (
                <div className="col-span-12 animate-in fade-in duration-150" ref={replacementDropdownRef}>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                    <label className="block text-xs font-semibold text-warning-text m-0">
                      <i className="fa-solid fa-link mr-1.5" />
                      {isReplacingOther || form.hieu_luc === 'CON_HIEU_LUC' || form.hieu_luc === 'CON_HIEU_LUC_1_PHAN'
                        ? 'Văn bản bị thay thế (Số hiệu hoặc liên kết) *'
                        : 'Văn bản mới thay thế (Số hiệu hoặc liên kết) *'}
                    </label>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-md bg-warning/15 text-warning-text font-medium text-[11px]">
                        {form.loai === 'DI' ? 'Hệ VB Đi' : form.loai === 'MAT' ? 'Hệ VB Mật' : 'Hệ VB Đến'} • {form.pham_vi === 'HAN_CHE' ? 'Phạm vi Hạn chế' : 'Phạm vi Nội bộ'}
                      </span>
                      <span className="text-muted hidden sm:inline text-[11px]">
                        (Chọn một hoặc nhiều văn bản)
                      </span>
                    </div>
                  </div>

                  {/* Danh sách các văn bản đã chọn dạng Chip Tags (Giải pháp 2: 1 văn bản chính + Hộp thoại xem danh sách) */}
                  {selectedSoHieus.length > 0 && (
                    <div className="mb-2 p-2.5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl transition-all duration-200">
                      <div className="flex items-center justify-between gap-2 mb-1.5 pb-1 border-b border-emerald-500/20 text-xs">
                        <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                          <i className="fa-solid fa-layer-group text-emerald-600" />
                          <span>Đã chọn ({selectedSoHieus.length}):</span>
                        </span>
                        {selectedSoHieus.length > 1 && canModifyHieuLuc && (
                          <button
                            type="button"
                            onClick={handleClearAllReplacementDocs}
                            className="text-[11px] text-muted hover:text-danger hover:underline pl-1 cursor-pointer"
                            title="Xóa tất cả các văn bản đã chọn"
                          >
                            Xóa tất cả
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 p-0.5">
                        {/* 1. Luôn hiển thị văn bản đầu tiên */}
                        {(() => {
                          const firstSh = selectedSoHieus[0];
                          const parsedFirst = parseReplacementString(firstSh);
                          const matchedDoc = selectedReplacementDocs.find(
                            d => matchDocWithReplacement(d, firstSh)
                          );
                          const displayStt = matchedDoc?.so_thu_tu ?? matchedDoc?.so_den ?? parsedFirst.stt;
                          const displayExtra = matchedDoc?.noi_ban_hanh || parsedFirst.extraInfo;
                          const isDen = (form.loai || defaultLoai || 'DEN') === 'DEN';
                          return (
                            <span
                              key={firstSh}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-medium shadow-xs animate-in fade-in max-w-full"
                            >
                              <i className="fa-solid fa-file-circle-check text-emerald-600 text-[11px] shrink-0" />
                              <strong className="font-mono text-emerald-800 dark:text-emerald-200 shrink-0">{parsedFirst.baseSoHieu}</strong>
                              {displayStt && (
                                <span
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 font-bold font-mono"
                                  title={`${isDen ? 'Số đến' : 'Số đi'}: #${displayStt}`}
                                >
                                  #{displayStt}
                                </span>
                              )}
                              {displayExtra && (
                                <span className="max-w-[150px] sm:max-w-[200px] truncate text-muted text-[11px]" title={displayExtra}>
                                  ({displayExtra})
                                </span>
                              )}
                              {matchedDoc?.trich_yeu && (
                                <span className="max-w-[180px] sm:max-w-[240px] truncate text-muted/80 text-[11px]" title={matchedDoc.trich_yeu}>
                                  - {matchedDoc.trich_yeu}
                                </span>
                              )}
                              {canModifyHieuLuc && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveReplacementDoc(firstSh)}
                                  className="text-muted hover:text-danger hover:bg-danger/10 rounded-full w-4 h-4 flex items-center justify-center transition-colors ml-0.5 cursor-pointer shrink-0"
                                  title={`Bỏ chọn ${parsedFirst.baseSoHieu}`}
                                >
                                  <i className="fa-solid fa-xmark text-[10px]" />
                                </button>
                              )}
                            </span>
                          );
                        })()}

                        {/* 2. Nếu có nhiều hơn 1 văn bản: Nút mở Hộp thoại danh sách chi tiết (Giải pháp 2) */}
                        {selectedSoHieus.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplacementListPage(1);
                              setIsReplacementListModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 transition-all cursor-pointer shadow-2xs hover:-translate-y-[0.5px]"
                            title="Bấm để mở hộp thoại xem và quản lý danh sách các văn bản đã chọn"
                          >
                            <i className="fa-solid fa-layer-group text-[11px]" />
                            <span>+{selectedSoHieus.length - 1} văn bản khác</span>
                            <i className="fa-solid fa-arrow-up-right-from-square text-[9px] text-emerald-700/70" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Thanh tìm kiếm & chọn văn bản dạng Multi-Select Tag Input */}
                  <div className="relative" ref={replacementDropdownRef}>
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-xs pointer-events-none">
                      <i className="fa-solid fa-magnifying-glass" />
                    </div>

                    <input
                      type="text"
                      disabled={!canModifyHieuLuc}
                      value={replacementSearchText}
                      onChange={e => handleReplacementSearchChange(e.target.value)}
                      onKeyDown={handleReplacementKeyDown}
                      onFocus={handleReplacementInputFocus}
                      placeholder={
                        !canModifyHieuLuc
                          ? (t('documents_ui.formModal.noHieuLucPermission') || 'Không có quyền thay đổi văn bản thay thế')
                          : selectedSoHieus.length > 0
                          ? "Gõ số hiệu hoặc trích yếu để chọn thêm văn bản khác..."
                          : "Nhập số hiệu văn bản (VD: 88/QĐ-SNN), trích yếu để tìm kiếm..."
                      }
                      className={`w-full text-sm bg-surface border border-warning-border rounded-xl pl-9 pr-9 py-2 text-main placeholder:text-muted focus:outline-none focus:border-warning focus:ring-1 focus:ring-warning transition-fast ${
                        !canModifyHieuLuc ? 'opacity-65 cursor-not-allowed bg-slate-100 dark:bg-slate-800' : ''
                      }`}
                      autoComplete="off"
                    />

                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                      {isSearchingReplacement && (
                        <i className="fa-solid fa-circle-notch fa-spin text-warning-text text-xs" />
                      )}
                      {replacementSearchText && !isSearchingReplacement && (
                        <button
                          type="button"
                          onClick={() => {
                            setReplacementSearchText('');
                            searchReplacementDocs('');
                          }}
                          className="text-muted hover:text-danger p-0.5 rounded transition-colors"
                          title="Xóa nội dung tìm kiếm"
                        >
                          <i className="fa-solid fa-xmark text-xs" />
                        </button>
                      )}
                    </div>

                    {/* Danh sách văn bản gợi ý dạng Panel mở rộng liền mạch (Inline Accordion) */}
                    {showReplacementDropdown && (
                      <div className="relative mt-2 bg-surface border border-border-subtle rounded-xl shadow-md overflow-hidden max-h-64 overflow-y-auto animate-in fade-in duration-150">
                        <div className="px-3 py-2 bg-canvas/90 border-b border-border-subtle/80 flex items-center justify-between text-xs font-semibold text-secondary sticky top-0 backdrop-blur-sm z-10">
                          <span className="flex items-center gap-1.5">
                            <i className="fa-solid fa-list-check text-primary" />
                            {replacementSearchText.trim() ? (
                              <>Kết quả tìm kiếm ({replacementSuggestions.length})</>
                            ) : (
                              <>Văn bản phù hợp trong hệ thống ({replacementSuggestions.length})</>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-muted hidden sm:inline">
                              Hệ: <strong>{form.loai === 'DI' ? 'VB Đi' : 'VB Đến'}</strong> • Phạm vi: <strong>{form.pham_vi === 'HAN_CHE' ? 'Hạn chế' : 'Nội bộ'}</strong>
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowReplacementDropdown(false);
                              }}
                              className="px-2 py-0.5 rounded text-[11px] text-muted hover:text-main hover:bg-canvas transition-colors border border-border-subtle flex items-center gap-1"
                              title="Đóng danh sách gợi ý"
                            >
                              <i className="fa-solid fa-xmark text-[10px]" />
                              <span>Đóng</span>
                            </button>
                          </div>
                        </div>

                        {replacementSuggestions.length > 0 ? (
                          <div className="divide-y divide-border-subtle/40">
                            {replacementSuggestions.map(doc => {
                              const isSelected = selectedSoHieus.some(
                                s => matchDocWithReplacement(doc, s)
                              );
                              return (
                                <div
                                  key={doc.id}
                                  onClick={() => handleToggleReplacementDoc(doc)}
                                  className={`p-3 cursor-pointer transition-colors group text-left flex items-start gap-2.5 ${
                                    isSelected ? 'bg-primary/10 hover:bg-primary/15' : 'hover:bg-primary/5'
                                  }`}
                                >
                                  <div className="mt-0.5 shrink-0">
                                    <div
                                      className={`w-4 h-4 rounded flex items-center justify-center text-[10px] transition-colors ${
                                        isSelected
                                          ? 'bg-emerald-600 text-white font-bold'
                                          : 'border border-border-subtle group-hover:border-primary text-transparent'
                                      }`}
                                    >
                                      <i className="fa-solid fa-check" />
                                    </div>
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2 mb-1">
                                      <div className="flex items-center gap-2">
                                        <span className={`font-semibold text-xs font-mono group-hover:underline ${isSelected ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-primary'}`}>
                                          {doc.so_hieu}
                                        </span>
                                        {doc.so_thu_tu && (
                                          <span
                                            className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-700 dark:text-blue-300 font-bold font-mono"
                                            title={`${form.loai === 'DI' ? 'Số đi' : 'Số đến'}: #${doc.so_thu_tu}`}
                                          >
                                            #{doc.so_thu_tu}
                                          </span>
                                        )}
                                        {doc.loai_display && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/20 text-secondary font-medium">
                                            {doc.loai_display}
                                          </span>
                                        )}
                                        {isSelected && (
                                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-semibold">
                                            ✓ Đã chọn
                                          </span>
                                        )}
                                      </div>
                                      {(doc.ngay_ban_hanh || doc.ngay_den) && (
                                        <span className="text-[11px] text-muted font-mono">
                                          {new Date(doc.ngay_ban_hanh || doc.ngay_den!).toLocaleDateString('vi-VN')}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-main line-clamp-2 m-0 group-hover:text-primary transition-colors leading-relaxed">
                                      {doc.trich_yeu}
                                    </p>
                                    {doc.noi_ban_hanh && (
                                      <div className="text-[11px] text-muted mt-1 flex items-center gap-1.5">
                                        <i className="fa-solid fa-building text-[10px]" />
                                        <span className="truncate">{doc.noi_ban_hanh}</span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : !isSearchingReplacement ? (
                          <div className="p-4 text-center text-xs text-muted space-y-1">
                            <i className="fa-solid fa-circle-info text-muted text-sm block" />
                            <div>
                              Không tìm thấy văn bản phù hợp trong hệ thống ({form.loai === 'DI' ? 'Văn bản Đi' : 'Văn bản Đến'} - {form.pham_vi === 'HAN_CHE' ? 'Hạn chế' : 'Nội bộ'}). Vui lòng chọn số hiệu văn bản có sẵn trong danh mục.
                            </div>
                            <div className="text-[11px] text-muted/70">
                              Chỉ được phép liên kết thay thế văn bản cùng phân hệ và cùng phạm vi lưu hành.
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Phương án 2: Checkbox xác nhận tự động cập nhật văn bản liên quan */}
                  <div className="mt-2.5 p-2.5 bg-surface border border-border-subtle rounded-xl flex items-center justify-between gap-2 select-none">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-main m-0">
                      <input
                        type="checkbox"
                        checked={autoUpdateReplaced}
                        onChange={e => setAutoUpdateReplaced(e.target.checked)}
                        className="w-4 h-4 text-primary rounded border-border-subtle focus:ring-primary/20 transition-fast"
                      />
                      <span>
                        {isReplacingOther || form.hieu_luc === 'CON_HIEU_LUC' || form.hieu_luc === 'CON_HIEU_LUC_1_PHAN' ? (
                          <>Tự động cập nhật {selectedSoHieus.length > 1 ? `tất cả ${selectedSoHieus.length} văn bản cũ` : 'văn bản cũ'} sang trạng thái <strong className="text-purple-600 dark:text-purple-400">Còn hiệu lực 1 phần</strong></>
                        ) : (
                          <>Tự động đồng bộ liên kết 2 chiều giữa các văn bản</>
                        )}
                      </span>
                    </label>
                    <span className="text-xs text-muted hidden sm:inline">(Tự động hóa)</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* PHẦN 4: PHÂN PHỐI XỬ LÝ & TỆP ĐÍNH KÈM */}
          <fieldset disabled={!canEditGeneral} className={`bg-canvas/40 border border-border-subtle rounded-xl p-4 sm:p-5 space-y-4 ${!canEditGeneral ? 'opacity-70' : ''}`}>
            <div className="flex items-center justify-between pb-2.5 border-b border-border-subtle/60 gap-4">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-6 h-6 rounded-md bg-amber-500/10 text-amber-600 flex items-center justify-center text-xs font-bold shrink-0">
                  <i className="fa-solid fa-share-nodes" />
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-main m-0 truncate">
                  {t('documents_ui.formModal.section4Title') || '4. Phân phối xử lý & Tệp đính kèm'}
                </h4>
              </div>
              <span className="text-xs text-muted shrink-0 text-right">{t('documents_ui.formModal.section4Subtitle') || 'Điều phối đơn vị & Tải lên tệp'}</span>
            </div>

            {form.pham_vi === 'HAN_CHE' && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center gap-2.5 text-xs text-amber-600 dark:text-amber-400">
                <i className="fa-solid fa-shield-halved text-sm shrink-0" />
                <span>
                  <strong>{t('documents_ui.formModal.restrictedDocLabel') || 'Văn bản hạn chế (Mật nội bộ)'}:</strong> {t('documents_ui.formModal.restrictedNotice') || 'Bắt buộc chọn ít nhất một cán bộ nhận / xử lý. Hệ thống tự động vô hiệu hóa tính năng gửi email toàn hệ thống và chỉ người nhận cùng người tạo mới có quyền xem.'}
                </span>
              </div>
            )}

            {/* Thanh chọn chế độ nguồn cán bộ (chỉ hiện cho Văn bản Hạn chế) */}
            {isRestrictedRecipients && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-surface border border-border-subtle rounded-xl">
                <span className="text-xs font-semibold text-secondary flex items-center gap-1.5 pl-1">
                  <i className="fa-solid fa-sliders text-primary text-xs" />
                  <span>Nguồn chọn cán bộ:</span>
                </span>
                <div className="inline-flex flex-wrap items-center gap-1 bg-canvas p-1 rounded-lg border border-border-subtle">
                  {([
                    { mode: 'unit' as RecipientSourceMode, label: 'Theo Đơn vị', icon: 'fa-building' },
                    { mode: 'group' as RecipientSourceMode, label: 'Theo Nhóm phân quyền', icon: 'fa-users-gear' },
                    { mode: 'both' as RecipientSourceMode, label: 'Kết hợp cả 2', icon: 'fa-layer-group' },
                  ]).map((opt) => {
                    const active = recipientSourceMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        data-testid={`recipient-mode-${opt.mode}`}
                        onClick={() => handleChangeRecipientSourceMode(opt.mode)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-fast cursor-pointer ${
                          active
                            ? 'bg-primary text-white shadow-xs'
                            : 'text-secondary hover:text-main hover:bg-hover'
                        }`}
                      >
                        <i className={`fa-solid ${opt.icon} text-[11px]`} />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Phân phối đơn vị / nhóm quyền & cán bộ */}
            {(() => {
              const showUnitPicker = !isRestrictedRecipients || recipientSourceMode === 'unit' || recipientSourceMode === 'both';
              const showGroupPicker = isRestrictedRecipients && (recipientSourceMode === 'group' || recipientSourceMode === 'both');
              const isCombined = isRestrictedRecipients && recipientSourceMode === 'both';
              const hasActiveStaffSource = !isRestrictedRecipients
                ? selectedRecipientUnits.length > 0
                : recipientSourceMode === 'unit'
                ? selectedRecipientUnits.length > 0
                : recipientSourceMode === 'group'
                ? selectedFilterGroupIds.length > 0
                : (selectedRecipientUnits.length > 0 || selectedFilterGroupIds.length > 0);
              const lockStaffMessage =
                recipientSourceMode === 'group'
                  ? 'Vui lòng chọn nhóm phân quyền trước'
                  : recipientSourceMode === 'both'
                  ? 'Vui lòng chọn đơn vị hoặc nhóm phân quyền trước'
                  : 'Vui lòng chọn đơn vị nhận trước';

              return (
                <div className="grid grid-cols-12 gap-3.5">
                  {showUnitPicker && (
                    <div className="col-span-12 sm:col-span-6">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-secondary flex items-center gap-1">
                          <span>{t('documents_ui.formModal.receivingUnit') || 'Đơn vị nhận / chủ trì xử lý'}</span>
                          {isRestrictedRecipients && recipientSourceMode === 'unit' && <span className="text-rose-500">*</span>}
                          {selectedRecipientUnits.length > 0 && (
                            <span className="text-[11px] text-primary font-medium">
                              ({selectedRecipientUnits.length} đơn vị)
                            </span>
                          )}
                        </label>
                        {selectedRecipientUnits.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearAllRecipientUnits}
                            className="text-[11px] text-muted hover:text-rose-500 transition-colors cursor-pointer"
                          >
                            Bỏ chọn tất cả
                          </button>
                        )}
                      </div>

                      <div className="relative" ref={recipientUnitDropdownRef}>
                        <button
                          type="button"
                          onClick={() => setIsRecipientUnitDropdownOpen(prev => !prev)}
                          className="w-full h-10 text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main flex items-center justify-between text-left focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5 truncate min-w-0">
                            {selectedRecipientUnits.length === 0 ? (
                              <span className="text-muted text-xs truncate">
                                {t('documents_ui.formModal.selectReceivingUnit') || '-- Chọn đơn vị nhận --'}
                              </span>
                            ) : selectedRecipientUnits.length === 1 ? (
                              <span className="truncate font-medium text-main text-xs">{selectedRecipientUnits[0]}</span>
                            ) : (
                              <>
                                <span className="inline-flex items-center justify-center bg-primary/10 text-primary font-semibold text-xs px-2 py-0.5 rounded-full shrink-0">
                                  {selectedRecipientUnits.length} đơn vị
                                </span>
                                <span className="truncate font-medium text-main text-xs">
                                  {selectedRecipientUnits.join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 ml-2 shrink-0">
                            {selectedRecipientUnits.length > 0 && (
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleClearAllRecipientUnits();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.stopPropagation();
                                    handleClearAllRecipientUnits();
                                  }
                                }}
                                className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-rose-500/20 text-muted hover:text-rose-500 transition-fast text-[11px] cursor-pointer"
                                title="Bỏ chọn đơn vị"
                              >
                                <i className="fa-solid fa-xmark text-[10px]" />
                              </span>
                            )}
                            <i className={`fa-solid fa-chevron-down text-muted text-xs transition-transform duration-200 ${isRecipientUnitDropdownOpen ? 'rotate-180' : ''}`} />
                          </div>
                        </button>

                        {isRecipientUnitDropdownOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-border-subtle rounded-xl shadow-2xl z-30 overflow-hidden animate-fadeIn">
                            <div className="p-2 border-b border-border-subtle/70 bg-canvas/40">
                              <div className="relative">
                                <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-muted text-xs pointer-events-none" />
                                <input
                                  type="text"
                                  value={recipientUnitSearch}
                                  onChange={e => setRecipientUnitSearch(e.target.value)}
                                  placeholder={t('documents_ui.formModal.searchUnitPlaceholder') || 'Gõ để tìm nhanh đơn vị...'}
                                  autoFocus
                                  className="w-full text-xs bg-surface border border-border-subtle rounded-lg pl-7 pr-7 py-1.5 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                                />
                                {recipientUnitSearch && (
                                  <button
                                    type="button"
                                    onClick={() => setRecipientUnitSearch('')}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-main text-xs cursor-pointer"
                                  >
                                    <i className="fa-solid fa-xmark text-[10px]" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <div className="max-h-52 overflow-y-auto p-1 space-y-0.5 custom-scrollbar">
                              {filteredRecipientUnits.map(u => {
                                const isSelected = selectedRecipientUnits.includes(u);
                                return (
                                  <button
                                    type="button"
                                    key={u}
                                    onClick={() => handleToggleRecipientUnit(u)}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs transition-fast cursor-pointer text-left ${
                                      isSelected ? 'bg-primary/10 text-primary font-semibold' : 'hover:bg-hover text-secondary hover:text-main'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 truncate pr-2">
                                      <input
                                        type="checkbox"
                                        checked={isSelected}
                                        readOnly
                                        tabIndex={-1}
                                        aria-label={u}
                                        className="rounded border-border-subtle text-primary focus:ring-primary pointer-events-none shrink-0"
                                      />
                                      <span className="truncate">{u}</span>
                                    </div>
                                    {isSelected && <i className="fa-solid fa-check text-xs text-primary shrink-0" />}
                                  </button>
                                );
                              })}

                              {filteredRecipientUnits.length === 0 && (
                                <div className="px-3 py-4 text-center text-xs text-muted">
                                  <i className="fa-solid fa-folder-open text-base mb-1 block opacity-50" />
                                  Không tìm thấy đơn vị nào khớp với "{recipientUnitSearch}"
                                </div>
                              )}
                            </div>

                            <div className="p-2 border-t border-border-subtle/70 bg-canvas/40 flex items-center justify-between">
                              <span className="text-[11px] text-muted">
                                Đã chọn: <strong className="text-main font-semibold">{selectedRecipientUnits.length}</strong> đơn vị
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsRecipientUnitDropdownOpen(false);
                                  setRecipientUnitSearch('');
                                }}
                                className="px-3 py-1 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-fast cursor-pointer shadow-xs"
                              >
                                Xong
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {showGroupPicker && (
                    <div className="col-span-12 sm:col-span-6">
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-secondary flex items-center gap-1.5">
                          <i className="fa-solid fa-users-gear text-primary text-xs" />
                          <span>Nhóm phân quyền lọc cán bộ</span>
                          {recipientSourceMode === 'group' && <span className="text-rose-500">*</span>}
                          {selectedFilterGroupIds.length > 0 && (
                            <span className="text-[11px] text-primary font-medium">
                              ({selectedFilterGroupIds.length} nhóm quyền)
                            </span>
                          )}
                        </label>
                        {selectedFilterGroupIds.length > 0 && (
                          <button
                            type="button"
                            onClick={handleClearAllFilterGroups}
                            className="text-[11px] text-muted hover:text-rose-500 transition-colors cursor-pointer"
                          >
                            {t('documents_ui.formModal.deselectAll') || 'Bỏ chọn tất cả'}
                          </button>
                        )}
                      </div>

                      {isRecipientGroupsLoading ? (
                        <div className="w-full h-10 text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-muted flex items-center justify-between select-none">
                          <div className="flex items-center gap-2">
                            <i className="fa-solid fa-circle-notch fa-spin text-primary text-xs" />
                            <span className="text-xs">{t('documents_ui.formModal.loadingRecipientGroups') || 'Đang tải danh sách nhóm quyền...'}</span>
                          </div>
                          <i className="fa-solid fa-chevron-down text-muted/60 text-xs shrink-0" />
                        </div>
                      ) : (
                        <div className="relative" ref={recipientGroupDropdownRef}>
                          <button
                            type="button"
                            data-testid="recipient-groups-trigger"
                            onClick={() => setIsRecipientGroupDropdownOpen((prev) => !prev)}
                            className={`w-full h-10 text-sm bg-surface border rounded-xl px-3 py-2 flex items-center justify-between text-left focus:outline-none transition-fast cursor-pointer ${
                              isRecipientGroupDropdownOpen
                                ? 'border-primary ring-1 ring-primary'
                                : 'border-border-subtle hover:border-border-subtle/80'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate min-w-0">
                              {selectedFilterGroupIds.length > 0 ? (
                                <>
                                  <span className="inline-flex items-center justify-center bg-primary/10 text-primary font-semibold text-xs px-2 py-0.5 rounded-full shrink-0">
                                    {selectedFilterGroupIds.length}
                                  </span>
                                  <span className="truncate text-main text-xs font-medium">
                                    {recipientGroups
                                      .filter((g) => selectedFilterGroupIds.includes(g.id))
                                      .map((g) => g.name)
                                      .join(', ') || `${selectedFilterGroupIds.length} nhóm quyền`}
                                  </span>
                                </>
                              ) : (
                                <span className="text-muted text-xs truncate">
                                  -- Chọn nhóm phân quyền để xổ cán bộ --
                                </span>
                              )}
                            </div>
                            <i
                              className={`fa-solid fa-chevron-down text-muted text-xs transition-transform duration-200 ml-2 shrink-0 ${
                                isRecipientGroupDropdownOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isRecipientGroupDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-border-subtle rounded-xl shadow-2xl z-30 overflow-hidden animate-fadeIn">
                              <div className="p-2 border-b border-border-subtle/70 bg-canvas/40">
                                <div className="relative">
                                  <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-muted text-xs pointer-events-none" />
                                  <input
                                    type="text"
                                    value={recipientGroupSearch}
                                    onChange={(e) => setRecipientGroupSearch(e.target.value)}
                                    placeholder={t('documents_ui.formModal.searchRecipientGroupsPlaceholder') || 'Gõ tên hoặc mã nhóm quyền để tìm...'}
                                    className="w-full text-xs bg-surface border border-border-subtle rounded-lg pl-7 pr-7 py-1.5 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                                  />
                                  {recipientGroupSearch && (
                                    <button
                                      type="button"
                                      onClick={() => setRecipientGroupSearch('')}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-main text-xs cursor-pointer"
                                    >
                                      <i className="fa-solid fa-xmark text-[10px]" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              <div className="max-h-52 overflow-y-auto p-1 space-y-0.5 custom-scrollbar">
                                {filteredRecipientGroups.map((group) => {
                                  const isSelected = selectedFilterGroupIds.includes(group.id);
                                  return (
                                    <label
                                      key={group.id}
                                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-fast cursor-pointer ${
                                        isSelected ? 'bg-primary/10 text-primary font-semibold' : 'hover:bg-hover text-secondary hover:text-main'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0 pr-2">
                                        <input
                                          type="checkbox"
                                          checked={isSelected}
                                          aria-label={group.name}
                                          onChange={() => handleToggleFilterGroup(group.id)}
                                          className="rounded border-border-subtle text-primary focus:ring-primary cursor-pointer shrink-0"
                                        />
                                        <i className="fa-solid fa-users-gear text-[11px] text-primary/70 shrink-0" />
                                        <span className="truncate">{group.name}</span>
                                        {group.ma_nhom_quyen && (
                                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface border border-border-subtle text-muted shrink-0">
                                            {group.ma_nhom_quyen}
                                          </span>
                                        )}
                                      </div>
                                      {isSelected && <i className="fa-solid fa-check text-xs text-primary shrink-0" />}
                                    </label>
                                  );
                                })}
                                {filteredRecipientGroups.length === 0 && (
                                  <div className="px-3 py-3 text-center text-xs text-muted">
                                    {recipientGroups.length === 0
                                      ? (t('documents_ui.formModal.noRecipientGroups') || 'Chưa có nhóm quyền nào trong hệ thống')
                                      : (t('documents_ui.formModal.noMatchingRecipientGroups') || 'Không tìm thấy nhóm quyền nào khớp')}
                                  </div>
                                )}
                              </div>

                              <div className="p-2 border-t border-border-subtle/70 bg-canvas/40 flex items-center justify-between">
                                <span className="text-[11px] text-muted">
                                  {selectedFilterGroupIds.length} nhóm quyền
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsRecipientGroupDropdownOpen(false);
                                    setRecipientGroupSearch('');
                                  }}
                                  className="px-3 py-1 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-fast cursor-pointer shadow-xs"
                                >
                                  Xong
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className={isCombined ? 'col-span-12' : 'col-span-12 sm:col-span-6'}>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-secondary flex items-center gap-1">
                        <span>Cán bộ nhận / xử lý</span>
                        {isRestrictedRecipients && <span className="text-rose-500">*</span>}
                        {!hasActiveStaffSource && staff.length === 0 ? (
                          <span className="text-[11px] text-muted font-normal">
                            {recipientSourceMode === 'group'
                              ? '(Chưa chọn nhóm quyền)'
                              : recipientSourceMode === 'both'
                              ? '(Chưa chọn nguồn lọc)'
                              : '(Chưa chọn đơn vị)'}
                          </span>
                        ) : (
                          <span className="text-[11px] text-primary font-medium">
                            ({form.nguoi_nhan.length > 0 ? `Đã chọn ${form.nguoi_nhan.length}/${staff.length}` : `${staff.length} cán bộ`})
                          </span>
                        )}
                      </label>
                      {staff.length > 0 && form.nguoi_nhan.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setForm(prev => ({ ...prev, nguoi_nhan: [] }))}
                          className="text-[11px] text-muted hover:text-rose-500 transition-colors cursor-pointer"
                        >
                          Bỏ chọn tất cả
                        </button>
                      )}
                    </div>

                    {!hasActiveStaffSource && staff.length === 0 ? (
                      <div
                        className="w-full h-10 text-sm bg-slate-100/70 dark:bg-slate-800/60 border border-border-subtle rounded-xl px-3 py-2 text-muted flex items-center justify-between cursor-not-allowed select-none opacity-80"
                        title={lockStaffMessage}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <i className="fa-solid fa-lock text-xs text-muted/80" />
                          <span className="text-xs truncate">{lockStaffMessage}</span>
                        </div>
                        <i className="fa-solid fa-chevron-down text-muted/60 text-xs shrink-0" />
                      </div>
                    ) : isStaffLoading ? (
                      <div className="w-full h-10 text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-muted flex items-center justify-between select-none">
                        <div className="flex items-center gap-2">
                          <i className="fa-solid fa-circle-notch fa-spin text-primary text-xs" />
                          <span className="text-xs">Đang tải danh sách cán bộ...</span>
                        </div>
                        <i className="fa-solid fa-chevron-down text-muted/60 text-xs shrink-0" />
                      </div>
                    ) : staff.length === 0 ? (
                      <div className="w-full h-10 text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-muted flex items-center justify-between select-none">
                        <div className="flex items-center gap-2">
                          <i className="fa-solid fa-user-slash text-xs text-muted/70" />
                          <span className="text-xs">Chưa có cán bộ nào thuộc nguồn đã chọn</span>
                        </div>
                        <i className="fa-solid fa-chevron-down text-muted/60 text-xs shrink-0" />
                      </div>
                    ) : (
                      <div className="relative" ref={staffDropdownRef}>
                        <button
                          type="button"
                          data-testid="staff-recipients-trigger"
                          onClick={() => setIsStaffDropdownOpen(prev => !prev)}
                          className={`w-full h-10 text-sm bg-surface border rounded-xl px-3 py-2 flex items-center justify-between text-left focus:outline-none transition-fast cursor-pointer ${
                            isStaffDropdownOpen
                              ? 'border-primary ring-1 ring-primary'
                              : 'border-border-subtle hover:border-border-subtle/80'
                          }`}
                        >
                          <div className="flex items-center gap-2 truncate min-w-0">
                            {form.nguoi_nhan.length > 0 ? (
                              <>
                                <span className="inline-flex items-center justify-center bg-primary/10 text-primary font-semibold text-xs px-2 py-0.5 rounded-full shrink-0">
                                  {form.nguoi_nhan.length}/{staff.length}
                                </span>
                                <span className="truncate text-main text-xs font-medium">
                                  {form.nguoi_nhan.length === staff.length
                                    ? 'Tất cả cán bộ đã xổ ra'
                                    : staff
                                        .filter(s => form.nguoi_nhan.includes(s.id))
                                        .map(s => s.ho_ten || s.full_name || s.username)
                                        .join(', ')}
                                </span>
                              </>
                            ) : (
                              <span className="text-muted text-xs truncate">
                                -- Chọn cán bộ xử lý ({staff.length} cán bộ) --
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 ml-2 shrink-0">
                            {form.nguoi_nhan.length > 0 && (
                              <span
                                role="button"
                                tabIndex={0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setForm(prev => ({ ...prev, nguoi_nhan: [] }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.stopPropagation();
                                    setForm(prev => ({ ...prev, nguoi_nhan: [] }));
                                  }
                                }}
                                className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-rose-500/20 text-muted hover:text-rose-500 transition-fast text-[11px] cursor-pointer"
                                title="Bỏ chọn tất cả cán bộ"
                              >
                                <i className="fa-solid fa-xmark text-[10px]" />
                              </span>
                            )}
                            <i className={`fa-solid fa-chevron-down text-muted text-xs transition-transform duration-200 ${isStaffDropdownOpen ? 'rotate-180' : ''}`} />
                          </div>
                        </button>

                        {isStaffDropdownOpen && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-border-subtle rounded-xl shadow-2xl z-30 overflow-hidden animate-fadeIn">
                            <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle/70 bg-canvas/40">
                              <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-semibold text-main hover:text-primary transition-fast">
                                <input
                                  type="checkbox"
                                  checked={isAllStaffSelected}
                                  onChange={handleToggleSelectAllStaff}
                                  className="rounded border-border-subtle text-primary focus:ring-primary cursor-pointer w-3.5 h-3.5"
                                />
                                <span>Chọn tất cả</span>
                                <span className="text-[11px] text-muted font-normal">({staff.length} cán bộ)</span>
                              </label>
                              {form.nguoi_nhan.length > 0 && (
                                <span className="text-[11px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                                  Đã chọn {form.nguoi_nhan.length}/{staff.length}
                                </span>
                              )}
                            </div>

                            {staff.length > 4 && (
                              <div className="p-2 border-b border-border-subtle/70 bg-canvas/20">
                                <div className="relative">
                                  <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-1/2 -translate-y-1/2 text-muted text-xs pointer-events-none" />
                                  <input
                                    type="text"
                                    value={staffSearch}
                                    onChange={e => setStaffSearch(e.target.value)}
                                    placeholder="Gõ tên, @username, đơn vị hoặc nhóm quyền..."
                                    className="w-full text-xs bg-surface border border-border-subtle rounded-lg pl-7 pr-7 py-1.5 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                                  />
                                  {staffSearch && (
                                    <button
                                      type="button"
                                      onClick={() => setStaffSearch('')}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-main text-xs cursor-pointer"
                                    >
                                      <i className="fa-solid fa-xmark text-[10px]" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="max-h-56 overflow-y-auto p-1 space-y-0.5 custom-scrollbar">
                              {filteredStaff.map(s => {
                                const isSelected = form.nguoi_nhan.includes(s.id);
                                const deptName = s.don_vi_ten || s.department || '';
                                const groupBadge = (s.group_names && s.group_names.length > 0) ? s.group_names[0] : '';
                                return (
                                  <label
                                    key={s.id}
                                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-fast cursor-pointer ${
                                      isSelected ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-hover text-secondary hover:text-main'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2 min-w-0 pr-2">
                                      <input
                                        type="checkbox"
                                        checked={isSelected}
                                        aria-label={s.ho_ten || s.full_name || s.username}
                                        onChange={e => {
                                          const checked = e.target.checked;
                                          setForm(prev => ({
                                            ...prev,
                                            nguoi_nhan: checked
                                              ? [...prev.nguoi_nhan, s.id]
                                              : prev.nguoi_nhan.filter(id => id !== s.id),
                                          }));
                                        }}
                                        className="rounded border-border-subtle text-primary focus:ring-primary cursor-pointer shrink-0"
                                      />
                                      <span className="truncate">{s.ho_ten || s.full_name || s.username}</span>
                                      <span className="text-[11px] text-muted shrink-0">(@{s.username})</span>
                                      {deptName && (
                                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-surface border border-border-subtle text-muted shrink-0 truncate max-w-[120px]" title={deptName}>
                                          {deptName}
                                        </span>
                                      )}
                                      {groupBadge && (
                                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-primary/10 text-primary border border-primary/20 shrink-0 truncate max-w-[110px]" title={s.group_names?.join(', ')}>
                                          {groupBadge}
                                        </span>
                                      )}
                                    </div>
                                    {isSelected && <i className="fa-solid fa-check text-xs text-primary shrink-0" />}
                                  </label>
                                );
                              })}
                              {filteredStaff.length === 0 && (
                                <div className="px-3 py-3 text-center text-xs text-muted">
                                  Không tìm thấy cán bộ nào khớp với "{staffSearch}"
                                </div>
                              )}
                            </div>

                            <div className="p-2 border-t border-border-subtle/70 bg-canvas/40 flex items-center justify-between">
                              <span className="text-[11px] text-muted">
                                Đã chọn: <strong className="text-main font-semibold">{form.nguoi_nhan.length}</strong> / {staff.length}
                              </span>
                              <button
                                type="button"
                                onClick={() => setIsStaffDropdownOpen(false)}
                                className="px-3 py-1 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary-hover transition-fast cursor-pointer shadow-xs"
                              >
                                Xong
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Existing Attachments if editing */}
            {existingAttachments.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  Tệp đính kèm hiện có ({existingAttachments.length})
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {existingAttachments.map(att => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between p-2.5 bg-surface border border-border-subtle rounded-xl text-xs overflow-hidden min-w-0"
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => void handlePreviewAttachment({ name: att.file_name, size: att.file_size, url: att.file })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void handlePreviewAttachment({ name: att.file_name, size: att.file_size, url: att.file });
                          }
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden cursor-pointer group text-left focus:outline-none"
                        title="Nhấp để xem trước tệp trong tab mới"
                      >
                        {previewingName === att.file_name ? (
                          <i className="fa-solid fa-circle-notch fa-spin text-primary text-sm shrink-0" />
                        ) : (
                          <i className={`${getFileIcon(att.file_name)} text-sm shrink-0 group-hover:scale-110 transition-transform`} />
                        )}
                        <span className="truncate text-main group-hover:text-primary group-hover:underline font-medium min-w-0 flex-1" title={att.file_name}>
                          {att.file_name}
                        </span>
                        {att.file_size && (
                          <span className="text-xs text-muted shrink-0 whitespace-nowrap">
                            ({formatFileSize(att.file_size)})
                          </span>
                        )}
                        <i className="fa-solid fa-arrow-up-right-from-square text-[10px] text-muted/60 group-hover:text-primary shrink-0 transition-colors ml-0.5" />
                      </div>
                      <div className="flex items-center gap-1 shrink-0 ml-2">
                        <a
                          href={att.file}
                          target="_blank"
                          rel="noreferrer"
                          className="w-7 h-7 rounded-lg hover:bg-surface-elevated text-primary flex items-center justify-center transition-fast"
                          title="Xem / Tải về"
                        >
                          <i className="fa-solid fa-download text-xs" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleRemoveExistingAttachment(att.id)}
                          className="w-7 h-7 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-500 hover:text-rose-600 flex items-center justify-center transition-fast cursor-pointer"
                          title="Xóa tệp đính kèm này"
                        >
                          <i className="fa-solid fa-trash-can text-xs" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Drag & Drop Upload Zone */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-secondary">
                  Tải lên tệp đính kèm mới
                </label>
                <span className="text-xs text-muted">
                  Hỗ trợ PDF, DOC, DOCX, PNG, JPG (Tối đa 10 tệp)
                </span>
              </div>

              <div
                onDragOver={e => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={e => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer?.files) {
                    pushFiles(Array.from(e.dataTransfer.files));
                  }
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-fast ${
                  isDragging
                    ? 'border-primary bg-primary-subtle/30 scale-[1.005]'
                    : 'border-border-subtle hover:border-primary/50 hover:bg-hover/60 bg-surface'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                  className="hidden"
                  onChange={handleFileSelect}
                />
                <div className="w-10 h-10 rounded-full bg-primary-subtle text-primary mx-auto flex items-center justify-center text-lg mb-2">
                  <i className="fa-solid fa-cloud-arrow-up" />
                </div>
                <p className="text-xs font-medium text-main m-0">
                  Kéo thả tệp vào đây hoặc <span className="text-primary underline">chọn từ thiết bị</span>
                </p>
                <p className="text-xs text-muted m-0 mt-1">
                  Tập tin đính kèm minh chứng, công văn scan hoặc bản mềm
                </p>
              </div>

              {/* File List Selected */}
              {files.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="text-xs font-semibold text-secondary">
                    {files.length} tệp đã chọn sẵn sàng tải lên:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {files.map((file, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 px-3 bg-surface border border-border-subtle rounded-xl text-xs overflow-hidden min-w-0"
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handlePreviewAttachment({ name: file.name, size: file.size, file });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              void handlePreviewAttachment({ name: file.name, size: file.size, file });
                            }
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden cursor-pointer group text-left focus:outline-none"
                          title="Nhấp để xem trước tệp trong tab mới"
                        >
                          {previewingName === file.name ? (
                            <i className="fa-solid fa-circle-notch fa-spin text-primary text-sm shrink-0" />
                          ) : (
                            <i className={`${getFileIcon(file.name)} text-sm shrink-0 group-hover:scale-110 transition-transform`} />
                          )}
                          <span className="truncate text-main group-hover:text-primary group-hover:underline font-medium min-w-0 flex-1" title={file.name}>
                            {file.name}
                          </span>
                          <span className="text-xs text-muted shrink-0 whitespace-nowrap">
                            ({formatFileSize(file.size)})
                          </span>
                          <i className="fa-solid fa-arrow-up-right-from-square text-[10px] text-muted/60 group-hover:text-primary shrink-0 transition-colors ml-0.5" />
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleRemoveFile(idx);
                          }}
                          className="w-5 h-5 rounded hover:bg-danger-subtle hover:text-danger text-muted flex items-center justify-center transition-fast ml-2 shrink-0 cursor-pointer"
                          title="Xóa tệp này"
                        >
                          <i className="fa-solid fa-xmark text-xs" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Ghi chú & Cấu hình hệ thống */}
            <div className="pt-2 border-t border-border-subtle/60 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-secondary mb-1.5">
                  Ghi chú nội bộ
                </label>
                <input
                  value={form.ghi_chu}
                  onChange={e => setForm({ ...form, ghi_chu: e.target.value })}
                  placeholder="Ghi chú thêm về xử lý, lưu kho hoặc chỉ đạo..."
                  className="w-full text-sm bg-surface border border-border-subtle rounded-xl px-3 py-2 text-main placeholder:text-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-fast"
                />
              </div>

              {/* Toggle Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {/* Hiển thị */}
                <label className="flex items-start gap-3 p-3 rounded-xl border border-border-subtle bg-surface hover:bg-hover/50 cursor-pointer transition-fast">
                  <input
                    type="checkbox"
                    checked={form.hien_thi}
                    onChange={e => setForm({ ...form, hien_thi: e.target.checked })}
                    className="mt-0.5 rounded border-border-subtle text-primary focus:ring-primary"
                  />
                  <div>
                    <span className="text-xs font-bold text-main block">{t('documents_ui.formModal.displayOnSystem') || 'Hiển thị trên hệ thống'}</span>
                    <span className="text-xs text-muted block leading-snug">
                      {t('documents_ui.formModal.displayOnSystemDesc') || 'Cho phép cán bộ nhân viên tra cứu và xem văn bản này'}
                    </span>
                  </div>
                </label>

                {/* Văn bản quan trọng (Áp dụng cho cả VB thường và VB hạn chế của hệ Đến/Đi) */}
                <label
                  className={`flex items-start gap-3 p-3 rounded-xl border transition-fast ${
                    form.quan_trong
                      ? 'border-rose-500/40 bg-rose-50/70 dark:bg-rose-950/30'
                      : 'border-border-subtle bg-surface'
                  } ${canEditGeneral ? 'hover:bg-hover/50 cursor-pointer' : 'opacity-65 cursor-not-allowed'}`}
                >
                  <input
                    type="checkbox"
                    data-testid="quan-trong-checkbox"
                    disabled={!canEditGeneral}
                    checked={form.quan_trong}
                    onChange={e => {
                      if (canEditGeneral) {
                        setForm({ ...form, quan_trong: e.target.checked });
                      }
                    }}
                    className="mt-0.5 rounded border-rose-400 text-rose-600 focus:ring-rose-500 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <div>
                    <span className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                      <i className="fa-solid fa-star text-[11px] text-rose-600 dark:text-rose-400" />
                      <span>{t('documents_ui.formModal.importantDocLabel') || 'Văn bản quan trọng'}</span>
                    </span>
                    <span className="text-xs text-muted block leading-snug">
                      {t('documents_ui.formModal.importantDocDesc') || 'Đánh dấu nổi bật tông nền đỏ trên danh sách (giữ nguyên cả khi hết hiệu lực)'}
                    </span>
                  </div>
                </label>

                {/* Gửi mail (Chỉ cho Văn bản thông thường, Văn bản Hạn chế không gửi mail toàn hệ thống) */}
                {form.pham_vi !== 'HAN_CHE' ? (
                  <label className={`flex items-start gap-3 p-3 rounded-xl border border-border-subtle bg-surface transition-fast ${
                    canSendMailAll ? 'hover:bg-hover/50 cursor-pointer' : 'opacity-65 cursor-not-allowed'
                  }`}>
                    <input
                      type="checkbox"
                      disabled={!canSendMailAll}
                      checked={form.gui_mail_toan_he_thong && canSendMailAll}
                      onChange={e => {
                        if (canSendMailAll) {
                          setForm({ ...form, gui_mail_toan_he_thong: e.target.checked });
                        }
                      }}
                      className="mt-0.5 rounded border-border-subtle text-primary focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <div>
                      <span className="text-xs font-bold text-main block">{t('documents_ui.formModal.sendEmailToAll') || 'Gửi email toàn hệ thống'}</span>
                      <span className="text-xs text-muted block leading-snug">
                        {t('documents_ui.formModal.sendEmailToAllDesc') || 'Tự động gửi thông báo văn bản mới tới hòm thư CBNV'}
                      </span>
                      {!canSendMailAll && (
                        <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium block mt-1">
                          🔒 Tài khoản không có quyền gửi email diện rộng toàn hệ thống.
                        </span>
                      )}
                    </div>
                  </label>
                ) : (
                  <div className="flex items-start gap-3 p-3 rounded-xl border border-rose-500/20 bg-rose-500/5 text-rose-700 dark:text-rose-300">
                    <span className="text-base leading-none">🔒</span>
                    <div>
                      <span className="text-xs font-bold block">
                        {form.pham_vi === 'HAN_CHE' 
                          ? (t('documents_ui.formModal.restrictedDocLabel') || 'Văn bản Hạn chế (Mật nội bộ)') 
                          : (t('documents_ui.formModal.confidentialDocLabel') || 'Văn bản Mật lưu hành nội bộ')}
                      </span>
                      <span className="text-xs text-muted block leading-snug">
                        {t('documents_ui.formModal.restrictedEmailNotice') || 'Không gửi email diện rộng toàn hệ thống. Chỉ cán bộ nhận được chỉ định mới có quyền tiếp cận.'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </fieldset>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-border-subtle bg-surface shrink-0">
          <div className="text-xs text-muted flex items-center gap-1.5">
            <span className="text-danger font-bold">*</span>
            <span>{t('documents_ui.formModal.requiredFieldNotice') || 'Các trường có dấu sao đỏ là bắt buộc nhập'}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onClose}
              disabled={loading}
            >
              {t('documents_ui.formModal.cancel') || 'Hủy bỏ'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={loading ? 'fa-spinner fa-spin' : 'fa-floppy-disk'}
              disabled={loading}
            >
              {loading 
                ? (t('documents_ui.formModal.saving') || 'Đang lưu...') 
                : isOnlyHieuLuc
                ? (t('documents_ui.formModal.saveHieuLuc') || 'Lưu hiệu lực')
                : initial?.id 
                ? (t('documents_ui.formModal.update') || 'Cập nhật') 
                : (t('documents_ui.formModal.save') || 'Lưu văn bản')}
            </Button>
          </div>
        </div>
      </form>

      <AlertModal
        open={alertOpen}
        onClose={() => setAlertOpen(false)}
        message={alertMsg}
      />

      {/* Hộp thoại xem và quản lý danh sách văn bản thay thế đã chọn (Giải pháp 2) */}
      {isReplacementListModalOpen && (
        <div
          className="fixed inset-0 z-[10050] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setIsReplacementListModalOpen(false)}
        >
          <div
            className="bg-surface border border-border-subtle rounded-2xl shadow-2xl w-[600px] max-w-full flex flex-col max-h-[85vh] overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-border-subtle bg-canvas/60 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 flex items-center justify-center text-sm font-bold">
                  <i className="fa-solid fa-layer-group" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-main m-0">
                    Danh Sách Văn Bản Bị Thay Thế Đã Chọn ({selectedSoHieus.length})
                  </h4>
                  <p className="text-[11px] text-muted m-0">
                    {form.loai === 'DI' ? 'Hệ Văn bản Đi' : 'Hệ Văn bản Đến'} • {form.pham_vi === 'HAN_CHE' ? 'Phạm vi Hạn chế' : 'Phạm vi Nội bộ'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReplacementListModalOpen(false)}
                className="w-7 h-7 rounded-lg text-muted hover:text-main hover:bg-hover flex items-center justify-center transition-colors cursor-pointer"
                title="Đóng cửa sổ"
              >
                <i className="fa-solid fa-xmark text-sm" />
              </button>
            </div>

            {/* Body List with Pagination (5 items per page) */}
            {(() => {
              const REPLACEMENT_PAGE_SIZE = 5;
              const totalReplacementPages = Math.max(1, Math.ceil(selectedSoHieus.length / REPLACEMENT_PAGE_SIZE));
              const safeReplacementPage = Math.min(Math.max(1, replacementListPage), totalReplacementPages);
              const replacementStartIdx = (safeReplacementPage - 1) * REPLACEMENT_PAGE_SIZE;
              const paginatedReplacementSoHieus = selectedSoHieus.slice(
                replacementStartIdx,
                replacementStartIdx + REPLACEMENT_PAGE_SIZE
              );

              return (
                <>
                  <div className="flex-1 overflow-y-auto p-3 divide-y divide-border-subtle/40 custom-scrollbar">
                    {selectedSoHieus.length === 0 ? (
                      <div className="py-8 text-center text-xs text-muted">
                        <i className="fa-solid fa-inbox text-2xl text-muted/50 mb-2 block" />
                        Chưa có văn bản nào được chọn
                      </div>
                    ) : (
                      paginatedReplacementSoHieus.map((sh, pageRelativeIdx) => {
                        const globalIdx = replacementStartIdx + pageRelativeIdx;
                        const parsedSh = parseReplacementString(sh);
                        const matchedDoc = selectedReplacementDocs.find(
                          d => matchDocWithReplacement(d, sh)
                        );
                        const actualNumber = matchedDoc?.so_thu_tu ?? matchedDoc?.so_den ?? parsedSh.stt;
                        const badgeLabel = actualNumber ? `#${actualNumber}` : `#${globalIdx + 1}`;
                        const badgeTooltip = actualNumber
                          ? (form.loai === 'DI' ? `Số đi: #${actualNumber}` : `Số đến: #${actualNumber}`)
                          : (form.loai === 'DI' ? 'Số đi trong sổ' : 'Số đến trong sổ');
                        const displayExtra = matchedDoc?.noi_ban_hanh || parsedSh.extraInfo;

                        return (
                          <div
                            key={sh}
                            className="py-2.5 px-2 hover:bg-surface-elevated rounded-xl flex items-start justify-between gap-3 transition-colors group"
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <span
                                className="mt-0.5 shrink-0 min-w-[28px] px-1.5 h-5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold flex items-center justify-center"
                                title={badgeTooltip}
                              >
                                {badgeLabel}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-xs text-emerald-800 dark:text-emerald-300">
                                    {parsedSh.baseSoHieu}
                                  </span>
                                </div>
                                {matchedDoc?.trich_yeu && (
                                  <p className="text-xs text-main leading-relaxed mt-1 m-0">
                                    {matchedDoc.trich_yeu}
                                  </p>
                                )}
                                {displayExtra && (
                                  <div className="text-[11px] text-muted mt-1 flex items-center gap-1.5">
                                    <i className="fa-solid fa-building text-[10px]" />
                                    <span className="truncate">{displayExtra}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                handleRemoveReplacementDoc(sh);
                                if (selectedSoHieus.length <= 1) {
                                  setIsReplacementListModalOpen(false);
                                } else {
                                  const remainingCount = selectedSoHieus.length - 1;
                                  const newTotal = Math.max(1, Math.ceil(remainingCount / REPLACEMENT_PAGE_SIZE));
                                  if (safeReplacementPage > newTotal) {
                                    setReplacementListPage(newTotal);
                                  }
                                }
                              }}
                              className="px-2 py-1 rounded-lg text-xs font-medium text-danger hover:bg-danger/10 border border-danger/20 hover:border-danger/40 transition-colors shrink-0 flex items-center gap-1 cursor-pointer"
                              title={`Xóa văn bản ${parsedSh.baseSoHieu}`}
                            >
                              <i className="fa-solid fa-trash-can text-[11px]" />
                              <span>Xóa</span>
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-5 py-3 border-t border-border-subtle bg-canvas/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
                    <span className="text-xs text-secondary">
                      Tổng cộng: <strong className="text-main">{selectedSoHieus.length}</strong> văn bản
                    </span>

                    {/* Phân trang (5 văn bản / trang khi danh sách > 5) */}
                    {totalReplacementPages > 1 && (
                      <div className="flex items-center gap-1.5 text-xs text-secondary">
                        <button
                          type="button"
                          disabled={safeReplacementPage <= 1}
                          onClick={() => setReplacementListPage(p => Math.max(1, p - 1))}
                          className="w-7 h-7 rounded-lg border border-border-subtle hover:bg-surface-elevated disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                          title="Trang trước"
                          aria-label="Trang trước"
                        >
                          <i className="fa-solid fa-chevron-left text-[11px]" />
                        </button>
                        <span
                          data-testid="replacement-pagination-page"
                          className="font-medium px-2.5 py-1 rounded-md bg-surface border border-border-subtle/80 text-[11px]"
                        >
                          Trang <strong className="text-main">{safeReplacementPage}</strong> / {totalReplacementPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeReplacementPage >= totalReplacementPages}
                          onClick={() => setReplacementListPage(p => Math.min(totalReplacementPages, p + 1))}
                          className="w-7 h-7 rounded-lg border border-border-subtle hover:bg-surface-elevated disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                          title="Trang tiếp theo"
                          aria-label="Trang tiếp theo"
                        >
                          <i className="fa-solid fa-chevron-right text-[11px]" />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {selectedSoHieus.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            handleClearAllReplacementDocs();
                            setIsReplacementListModalOpen(false);
                          }}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-danger hover:bg-danger/10 border border-danger/30 transition-colors cursor-pointer"
                        >
                          Xóa tất cả
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsReplacementListModalOpen(false)}
                        className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-surface-elevated hover:bg-surface-elevated/80 border border-border-subtle text-main transition-colors cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
