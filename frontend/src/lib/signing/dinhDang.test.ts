import { describe, expect, it } from 'vitest';

import { maTepHoSo, soHoSo } from './dinhDang';

describe('soHoSo', () => {
  it('giữ số của hồ sơ và thêm nhãn phiên bản cho bản của đơn vị nhận', () => {
    expect(soHoSo({ id: 59, so_ho_so: 59, so_ban_chuyen: 1 })).toBe('#59');
    expect(soHoSo({ id: 60, so_ho_so: 59, so_ban_chuyen: 2 })).toBe('#59 v2');
    expect(maTepHoSo({ id: 60, so_ho_so: 59, so_ban_chuyen: 2 })).toBe('59-v2');
    expect(soHoSo({ id: 7 })).toBe('#7');
  });
});
