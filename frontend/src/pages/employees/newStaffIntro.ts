export type Salutation = 'ONG' | 'BA';

export interface NewStaffGreeting {
  key: string;
  label: string;
  title: string;
  text: string;
  /** Màu chính của thư và thiệp theo mẫu này. */
  color: string;
}

export interface NewStaffIntro {
  recipients: string;
  salutation: Salutation | '';
  photo: File | null;
  /** Mã mẫu lời chào; trống thì máy chủ dùng mẫu đầu tiên. */
  greeting: string;
}

export const EMPTY_INTRO: NewStaffIntro = { recipients: '', salutation: '', photo: null, greeting: '' };

const MAX_RECIPIENTS = 20;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@;]+@[^\s@;]+\.[^\s@;]+$/;

/** Tách chuỗi "a@x; b@y" thành danh sách địa chỉ chữ thường, không trùng. */
export function splitRecipients(raw: string): string[] {
  const addresses = raw
    .split(';')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(addresses)];
}

/** Thêm hoặc bỏ một địa chỉ trong chuỗi người nhận. */
export function toggleRecipient(raw: string, address: string): string {
  const target = address.trim().toLowerCase();
  const current = splitRecipients(raw);
  const next = current.includes(target) ? current.filter((item) => item !== target) : [...current, target];
  return next.join('; ');
}

/** Trả về khóa i18n của lỗi đầu tiên, hoặc null khi hợp lệ. */
export function validateIntro(intro: NewStaffIntro): string | null {
  const recipients = splitRecipients(intro.recipients);
  if (recipients.length === 0) return 'employees.messages.newStaffRecipientsRequired';
  if (recipients.some((address) => !EMAIL_PATTERN.test(address))) return 'employees.messages.newStaffRecipientInvalid';
  if (recipients.length > MAX_RECIPIENTS) return 'employees.messages.newStaffTooManyRecipients';
  if (!intro.photo) return 'employees.messages.newStaffPhotoRequired';
  if (!['image/jpeg', 'image/png'].includes(intro.photo.type)) return 'employees.messages.newStaffPhotoInvalid';
  if (intro.photo.size > MAX_PHOTO_BYTES) return 'employees.messages.newStaffPhotoTooLarge';
  if (!intro.salutation) return 'employees.messages.newStaffSalutationRequired';
  return null;
}

export function toIntroFormData(intro: NewStaffIntro): FormData {
  const form = new FormData();
  form.append('recipients', splitRecipients(intro.recipients).join('; '));
  form.append('salutation', intro.salutation);
  if (intro.greeting) form.append('greeting', intro.greeting);
  if (intro.photo) form.append('photo', intro.photo);
  return form;
}
