import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@i18n/translate';
import { DonViOption, listDonViFilterOptions } from '../api/donVi';
import { useIsMobile } from '../hooks/useIsMobile';
import { TASK_STATUS_LABELS, TaskFilters, TaskStatus } from '../types/task';
import DateInput, { isoToDisplay, todayIso } from './DateInput';
import {
  DateField,
  DateMode,
  DateRange,
  dateFieldOf,
  detectDateMode,
  monthRange,
  rangeOf,
  withDateRange,
  yearOptions,
  yearRange,
} from './dateFilter';

/**
 * Thanh lọc phía trên bảng. Ô tìm kiếm tự áp dụng sau khi ngừng gõ (debounce), kể cả khi
 * xóa trắng (danh sách trở lại đầy đủ). Trạng thái và khoảng ngày vẫn áp dụng khi bấm
 * "Tìm kiếm" hoặc Enter, để thao tác chọn ngày/trạng thái giữa chừng không bị gọi API.
 */

const SEARCH_DEBOUNCE_MS = 350;

export type FilterDraft = Required<
  Pick<TaskFilters, 'search' | 'status' | 'createdFrom' | 'createdTo' | 'dueFrom' | 'dueTo' | 'donViId'>
>;

interface TaskFilterBarProps {
  value: FilterDraft;
  busy?: boolean;
  onSearch: (filters: FilterDraft) => void;
  onCreate: () => void;
  /** Ẩn nút Thêm công việc khi tài khoản thiếu quyền add_congviec (backend chặn POST). */
  canCreate?: boolean;
}

const STATUS_OPTIONS = Object.entries(TASK_STATUS_LABELS) as [TaskStatus, string][];
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

/** Nhãn ô "từ / đến" theo mốc thời gian đang lọc. */
const RANGE_LABEL_KEYS: Record<DateField, { from: string; to: string }> = {
  created: { from: 'work.filter.createdFrom', to: 'work.filter.createdTo' },
  due: { from: 'work.filter.dueFrom', to: 'work.filter.dueTo' },
};

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: '6px',
  fontSize: '0.78rem',
  fontWeight: 600,
  color: 'var(--text-secondary)',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '100%',
  boxSizing: 'border-box',
  padding: '9px 12px',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-surface)',
  color: 'var(--text-main)',
  fontSize: '0.88rem',
  fontFamily: 'inherit',
  outline: 'none',
};

