import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from '@i18n/translate';
import { Unit } from '@app-types/organization';
import { apiClient } from '@lib/apiClient';
import { NewStaffGreeting, NewStaffIntro, Salutation, splitRecipients, toggleRecipient } from '../newStaffIntro';

interface IntroProps {
  value: NewStaffIntro;
  onChange: (next: NewStaffIntro) => void;
  disabled: boolean;
}

/** Ảnh chân dung, danh xưng và mẫu lời chào dùng trong thư giới thiệu. */
export const NewStaffPhotoFields: React.FC<IntroProps> = ({ value, onChange, disabled }) => {
  const { t } = useTranslation();
  const preview = useMemo(
    () => (value.photo && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(value.photo) : null),
    [value.photo],
  );
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const [greetings, setGreetings] = useState<NewStaffGreeting[]>([]);
  useEffect(() => {
    if (disabled || greetings.length > 0) return undefined;
    let isActive = true;
    apiClient<{ results?: NewStaffGreeting[] }>('/api/accounts/new-staff/greetings/')
      .then((data) => {
        if (isActive) setGreetings(data?.results ?? []);
      })
      // Không tải được danh sách thì vẫn gửi được: máy chủ dùng mẫu đầu tiên.
      .catch(() => undefined);
    return () => {
      isActive = false;
    };
  }, [disabled, greetings.length]);
  const selectedGreeting = greetings.find((item) => item.key === value.greeting) ?? greetings[0];

  return (
    <div
      className={`flex flex-wrap items-center gap-3 p-3 bg-surface-elevated border border-border rounded-lg ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="w-14 h-14 rounded-lg bg-primary-subtle text-primary flex items-center justify-center overflow-hidden shrink-0">
        {preview ? (
          <img src={preview} alt="" className="w-full h-full object-cover" />
        ) : (
          <i className="fa-solid fa-user text-xl" aria-hidden="true" />
        )}
      </div>
      <div className="flex-1 min-w-[180px]">
        <label htmlFor="new_staff_photo" className="block text-sm font-semibold text-main">
          {t('employees.newStaff.photo')}
        </label>
        <input
          id="new_staff_photo"
          type="file"
          accept="image/jpeg,image/png"
          disabled={disabled}
          onChange={(event) => onChange({ ...value, photo: event.target.files?.[0] ?? null })}
          className="block w-full text-xs text-muted disabled:cursor-not-allowed"
        />
        <span className="block text-xs text-muted">{t('employees.newStaff.photoHelp')}</span>
      </div>
      <div>
        <label htmlFor="new_staff_salutation" className="block text-xs font-semibold text-secondary mb-1">
          {t('employees.newStaff.salutation')}
        </label>
        <select
          id="new_staff_salutation"
          value={value.salutation}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, salutation: event.target.value as Salutation | '' })}
          className="px-3 py-2 text-sm bg-surface border border-border rounded-lg text-main disabled:cursor-not-allowed"
        >
          <option value="">{t('employees.newStaff.salutationPlaceholder')}</option>
          <option value="ONG">{t('employees.newStaff.mr')}</option>
          <option value="BA">{t('employees.newStaff.mrs')}</option>
        </select>
      </div>
      <div className="basis-full min-w-0">
        <label htmlFor="new_staff_greeting" className="block text-xs font-semibold text-secondary mb-1">
          {t('employees.newStaff.greeting')}
        </label>
        <select
          id="new_staff_greeting"
          value={selectedGreeting?.key ?? ''}
          disabled={disabled || greetings.length === 0}
          aria-describedby="new_staff_greeting_text"
          onChange={(event) => onChange({ ...value, greeting: event.target.value })}
          className="w-full px-3 py-2 text-sm bg-surface border border-border rounded-lg text-main disabled:cursor-not-allowed"
        >
          {greetings.length === 0 && <option value="">{t('employees.newStaff.greetingDefault')}</option>}
          {greetings.map((item) => (
            <option key={item.key} value={item.key}>
              {item.key}. {item.label}
            </option>
          ))}
        </select>
        <p id="new_staff_greeting_text" className="mt-1 text-xs text-muted">
          {selectedGreeting && (
            <strong className="flex items-center gap-2 text-secondary">
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full border border-border"
                style={{ backgroundColor: selectedGreeting.color }}
              />
              {selectedGreeting.title}
            </strong>
          )}
          {selectedGreeting?.text}
        </p>
      </div>
    </div>
  );
};

/** Ô email nhận thư: gõ tay (cách nhau dấu ;) hoặc chọn email phòng ban. */
export const NewStaffRecipientsInput: React.FC<IntroProps & { units: Unit[] }> = ({
  value,
  onChange,
  disabled,
  units,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const options = units.filter((unit) => Boolean(unit.email?.trim()));
  const selected = splitRecipients(value.recipients);

  return (
    <div
      className="relative flex-1 min-w-[220px]"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsOpen(false);
      }}
    >
      <input
        type="text"
        name="new_staff_recipients"
        aria-label={t('employees.newStaff.recipients')}
        placeholder={t('employees.newStaff.recipientsPlaceholder')}
        value={value.recipients}
        disabled={disabled}
        onFocus={() => setIsOpen(true)}
        onClick={() => setIsOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setIsOpen(false);
          // Enter trong ô email không được tự gửi cả biểu mẫu
          if (event.key === 'Enter') event.preventDefault();
        }}
        onChange={(event) => onChange({ ...value, recipients: event.target.value })}
        className="w-full px-3.5 py-2 text-sm bg-surface-elevated border border-border rounded-lg text-main placeholder-muted focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-60 disabled:cursor-not-allowed"
      />
      {isOpen && !disabled && options.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 mb-2 max-h-60 overflow-y-auto bg-surface-elevated border border-border rounded-lg shadow-2xl z-10 p-1">
          <p className="px-2 py-1 text-xs text-muted">{t('employees.newStaff.pickHint')}</p>
          {options.map((unit) => {
            const address = unit.email!.trim().toLowerCase();
            const isSelected = selected.includes(address);
            return (
              <button
                key={unit.id}
                type="button"
                aria-pressed={isSelected}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onChange({ ...value, recipients: toggleRecipient(value.recipients, address) })}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-surface-hover"
              >
                <i
                  aria-hidden="true"
                  className={`${isSelected ? 'fa-solid fa-square-check text-primary' : 'fa-regular fa-square text-muted'} text-sm`}
                />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-main truncate">{unit.ten}</span>
                  <span className="block text-xs text-muted truncate">{address}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
