import React, { useEffect, useMemo, useState } from 'react';
import { t, useTranslation } from '@i18n/translate';
import { ApiError, toMessage } from '../api/client';
import { DonViOption, listAllDonVi } from '../api/donVi';
import { listEmployees, listTaskRecipientGroups } from '../api/employees';
import { downloadAttachment } from '../api/taskActions';
import { createTask, getTask, updateTask } from '../api/tasks';
import { Attachment, TaskDetail, TaskFormValues, TaskRecipientGroup } from '../types/task';
import DateInput, { todayIso } from './DateInput';
import CompactMultiCheckDropdown, { MultiCheckOption } from './CompactMultiCheckDropdown';
import EmployeeMultiSelect from './EmployeeMultiSelect';
import EmployeeSelect from './EmployeeSelect';
import FilePicker, { fileIconClass, formatFileSize } from './FilePicker';
import WorkAlert from './WorkAlert';
import WorkModal from './WorkModal';

/**
 * Form "Cập nhật thông tin công việc", dùng chung cho Thêm (taskId = null) và Sửa.
 * Kiểm tra dữ liệu ngay tại trình duyệt theo đúng quy tắc của backend; lỗi backend trả về
 * (nếu có) vẫn được hiện dưới đúng trường.
 */

type FieldName =
  | 'title'
  | 'createdDate'
  | 'dueDate'
  | 'requirement'
  | 'hostId'
  | 'directorIds'
  | 'participantIds'
  | 'nhomQuyenIds'
  | 'attachments';

type FieldErrors = Partial<Record<FieldName, string>>;
type ScopeSourceMode = 'unit' | 'group' | 'both';

const FIELD_NAMES: FieldName[] = [
  'title',
  'createdDate',
  'dueDate',
  'requirement',
  'hostId',
  'directorIds',
  'participantIds',
  'nhomQuyenIds',
  'attachments',
];

interface TaskFormModalProps {
  open: boolean;
  /** null khi thêm mới. */
  taskId: number | null;
  onClose: () => void;
  onSaved: (task: TaskDetail, mode: 'create' | 'edit') => void;
}

function emptyValues(): TaskFormValues {
  return {
    title: '',
    createdDate: todayIso(),
    dueDate: '',
    requirement: '',
    hostId: null,
    directorIds: [],
    participantIds: [],
    isPublic: true,
    isImportant: false,
    donViIds: [],
    nhomQuyenIds: [],
    attachments: [],
    removeAttachmentIds: [],
  };
}

function validate(values: TaskFormValues, isEdit: boolean): FieldErrors {
  const errors: FieldErrors = {};
  const today = todayIso();

  if (!values.title.trim()) errors.title = t('work.taskForm.errTitle');
  if (!values.requirement.trim()) errors.requirement = t('work.taskForm.errRequirement');

  if (!values.createdDate) {
    errors.createdDate = t('work.taskForm.errCreatedDate');
  } else if (!isEdit && values.createdDate < today) {
    errors.createdDate = t('work.taskForm.errCreatedDatePast');
  }

  if (!values.dueDate) {
    errors.dueDate = t('work.taskForm.errDueDate');
  } else if (values.createdDate && values.dueDate < values.createdDate) {
    errors.dueDate = t('work.taskForm.errDueDateBeforeCreated');
  } else if (isEdit && values.dueDate < today) {
    errors.dueDate = t('work.taskForm.errDueDatePast');
  }

  if (values.hostId === null) errors.hostId = t('work.taskForm.errHost');
  if (!values.directorIds.length) errors.directorIds = t('work.taskForm.errDirectors');
  if (!values.participantIds.length) {
    errors.participantIds = t('work.taskForm.errParticipants');
  }

  const overlap = values.participantIds.some(
    (id) => id === values.hostId || values.directorIds.includes(id),
  ) || values.directorIds.includes(values.hostId ?? -1);
  if (overlap) {
    errors.participantIds = t('work.taskForm.errRoleOverlap');
  }

  return errors;
}

function toFormValues(task: TaskDetail): TaskFormValues {
  return {
    title: task.title,
    createdDate: task.createdDate,
    dueDate: task.dueDate,
    requirement: task.requirement,
    hostId: task.host ? task.host.id : null,
    directorIds: task.directors.map((person) => person.id),
    participantIds: task.participants.map((person) => person.id),
    isPublic: task.isPublic,
    isImportant: Boolean(task.isImportant),
    donViIds: task.donViIds,
    nhomQuyenIds: task.nhomQuyenIds ?? [],
    attachments: [],
    removeAttachmentIds: [],
  };
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: '6px',
  fontSize: '0.82rem',
  fontWeight: 700,
  color: 'var(--text-main)',
};

