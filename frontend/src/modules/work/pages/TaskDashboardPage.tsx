import React, { useEffect, useState } from 'react';
import { useTranslation } from '@i18n/translate';
import { toMessage } from '../api/client';
import { DonViOption, listDonViFilterOptions } from '../api/donVi';
import { getTaskStatistics } from '../api/statistics';
import { isoToDisplay } from '../components/DateInput';
import WorkAlert from '../components/WorkAlert';
import AttentionList from '../components/dashboard/AttentionList';
import DonViTable from '../components/dashboard/DonViTable';
import MonthlyTrendChart from '../components/dashboard/MonthlyTrendChart';
import StatCard from '../components/dashboard/StatCard';
import StatusBreakdown from '../components/dashboard/StatusBreakdown';
import { percent } from '../components/dashboard/utils';
import { useIsMobile } from '../hooks/useIsMobile';
import type { FilterDraft } from '../components/TaskFilterBar';
import type { TaskStatistics } from '../types/statistics';

/**
 * Tổng quan công việc (dashboard). Mọi số liệu tính trên đúng các công việc người dùng được xem,
 * giống trang danh sách. Bấm vào một trạng thái để mở danh sách đã lọc sẵn.
 */

const DON_VI_STORAGE_KEY = 'work.dashboard.donViId';

function readDonViId(): number | '' {
  try {
    const value = Number(window.sessionStorage.getItem(DON_VI_STORAGE_KEY));
    return Number.isInteger(value) && value > 0 ? value : '';
  } catch {
    return '';
  }
}

interface TaskDashboardPageProps {
  onOpenTask: (taskId: number) => void;
  onOpenList: (filters: Partial<FilterDraft>) => void;
}

