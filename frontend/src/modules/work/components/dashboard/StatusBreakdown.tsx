import React from 'react';
import { useTranslation } from '@i18n/translate';
import type { TaskStatus } from '../../types/task';
import { DashboardCard, EmptyNote } from './DashboardCard';
import { STATUS_COLORS, STATUS_ORDER, percent } from './utils';

interface StatusBreakdownProps {
  byStatus: Record<TaskStatus, number>;
  total: number;
  onOpenStatus: (status: TaskStatus) => void;
}

/** Phân bổ theo trạng thái: một thanh xếp chồng + từng dòng bấm được để mở danh sách đã lọc. */
export default function StatusBreakdown({ byStatus, total, onOpenStatus }: StatusBreakdownProps) {
  const { t } = useTranslation();

  return (
    <DashboardCard
      title={t('work.dashboard.status.title')}
      subtitle={t('work.dashboard.status.subtitle')}
      icon="fa-solid fa-chart-simple"
    >
      {total === 0 ? (
        <EmptyNote>{t('work.dashboard.empty')}</EmptyNote>
      ) : (
        <>
          <div
            role="img"
            aria-label={STATUS_ORDER.map((status) => `${t(`work.status.${status}`)}: ${byStatus[status] || 0}`).join(', ')}
            style={{
              display: 'flex',
              height: '14px',
              borderRadius: 'var(--radius-full)',
              overflow: 'hidden',
              background: 'var(--bg-canvas)',
              gap: '2px',
            }}
          >
            {STATUS_ORDER.filter((status) => (byStatus[status] || 0) > 0).map((status) => (
              <span
                key={status}
                title={`${t(`work.status.${status}`)}: ${byStatus[status]}`}
                style={{ width: `${(byStatus[status] / total) * 100}%`, background: STATUS_COLORS[status] }}
              />
            ))}
          </div>

          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {STATUS_ORDER.map((status) => {
              const count = byStatus[status] || 0;
              return (
                <li key={status}>
                  <button
                    type="button"
                    onClick={() => onOpenStatus(status)}
                    title={t('work.dashboard.status.openList')}
                    style={{
                      width: '100%',
                      display: 'grid',
                      gridTemplateColumns: '12px minmax(0, 1fr) 44px 48px 14px',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '7px 8px',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      background: 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                      color: 'var(--text-main)',
                      fontSize: '0.88rem',
                    }}
                    onMouseEnter={(event) => { event.currentTarget.style.background = 'var(--bg-surface-hover)'; }}
                    onMouseLeave={(event) => { event.currentTarget.style.background = 'transparent'; }}
                  >
                    <span
                      aria-hidden="true"
                      style={{ width: '10px', height: '10px', borderRadius: 'var(--radius-full)', background: STATUS_COLORS[status] }}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t(`work.status.${status}`)}
                    </span>
                    <strong style={{ textAlign: 'right' }}>{count}</strong>
                    <span style={{ textAlign: 'right', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                      {percent(count, total)}%
                    </span>
                    <i className="fa-solid fa-chevron-right" aria-hidden="true" style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </DashboardCard>
  );
}
