import React from 'react';
import { DropdownSearchInput } from './DropdownSearchInput';

export interface ChecklistOptionItem {
  id: number;
  label: string;
  title?: string;
}

export interface MultiSelectChecklistBoxProps {
  title: string;
  subtitle?: string;
  required?: boolean;
  items: ReadonlyArray<ChecklistOptionItem>;
  filteredItems: ReadonlyArray<ChecklistOptionItem>;
  selectedIds: number[];
  selectedCountLabel?: string;
  selectAllLabel: string;
  deselectAllLabel: string;
  searchValue: string;
  onSearchChange: (nextValue: string) => void;
  searchPlaceholder: string;
  clearSearchLabel: string;
  emptyListMessage: string;
  noMatchingMessage: string;
  onToggleItem: (id: number) => void;
  onToggleAll: () => void;
  helpText?: string;
  error?: string;
  wrapperClassName?: string;
}

/**
 * Khối chọn nhiều mục dùng chung cho Loại tài liệu và Phòng ban được hiển thị (Nội bộ phòng ban).
 */
export const MultiSelectChecklistBox: React.FC<MultiSelectChecklistBoxProps> = ({
  title,
  subtitle,
  required = false,
  items,
  filteredItems,
  selectedIds,
  selectedCountLabel,
  selectAllLabel,
  deselectAllLabel,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  clearSearchLabel,
  emptyListMessage,
  noMatchingMessage,
  onToggleItem,
  onToggleAll,
  helpText,
  error,
  wrapperClassName = '',
}) => {
  const allSelected = items.length > 0 && items.every((item) => selectedIds.includes(item.id));

  return (
    <div className={`p-3 rounded-xl bg-surface border border-border-subtle space-y-2.5 ${wrapperClassName}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="text-xs font-semibold text-main">
            {title} {required && <span className="text-danger">*</span>}
            {subtitle && (
              <span className="text-muted font-normal text-xs ml-1">{subtitle}</span>
            )}
          </span>
          {selectedIds.length > 0 && selectedCountLabel && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-subtle text-primary shrink-0">
              {selectedCountLabel}
            </span>
          )}
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={onToggleAll}
            className="text-xs text-primary hover:underline font-semibold shrink-0 cursor-pointer"
          >
            {allSelected ? deselectAllLabel : selectAllLabel}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="p-3 rounded-lg bg-surface-elevated border border-dashed border-border-subtle text-xs text-muted italic">
          {emptyListMessage}
        </div>
      ) : (
        <>
          <DropdownSearchInput
            value={searchValue}
            onChange={onSearchChange}
            placeholder={searchPlaceholder}
            clearLabel={clearSearchLabel}
            inputClassName="bg-surface-elevated"
          />

          {filteredItems.length === 0 ? (
            <div className="p-3 rounded-lg bg-surface-elevated border border-dashed border-border-subtle text-xs text-muted text-center">
              {noMatchingMessage}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto py-0.5 pr-0.5 custom-scrollbar">
              {filteredItems.map((item) => {
                const isChecked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    title={item.title || item.label}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer select-none transition-colors border ${
                      isChecked
                        ? 'bg-primary-subtle text-primary font-semibold border-primary/25'
                        : 'bg-surface-elevated/40 border-transparent hover:bg-surface-elevated text-secondary'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleItem(item.id)}
                      className="rounded border-border-subtle text-primary focus:ring-0 cursor-pointer shrink-0"
                    />
                    <span className="truncate">{item.label}</span>
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}

      {helpText && (
        <div className="px-2.5 py-1.5 rounded-lg bg-primary-subtle/40 border border-primary/20 text-[11px] text-secondary flex items-start gap-1.5">
          <i className="fa-solid fa-circle-info text-primary mt-0.5 shrink-0" />
          <span>{helpText}</span>
        </div>
      )}

      {error && (
        <p className="text-danger text-xs font-medium">{error}</p>
      )}
    </div>
  );
};

