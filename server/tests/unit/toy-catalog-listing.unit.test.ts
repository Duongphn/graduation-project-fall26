import { describe, expect, it } from 'vitest';
import {
  parseToyCatalogQuery,
  validateAvailabilityQuery,
  validateToyId,
  validateToySearchQuery,
} from '../../src/validations/toy-catalog.validation.js';
import {
  assertListingFieldRules,
  assertListingPhotoCount,
  assertNoContactDetails,
  assertSafetyDeclared,
} from '../../src/validations/toy-listing.validation.js';
import { AppError } from '../../src/utils/app-error.js';

const ID = '64b7f0c2a1b2c3d4e5f60718';
const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
    return undefined;
  } catch (e) {
    return (e as AppError).code;
  }
};

describe('Danh mục đồ chơi (toy-catalog.validation)', () => {
  it('UT-TC-01 validateToyId nhận ObjectId 24 ký tự hex, từ chối giá trị khác', () => {
    expect(validateToyId(ID)).toBe(ID);
    expect(codeOf(() => validateToyId('123'))).toBe('INVALID_TOY_ID');
    expect(codeOf(() => validateToyId(undefined))).toBe('INVALID_TOY_ID');
  });

  it('UT-TC-02 parseToyCatalogQuery: giá trị mặc định newest / page 1 / limit 20', () => {
    expect(parseToyCatalogQuery({})).toEqual({ sort: 'newest', page: 1, limit: 20 });
  });

  it('UT-TC-03 parseToyCatalogQuery: limit lớn hơn 100 bị kẹp về 100', () => {
    expect(parseToyCatalogQuery({ limit: '500' }).limit).toBe(100);
  });

  it('UT-TC-04 parseToyCatalogQuery: từ chối listingType/sort lạ, page 0, tuổi âm, minAge > maxAge', () => {
    expect(() => parseToyCatalogQuery({ listingType: 'swap' })).toThrow(/listingType/);
    expect(() => parseToyCatalogQuery({ sort: 'cheap' })).toThrow(/sort/);
    expect(() => parseToyCatalogQuery({ page: '0' })).toThrow(/page/);
    expect(() => parseToyCatalogQuery({ minAge: '-1' })).toThrow(/minAge/);
    expect(() => parseToyCatalogQuery({ minAge: '6', maxAge: '3' })).toThrow(/greater than maxAge/);
  });

  it('UT-TC-05 parseToyCatalogQuery: tham số lặp lại (?a=1&a=2) bị từ chối', () => {
    expect(() => parseToyCatalogQuery({ page: ['1', '2'] })).toThrow(/single value/);
  });

  it('UT-TC-06 parseToyCatalogQuery: categoryId phải hợp lệ', () => {
    expect(parseToyCatalogQuery({ categoryId: ID, listingType: 'rent' })).toMatchObject({ categoryId: ID, listingType: 'rent' });
    expect(() => parseToyCatalogQuery({ categoryId: 'abc' })).toThrow(/categoryId/);
  });

  it('UT-TC-07 validateAvailabilityQuery: khoảng ngày tương lai hợp lệ, "to" tính tới 23:59:59.999', () => {
    const r = validateAvailabilityQuery({ from: '2099-01-01', to: '2099-01-31' });
    expect(r.from.toISOString()).toBe('2099-01-01T00:00:00.000Z');
    expect(r.toInclusive.toISOString()).toBe('2099-01-31T23:59:59.999Z');
  });

  it('UT-TC-08 validateAvailabilityQuery: từ chối thiếu tham số, ngày quá khứ, to < from, cửa sổ > 180 ngày', () => {
    expect(() => validateAvailabilityQuery({ from: '2099-01-01' })).toThrow(/"to"/);
    expect(() => validateAvailabilityQuery({ from: '2020-01-01', to: '2020-01-05' })).toThrow(/hôm nay/);
    expect(() => validateAvailabilityQuery({ from: '2099-02-01', to: '2099-01-01' })).toThrow(/trước/);
    expect(() => validateAvailabilityQuery({ from: '2099-01-01', to: '2099-12-31' })).toThrow(/180/);
  });

  it('UT-TC-10 validateToySearchQuery: hỗ trợ lọc tin tặng, tỉnh/thành, sắp theo đánh giá và báo lỗi tiếng Việt', () => {
    const parsed = validateToySearchQuery({ type: 'donate', province: 'Hà Nội', sort: 'rating' });
    expect(parsed.type).toBe('donate');
    expect(parsed.province).toBe('Hà Nội');
    expect(parsed.sort).toBe('rating');
    expect(() => validateToySearchQuery({ type: 'invalid' })).toThrow(/Loại tin/);
    expect(() => validateToySearchQuery({ sort: 'invalid' })).toThrow(/Kiểu sắp xếp/);
  });

  it('UT-TC-09 validateAvailabilityQuery: từ chối ngày không tồn tại (30/02)', () => {
    expect(() => validateAvailabilityQuery({ from: '2099-02-30', to: '2099-03-05' })).toThrow(AppError);
  });
});

