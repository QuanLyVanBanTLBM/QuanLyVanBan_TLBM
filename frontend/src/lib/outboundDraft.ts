import type { DocumentItem } from '@app-types/document';

/**
 * Văn bản đi nội bộ chưa ban hành (`hien_thi = false`), ví dụ bản ghi tạo từ hồ sơ trình ký đã ký xong.
 * Văn bản hạn chế có quy tắc xem riêng nên không tính là dự thảo.
 */
export function isOutboundDraft(
  doc: Partial<Pick<DocumentItem, 'loai' | 'hien_thi' | 'pham_vi'>>,
): boolean {
  return doc.loai === 'DI' && doc.hien_thi === false && doc.pham_vi !== 'HAN_CHE';
}
