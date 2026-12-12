import { describe, expect, it } from 'vitest';

import { extractFiltersByRules } from '../src/services/ai-advisor.rule-filters.js';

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
});