export default function TaskDashboardPage({ onOpenTask, onOpenList }: TaskDashboardPageProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [donViId, setDonViId] = useState<number | ''>(readDonViId);
  const [donViList, setDonViList] = useState<DonViOption[]>([]);
  const [data, setData] = useState<TaskStatistics | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  // Mỗi lần đổi phòng ban hoặc bấm làm mới là một request; chưa nhận kết quả của request đó thì đang tải.
  const requestKey = `${donViId}#${reloadToken}`;
  const [loadedKey, setLoadedKey] = useState('');
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const loading = loadedKey !== requestKey;
  const error = loadError && loadError.key === requestKey ? loadError.message : '';

  useEffect(() => {
    const controller = new AbortController();
    listDonViFilterOptions(controller.signal)
      .then(setDonViList)
      .catch(() => setDonViList([]));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(DON_VI_STORAGE_KEY, String(donViId));
    } catch {
      // Không lưu được thì lần sau mở lại về "Tất cả phòng ban".
    }
    const controller = new AbortController();
    const key = requestKey;
    getTaskStatistics(donViId, controller.signal)
      .then((result) => {
        setData(result);
        setLoadError(null);
        setLoadedKey(key);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setLoadError({ key, message: toMessage(cause) });
        setLoadedKey(key);
      });
    return () => controller.abort();
    // requestKey đã gồm donViId và reloadToken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const openList = (filters: Partial<FilterDraft>) => onOpenList({ ...filters, donViId });

  const byStatus = data?.byStatus;
  const openCount = byStatus ? byStatus.CHO_XU_LY + byStatus.DANG_XU_LY : 0;
  const lateCount = byStatus ? byStatus.QUA_HAN + byStatus.CHUA_HOAN_THANH : 0;
  const completedCount = byStatus ? byStatus.HOAN_THANH : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', opacity: loading && data ? 0.6 : 1, transition: 'opacity var(--transition-fast)' }}>
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 'var(--radius-xl)',
          padding: isMobile ? '14px 16px' : '20px 24px',
          boxShadow: 'var(--shadow-sm)',
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          alignItems: isMobile ? 'stretch' : 'flex-end',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div>
          <h1 style={{ fontSize: isMobile ? '1.15rem' : '1.3rem', fontWeight: 800, color: 'var(--text-main)' }}>
            {t('work.dashboard.title')}
          </h1>
          <p style={{ marginTop: '4px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            {data
              ? t('work.dashboard.subtitle', { date: isoToDisplay(data.today) })
              : t('work.dashboard.subtitleLoading')}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: isMobile ? 1 : undefined }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-main)' }}>{t('work.filter.donVi')}</span>
            <select
              id="work-dashboard-don-vi"
              value={donViId}
              onChange={(event) => setDonViId(event.target.value ? Number(event.target.value) : '')}
              style={{
                minWidth: isMobile ? 0 : '260px',
                height: '40px',
                padding: '0 12px',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: 'var(--font-size-input)',
              }}
            >
              <option value="">{t('work.filter.allDonVi')}</option>
              {donViList.map((item) => (
                <option key={item.id} value={item.id}>{item.ten}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setReloadToken((token) => token + 1)}
            disabled={loading}
            title={t('work.dashboard.reload')}
            aria-label={t('work.dashboard.reload')}
            style={{
              height: '40px',
              width: '40px',
              flexShrink: 0,
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            <i className={`fa-solid fa-rotate-right${loading ? ' fa-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <WorkAlert variant="danger" title={t('work.dashboard.loadError')} message={error}>
          <button
            type="button"
            onClick={() => setReloadToken((token) => token + 1)}
            style={{
              marginTop: '8px',
              border: '1px solid var(--color-danger-border)',
              background: 'var(--bg-surface)',
              color: 'var(--color-danger)',
              borderRadius: 'var(--radius-md)',
              padding: '6px 14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {t('work.dashboard.retry')}
          </button>
        </WorkAlert>
      )}

      {!data && loading && (
        <p style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)' }}>{t('work.dashboard.loading')}</p>
      )}

      {data && byStatus && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))',
              gap: '14px',
            }}
          >
            <StatCard
              label={t('work.dashboard.kpi.total')}
              value={data.total}
              hint={t('work.dashboard.kpi.totalHint')}
              icon="fa-solid fa-list-check"
              color="var(--color-primary)"
              background="var(--color-primary-subtle)"
              wide={isMobile}
            />
            <StatCard
              label={t('work.dashboard.kpi.open')}
              value={openCount}
              hint={data.dueSoon > 0
                ? t('work.dashboard.kpi.openHint', { count: data.dueSoon, days: data.dueSoonDays })
                : t('work.dashboard.kpi.openHintNone', { days: data.dueSoonDays })}
              icon="fa-solid fa-spinner"
              color="var(--color-info)"
              background="var(--color-info-subtle)"
            />
            <StatCard
              label={t('work.dashboard.kpi.pending')}
              value={byStatus.CHO_DUYET}
              hint={t('work.dashboard.kpi.pendingHint')}
              icon="fa-regular fa-clock"
              color="var(--color-purple)"
              background="var(--color-purple-subtle)"
            />
            <StatCard
              label={t('work.dashboard.kpi.late')}
              value={lateCount}
              hint={t('work.dashboard.kpi.lateHint', { unopened: byStatus.QUA_HAN, opened: byStatus.CHUA_HOAN_THANH })}
              icon="fa-solid fa-circle-exclamation"
              color="var(--color-danger)"
              background="var(--color-danger-subtle)"
            />
            <StatCard
              label={t('work.dashboard.kpi.completed')}
              value={completedCount}
              hint={completedCount > 0
                ? t('work.dashboard.kpi.completedHint', { rate: percent(data.completedOnTime, completedCount) })
                : t('work.dashboard.kpi.completedHintNone')}
              icon="fa-solid fa-circle-check"
              color="var(--color-success)"
              background="var(--color-success-subtle)"
            />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 3fr)',
              gap: '16px',
            }}
          >
            <StatusBreakdown
              byStatus={byStatus}
              total={data.total}
              onOpenStatus={(status) => openList({ status })}
            />
            <MonthlyTrendChart monthly={data.monthly} compact={isMobile} />
          </div>

          <DonViTable
            rows={data.byDonVi}
            withoutDonVi={data.withoutDonVi}
            filtered={donViId !== ''}
            onSelectDonVi={setDonViId}
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
              gap: '16px',
            }}
          >
            <AttentionList
              kind="overdue"
              items={data.attention.overdue}
              today={data.today}
              dueSoonDays={data.dueSoonDays}
              onOpenTask={onOpenTask}
            />
            <AttentionList
              kind="dueSoon"
              items={data.attention.dueSoon}
              today={data.today}
              dueSoonDays={data.dueSoonDays}
              onOpenTask={onOpenTask}
            />
          </div>
        </>
      )}
    </div>
  );
}
