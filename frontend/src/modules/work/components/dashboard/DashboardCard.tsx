import React from 'react';

interface DashboardCardProps {
  title: string;
  subtitle?: string;
  icon?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}

export function DashboardCard({ title, subtitle, icon, action, children }: DashboardCardProps) {
  return (
    <section
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-xl)',
        padding: '18px 20px',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        minWidth: 0,
      }}
    >
      {/* Không dùng thẻ header: CSS toàn cục của layout gắn nền và đổ bóng cho mọi thẻ header. */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' }}>
        <div style={{ minWidth: 0 }}>
          <h2
            style={{
              fontSize: '0.98rem',
              fontWeight: 700,
              color: 'var(--text-main)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {icon && <i className={icon} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />}
            {title}
          </h2>
          {subtitle && (
            <p style={{ marginTop: '2px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{subtitle}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{
        padding: '18px 12px',
        textAlign: 'center',
        fontSize: '0.86rem',
        color: 'var(--text-muted)',
        background: 'var(--bg-canvas)',
        borderRadius: 'var(--radius-md)',
      }}
    >
      {children}
    </p>
  );
}
