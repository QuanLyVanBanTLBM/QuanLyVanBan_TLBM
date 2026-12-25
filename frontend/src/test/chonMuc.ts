import { fireEvent, waitFor } from '@testing-library/react';

/** Chọn mục có `value` trong ô chọn gõ tìm được (`OChonTim`): mở danh sách, chờ dữ liệu tải xong rồi bấm vào mục. */
export async function chonMuc(o: HTMLElement, value: string) {
  fireEvent.click(o);
  const muc = await waitFor(() => {
    const ds = document.getElementById(o.getAttribute('aria-controls') ?? '');
    const thay = [...(ds?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].find((m) => m.dataset.value === value);
    if (!thay) throw new Error(`Không có mục "${value}" trong danh sách chọn`);
    return thay;
  });
  fireEvent.click(muc);
}
