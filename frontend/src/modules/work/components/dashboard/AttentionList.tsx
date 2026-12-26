import React from 'react';
import { useTranslation } from '@i18n/translate';
import { isoToDisplay } from '../DateInput';
import type { AttentionTask } from '../../types/statistics';
import { DashboardCard, EmptyNote } from './DashboardCard';
import { daysBetween } from './utils';

interface AttentionListProps {
  kind: 'overdue' | 'dueSoon';
  items: AttentionTask[];
  today: string;
  dueSoonDays: number;
  onOpenTask: (taskId: number) => void;
}

/** Danh sách ngắn các việc cần chú ý: trễ hạn lâu nhất, hoặc sắp đến hạn. */
export default function AttentionList({ kind, items, today, dueSoonDays, onOpenTask }: AttentionListProps) {
  const { t } = useTranslation();
  const overdue = kind === 'overdue';
  const tone = overdue
    ? { color: 'var(--color-danger)', background: 'var(--color-danger-subtle)' }
    : { color: 'var(--color-warning-text)', background: 'var(--color-warning-subtle)' };

  const chipText = (dueDate: string) => {
    const days = daysBetween(today, dueDate);
    if (overdue) return t('work.dashboard.attention.lateDays', { count: -days });
    if (days === 0) return t('work.dashboard.attention.dueToday');
    return t('work.dashboard.attention.daysLeft', { count: days });
  };

  return (
    <DashboardCard
      title={overdue ? t('work.dashboard.attention.overdueTitle') : t('work.dashboard.attention.dueSoonTitle', { days: dueSoonDays })}
      subtitle={overdue ? t('work.dashboard.attention.overdueSubtitle') : t('work.dashboard.attention.dueSoonSubtitle')}
      icon={overdue ? 'fa-solid fa-triangle-exclamation' : 'fa-regular fa-calendar-days'}
    >
      {items.length === 0 ? (
        <EmptyNote>{overdue ? t('work.dashboard.attention.overdueEmpty') : t('work.dashboard.attention.dueSoonEmpty')}</EmptyNote>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {items.map((item, index) => (
            <li
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 0',
                borderTop: index === 0 ? 'none' : '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <button
                  type="button"
                  onClick={() => onOpenTask(item.id)}
                  title={item.title}
                  style={{
                    display: 'block',
                    maxWidth: '100%',
                    border: 'none',
                    background: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    color: 'var(--color-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {item.title}
                </button>
                <p style={{ marginTop: '2px', fontSize: '0.78rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t('work.dashboard.attention.due', { date: isoToDisplay(item.dueDate) })}
                  {item.hosts.length > 0 && ` · ${t('work.dashboard.attention.host', { names: item.hosts.join(', ') })}`}
                </p>
              </div>
              <span
                style={{
                  flexShrink: 0,
                  padding: '3px 10px',
                  borderRadius: 'var(--radius-full)',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: tone.color,
                  background: tone.background,
                  whiteSpace: 'nowrap',
                }}
              >
                {chipText(item.dueDate)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DashboardCard>
  );
}
