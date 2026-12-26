import React, { useState } from 'react';
import { useTranslation } from '@i18n/translate';
import type { DonViStatistics } from '../../types/statistics';
import { DashboardCard, EmptyNote } from './DashboardCard';
import { percent } from './utils';

const COLLAPSED_ROWS = 8;

interface DonViTableProps {
  rows: DonViStatistics[];
  withoutDonVi: number;
  /** Đang lọc một phòng ban thì không cho bấm tên phòng để lọc tiếp. */
  filtered: boolean;
  onSelectDonVi: (id: number) => void;
}

const cellStyle: React.CSSProperties = {
  padding: '10px 10px',
  borderBottom: '1px solid var(--border-subtle)',
  fontSize: '0.86rem',
  textAlign: 'right',
  whiteSpace: 'nowrap',
};

function Progress({ value }: { value: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' }}>
      <div
        aria-hidden="true"
        style={{ width: '90px', height: '8px', borderRadius: 'var(--radius-full)', background: 'var(--bg-canvas)', overflow: 'hidden' }}
      >
        <div style={{ width: `${value}%`, height: '100%', background: 'var(--color-success)' }} />
      </div>
      <span style={{ width: '38px', textAlign: 'right', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{value}%</span>
    </div>
  );
}

/** Số liệu theo phòng ban được gắn cho công việc. Mặc định hiện 8 phòng nhiều việc nhất. */
export default function DonViTable({ rows, withoutDonVi, filtered, onSelectDonVi }: DonViTableProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const headers = [
    t('work.dashboard.donVi.colTotal'),
    t('work.dashboard.donVi.colOpen'),
    t('work.dashboard.donVi.colPending'),
    t('work.dashboard.donVi.colLate'),
    t('work.dashboard.donVi.colCompleted'),
    t('work.dashboard.donVi.colRate'),
  ];

  return (
    <DashboardCard
      title={t('work.dashboard.donVi.title')}
      subtitle={filtered ? t('work.dashboard.donVi.subtitleFiltered') : t('work.dashboard.donVi.subtitle')}
      icon="fa-solid fa-building"
    >
      {rows.length === 0 ? (
        <EmptyNote>{t('work.dashboard.donVi.empty')}</EmptyNote>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '640px' }}>
            <thead>
              <tr>
                <th style={{ ...cellStyle, textAlign: 'left', fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                  {t('work.dashboard.donVi.colName')}
                </th>
                {headers.map((header) => (
                  <th key={header} style={{ ...cellStyle, fontSize: '0.76rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  <td style={{ ...cellStyle, textAlign: 'left', whiteSpace: 'normal', minWidth: '180px' }}>
                    {filtered ? (
                      <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{row.ten}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectDonVi(row.id)}
                        title={t('work.dashboard.donVi.select')}
                        style={{
                          border: 'none',
                          background: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          fontWeight: 600,
                          color: 'var(--color-primary)',
                          textAlign: 'left',
                          fontSize: 'inherit',
                        }}
                      >
                        {row.ten}
                      </button>
                    )}
                  </td>
                  <td style={{ ...cellStyle, fontWeight: 700, color: 'var(--text-main)' }}>{row.total}</td>
                  <td style={cellStyle}>{row.open}</td>
                  <td style={cellStyle}>{row.pendingApproval}</td>
                  <td style={{ ...cellStyle, color: row.late > 0 ? 'var(--color-danger)' : undefined, fontWeight: row.late > 0 ? 700 : undefined }}>
                    {row.late}
                  </td>
                  <td style={cellStyle}>{row.completed}</td>
                  <td style={cellStyle}><Progress value={percent(row.completed, row.total)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(rows.length > COLLAPSED_ROWS || withoutDonVi > 0) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {withoutDonVi > 0 ? t('work.dashboard.donVi.without', { count: withoutDonVi }) : ''}
          </span>
          {rows.length > COLLAPSED_ROWS && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              style={{
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                borderRadius: 'var(--radius-full)',
                padding: '6px 14px',
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--text-main)',
                cursor: 'pointer',
              }}
            >
              {expanded ? t('work.dashboard.donVi.collapse') : t('work.dashboard.donVi.showAll', { count: rows.length })}
            </button>
          )}
        </div>
      )}
    </DashboardCard>
  );
}
