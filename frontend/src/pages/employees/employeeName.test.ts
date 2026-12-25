import { normalizeJobTitle, normalizePersonName } from './employeeName';

describe('employee name rules', () => {
  it.each([
    ['trần Thị Diểm My', 'Trần Thị Diểm My'],
    ['  NGUYỄN   văn\u00a0AN ', 'Nguyễn Văn An'],
    ['nguyễn đức ổn'.normalize('NFD'), 'Nguyễn Đức Ổn'],
    ['𝐓𝐫ầ𝐧 𝑩ì𝒏𝒉', 'Trần Bình'],
    ["h'hen niê", "H'Hen Niê"],
    ['y-bhăm', 'Y-Bhăm'],
    ['Ronald McDonald', 'Ronald McDonald'],
    ['', ''],
  ])('normalizes "%s"', (raw, expected) => {
    expect(normalizePersonName(raw)).toBe(expected);
  });

  it('only capitalizes the first letter of a job title', () => {
    expect(normalizeJobTitle(' chuyên  viên IT ')).toBe('Chuyên viên IT');
  });
});