describe('Đăng tin đồ chơi – luật trường và cam kết an toàn (toy-listing.validation)', () => {
  const longDesc = 'Bộ xếp hình còn mới 95%, đầy đủ hộp và sách hướng dẫn đi kèm.'; // >= 50 ký tự

  it('UT-TL-01 giá thuê/ngày phải 5.000–5.000.000 và là số nguyên', () => {
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 5_000 })).not.toThrow();
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 5_000_000 })).not.toThrow();
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 4_999 })).toThrow(/between/);
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 5_000_001 })).toThrow(/between/);
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 10_000.5 })).toThrow(/whole number/);
  });

  it('UT-TL-02 giá bán phải 10.000–50.000.000', () => {
    expect(() => assertListingFieldRules({ listingType: 'sell', priceOrRate: 9_999 })).toThrow(/between/);
    expect(() => assertListingFieldRules({ listingType: 'sell', priceOrRate: 50_000_000 })).not.toThrow();
  });

  it('UT-TL-03 tiền cọc phải ít nhất bằng giá thuê 1 ngày', () => {
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 50_000, depositPrice: 49_999 })).toThrow(/at least one day/);
    expect(() => assertListingFieldRules({ listingType: 'rent', priceOrRate: 50_000, depositPrice: 50_000 })).not.toThrow();
  });

  it('UT-TL-04 tiêu đề ≤ 100 ký tự, mô tả 50–1000 ký tự', () => {
    expect(() => assertListingFieldRules({ listingType: 'rent', title: 'x'.repeat(101) })).toThrow(/title/);
    expect(() => assertListingFieldRules({ listingType: 'rent', description: 'x'.repeat(49) })).toThrow(/description/);
    expect(() => assertListingFieldRules({ listingType: 'rent', title: 'x'.repeat(100), description: longDesc })).not.toThrow();
  });

  it('UT-TL-05 số ảnh theo loại tin: thuê 3–8, bán 4–8, tặng 3–10', () => {
    expect(codeOf(() => assertListingPhotoCount('rent', 2))).toBe('TOO_FEW_PHOTOS');
    expect(codeOf(() => assertListingPhotoCount('rent', 3))).toBeUndefined();
    expect(codeOf(() => assertListingPhotoCount('sell', 3))).toBe('TOO_FEW_PHOTOS');
    expect(codeOf(() => assertListingPhotoCount('sell', 9))).toBe('TOO_MANY_PHOTOS');
    expect(codeOf(() => assertListingPhotoCount('donate', 10))).toBeUndefined();
  });

  it('UT-TL-06 cam kết an toàn bắt buộc với tin thuê/bán, không áp dụng cho tin tặng', () => {
    expect(codeOf(() => assertSafetyDeclared('rent', false))).toBe('SAFETY_DECLARATION_REQUIRED');
    expect(codeOf(() => assertSafetyDeclared('sell', false))).toBe('SAFETY_DECLARATION_REQUIRED');
    expect(codeOf(() => assertSafetyDeclared('rent', true))).toBeUndefined();
    expect(codeOf(() => assertSafetyDeclared('donate', false))).toBeUndefined();
  });

  it('UT-TL-07 chặn số điện thoại, email, đường link trong tiêu đề/mô tả', () => {
    expect(codeOf(() => assertNoContactDetails({ title: 'Lego gọi 0912345678' }))).toBe('CONTACT_DETAILS_NOT_ALLOWED');
    expect(codeOf(() => assertNoContactDetails({ description: 'Liên hệ abc@gmail.com nhé' }))).toBe('CONTACT_DETAILS_NOT_ALLOWED');
    expect(codeOf(() => assertNoContactDetails({ description: 'Xem thêm https://shop.vn/lego' }))).toBe('CONTACT_DETAILS_NOT_ALLOWED');
    expect(codeOf(() => assertNoContactDetails({ title: 'Lego City 60321', description: longDesc }))).toBeUndefined();
  });
});
