import { describe, expect, it } from 'vitest';

import { isOutgrown } from '../../src/constants/toy-box.js';

describe('Toy box: quy tắc chật tuổi (unit)', () => {
  // 2026-12-15 17:00 giờ Việt Nam
  const NOW = new Date('2026-12-15T10:00:00Z');

  it('không nhắc khi người dùng chưa có hồ sơ trẻ', () => {
    expect(isOutgrown(3, [], NOW)).toBe(false);
  });

  it('chật tuổi đúng tại mốc đủ maxAge năm tính theo tháng', () => {
    // Sinh 12/2023: tròn 36 tháng => đủ 3 tuổi
    expect(isOutgrown(3, [{ birthYear: 2023, birthMonth: 12 }], NOW)).toBe(true);
    // Sinh 01/2024: 35 tháng => chưa chật
    expect(isOutgrown(3, [{ birthYear: 2024, birthMonth: 1 }], NOW)).toBe(false);
  });

  it('chỉ chật khi MỌI hồ sơ trẻ đều đã quá tuổi', () => {
    const olderOnly = [
      { birthYear: 2018, birthMonth: 1 },
      { birthYear: 2025, birthMonth: 6 },
    ];
    expect(isOutgrown(3, olderOnly, NOW)).toBe(false);
    expect(isOutgrown(1, [{ birthYear: 2018, birthMonth: 1 }, { birthYear: 2024, birthMonth: 6 }], NOW)).toBe(true);
  });

  it('nhóm 12+ (maxAge 99) không bao giờ chật tuổi', () => {
    expect(isOutgrown(99, [{ birthYear: 2000, birthMonth: 1 }], NOW)).toBe(false);
  });
});
