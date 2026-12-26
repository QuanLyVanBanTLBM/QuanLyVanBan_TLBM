import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { SAMPLE_STREAMS } from '@lib/constants';
import { NotificationStreamType, NotificationItem, StreamData } from '@app-types/notification';
import { useTranslation } from '@i18n/translate';
import { formatUserName } from '@lib/roleUtils';
import DocumentPreviewModal from '@components/dashboard/DocumentPreviewModal';
import { DocumentItem } from '@components/dashboard/ModernDashboardView';

import { apiClient } from '@lib/apiClient';

interface ApiDocumentItem {
  id?: number | string;
  code?: string;
  title?: string;
  sender?: string;
  recipient?: string;
  date?: string;
  scope?: 'NOI_BO' | 'HAN_CHE' | string;
}

interface ApiTaskItem {
  id?: number | string;
  title?: string;
  status?: string;
  statusLabel?: string;
  due?: string;
}

interface ApiSigningItem {
  id?: number | string;
  ma_trinh_ky?: string;
  tieu_de?: string;
  nguoi_trinh?: string;
  ngay_gui?: string;
  trang_thai?: string;
  trang_thai_display?: string;
  can_toi_ky?: boolean;
}

interface NewStaffApiItem {
  id: number;
  ho_ten: string;
  chuc_vu: string;
  don_vi: string;
  created_at: string;
}

/** Thông báo Trình ký hiện trên chuông: trao đổi mới, người ký bị thay, hồ sơ cần chuyển văn bản đi (`/api/v1/signing/thong-bao/`). */
interface SigningNoticeApiItem {
  id: number;
  loai_thong_bao: string;
  trinh_ky: number;
  van_ban: string;
  nguoi_thao_tac: string | null;
  ly_do: string | null;
  created_at: string;
}

const SIGNING_NOTICE_REFRESH_MS = 60_000;

/** Loại thông báo Trình ký hiện trên chuông và nhãn của từng loại. */
const SIGNING_NOTICE_BADGES: Record<string, string> = {
  BINH_LUAN: 'notifications.signingCommentBadge',
  THAY_NGUOI_KY: 'notifications.signingReplacedBadge',
  CAN_CHUYEN_VAN_BAN_DI: 'notifications.signingToOutgoingBadge',
  QUA_HAN_CAP_TREN: 'notifications.signingOverdueBadge',
};
const SIGNING_NOTICE_URL = `/api/v1/signing/thong-bao/?loai_thong_bao=${Object.keys(SIGNING_NOTICE_BADGES).join(',')}`;

interface DashboardOverviewApiResponse {
  kpis?: {
    incomingCount?: number;
    outgoingCount?: number;
    tasksCount?: number;
    signingCount?: number;
  };
  recentIncoming?: ApiDocumentItem[];
  recentOutgoing?: ApiDocumentItem[];
  tasks?: ApiTaskItem[];
  recentSigning?: ApiSigningItem[];
}

