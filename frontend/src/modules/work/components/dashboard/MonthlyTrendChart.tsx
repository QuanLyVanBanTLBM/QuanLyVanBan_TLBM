import React from 'react';
import { useTranslation } from '@i18n/translate';
import type { MonthlyCount } from '../../types/statistics';
import { DashboardCard } from './DashboardCard';

// Khung vẽ theo đơn vị viewBox; chế độ gọn (điện thoại) hẹp hơn để chữ không bị thu nhỏ quá mức.
const WIDE = { width: 560, height: 200 };
const COMPACT = { width: 340, height: 210 };
const PAD = { top: 22, right: 8, bottom: 34, left: 34 };
const CREATED_COLOR = 'var(--color-primary)';
const COMPLETED_COLOR = 'var(--color-success)';

/** Trục tung chia 4 nấc số nguyên, tối thiểu 4 để cột không cao vống khi số liệu nhỏ. */
function axisMax(values: number[]): number {
  const max = Math.max(0, ...values);
  if (max <= 4) return 4;
  return Math.ceil(max / 4) * 4;
}

function monthLabel(month: string, lang: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  if (lang === 'en') {
    return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleString('en', { month: 'short', timeZone: 'UTC' })
      + ` ${String(year).slice(2)}`;
  }
  return `T${monthNumber}/${String(year).slice(2)}`;
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
      <span aria-hidden="true" style={{ width: '10px', height: '10px', borderRadius: '3px', background: color }} />
      {label}
    </span>
  );
}

/** Xu hướng 6 tháng: số việc giao mới và số việc được duyệt hoàn thành theo tháng. */
export default function MonthlyTrendChart({ monthly, compact = false }: { monthly: MonthlyCount[]; compact?: boolean }) {
  const { t, currentLang } = useTranslation();
  const { width: WIDTH, height: HEIGHT } = compact ? COMPACT : WIDE;
  const max = axisMax(monthly.flatMap((item) => [item.created, item.completed]));
  const plotWidth = WIDTH - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const groupWidth = plotWidth / Math.max(monthly.length, 1);
  const barWidth = Math.min(20, groupWidth * 0.28);
  const y = (value: number) => PAD.top + plotHeight - (value / max) * plotHeight;
  const totalCreated = monthly.reduce((sum, item) => sum + item.created, 0);
  const totalCompleted = monthly.reduce((sum, item) => sum + item.completed, 0);
  const legend = (
    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: compact ? 'flex-start' : 'flex-end' }}>
      <Legend color={CREATED_COLOR} label={t('work.dashboard.trend.created')} />
      <Legend color={COMPLETED_COLOR} label={t('work.dashboard.trend.completed')} />
    </div>
  );

  return (
    <DashboardCard
      title={t('work.dashboard.trend.title')}
      subtitle={t('work.dashboard.trend.subtitle', { created: totalCreated, completed: totalCompleted })}
      icon="fa-solid fa-chart-column"
      action={compact ? undefined : legend}
    >
      {compact && legend}
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={monthly
          .map((item) => `${monthLabel(item.month, currentLang)}: ${t('work.dashboard.trend.created')} ${item.created}, ${t('work.dashboard.trend.completed')} ${item.completed}`)
          .join('; ')}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        {[0, 1, 2, 3, 4].map((step) => {
          const value = (max / 4) * step;
          return (
            <g key={step}>
              <line
                x1={PAD.left}
                x2={WIDTH - PAD.right}
                y1={y(value)}
                y2={y(value)}
                style={{ stroke: 'var(--border-subtle)', strokeDasharray: step === 0 ? undefined : '3 4' }}
              />
              <text
                x={PAD.left - 8}
                y={y(value) + 4}
                textAnchor="end"
                style={{ fill: 'var(--text-muted)', fontSize: '11px' }}
              >
                {value}
              </text>
            </g>
          );
        })}

        {monthly.map((item, index) => {
          const center = PAD.left + groupWidth * index + groupWidth / 2;
          const bars = [
            { key: 'created', value: item.created, color: CREATED_COLOR, x: center - barWidth - 2 },
            { key: 'completed', value: item.completed, color: COMPLETED_COLOR, x: center + 2 },
          ];
          return (
            <g key={item.month}>
              {bars.map((bar) => (
                <g key={bar.key}>
                  <rect
                    x={bar.x}
                    y={y(bar.value)}
                    width={barWidth}
                    height={Math.max(0, PAD.top + plotHeight - y(bar.value))}
                    rx={3}
                    style={{ fill: bar.color }}
                  >
                    <title>{`${monthLabel(item.month, currentLang)} — ${t(`work.dashboard.trend.${bar.key}`)}: ${bar.value}`}</title>
                  </rect>
                  {bar.value > 0 && (
                    <text
                      x={bar.x + barWidth / 2}
                      y={y(bar.value) - 5}
                      textAnchor="middle"
                      style={{ fill: 'var(--text-secondary)', fontSize: '11px', fontWeight: 600 }}
                    >
                      {bar.value}
                    </text>
                  )}
                </g>
              ))}
              <text
                x={center}
                y={HEIGHT - 10}
                textAnchor="middle"
                style={{ fill: 'var(--text-secondary)', fontSize: '12px' }}
              >
                {monthLabel(item.month, currentLang)}
              </text>
            </g>
          );
        })}
      </svg>
    </DashboardCard>
  );
}
