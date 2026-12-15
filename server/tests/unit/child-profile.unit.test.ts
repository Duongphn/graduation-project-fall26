import { describe, expect, it } from 'vitest';

import { computeChildAge, getVietnamYearMonth } from '../../src/constants/child-profile.js';
import { validateBirthYearMonth } from '../../src/validations/child-profile.validation.js';
import { validateToySearchQuery } from '../../src/validations/toy-catalog.validation.js';

describe('ChildProfile pure logic (unit)', () => {
  // 2026-12-15T17:30:00Z => 2026-12-16 00:30 theo giờ Việt Nam (UTC+7)
  const FIXED_NOW = new Date('2026-12-15T10:00:00Z'); // 2026-12-15 17:00 VN (year=2026, month=12)

  it('tính năm/tháng hiện tại đúng theo giờ Việt Nam qua mốc nửa đêm UTC', () => {
    // 2026-12-31T18:00:00Z => 2027-01-01 01:00 VN
    const vnNewYear = new Date('2026-12-31T18:00:00Z');
    expect(getVietnamYearMonth(vnNewYear)).toEqual({ year: 2027, month: 1 });
  });

  it('tính tuổi theo tháng cho bé dưới 1 tuổi và bật cảnh báo chi tiết nhỏ', () => {
    const newborn = computeChildAge(2026, 12, FIXED_NOW);
    expect(newborn.ageMonths).toBe(0);
    expect(newborn.ageYears).toBe(0);
    expect(newborn.ageLabel).toBe('Dưới 1 tháng');
    expect(newborn.ageGroup).toMatchObject({ minAge: 0, maxAge: 1 });
    expect(newborn.needsSmallPartsCaution).toBe(true);

    const eightMonths = computeChildAge(2026, 4, FIXED_NOW);
    expect(eightMonths.ageMonths).toBe(8);
    expect(eightMonths.ageYears).toBe(0);
    expect(eightMonths.ageLabel).toBe('8 tháng');
    expect(eightMonths.needsSmallPartsCaution).toBe(true);
  });

  it('phân biên cảnh báo an toàn đúng tại mốc 3 tuổi (2 tuổi 11 tháng vs 3 tuổi)', () => {
    const almostThree = computeChildAge(2024, 1, FIXED_NOW); // 35 tháng = 2 tuổi
    expect(almostThree.ageYears).toBe(2);
    expect(almostThree.ageGroup).toMatchObject({ minAge: 1, maxAge: 3 });
    expect(almostThree.needsSmallPartsCaution).toBe(true);

    const exactThree = computeChildAge(2023, 12, FIXED_NOW); // 36 tháng = 3 tuổi
    expect(exactThree.ageYears).toBe(3);
    expect(exactThree.ageGroup).toMatchObject({ minAge: 3, maxAge: 6 });
    expect(exactThree.needsSmallPartsCaution).toBe(false);
  });

  it('ánh xạ đúng nhóm tuổi Tiểu học (6-12) và 12+ tuổi', () => {
    const primary = computeChildAge(2019, 6, FIXED_NOW);
    expect(primary.ageYears).toBe(7);
    expect(primary.ageGroup).toMatchObject({ minAge: 6, maxAge: 12 });

    const teen = computeChildAge(2012, 1, FIXED_NOW);
    expect(teen.ageYears).toBe(14);
    expect(teen.ageGroup).toMatchObject({ minAge: 12, maxAge: 99 });
  });

  it('từ chối tháng/năm sinh ở tương lai và trên 18 tuổi', () => {
    expect(validateBirthYearMonth(2027, 1, FIXED_NOW)).toContain('tương lai');
    expect(validateBirthYearMonth(2007, 12, FIXED_NOW)).toContain('18 tuổi');
    expect(validateBirthYearMonth(2026, 12, FIXED_NOW)).toBeNull();
    expect(validateBirthYearMonth(2008, 12, FIXED_NOW)).toBeNull();
  });

  it('validateToySearchQuery phân tích categoryIds hợp lệ, khử trùng và chặn quá 5 danh mục', () => {
    const id1 = '66b000000000000000000001';
    const id2 = '66b000000000000000000002';
    const parsed = validateToySearchQuery({ categoryIds: `${id1}, ${id2}, ${id1}` });
    expect(parsed.categoryIds).toEqual([id1, id2]);

    expect(() => validateToySearchQuery({ categoryIds: 'not-an-id' })).toThrow(/ObjectId/);

    const sixIds = Array.from({ length: 6 }, (_, i) => `66b00000000000000000000${i + 1}`).join(',');
    expect(() => validateToySearchQuery({ categoryIds: sixIds })).toThrow(/tối đa 5/);
  });
});