export default function NotificationStreams() {
  const navigate = useNavigate();
  const { t, currentLang } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<NotificationStreamType>('incoming');

  // Quản lý danh sách ID thông báo đã đọc lưu trữ cục bộ
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('tlbm_read_notifications');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  const saveReadIds = (newSet: Set<string>) => {
    setReadIds(newSet);
    try {
      localStorage.setItem('tlbm_read_notifications', JSON.stringify(Array.from(newSet)));
    } catch {
      // ignore
    }
  };
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [streams, setStreams] = useState<StreamData[]>(SAMPLE_STREAMS);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [newStaff, setNewStaff] = useState<NewStaffApiItem[]>([]);
  const [signingNotices, setSigningNotices] = useState<SigningNoticeApiItem[]>([]);

  // Thông báo Trình ký (trao đổi, thay người ký): nạp khi vào trang, khi mở chuông và định kỳ
  useEffect(() => {
    const load = () => {
      if (!(localStorage.getItem('tlbm_access_token') || localStorage.getItem('tlbm_token'))) return;
      apiClient<{ results?: SigningNoticeApiItem[] }>(SIGNING_NOTICE_URL)
        .then((data) => setSigningNotices(data?.results ?? []))
        .catch(() => {
          // Không có quyền Trình ký hoặc lỗi mạng: giữ danh sách hiện có
        });
    };
    load();
    const timer = window.setInterval(load, SIGNING_NOTICE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  // Nhân sự mới được giới thiệu trong 7 ngày (#872)
  useEffect(() => {
    const token = localStorage.getItem('tlbm_access_token') || localStorage.getItem('tlbm_token');
    if (!token) return;

    apiClient<{ results?: NewStaffApiItem[] }>('/api/accounts/new-staff/')
      .then((data) => setNewStaff(data?.results ?? []))
      .catch(() => {
        // Không có dữ liệu thì tab để trống
      });
  }, []);

  // Nạp dữ liệu thực tế từ CSDL thông qua API overview
  useEffect(() => {
    const token = localStorage.getItem('tlbm_access_token') || localStorage.getItem('tlbm_token');
    if (!token) return;

    apiClient<DashboardOverviewApiResponse>('/api/dashboard/overview/')
      .then((data) => {
        if (!data) return;
        const recentIncoming = data.recentIncoming || [];
        const recentOutgoing = data.recentOutgoing || [];
        const recentSigning = data.recentSigning || [];

        const inItems: NotificationItem[] = recentIncoming
          .filter((d: ApiDocumentItem) => d.scope !== 'HAN_CHE')
          .map((d: ApiDocumentItem) => {
            const id = `in-${d.id}`;
            return {
              id,
              code: d.code || '',
              title: d.title || '',
              senderOrDept: d.sender || 'Cơ quan ban hành',
              time: d.date || '',
              isRead: readIds.has(id),
              scope: (d.scope === 'HAN_CHE' ? 'HAN_CHE' : 'NOI_BO') as 'NOI_BO' | 'HAN_CHE',
            };
          });

        const outItems: NotificationItem[] = recentOutgoing
          .filter((d: ApiDocumentItem) => d.scope !== 'HAN_CHE')
          .map((d: ApiDocumentItem) => {
            const id = `out-${d.id}`;
            return {
              id,
              code: d.code || '',
              title: d.title || '',
              senderOrDept: d.recipient || 'Nơi nhận',
              time: d.date || '',
              isRead: readIds.has(id),
              scope: (d.scope === 'HAN_CHE' ? 'HAN_CHE' : 'NOI_BO') as 'NOI_BO' | 'HAN_CHE',
            };
          });

        const confItems: NotificationItem[] = [
          ...recentIncoming.filter((d: ApiDocumentItem) => d.scope === 'HAN_CHE'),
          ...recentOutgoing.filter((d: ApiDocumentItem) => d.scope === 'HAN_CHE'),
        ].map((d: ApiDocumentItem) => {
          const id = `conf-${d.id}`;
          return {
            id,
            code: d.code || '',
            title: d.title || '',
            senderOrDept: d.sender || d.recipient || 'Mật / Hạn chế',
            time: d.date || '',
            isRead: readIds.has(id),
            priority: 'confidential',
            scope: 'HAN_CHE',
          };
        });

        // Đọc cờ can_toi_ky: chỉ đưa phiếu người dùng có quyền ký vào danh sách chuông
        const hasCanToiKyFlag = recentSigning.some((s: ApiSigningItem) => s.can_toi_ky !== undefined);
        const actionableSigning = hasCanToiKyFlag
          ? recentSigning.filter((s: ApiSigningItem) => s.can_toi_ky === true)
          : recentSigning;

        const defaultSigningTitle = t('notifications.signingDefaultTitle') || 'Phiếu trình ký văn bản';
        const submitterPrefix = t('notifications.signingSubmitterPrefix') || 'Người trình';
        const pendingSigningLabel = t('notifications.signingPendingLabel') || 'Chờ ký';

        const approvalItems: NotificationItem[] = actionableSigning.length > 0
          ? actionableSigning.map((s: ApiSigningItem) => {
              const id = `sign-${s.id}`;
              return {
                id,
                code: s.ma_trinh_ky || `TK-${s.id}`,
                title: s.tieu_de || defaultSigningTitle,
                senderOrDept: s.nguoi_trinh ? `${submitterPrefix}: ${formatUserName(s.nguoi_trinh, currentLang)}` : pendingSigningLabel,
                time: s.ngay_gui || '',
                isRead: readIds.has(id),
              };
            })
          : [];

        const sortByTimeDesc = (a: NotificationItem, b: NotificationItem): number => {
          const parseDate = (d?: string): number => {
            if (!d) return 0;
            const match = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
            if (match) {
              return new Date(parseInt(match[3], 10), parseInt(match[2], 10) - 1, parseInt(match[1], 10)).getTime();
            }
            const parsed = Date.parse(d);
            return isNaN(parsed) ? 0 : parsed;
          };
          const timeA = parseDate(a.time);
          const timeB = parseDate(b.time);
          if (timeB !== timeA) {
            return timeB - timeA;
          }
          const idNumA = parseInt(String(a.id).replace(/\D/g, ''), 10) || 0;
          const idNumB = parseInt(String(b.id).replace(/\D/g, ''), 10) || 0;
          return idNumB - idNumA;
        };

        inItems.sort(sortByTimeDesc);
        outItems.sort(sortByTimeDesc);
        confItems.sort(sortByTimeDesc);
        approvalItems.sort(sortByTimeDesc);

        setStreams([
          {
            type: 'incoming',
            label: 'Văn Bản Đến',
            icon: 'fa-inbox',
            color: 'blue',
            unreadCount: inItems.filter((i) => !i.isRead).length,
            items: inItems,
          },
          {
            type: 'outgoing',
            label: 'Văn Bản Đi',
            icon: 'fa-paper-plane',
            color: 'emerald',
            unreadCount: outItems.filter((i) => !i.isRead).length,
            items: outItems,
          },
          {
            type: 'confidential',
            label: 'Mật / Hạn Chế',
            icon: 'fa-shield-halved',
            color: 'rose',
            unreadCount: confItems.filter((i) => !i.isRead).length,
            items: confItems,
          },
          {
            type: 'approvals',
            label: 'Chờ Duyệt',
            icon: 'fa-signature',
            color: 'amber',
            unreadCount: approvalItems.filter((i) => !i.isRead).length,
            items: approvalItems,
          },
        ]);
      })
      .catch(() => {
        // Dự phòng giữ mảng mặc định nếu chưa đăng nhập hoặc lỗi mạng
      });
  }, [t, currentLang, readIds]);

  const handleMarkItemRead = (itemId: string) => {
    const newReadIds = new Set(readIds);
    newReadIds.add(itemId);
    saveReadIds(newReadIds);

    setStreams((prev) =>
      prev.map((stream) => {
        const target = stream.items.find((i) => i.id === itemId);
        const wasUnread = target ? !target.isRead : false;
        return {
          ...stream,
          unreadCount: wasUnread ? Math.max(0, stream.unreadCount - 1) : stream.unreadCount,
          items: stream.items.map((i) => (i.id === itemId ? { ...i, isRead: true } : i)),
        };
      })
    );
  };

  const handleOpenDoc = (item: NotificationItem) => {
    // 1. Đánh dấu thông báo cụ thể này đã đọc và trừ số đếm chưa đọc trên từng mục (Dòng 18)
    handleMarkItemRead(item.id);

    // Thông báo nhân sự mới và thông báo bị thay người ký chỉ để đọc, không mở trang chi tiết
    if (item.id.startsWith('staff-') || item.id.startsWith('replaced-')) return;

    setIsOpen(false);
    // 2. Chuyển hướng hoặc mở xem trước
    if (item.id.startsWith('comment-')) {
      navigate(`/approvals/${item.id.split('-')[1]}`);
      return;
    }
    if (item.id.startsWith('sign-')) {
      const signingId = item.id.replace('sign-', '');
      navigate(`/approvals/${signingId}`);
      return;
    }
    if (activeTab === 'approvals') {
      navigate('/approvals');
      return;
    }
    setPreviewDoc({
      code: item.code,
      title: item.title,
      date: item.time,
      sender: item.senderOrDept,
    });
  };

  const handleMarkAllRead = () => {
    const allIds = new Set(readIds);
    allStreams.forEach((s) => {
      s.items.forEach((item) => allIds.add(item.id));
    });
    saveReadIds(allIds);

    setStreams((prev) =>
      prev.map((s) => ({
        ...s,
        unreadCount: 0,
        items: s.items.map((item) => ({ ...item, isRead: true })),
      }))
    );
  };

  // Close when clicking outside (support both pointerdown and touchstart)
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  const newStaffItems: NotificationItem[] = newStaff.map((person) => ({
    id: `staff-${person.id}`,
    code: t('notifications.newStaffBadge'),
    title: t('notifications.newStaffTitle', { name: person.ho_ten }),
    senderOrDept: `${person.chuc_vu} - ${person.don_vi}`,
    time: new Date(person.created_at).toLocaleDateString('vi-VN'),
    isRead: readIds.has(`staff-${person.id}`),
  }));
  const signingNoticeItems: NotificationItem[] = signingNotices.map((c) => {
    // Người ký đã bị thay có thể không còn xem được hồ sơ nên thông báo chỉ để đọc
    const id = c.loai_thong_bao === 'THAY_NGUOI_KY' ? `replaced-${c.id}` : `comment-${c.trinh_ky}-${c.id}`;
    return {
      id,
      code: t(SIGNING_NOTICE_BADGES[c.loai_thong_bao] ?? 'notifications.signingCommentBadge'),
      title: c.van_ban,
      senderOrDept: [c.nguoi_thao_tac, c.ly_do].filter(Boolean).join(': ')
        || (c.loai_thong_bao === 'CAN_CHUYEN_VAN_BAN_DI' ? t('notifications.signingToOutgoingHint') : ''),
      time: new Date(c.created_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }),
      isRead: readIds.has(id),
    };
  });
  const allStreams: StreamData[] = [
    ...streams.map((s) => (s.type === 'approvals'
      ? { ...s, items: [...signingNoticeItems, ...s.items], unreadCount: s.unreadCount + signingNoticeItems.filter((i) => !i.isRead).length }
      : s)),
    {
      type: 'newStaff',
      label: 'Nhân sự',
      icon: 'fa-user-plus',
      color: 'blue',
      unreadCount: newStaffItems.filter((item) => !item.isRead).length,
      items: newStaffItems,
    },
  ];
  const totalUnread = allStreams.reduce((acc, s) => acc + s.unreadCount, 0);
  const currentStream = allStreams.find((s) => s.type === activeTab) || allStreams[0];

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        className="relative w-9 h-9 rounded-lg flex items-center justify-center text-text-secondary hover:text-text-main hover:bg-surface-hover transition-colors duration-fast"
        onClick={() => setIsOpen(!isOpen)}
        title="Thông báo hệ thống"
        aria-label="Thông báo"
      >
        <i className="fa-regular fa-bell text-base" />
        {totalUnread > 0 && (
          <span
            className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-danger ring-2 ring-header shadow-sm"
            aria-label="Có thông báo mới"
          />
        )}
      </button>

      {isOpen && (
        <div className="dropdown-animate fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-[380px] max-h-[calc(100vh-80px)] sm:max-h-[520px] rounded-xl bg-surface-elevated border border-border-subtle shadow-2xl flex flex-col z-[10001] overflow-hidden">
            <div className="p-3.5 border-b border-subtle flex items-center justify-between bg-surface/40">
              <div>
                <span className="font-bold text-sm text-text-main">{t('notifications.title')}</span>
                <div className="text-xs text-text-muted">
                  {t('notifications.unreadCount', { count: totalUnread.toString() })}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-xs text-primary font-semibold hover:underline bg-transparent border-0 cursor-pointer"
                  onClick={handleMarkAllRead}
                >
                  {t('notifications.markAllRead')}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="w-6 h-6 rounded-full bg-surface-hover border border-subtle text-text-secondary flex items-center justify-center hover:text-text-main text-xs"
                  title="Đóng bảng thông báo"
                  aria-label="Đóng"
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>
            </div>

            {/* Streams Tab Navigation: Đến, Đi, Mật, Chờ Duyệt (Hiển thị số lượng chi tiết từng mục) */}
            <div className="flex items-center p-1.5 bg-surface border-b border-subtle gap-1 overflow-x-auto">
              {allStreams.map((stream) => {
                const streamLabelKey = `notifications.${stream.type}`;
                const streamLabel = t(streamLabelKey) !== streamLabelKey ? t(streamLabelKey) : stream.label;
                const isConfidential = stream.type === 'confidential';

                return (
                  <button
                    key={stream.type}
                    type="button"
                    className={`flex-1 py-1.5 px-1 sm:px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 sm:gap-1.5 transition-colors duration-fast whitespace-nowrap ${
                      activeTab === stream.type
                        ? isConfidential
                          ? 'bg-danger/10 text-danger border border-danger/25 font-semibold shadow-sm'
                          : 'bg-surface-elevated text-primary font-semibold shadow-sm'
                        : isConfidential
                          ? 'text-danger/80 hover:text-danger hover:bg-danger/5'
                          : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
                    }`}
                    onClick={() => setActiveTab(stream.type)}
                  >
                    <i className={`fa-solid ${stream.icon} text-xs hidden sm:inline-block`} />
                    <span>{streamLabel}</span>
                    {stream.unreadCount > 0 && (
                      <span
                        className={`text-[10px] min-w-[18px] h-[18px] px-1 rounded-full font-bold flex items-center justify-center leading-none ${
                          isConfidential
                            ? 'bg-danger text-white'
                            : 'bg-primary text-white'
                        }`}
                      >
                        {stream.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Stream Item List */}
            <div className="flex-1 overflow-y-auto divide-y divide-subtle p-1 max-h-[360px]">
              {currentStream.items.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-text-muted">
                  <i
                    className={`fa-solid ${currentStream.icon} text-2xl mb-2 ${
                      activeTab === 'confidential' ? 'opacity-40 text-danger' : 'opacity-30'
                    }`}
                  />
                  <span className="text-xs font-medium">
                    {activeTab === 'newStaff'
                      ? t('notifications.emptyNewStaff')
                      : activeTab === 'approvals'
                      ? 'Không có hồ sơ trình ký chờ duyệt'
                      : activeTab === 'confidential'
                        ? (t('notifications.emptyConfidential') || 'Không có văn bản mật mới')
                        : 'Không có thông báo mới'}
                  </span>
                </div>
              ) : (
                currentStream.items.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => handleOpenDoc(item)}
                    className={`p-3 hover:bg-surface-hover rounded-lg transition-colors duration-fast cursor-pointer flex flex-col relative ${
                      item.isRead ? 'opacity-75' : 'bg-surface/50 font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      {!item.isRead && (
                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" title="Chưa đọc" />
                      )}
                      {!item.isRead && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMarkItemRead(item.id);
                          }}
                          className="ml-auto text-[10px] text-primary hover:underline font-semibold bg-transparent border-0 cursor-pointer flex items-center gap-1"
                          title="Đánh dấu đã đọc"
                        >
                          <i className="fa-solid fa-check text-[9px]" />
                          <span>Đã đọc</span>
                        </button>
                      )}
                      <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-surface border border-subtle text-text-secondary">
                        {item.code}
                      </span>
                      {(item.priority === 'confidential' || item.scope === 'HAN_CHE' || activeTab === 'confidential') && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-danger-subtle text-danger border border-danger/25 flex items-center gap-1">
                          <i className="fa-solid fa-lock text-[9px]" />
                          <span>Mật</span>
                        </span>
                      )}
                      {item.priority === 'urgent' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded font-bold bg-warning-subtle text-warning flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-warning inline-block" />
                          <span>Khẩn</span>
                        </span>
                      )}
                    </div>
                    <div className="font-medium text-xs text-text-main line-clamp-2 leading-relaxed">
                      {item.title}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-text-muted mt-1.5">
                      <span className="min-w-0 truncate" title={item.senderOrDept}>{item.senderOrDept}</span>
                      <span className="ml-2 shrink-0">{item.time}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer xem thêm khi ở tab Chờ Duyệt (Trình ký) */}
            {activeTab === 'approvals' && (
              <div className="p-2.5 border-t border-subtle bg-surface/50 text-center select-none">
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    navigate('/approvals');
                  }}
                  className="text-xs text-primary font-semibold hover:underline flex items-center justify-center gap-1.5 mx-auto cursor-pointer"
                >
                  <i className="fa-solid fa-file-signature text-xs" />
                  <span>Xem quy trình trình ký số điện tử »</span>
                </button>
              </div>
            )}
          </div>
      )}

      {/* Modal Xem Trước Văn Bản khi bấm vào thông báo */}
      {previewDoc && (
        <DocumentPreviewModal
          isOpen={!!previewDoc}
          onClose={() => setPreviewDoc(null)}
          document={previewDoc}
          docType={activeTab === 'outgoing' ? 'outgoing' : 'incoming'}
        />
      )}
    </div>
  );
}



