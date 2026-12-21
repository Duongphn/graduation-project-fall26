import { describe, expect, it } from 'vitest';

import {
  extractFiltersByRules,
  normalizeRentBudgetToDaily,
} from '../src/services/ai-advisor.rule-filters.js';

describe('extractFiltersByRules', () => {
  it.each([
    ['bé 4 tuổi thuê dưới 150k', { ageYears: 4, listingType: 'rent', maxPrice: 150_000 }],
    ['Bé 4 tuổi thích xếp hình, muốn thuê dưới 150k', { ageYears: 4, listingType: 'rent', maxPrice: 150_000 }],
    ['BÉ 6 TUỔI MUỐN MUA XE DƯỚI 300 NGHÌN', { ageYears: 6, listingType: 'sell', maxPrice: 300_000 }],
    ['Có búp bê nào đang bán không, tầm 1,5 triệu', { listingType: 'sell', maxPrice: 1_500_000 }],
    ['thuê xe cho bé 5 tuổi giá 150.000đ/ngày', { ageYears: 5, listingType: 'rent', maxPrice: 150_000 }],
    ['ngân sách 200000 vnd', { maxPrice: 200_000 }],
    ['thuê dưới 1tr', { listingType: 'rent', maxPrice: 1_000_000 }],
    ['thuê xe dưới 100000', { listingType: 'rent', maxPrice: 100_000 }],
    ['tầm 150.000 cho bé 4 tuổi', { ageYears: 4, maxPrice: 150_000 }],
    ['bé 18 tháng tuổi', { ageYears: 1 }],
    ['bé 8 tháng thích xúc xắc', { ageYears: 0 }],
  ])('reads "%s"', (message, expected) => {
    expect(extractFiltersByRules(message)).toEqual(expected);
  });

  it('ignores deposit amounts', () => {
    expect(extractFiltersByRules('Bé 2 tuổi, thuê đồ cọc dưới 200k')).toEqual({
      ageYears: 2,
      listingType: 'rent',
    });
    expect(extractFiltersByRules('Bé 2 tuổi, cọc dưới 200000')).toEqual({
      ageYears: 2,
    });
  });

  it('leaves the listing type out when the parent mentions both or neither', () => {
    expect(extractFiltersByRules('thuê hay mua đều được')).toEqual({});
    expect(extractFiltersByRules('đồ chơi cho mùa hè')).toEqual({});
  });

  it('returns nothing for a message without filters', () => {
    expect(extractFiltersByRules('Bé nhà mình thích âm nhạc, gợi ý giúp với')).toEqual({});
  });

  it('reduces maxPrice by ~30% when the parent asks for cheaper options', () => {
    expect(extractFiltersByRules('Có món nào rẻ hơn không?', 100_000)).toEqual({
      maxPrice: 70_000,
    });
    expect(extractFiltersByRules('Có món nào rẻ hơn không?', null)).toEqual({});
  });

  it('converts rental period budgets (month/week/half-month/N days) to daily VND', () => {
    expect(extractFiltersByRules('Thuê đồ chơi 500k trên 1 tháng cho bé 4 tuổi')).toEqual({
      ageYears: 4,
      listingType: 'rent',
      maxPrice: 16_666,
    });
    expect(extractFiltersByRules('Thuê đồ chơi cho bé 3 tuổi khoảng 100k trên 1 tuần')).toEqual({
      ageYears: 3,
      listingType: 'rent',
      maxPrice: 14_285,
    });
    expect(extractFiltersByRules('Thuê 3 ngày, tổng tiền thuê tối đa 90k')).toEqual({
      listingType: 'rent',
      maxPrice: 30_000,
    });
    expect(extractFiltersByRules('Thuê nửa tháng tầm 300k cho bé 5 tuổi')).toEqual({
      ageYears: 5,
      listingType: 'rent',
      maxPrice: 20_000,
    });
    expect(extractFiltersByRules('Thuê 2 tuần ngân sách 280k cho bé 6 tuổi')).toEqual({
      ageYears: 6,
      listingType: 'rent',
      maxPrice: 20_000,
    });
    expect(extractFiltersByRules('Thuê đồ chơi cọc dưới 200k, tiền thuê tầm 140k một tuần')).toEqual({
      listingType: 'rent',
      maxPrice: 20_000,
    });
    expect(extractFiltersByRules('Thuê đồ chơi 3,65 triệu trên 1 năm cho bé 5 tuổi')).toEqual({
      ageYears: 5,
      listingType: 'rent',
      maxPrice: 10_000,
    });
    expect(extractFiltersByRules('Thuê nửa năm khoảng 1,8 triệu cho bé 4 tuổi')).toEqual({
      ageYears: 4,
      listingType: 'rent',
      maxPrice: 10_000,
    });
    // Không chia nhầm khi đã nêu rõ giá/ngày, tháng là tuổi của bé, hoặc cụm "cuối năm"
    expect(extractFiltersByRules('Thuê đồ chơi bé 8 tháng giá 25k một ngày')).toEqual({
      ageYears: 0,
      listingType: 'rent',
      maxPrice: 25_000,
    });
    expect(extractFiltersByRules('Cuối năm thuê đồ chơi cho bé 4 tuổi dưới 30k')).toEqual({
      ageYears: 4,
      listingType: 'rent',
      maxPrice: 30_000,
    });
  });

  it('does not double-divide when Gemini already converted period budget to daily rate', () => {
    expect(normalizeRentBudgetToDaily('Thuê 500k trên 1 tháng', 'rent', 500_000)).toBe(16_666);
    expect(normalizeRentBudgetToDaily('Thuê 500k trên 1 tháng', 'rent', 16_666)).toBe(16_666);
    expect(normalizeRentBudgetToDaily('Thuê 100k trên 1 tuần', 'rent', 14_285)).toBe(14_285);
    expect(normalizeRentBudgetToDaily('Mua đồ chơi 500k', 'sell', 500_000)).toBe(500_000);
  });

  it('handles price ranges, multiple amounts, Vietnamese slang and teencode', () => {
    expect(extractFiltersByRules('Muốn mua bộ lắp ráp cho bé 7 tuổi tầm 200k đến 500k')).toEqual({
      ageYears: 7,
      listingType: 'sell',
      maxPrice: 500_000,
    });
    expect(extractFiltersByRules('Đồ chơi mua mới khoảng 1 triệu, thuê dưới 40k/ngày cho bé 5 tuổi')).toEqual({
      ageYears: 5,
      maxPrice: 40_000,
    });
    expect(extractFiltersByRules('Tìm đồ chơi thuê dưới 5 chục cho bé 3 tuổi')).toEqual({
      ageYears: 3,
      listingType: 'rent',
      maxPrice: 50_000,
    });
    expect(extractFiltersByRules('Mua xe điều khiển tầm 2 lít cho bé 6 tuổi')).toEqual({
      ageYears: 6,
      listingType: 'sell',
      maxPrice: 200_000,
    });
    expect(extractFiltersByRules('Tìm mua đồ chơi STEM dưới nửa củ cho bé 8 tuổi')).toEqual({
      ageYears: 8,
      listingType: 'sell',
      maxPrice: 500_000,
    });
    expect(extractFiltersByRules('Mua lego cho bé 8 tuổi tầm 1tr2')).toEqual({
      ageYears: 8,
      listingType: 'sell',
      maxPrice: 1_200_000,
    });
    expect(extractFiltersByRules('be 4t muon thue lego <30k')).toEqual({
      ageYears: 4,
      listingType: 'rent',
      maxPrice: 30_000,
    });
  });
});