export default function TaskFilterBar({ value, busy = false, onSearch, onCreate, canCreate = true }: TaskFilterBarProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [draft, setDraft] = useState<FilterDraft>(value);
  const [error, setError] = useState('');
  const [donViList, setDonViList] = useState<DonViOption[]>([]);
  // Mốc thời gian và kiểu lọc suy ra từ khoảng ngày đang lưu (mở lại trang vẫn đúng kiểu lọc cũ).
  const [dateField, setDateField] = useState<DateField>(() => dateFieldOf(value));
  const [dateMode, setDateMode] = useState<DateMode>(
    () => detectDateMode(rangeOf(value, dateFieldOf(value))).mode,
  );

  // Danh mục phòng ban chỉ tải một lần khi mở trang. Gọi hỏng thì ô chọn chỉ còn mục
  // "Tất cả phòng ban", các bộ lọc khác vẫn dùng được bình thường.
  useEffect(() => {
    const controller = new AbortController();
    listDonViFilterOptions(controller.signal)
      .then(setDonViList)
      .catch(() => setDonViList([]));
    return () => controller.abort();
  }, []);

  const hasFilter = Boolean(
    value.search ||
      value.status ||
      value.createdFrom ||
      value.createdTo ||
      value.dueFrom ||
      value.dueTo ||
      value.donViId,
  );

  const submit = (next: FilterDraft = draft) => {
    const field = dateFieldOf(next);
    const range = rangeOf(next, field);
    if (range.from && range.to && range.from > range.to) {
      setError(
        t('work.filter.dateRangeError', {
          fromLabel: t(RANGE_LABEL_KEYS[field].from),
          toLabel: t(RANGE_LABEL_KEYS[field].to),
          from: isoToDisplay(range.from),
          to: isoToDisplay(range.to),
        }),
      );
      return;
    }
    setError('');
    onSearch({ ...next, search: next.search.trim() });
  };

  // Ô tìm kiếm tự áp dụng sau khi ngừng gõ; dropdown tình trạng áp dụng ngay khi chọn.
  // Lần render đầu bỏ qua để không gọi API thừa khi mở trang.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return undefined;
    }
    const timer = window.setTimeout(() => submit(), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.search]);

  const statusFirstRender = useRef(true);
  useEffect(() => {
    if (statusFirstRender.current) {
      statusFirstRender.current = false;
      return;
    }
    submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.status]);

  const donViFirstRender = useRef(true);
  useEffect(() => {
    if (donViFirstRender.current) {
      donViFirstRender.current = false;
      return;
    }
    submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.donViId]);

  const reset = () => {
    const empty: FilterDraft = {
      search: '',
      status: '',
      createdFrom: '',
      createdTo: '',
      dueFrom: '',
      dueTo: '',
      donViId: '',
    };
    setError('');
    setDateField('created');
    setDateMode('range');
    setDraft(empty);
    onSearch(empty);
  };

  const today = todayIso();
  const currentYear = Number(today.slice(0, 4));
  const currentRange = rangeOf(draft, dateField);
  const detected = detectDateMode(currentRange);
  const selectedYear = detected.year ?? currentYear;
  const selectedMonth = detected.month ?? Number(today.slice(5, 7));
  const rangeLabels = RANGE_LABEL_KEYS[dateField];

  /** Đặt khoảng ngày cho mốc đang chọn; chọn tháng / năm / mốc thì lọc ngay như ô Tình trạng. */
  const applyRange = (field: DateField, range: DateRange, autoSubmit: boolean) => {
    const next = withDateRange(draft, field, range);
    setDraft(next);
    if (autoSubmit) submit(next);
  };

  const changeDateField = (field: DateField) => {
    setDateField(field);
    applyRange(field, currentRange, Boolean(currentRange.from || currentRange.to));
  };

  const changeDateMode = (mode: DateMode) => {
    setDateMode(mode);
    if (mode === 'month') applyRange(dateField, monthRange(selectedYear, selectedMonth), true);
    if (mode === 'year') applyRange(dateField, yearRange(selectedYear), true);
  };

  const yearSelect = (
    <div>
      <label htmlFor="work-filter-year" style={fieldLabelStyle}>
        {t('work.filter.year')}
      </label>
      <select
        id="work-filter-year"
        value={selectedYear}
        onChange={(event) => {
          const year = Number(event.target.value);
          applyRange(dateField, dateMode === 'month' ? monthRange(year, selectedMonth) : yearRange(year), true);
        }}
        style={inputStyle}
      >
        {yearOptions(currentYear, detected.year).map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, minmax(0, 1fr))',
          gap: isMobile ? '10px' : '16px',
          alignItems: 'end',
        }}
      >
        <div>
          <label htmlFor="work-filter-status" style={fieldLabelStyle}>
            {t('work.filter.status')}
          </label>
          <select
            id="work-filter-status"
            value={draft.status}
            onChange={(event) => setDraft({ ...draft, status: event.target.value as TaskStatus | '' })}
            style={inputStyle}
          >
            <option value="">{t('work.filter.all')}</option>
            {STATUS_OPTIONS.map(([status]) => (
              <option key={status} value={status}>
                {t(`work.status.${status}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="work-filter-don-vi" style={fieldLabelStyle}>
            {t('work.filter.donVi')}
          </label>
          <select
            id="work-filter-don-vi"
            value={draft.donViId === '' ? '' : String(draft.donViId)}
            onChange={(event) =>
              setDraft({ ...draft, donViId: event.target.value === '' ? '' : Number(event.target.value) })
            }
            style={inputStyle}
          >
            <option value="">{t('work.filter.allDonVi')}</option>
            {donViList.map((donVi) => (
              <option key={donVi.id} value={donVi.id}>
                {donVi.ten}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="work-filter-date-field" style={fieldLabelStyle}>
            {t('work.filter.dateField')}
          </label>
          <select
            id="work-filter-date-field"
            value={dateField}
            onChange={(event) => changeDateField(event.target.value as DateField)}
            style={inputStyle}
          >
            <option value="created">{t('work.filter.dateFieldCreated')}</option>
            <option value="due">{t('work.filter.dateFieldDue')}</option>
          </select>
        </div>

        <div>
          <label htmlFor="work-filter-date-mode" style={fieldLabelStyle}>
            {t('work.filter.dateMode')}
          </label>
          <select
            id="work-filter-date-mode"
            value={dateMode}
            onChange={(event) => changeDateMode(event.target.value as DateMode)}
            style={inputStyle}
          >
            <option value="range">{t('work.filter.dateModeRange')}</option>
            <option value="month">{t('work.filter.dateModeMonth')}</option>
            <option value="year">{t('work.filter.dateModeYear')}</option>
          </select>
        </div>

        {dateMode === 'range' && (
          <>
            <div>
              <span style={fieldLabelStyle}>{t(rangeLabels.from)}</span>
              <DateInput
                value={currentRange.from}
                onChange={(from) => applyRange(dateField, { ...currentRange, from }, false)}
                max={currentRange.to || undefined}
                ariaLabel={t(rangeLabels.from)}
              />
            </div>

            <div>
              <span style={fieldLabelStyle}>{t(rangeLabels.to)}</span>
              <DateInput
                value={currentRange.to}
                onChange={(to) => applyRange(dateField, { ...currentRange, to }, false)}
                min={currentRange.from || undefined}
                ariaLabel={t(rangeLabels.to)}
              />
            </div>
          </>
        )}

        {dateMode === 'month' && (
          <>
            <div>
              <label htmlFor="work-filter-month" style={fieldLabelStyle}>
                {t('work.filter.month')}
              </label>
              <select
                id="work-filter-month"
                value={selectedMonth}
                onChange={(event) =>
                  applyRange(dateField, monthRange(selectedYear, Number(event.target.value)), true)
                }
                style={inputStyle}
              >
                {MONTHS.map((month) => (
                  <option key={month} value={month}>
                    {t('work.filter.monthOption', { month: String(month) })}
                  </option>
                ))}
              </select>
            </div>
            {yearSelect}
          </>
        )}

        {dateMode === 'year' && yearSelect}
      </div>

      {error && <div style={{ fontSize: '0.8rem', color: 'var(--color-danger)' }}>{error}</div>}

      <div
        style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          alignItems: isMobile ? 'stretch' : 'center',
        }}
      >
        {canCreate && (
          <button
            type="button"
            onClick={onCreate}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: '10px 16px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              background: 'var(--color-primary)',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.86rem',
              cursor: 'pointer',
              boxShadow: '0 4px 12px var(--color-primary-glow)',
              whiteSpace: 'nowrap',
              width: isMobile ? '100%' : 'auto',
            }}
          >
            <i className="fa-solid fa-plus" />
            {t('work.filter.addTask')}
          </button>
        )}

        <div
          style={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            gap: '8px',
            flexWrap: 'wrap',
            alignItems: isMobile ? 'stretch' : 'center',
            flex: isMobile ? '1 1 auto' : '1 1 320px',
            justifyContent: isMobile ? 'stretch' : 'flex-end',
          }}
        >
          <input
            id="work-filter-search"
            type="search"
            value={draft.search}
            placeholder={t('work.filter.searchPlaceholder')}
            aria-label={t('work.filter.searchAriaLabel')}
            onChange={(event) => setDraft({ ...draft, search: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit();
            }}
            style={{ ...inputStyle, flex: isMobile ? '1 1 auto' : '1 1 220px', width: isMobile ? '100%' : 'auto', maxWidth: isMobile ? '100%' : '360px' }}
          />
          {hasFilter && (
            <button
              type="button"
              onClick={reset}
              disabled={busy}
              style={{
                padding: '9px 14px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                fontWeight: 600,
                fontSize: '0.86rem',
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              {t('work.filter.clearFilters')}
            </button>
          )}
          <button
            type="button"
            onClick={() => submit()}
            disabled={busy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-primary-border)',
              background: 'var(--color-primary-subtle)',
              color: 'var(--color-primary)',
              fontWeight: 700,
              fontSize: '0.86rem',
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            <i className="fa-solid fa-magnifying-glass" />
            {t('work.filter.search')}
          </button>
        </div>
      </div>
    </div>
  );
}
