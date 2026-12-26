import React from 'react';

interface StatCardProps {
  label: string;
  value: number;
  hint: string;
  icon: string;
  color: string;
  background: string;
  /** Chiếm hai cột của lưới (dùng trên điện thoại để 5 thẻ không lẻ một thẻ). */
  wide?: boolean;
}

/** Thẻ chỉ số lớn ở hàng đầu dashboard. */
export default function StatCard({ label, value, hint, icon, color, background, wide = false }: StatCardProps) {
  return (
    <div
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-xl)',
        padding: '16px 18px',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        minWidth: 0,
        gridColumn: wide ? 'span 2' : undefined,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
          {label}
        </span>
        <span
          aria-hidden="true"
          style={{
            width: '34px',
            height: '34px',
            flexShrink: 0,
            borderRadius: 'var(--radius-md)',
            background,
            color,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <i className={icon} />
        </span>
      </div>
      <strong style={{ fontSize: '1.9rem', lineHeight: 1, fontWeight: 800, color }}>{value}</strong>
      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{hint}</span>
    </div>
  );
}
