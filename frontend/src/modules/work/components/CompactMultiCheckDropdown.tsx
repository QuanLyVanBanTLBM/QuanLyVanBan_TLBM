import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Ô chọn nhiều mục dạng dropdown thu gọn (tìm kiếm, checkbox, bộ đếm và nút Xong).
 * Dùng chung cho Phòng ban phối hợp và Nhóm phân quyền được xem trong TaskFormModal.
 */

export interface MultiCheckOption {
  id: number;
  label: string;
  secondaryLabel?: string;
}

interface CompactMultiCheckDropdownProps {
  options: MultiCheckOption[];
  value: number[];
  onChange: (nextIds: number[]) => void;
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
  invalid?: boolean;
  placeholder: string;
  searchPlaceholder: string;
  loadingText: string;
  noResultsText: string;
  countLabel: string;
  selectedSummaryText: string;
  clearLabel: string;
  doneLabel: string;
  testId?: string;
}

export default function CompactMultiCheckDropdown({
  options,
  value,
  onChange,
  open,
  onOpenChange,
  disabled = false,
  loading = false,
  invalid = false,
  placeholder,
  searchPlaceholder,
  loadingText,
  noResultsText,
  countLabel,
  selectedSummaryText,
  clearLabel,
  doneLabel,
  testId,
}: CompactMultiCheckDropdownProps) {
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const closePanel = useCallback(() => {
    setSearch('');
    onOpenChange(false);
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closePanel();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open, closePanel]);

  const selectedOptions = useMemo(
    () => options.filter((opt) => value.includes(opt.id)),
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.secondaryLabel || '').toLowerCase().includes(q),
    );
  }, [options, search]);

  const toggleItem = (id: number, checked: boolean) => {
    if (checked) {
      onChange(value.includes(id) ? value : [...value, id]);
    } else {
      onChange(value.filter((item) => item !== id));
    }
  };

  const handleToggle = () => {
    if (disabled) return;
    if (open) {
      closePanel();
    } else {
      onOpenChange(true);
    }
  };

  return (
    <div ref={containerRef} data-testid={testId} style={{ position: 'relative' }}>
      <div
        style={{
          width: '100%',
          minHeight: '40px',
          borderRadius: 'var(--radius-md)',
          border: `1px solid ${
            invalid
              ? 'var(--color-danger)'
              : open
                ? 'var(--border-focus)'
                : 'var(--border-subtle)'
          }`,
          background: disabled ? 'var(--bg-surface-hover)' : 'var(--bg-surface)',
          display: 'flex',
          alignItems: 'center',
          opacity: disabled ? 0.65 : 1,
        }}
      >
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          onClick={handleToggle}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: '38px',
            padding: '6px 12px',
            paddingRight: value.length > 0 && !disabled ? '4px' : '12px',
            border: 'none',
            background: 'transparent',
            color: 'var(--text-main)',
            fontFamily: 'inherit',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            textAlign: 'left',
            cursor: disabled ? 'not-allowed' : 'pointer',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              minWidth: 0,
              flex: 1,
              overflow: 'hidden',
            }}
          >
            {value.length === 0 ? (
              <span
                style={{
                  color: 'var(--text-muted)',
                  fontSize: '0.85rem',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {placeholder}
              </span>
            ) : selectedOptions.length === 1 && value.length === 1 ? (
              <span
                style={{
                  fontWeight: 600,
                  color: 'var(--text-main)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {selectedOptions[0].label}
              </span>
            ) : (
              <>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-full)',
                    background: 'var(--color-primary-subtle)',
                    border: '1px solid var(--color-primary-border)',
                    color: 'var(--color-primary)',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {countLabel}
                </span>
                {selectedOptions.length > 0 && (
                  <span
                    style={{
                      fontWeight: 500,
                      color: 'var(--text-main)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {selectedOptions.map((opt) => opt.label).join(', ')}
                  </span>
                )}
              </>
            )}
          </div>

          {!(value.length > 0 && !disabled) && (
            <i
              className="fa-solid fa-chevron-down"
              style={{
                fontSize: '0.72rem',
                color: 'var(--text-muted)',
                transition: 'transform 0.15s ease',
                transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
                flexShrink: 0,
              }}
            />
          )}
        </button>

        {value.length > 0 && !disabled && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingRight: '12px', flexShrink: 0 }}>
            <button
              type="button"
              aria-label={clearLabel}
              title={clearLabel}
              onClick={() => onChange([])}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '20px',
                height: '20px',
                border: 'none',
                background: 'transparent',
                borderRadius: 'var(--radius-full)',
                color: 'var(--text-muted)',
                fontSize: '0.72rem',
                cursor: 'pointer',
              }}
            >
              <i className="fa-solid fa-xmark" />
            </button>
            <span
              aria-hidden="true"
              onClick={handleToggle}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <i
                className="fa-solid fa-chevron-down"
                style={{
                  fontSize: '0.72rem',
                  color: 'var(--text-muted)',
                  transition: 'transform 0.15s ease',
                  transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </span>
          </div>
        )}
      </div>

      {open && !disabled && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            zIndex: 40,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface-elevated)',
            boxShadow: 'var(--shadow-lg)',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
            <input
              type="text"
              autoFocus
              placeholder={searchPlaceholder}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontFamily: 'inherit',
                fontSize: '0.84rem',
                outline: 'none',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '10px 12px',
              maxHeight: '200px',
              overflowY: 'auto',
            }}
          >
            {loading && options.length === 0 && (
              <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                {loadingText}
              </span>
            )}
            {filteredOptions.map((opt) => {
              const checked = value.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '0.84rem',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => toggleItem(opt.id, event.target.checked)}
                  />
                  <span>{opt.label}</span>
                  {opt.secondaryLabel && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      ({opt.secondaryLabel})
                    </span>
                  )}
                </label>
              );
            })}
            {!loading && filteredOptions.length === 0 && (
              <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                {noResultsText}
              </span>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 12px',
              borderTop: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface-hover)',
            }}
          >
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {selectedSummaryText}
            </span>
            <button
              type="button"
              onClick={closePanel}
              style={{
                padding: '4px 12px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: 'var(--color-primary)',
                color: '#ffffff',
                fontFamily: 'inherit',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {doneLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
