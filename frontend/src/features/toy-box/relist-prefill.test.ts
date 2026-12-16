import { describe, expect, it } from 'vitest'

import {
  draftToDonationValues,
  draftToListingValues,
  parseRelistListingType,
  relistDonationPath,
  relistListingPath,
} from './relist-prefill'
import type { ToyBoxRelistDraft } from './toy-box-api'

const draft: ToyBoxRelistDraft = {
  itemId: 'item1',
  title: 'Lego Duplo',
  description: 'Bộ Lego Duplo còn mới, đủ chi tiết, hộp còn nguyên vẹn và sạch sẽ.',
  condition: 'Như mới (90–99%)',
  categoryId: 'cat1',
  categoryName: 'Lắp ráp',
  ageRange: { minAge: 1, maxAge: 3 },
  originalListingType: 'sell',
  referencePrice: 200_000,
  referenceImageUrls: ['https://img.example/1.jpg'],
}

describe('Điền sẵn form đăng lại từ Toy box', () => {
  it('tạo link mở form đăng tin / quyên góp kèm mã món đồ', () => {
    expect(relistListingPath('item1', 'rent')).toBe('/listings/new?fromToyBox=item1&type=rent')
    expect(relistDonationPath('item1')).toBe('/donations/new?fromToyBox=item1')
  })

  it('điền tên, mô tả, danh mục, tình trạng, độ tuổi; giá để trống cho người dùng đặt lại', () => {
    expect(draftToListingValues(draft, 'rent')).toEqual({
      listingType: 'rent',
      title: 'Lego Duplo',
      description: draft.description,
      categoryId: 'cat1',
      condition: 'Như mới (90–99%)',
      minAge: 1,
      maxAge: 3,
    })
  })

  it('bỏ trống tình trạng / độ tuổi / danh mục không khớp lựa chọn của form', () => {
    const values = draftToDonationValues({
      ...draft,
      condition: 'like_new',
      ageRange: { minAge: 2, maxAge: 5 },
      categoryId: null,
    })
    expect(values).toMatchObject({ condition: '', categoryId: '' })
    expect(values).not.toHaveProperty('minAge')
  })

  it('loại tin theo ?type=, mặc định theo tin cũ (tin tặng thành bán lại)', () => {
    expect(parseRelistListingType('rent', draft)).toBe('rent')
    expect(parseRelistListingType(null, { ...draft, originalListingType: 'rent' })).toBe('rent')
    expect(parseRelistListingType('abc', { ...draft, originalListingType: 'donate' })).toBe('sell')
  })
})