function textAreaStyle(invalid: boolean): React.CSSProperties {
  return {
    width: '100%',
    minHeight: '96px',
    padding: '10px 12px',
    borderRadius: 'var(--radius-md)',
    border: `1px solid ${invalid ? 'var(--color-danger)' : 'var(--border-subtle)'}`,
    background: 'var(--bg-surface)',
    color: 'var(--text-main)',
    fontSize: '0.88rem',
    fontFamily: 'inherit',
    lineHeight: 1.6,
    resize: 'vertical',
    outline: 'none',
  };
}

function Field({
  label,
  required,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} style={labelStyle}>
        {label}
        {required && <span style={{ color: 'var(--color-danger)' }}> *</span>}
      </label>
      {hint && (
        <div style={{ marginTop: '-2px', marginBottom: '6px', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
          {hint}
        </div>
      )}
      {children}
      {error && (
        <div style={{ marginTop: '4px', fontSize: '0.76rem', color: 'var(--color-danger)', lineHeight: 1.5 }}>
          {error}
        </div>
      )}
    </div>
  );
}

export default function TaskFormModal({ open, taskId, onClose, onSaved }: TaskFormModalProps) {
  const { t: tr } = useTranslation();
  const isEdit = taskId !== null;
  const [values, setValues] = useState<TaskFormValues>(emptyValues);
  const [existingFiles, setExistingFiles] = useState<Attachment[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState('');
  const [lockedReason, setLockedReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [donViList, setDonViList] = useState<DonViOption[]>([]);
  const [donViLoaded, setDonViLoaded] = useState(false);
  const [recipientGroups, setRecipientGroups] = useState<TaskRecipientGroup[]>([]);
  const [recipientGroupsLoaded, setRecipientGroupsLoaded] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'donVi' | 'nhomQuyen' | null>(null);
  const [scopeMode, setScopeMode] = useState<ScopeSourceMode>('unit');
  // Phòng ban của từng cán bộ (id cán bộ -> id phòng ban), dùng để bỏ chọn người không thuộc phòng ban đã chọn.
  const [employeeUnits, setEmployeeUnits] = useState<Record<number, number | null>>({});
  const [donViNotice, setDonViNotice] = useState('');
  // Chủ trì / cán bộ tham gia đã có sẵn trong công việc đang sửa: giữ nguyên, chỉ áp quy tắc cho người chọn mới.
  const [existingSolverIds, setExistingSolverIds] = useState<number[]>([]);
  // Phòng ban phối hợp không bắt buộc. Khi có chọn (chế độ Theo phòng ban / Kết hợp cả 2) thì chủ trì và
  // cán bộ tham gia chỉ chọn trong các phòng ban đó; để trống hoặc chế độ Theo nhóm phân quyền thì chọn tự do.
  const solverDonViIds = scopeMode === 'group' ? [] : values.donViIds;

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    listEmployees('', controller.signal)
      .then((items) => {
        const units: Record<number, number | null> = {};
        items.forEach((item) => {
          units[item.id] = item.donViId ?? null;
        });
        setEmployeeUnits(units);
      })
      .catch(() => {
        // Không tải được thì không tự bỏ chọn ai; backend vẫn kiểm tra lại khi lưu.
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    listAllDonVi()
      .then((items) => {
        setDonViList(items);
        setDonViLoaded(true);
      })
      .catch(() => {
        setDonViLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    listTaskRecipientGroups(controller.signal)
      .then((items) => {
        setRecipientGroups(items);
        setRecipientGroupsLoaded(true);
      })
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setRecipientGroupsLoaded(true);
      });
    return () => controller.abort();
  }, [open]);

  const donViOptions = useMemo<MultiCheckOption[]>(
    () => donViList.map((d) => ({ id: d.id, label: d.ten })),
    [donViList],
  );

  const recipientGroupOptions = useMemo<MultiCheckOption[]>(
    () =>
      recipientGroups.map((g) => ({
        id: g.id,
        label: g.name,
        secondaryLabel: g.ma_nhom_quyen || undefined,
      })),
    [recipientGroups],
  );

  useEffect(() => {
    if (!open) return undefined;

    setErrors({});
    setFormError('');
    setLockedReason('');
    setExistingFiles([]);
    setOpenDropdown(null);
    setDonViNotice('');
    setExistingSolverIds([]);

    if (taskId === null) {
      setValues(emptyValues());
      setScopeMode('unit');
      return undefined;
    }

    const controller = new AbortController();
    setLoading(true);
    getTask(taskId, controller.signal)
      .then((task) => {
        const nextValues = toFormValues(task);
        setValues(nextValues);
        setExistingSolverIds([
          ...(task.host ? [task.host.id] : []),
          ...task.participants.map((person) => person.id),
        ]);
        setExistingFiles(task.attachments);
        if (nextValues.donViIds.length > 0 && nextValues.nhomQuyenIds.length > 0) {
          setScopeMode('both');
        } else if (nextValues.nhomQuyenIds.length > 0) {
          setScopeMode('group');
        } else {
          setScopeMode('unit');
        }
        if (!task.permissions.canEdit) {
          setLockedReason(
            t('work.taskForm.lockedReason', { status: task.statusLabel }),
          );
        }
      })
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setFormError(toMessage(cause));
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [open, taskId]);

  const update = <K extends keyof TaskFormValues>(key: K, next: TaskFormValues[K]) => {
    setValues((previous) => ({ ...previous, [key]: next }));
    setErrors((previous) => ({ ...previous, [key]: undefined }));
  };

  /**
   * Áp phòng ban dùng để lọc cán bộ giải quyết: bỏ chọn chủ trì / cán bộ tham gia không thuộc các phòng ban đó.
   * Danh sách rỗng (không chọn phòng ban, hoặc chế độ Theo nhóm phân quyền) thì không bỏ ai.
   */
  const pruneSolvers = (filterDonViIds: number[], nextValues: Partial<TaskFormValues> = {}) => {
    const allowed = new Set(filterDonViIds);
    const keep = (employeeId: number) => {
      if (allowed.size === 0) return true;
      if (existingSolverIds.includes(employeeId) || !(employeeId in employeeUnits)) return true;
      const unit = employeeUnits[employeeId];
      return unit !== null && allowed.has(unit);
    };
    const hostKept = values.hostId === null || keep(values.hostId);
    const participantIds = values.participantIds.filter(keep);
    const removed = (hostKept ? 0 : 1) + values.participantIds.length - participantIds.length;
    setValues((previous) => ({
      ...previous,
      ...nextValues,
      hostId: hostKept ? previous.hostId : null,
      participantIds: previous.participantIds.filter(keep),
    }));
    setDonViNotice(removed ? tr('work.taskForm.donViPruned', { count: String(removed) }) : '');
  };

  const changeScopeMode = (mode: ScopeSourceMode) => {
    setScopeMode(mode);
    setOpenDropdown(null);
    pruneSolvers(mode === 'group' ? [] : values.donViIds);
  };

  const toggleRemoveFile = (attachmentId: number) => {
    setValues((previous) => ({
      ...previous,
      removeAttachmentIds: previous.removeAttachmentIds.includes(attachmentId)
        ? previous.removeAttachmentIds.filter((id) => id !== attachmentId)
        : [...previous.removeAttachmentIds, attachmentId],
    }));
  };

  const handleSubmit = async () => {
    const effectiveValues: TaskFormValues = {
      ...values,
      donViIds: scopeMode === 'group' ? [] : values.donViIds,
      nhomQuyenIds: scopeMode === 'unit' ? [] : values.nhomQuyenIds,
    };
    const found = validate(effectiveValues, isEdit);
    const count = Object.values(found).filter(Boolean).length;
    if (count) {
      setErrors(found);
      setFormError(tr('work.taskForm.validationCount', { count: String(count) }));
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const saved = isEdit
        ? await updateTask(taskId as number, effectiveValues)
        : await createTask(effectiveValues);
      onSaved(saved, isEdit ? 'edit' : 'create');
    } catch (cause) {
      if (cause instanceof ApiError) {
        const mapped: FieldErrors = {};
        FIELD_NAMES.forEach((name) => {
          const message = cause.errorFor(name);
          if (message) mapped[name] = message;
        });
        setErrors(mapped);
        const otherMessage = cause.errorFor('non_field_errors') || cause.errorFor('detail') || cause.errorFor('removeAttachmentIds');
        setFormError(
          otherMessage ||
          (Object.keys(mapped).length
            ? tr('work.taskForm.serverValidation')
            : cause.message),
        );
      } else {
        setFormError(toMessage(cause));
      }
    } finally {
      setSaving(false);
    }
  };

  const today = todayIso();
  const dueMin = isEdit
    ? [values.createdDate, today].filter(Boolean).sort().pop()
    : values.createdDate || today;
  const disabled = loading || saving || Boolean(lockedReason);

  return (
    <WorkModal
      open={open}
      title={tr('work.taskForm.modalTitle')}
      subtitle={isEdit ? tr('work.taskForm.subtitleEdit') : tr('work.taskForm.subtitleCreate')}
      onClose={onClose}
      width="lg"
      busy={saving}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{
              padding: '9px 16px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-main)',
              fontWeight: 600,
              fontSize: '0.86rem',
              cursor: saving ? 'not-allowed' : 'pointer',
            }}
          >
            {tr('work.taskForm.cancelButton')}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={disabled}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '9px 18px',
              borderRadius: 'var(--radius-md)',
              border: 'none',
              background: 'var(--color-primary)',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.86rem',
              cursor: disabled ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.6 : 1,
            }}
          >
            <i className={saving ? 'fa-solid fa-circle-notch fa-spin' : 'fa-solid fa-floppy-disk'} />
            {saving ? tr('work.common.saving') : tr('work.taskForm.saveButton')}
          </button>
        </>
      }
    >
      {loading ? (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-secondary)' }}>
          <i className="fa-solid fa-circle-notch fa-spin" /> {tr('work.taskForm.loadingTask')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {lockedReason && <WorkAlert variant="warning" message={lockedReason} />}
          {formError && <WorkAlert variant="danger" message={formError} onClose={() => setFormError('')} />}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
              gap: '18px 24px',
              alignItems: 'start',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <Field label={tr('work.taskForm.labelTitle')} required htmlFor="work-form-title" error={errors.title}>
                <textarea
                  id="work-form-title"
                  value={values.title}
                  disabled={disabled}
                  onChange={(event) => update('title', event.target.value)}
                  placeholder={tr('work.taskForm.placeholderTitle')}
                  style={textAreaStyle(Boolean(errors.title))}
                />
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px' }}>
                <Field label={tr('work.taskForm.labelCreatedDate')} required error={errors.createdDate}>
                  <DateInput
                    value={values.createdDate}
                    onChange={(next) => update('createdDate', next)}
                    min={isEdit ? undefined : today}
                    disabled={disabled}
                    invalid={Boolean(errors.createdDate)}
                    ariaLabel={tr('work.taskForm.labelCreatedDate')}
                  />
                </Field>
                <Field label={tr('work.taskForm.labelDueDate')} required error={errors.dueDate}>
                  <DateInput
                    value={values.dueDate}
                    onChange={(next) => update('dueDate', next)}
                    min={dueMin}
                    disabled={disabled}
                    invalid={Boolean(errors.dueDate)}
                    ariaLabel={tr('work.taskForm.labelDueDate')}
                  />
                </Field>
              </div>

              <Field label={tr('work.taskForm.labelRequirement')} required htmlFor="work-form-requirement" error={errors.requirement}>
                <textarea
                  id="work-form-requirement"
                  value={values.requirement}
                  disabled={disabled}
                  onChange={(event) => update('requirement', event.target.value)}
                  placeholder={tr('work.taskForm.placeholderRequirement')}
                  style={textAreaStyle(Boolean(errors.requirement))}
                />
              </Field>

              <Field label={tr('work.taskForm.labelAttachments')} error={errors.attachments}>
                {existingFiles.length > 0 && (
                  <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px' }}>
                    {existingFiles.map((file) => {
                      const removing = values.removeAttachmentIds.includes(file.id);
                      return (
                        <li
                          key={file.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '8px 10px',
                            borderRadius: 'var(--radius-sm)',
                            border: `1px solid ${removing ? 'var(--color-danger-border)' : 'var(--border-subtle)'}`,
                            background: removing ? 'var(--color-danger-subtle)' : 'var(--bg-surface-hover)',
                          }}
                        >
                          <i className={fileIconClass(file.fileName)} style={{ color: 'var(--color-primary)' }} />
                          <button
                            type="button"
                            onClick={() => downloadAttachment(file).catch((err) => setFormError(toMessage(err)))}
                            title={file.fileName}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              padding: 0,
                              border: 'none',
                              background: 'transparent',
                              color: removing ? 'var(--text-muted)' : 'var(--color-primary)',
                              fontSize: '0.84rem',
                              fontWeight: 600,
                              fontFamily: 'inherit',
                              textAlign: 'left',
                              cursor: 'pointer',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              textDecoration: removing ? 'line-through' : 'none',
                            }}
                          >
                            {file.fileName}
                          </button>
                          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                            {removing ? tr('work.taskForm.willDeleteOnSave') : formatFileSize(file.size)}
                          </span>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => toggleRemoveFile(file.id)}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: removing ? 'var(--color-primary)' : 'var(--color-danger)',
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              cursor: disabled ? 'not-allowed' : 'pointer',
                              padding: '2px 4px',
                            }}
                          >
                            {removing ? tr('work.taskForm.keepFile') : tr('work.taskForm.removeFile')}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <FilePicker
                  files={values.attachments}
                  onChange={(files) => update('attachments', files)}
                  disabled={disabled}
                  buttonLabel={isEdit ? tr('work.taskForm.addFile') : tr('work.taskForm.selectFile')}
                />
              </Field>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-hover)',
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={values.isPublic}
                  disabled={disabled}
                  onChange={(event) => update('isPublic', event.target.checked)}
                  style={{ marginTop: '3px' }}
                />
                <span>
                  <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-main)' }}>
                    {tr('work.taskForm.labelVisibility')}
                  </span>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {tr('work.taskForm.visibilityHint')}
                  </span>
                </span>
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${values.isImportant ? 'var(--color-danger-border)' : 'var(--border-subtle)'}`,
                  background: values.isImportant ? 'var(--color-danger-subtle)' : 'var(--bg-surface-hover)',
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  data-testid="task-important-checkbox"
                  checked={values.isImportant}
                  disabled={disabled}
                  onChange={(event) => update('isImportant', event.target.checked)}
                  style={{ marginTop: '3px' }}
                />
                <span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', fontWeight: 700, color: values.isImportant ? 'var(--color-danger)' : 'var(--text-main)' }}>
                    <i className="fa-solid fa-star" style={{ fontSize: '0.78rem', color: 'var(--color-danger)' }} />
                    {tr('work.taskForm.labelImportant')}
                  </span>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {tr('work.taskForm.importantHint')}
                  </span>
                </span>
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <Field
                label={tr('work.taskForm.labelHost')}
                required
                hint={tr('work.taskForm.hostHint')}
                error={errors.hostId}
              >
                <EmployeeSelect
                  value={values.hostId}
                  onChange={(next) => update('hostId', next)}
                  excludeIds={[...values.directorIds, ...values.participantIds]}
                  recipientGroups={recipientGroups}
                  donViIds={solverDonViIds}
                  disabled={disabled}
                  invalid={Boolean(errors.hostId)}
                  placeholder={tr('work.taskForm.placeholderHost')}
                />
              </Field>

              <Field label={tr('work.taskForm.labelDirectors')} required error={errors.directorIds}>
                <EmployeeMultiSelect
                  value={values.directorIds}
                  onChange={(next) => update('directorIds', next)}
                  excludeIds={[...(values.hostId !== null ? [values.hostId] : []), ...values.participantIds]}
                  recipientGroups={recipientGroups}
                  disabled={disabled}
                  invalid={Boolean(errors.directorIds)}
                  placeholder={tr('work.taskForm.placeholderDirectors')}
                />
              </Field>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-hover)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  <i className="fa-solid fa-sliders" style={{ fontSize: '0.78rem', color: 'var(--color-primary)' }} />
                  <span>{tr('work.taskForm.scopeModeLabel')}</span>
                </div>
                <div
                  style={{
                    display: 'inline-flex',
                    flexWrap: 'wrap',
                    gap: '4px',
                    padding: '4px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                  }}
                >
                  {(
                    [
                      { mode: 'unit' as ScopeSourceMode, label: tr('work.taskForm.scopeModeUnit'), icon: 'fa-building' },
                      { mode: 'group' as ScopeSourceMode, label: tr('work.taskForm.scopeModeGroup'), icon: 'fa-users-gear' },
                      { mode: 'both' as ScopeSourceMode, label: tr('work.taskForm.scopeModeBoth'), icon: 'fa-layer-group' },
                    ]
                  ).map((opt) => {
                    const active = scopeMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        disabled={disabled}
                        data-testid={`task-scope-mode-${opt.mode}`}
                        onClick={() => {
                          if (disabled) return;
                          changeScopeMode(opt.mode);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '5px 10px',
                          borderRadius: 'var(--radius-sm)',
                          border: 'none',
                          background: active ? 'var(--color-primary)' : 'transparent',
                          color: active ? '#ffffff' : 'var(--text-secondary)',
                          fontFamily: 'inherit',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: disabled ? 'not-allowed' : 'pointer',
                          opacity: disabled ? 0.65 : 1,
                        }}
                      >
                        <i className={`fa-solid ${opt.icon}`} style={{ fontSize: '0.72rem' }} />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {scopeMode === 'unit'
                    ? tr('work.taskForm.scopeModeUnitHint')
                    : scopeMode === 'group'
                      ? tr('work.taskForm.scopeModeGroupHint')
                      : tr('work.taskForm.scopeModeBothHint')}
                </div>
              </div>

              {(scopeMode === 'unit' || scopeMode === 'both') && (
                <Field
                  label={tr('work.taskForm.labelDonVi')}
                  hint={tr('work.taskForm.donViHint')}
                >
                  <CompactMultiCheckDropdown
                    testId="task-don-vi-box"
                    options={donViOptions}
                    value={values.donViIds}
                    onChange={(next) => pruneSolvers(next, { donViIds: next })}
                    open={openDropdown === 'donVi'}
                    onOpenChange={(nextOpen) => setOpenDropdown(nextOpen ? 'donVi' : null)}
                    disabled={disabled}
                    loading={!donViLoaded}
                    placeholder={tr('work.taskForm.donViPlaceholder')}
                    searchPlaceholder={tr('work.taskForm.donViSearchPlaceholder')}
                    loadingText={tr('work.taskForm.donViLoading')}
                    noResultsText={tr('work.taskForm.donViNoResults')}
                    countLabel={tr('work.taskForm.donViCount', { count: String(values.donViIds.length) })}
                    selectedSummaryText={tr('work.taskForm.multiSelectedCount', { count: String(values.donViIds.length) })}
                    clearLabel={tr('work.taskForm.donViClear')}
                    doneLabel={tr('work.taskForm.multiDone')}
                  />
                </Field>
              )}

              {solverDonViIds.length > 0 && (
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {tr('work.taskForm.solverDonViHint')}
                </div>
              )}

              {donViNotice && (
                <div role="status" style={{ fontSize: '0.76rem', color: 'var(--color-warning)', lineHeight: 1.5 }}>
                  {donViNotice}
                </div>
              )}

              {(scopeMode === 'group' || scopeMode === 'both') && (
                <Field
                  label={tr('work.taskForm.labelNhomQuyen')}
                  hint={tr('work.taskForm.nhomQuyenHint')}
                  error={errors.nhomQuyenIds}
                >
                  <CompactMultiCheckDropdown
                    testId="task-nhom-quyen-box"
                    options={recipientGroupOptions}
                    value={values.nhomQuyenIds}
                    onChange={(next) => update('nhomQuyenIds', next)}
                    open={openDropdown === 'nhomQuyen'}
                    onOpenChange={(nextOpen) => setOpenDropdown(nextOpen ? 'nhomQuyen' : null)}
                    disabled={disabled}
                    loading={!recipientGroupsLoaded}
                    invalid={Boolean(errors.nhomQuyenIds)}
                    placeholder={tr('work.taskForm.nhomQuyenPlaceholder')}
                    searchPlaceholder={tr('work.taskForm.nhomQuyenSearchPlaceholder')}
                    loadingText={tr('work.taskForm.nhomQuyenLoading')}
                    noResultsText={tr('work.taskForm.nhomQuyenNoResults')}
                    countLabel={tr('work.taskForm.nhomQuyenCount', { count: String(values.nhomQuyenIds.length) })}
                    selectedSummaryText={tr('work.taskForm.multiSelectedCount', { count: String(values.nhomQuyenIds.length) })}
                    clearLabel={tr('work.taskForm.nhomQuyenClear')}
                    doneLabel={tr('work.taskForm.multiDone')}
                  />
                </Field>
              )}

              <Field label={tr('work.taskForm.labelParticipants')} required error={errors.participantIds}>
                <EmployeeMultiSelect
                  value={values.participantIds}
                  onChange={(next) => update('participantIds', next)}
                  excludeIds={[...(values.hostId !== null ? [values.hostId] : []), ...values.directorIds]}
                  recipientGroups={recipientGroups}
                  donViIds={solverDonViIds}
                  disabled={disabled}
                  invalid={Boolean(errors.participantIds)}
                  placeholder={tr('work.taskForm.placeholderParticipants')}
                />
              </Field>

              <WorkAlert
                variant="info"
                message={tr('work.taskForm.roleExclusiveHint')}
              />
            </div>
          </div>
        </div>
      )}
    </WorkModal>
  );
}
