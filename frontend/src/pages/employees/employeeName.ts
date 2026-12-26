const clean = (value: string) => value.normalize('NFKC').replace(/\p{Cf}/gu, '').trim().replace(/\s+/g, ' ');

/** Viết hoa chữ cái đầu mỗi từ, bỏ khoảng trắng thừa. Máy chủ áp dụng cùng quy tắc khi lưu. */
export function normalizePersonName(value: string): string {
  return clean(value).replace(/\p{L}+/gu, (part) =>
    /^\p{Lu}\p{Ll}/u.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase(),
  );
}

/** Viết hoa chữ cái đầu tiên của chức danh, giữ nguyên phần còn lại vì có thể chứa chữ viết tắt. */
export function normalizeJobTitle(value: string): string {
  const text = clean(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
