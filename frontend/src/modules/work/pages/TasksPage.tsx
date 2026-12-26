import React, { useEffect, useState } from 'react';
import authService from '@lib/authService';
import { useTranslation } from '@i18n/translate';
import { presetListFilters } from '../listState';
import TaskDashboardPage from './TaskDashboardPage';
import TaskDetailPage from './TaskDetailPage';
import TaskListPage from './TaskListPage';

/**
 * Điểm vào của module Công việc (page id 'tasks').
 * Dự án không dùng router theo URL nên việc chuyển giữa danh sách và chi tiết nằm trong state của trang,
 * lưu vào sessionStorage để không mất khi layout tạm gỡ trang lúc rê chuột qua menu.
 *
 * Vị trí đã lưu LUÔN gắn với tài khoản đã mở nó (`owner`). Đăng xuất chỉ dọn localStorage,
 * sessionStorage sống suốt vòng đời của tab, nên nếu không gắn chủ sở hữu thì người đăng nhập
 * sau trên cùng tab sẽ bị mở thẳng vào việc mà người trước đang xem — rò rỉ trạng thái giữa
 * hai tài khoản, và còn văng lỗi nếu tài khoản mới không có quyền xem việc đó.
 */

type Tab = 'list' | 'dashboard';
type View = { mode: Tab } | { mode: 'detail'; taskId: number; from: Tab };

const VIEW_STORAGE_KEY = 'work.view';

/** Định danh người đang đăng nhập; chuỗi rỗng nghĩa là chưa xác định được. */
function currentOwner(): string {
  const session = authService.getSession();
  if (!session) return '';
  return String(session.id ?? session.username ?? '');
}

function readView(owner: string): View {
  // Chưa xác định được người dùng thì không khôi phục gì cho chắc.
  if (!owner) return { mode: 'dashboard' };
  try {
    const raw = window.sessionStorage.getItem(VIEW_STORAGE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as { mode?: string; taskId?: number; from?: string; owner?: string })
      : null;
    // Thiếu owner = dữ liệu của bản cũ, cũng không khôi phục vì không biết của ai.
    if (parsed && parsed.owner === owner) {
      if (parsed.mode === 'detail' && Number(parsed.taskId) > 0) {
        // Bản cũ không có `from`: mở từ danh sách.
        const from: Tab = parsed.from === 'dashboard' ? 'dashboard' : 'list';
        return { mode: 'detail', taskId: Number(parsed.taskId), from };
      }
      if (parsed.mode === 'list') return { mode: 'list' };
    }
  } catch {
    // Dữ liệu lưu bị hỏng thì mở Tổng quan.
  }
  // Vào trang Công việc lần đầu thì mở Tổng quan (dashboard) trước.
  return { mode: 'dashboard' };
}

export default function TasksPage() {
  const { t } = useTranslation();
  const owner = currentOwner();
  const [view, setView] = useState<View>(() => readView(owner));
  useEffect(() => {
    if (!owner) return;
    try {
      window.sessionStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ ...view, owner }));
    } catch {
      // Không lưu được thì chỉ mất vị trí khi quay lại.
    }
  }, [view, owner]);

  const openTask = (from: Tab) => (taskId: number) => setView({ mode: 'detail', taskId, from });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {view.mode === 'detail' ? (
        <TaskDetailPage
          key={`detail-${view.taskId}`}
          taskId={view.taskId}
          onBack={() => setView({ mode: view.from })}
          backLabel={view.from === 'dashboard' ? t('work.common.backToDashboard') : undefined}
        />
      ) : (
        <>
          <WorkTabs active={view.mode} onChange={(mode) => setView({ mode })} />
          {view.mode === 'dashboard' ? (
            <TaskDashboardPage
              onOpenTask={openTask('dashboard')}
              onOpenList={(filters) => {
                presetListFilters(filters);
                setView({ mode: 'list' });
              }}
            />
          ) : (
            <TaskListPage onOpenTask={openTask('list')} />
          )}
        </>
      )}
    </div>
  );
}

const TABS: { id: Tab; icon: string; labelKey: string }[] = [
  { id: 'dashboard', icon: 'fa-solid fa-chart-pie', labelKey: 'work.tabs.dashboard' },
  { id: 'list', icon: 'fa-solid fa-list-ul', labelKey: 'work.tabs.list' },
];

function WorkTabs({ active, onChange }: { active: Tab; onChange: (tab: Tab) => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t('work.tabs.label')}
      style={{
        display: 'inline-flex',
        alignSelf: 'flex-start',
        gap: '4px',
        padding: '4px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-full)',
        boxShadow: 'var(--shadow-xs)',
      }}
    >
      {TABS.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(tab.id)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '7px 16px',
              border: 'none',
              borderRadius: 'var(--radius-full)',
              background: selected ? 'var(--color-primary)' : 'transparent',
              color: selected ? 'var(--color-on-primary)' : 'var(--text-secondary)',
              fontSize: '0.86rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'background var(--transition-fast)',
            }}
          >
            <i className={tab.icon} aria-hidden="true" />
            {t(tab.labelKey)}
          </button>
        );
      })}
    </div>
  );
}
